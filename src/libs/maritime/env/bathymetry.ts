// Bathymetry: water depth over the map in metres (positive down, negative on land), baked once into grids over the
// map's bounds. Distances are the diorama's (compressed ~4x); depths are true. Built from the map's data
// (content/map.ts; the parameters in its `bathymetry`):
//   chart       what every vessel knows from the admiralty chart: the shelf falling away from the coast, the
//               island's shoal, the sandbanks, the dredged harbour basin and its approach channel
//   true        what a survey reveals: the chart plus the banks' real shape and the seabed's roughness
//   sand waves  a survey also shows fields of sand waves; their amplitude and phase are baked here, the carrier wave is
//               evaluated in the seabed shader and in depthAt() the same way, so vessels, cables and camera agree.
// Vessels plan on the chart (nav), as real ones do; the seabed view blends chart to truth by survey coverage.
import type { BankDef, BathymetryDef } from '../schemas';
import type { MapGeometry } from '../map';
import { clamp, smoothstep } from '../../../kernel';

const smin = (a: number, b: number, k: number) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);

  return b + (a - b) * h - k * h * (1 - h);
};

/** Lattice value noise, seeded (an integer hash, so it is the same on every machine). */
function hash(i: number, j: number, s: number): number {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);

  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise(x: number, z: number, s: number): number {
  const i = Math.floor(x),
    j = Math.floor(z),
    u = x - i,
    v = z - j;

  const fu = u * u * (3 - 2 * u),
    fv = v * v * (3 - 2 * v);

  const a = hash(i, j, s),
    b = hash(i + 1, j, s),
    c = hash(i, j + 1, s),
    d = hash(i + 1, j + 1, s);

  return a + (b - a) * fu + (c - a) * fv + (a - b - c + d) * fu * fv;
}

export function fbm(x: number, z: number, s: number, oct = 4): number {
  let sum = 0,
    amp = 0.5,
    norm = 0;

  for (let o = 0; o < oct; o++) {
    sum += amp * noise(x, z, s + o * 17);
    norm += amp;
    x *= 2.03;
    z *= 2.03;
    amp *= 0.5;
  }

  return sum / norm;
}

export function segDist(p: { x: number; z: number }, a: readonly number[], b: readonly number[]): number {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / (dx * dx + dz * dz)));

  return Math.hypot(p.x - a[0] - t * dx, p.z - a[1] - t * dz);
}

/** Signed distance to a polygon: negative inside. */
function polySigned(p: { x: number; z: number }, poly: readonly (readonly number[])[]): number {
  let d = Infinity,
    inside = false;

  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j],
      b = poly[i];

    d = Math.min(d, segDist(p, a, b));

    if (a[1] > p.z !== b[1] > p.z && p.x < ((b[0] - a[0]) * (p.z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }

  return inside ? -d : d;
}

export class Bathymetry {
  readonly cell: number;
  readonly nx: number;
  readonly nz: number;
  readonly chart: Float32Array;
  readonly truth: Float32Array;
  readonly amp: Float32Array;
  readonly phase: Float32Array;
  readonly banks: BankDef[];
  /** The sand waves' carrier: crests across the tidal stream, `k` = 2π / wavelength (drawn m). */
  readonly sandWaves: { dir: [number, number]; k: number };
  private readonly B: BathymetryDef;
  private readonly x0: number;
  private readonly z0: number;

  constructor(private readonly map: MapGeometry) {
    const B = (this.B = map.def.bathymetry);
    this.cell = B.cell;
    this.x0 = map.bounds.x0;
    this.z0 = map.bounds.z0;
    this.nx = Math.round((map.bounds.x1 - map.bounds.x0) / B.cell);
    this.nz = Math.round((map.bounds.z1 - map.bounds.z0) / B.cell);
    this.banks = B.banks;
    this.sandWaves = { dir: B.sandWaves.dir, k: (2 * Math.PI) / B.sandWaves.wavelength };
    const n = this.nx * this.nz;
    this.chart = new Float32Array(n);
    this.truth = new Float32Array(n);
    this.amp = new Float32Array(n);
    this.phase = new Float32Array(n);
    const SW = B.sandWaves;

    for (let j = 0; j < this.nz; j++)
      for (let i = 0; i < this.nx; i++) {
        const x = this.x0 + (i + 0.5) * B.cell,
          z = this.z0 + (j + 0.5) * B.cell,
          k = j * this.nx + i;

        const t = this.depthFn(x, z, true);
        this.chart[k] = this.depthFn(x, z, false);
        this.truth[k] = t;
        // sand-wave fields: patchy, in deeper water, off the bank crests
        this.amp[k] =
          SW.amp *
          smoothstep(SW.patch.from, SW.patch.to, fbm(x / SW.patch.scale, z / SW.patch.scale, SW.patch.seed)) *
          smoothstep(SW.depth[0], SW.depth[1], t);
        this.phase[k] = fbm(x / SW.phase.scale, z / SW.phase.scale, SW.phase.seed) * SW.phase.amp;
      }
  }

  /** Signed distance to the mainland coast (positive at sea); the last points close it through the hinterland. */
  private mainlandDistance(x: number, z: number): number {
    const C = this.map.coast;

    let best = Infinity,
      inside = false;

    for (let i = 0, j = C.length - 1; i < C.length; j = i++) {
      const a = C[i],
        b = C[j];

      if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }

    for (let i = 0; i < this.map.seawardEdges; i++) {
      const a = C[i],
        b = C[i + 1],
        dx = b.x - a.x,
        dz = b.z - a.z;

      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
      best = Math.min(best, Math.hypot(x - a.x - t * dx, z - a.z - t * dz));
    }

    return inside ? -best : best;
  }

  /** The harbour: the quay and breakwaters are land; the basin and a channel out to deep water are dredged. */
  private harbour(x: number, z: number, d: number): number {
    const l = this.map.worldToPort(x, z),
      H = this.map.def.harbour;

    let mound = Infinity; // distance from a breakwater's crest line

    if (l.z > -H.apron - 60 && l.z < 800 && l.x > -800 && l.x < 820) {
      for (const arm of H.arms) {
        for (let i = 1; i < arm.length; i++) mound = Math.min(mound, segDist(l, arm[i - 1], arm[i]));
        const end = arm[arm.length - 1];
        mound = Math.min(mound, Math.hypot(l.x - end[0], l.z - end[1]) - 4);
      }

      if (mound < H.armW) return -3; // the breakwater itself

      // the quay: land from 40 m behind its face (the water runs in under its front, as under a piled quay)
      if (l.z < -40 && l.z > -H.apron && l.x > H.quay[0] && l.x < H.quay[1]) return -3;
    }

    const underQuay = l.z < 0 && l.z >= -40 && l.x > H.quay[0] && l.x < H.quay[1];
    const basin = underQuay ? 1 : l.z < 0 ? 0 : smoothstep(40, 0, polySigned(l, H.basin));
    const c = H.channel;

    const channel =
      smoothstep(60, 0, Math.abs(l.x - c.lx) - c.half) *
      smoothstep(-40, 0, l.z - c.from) *
      smoothstep(c.to, c.to - 600, l.z);

    const dredged = Math.max(basin, channel);
    let out = dredged > 0 && d > -2 ? Math.max(d, H.depth * dredged + d * (1 - dredged)) : d;

    // its rubble mound slopes down to the seabed over ~40 m (and reads as land on the depth grid)
    if (mound < H.armW + 40) out = Math.min(out, -3 + (out + 3) * smoothstep(H.armW, H.armW + 40, mound));

    return out;
  }

  /** A bank raises the seabed toward its crest depth across a skewed Gaussian section, tapering at its ends. */
  private bank(b: BankDef, x: number, z: number, d: number, rough: boolean): number {
    const dx = x - b.x,
      dz = z - b.z;

    const a = (dx * b.axis[0] + dz * b.axis[1]) / b.half;

    if (Math.abs(a) > 1.05) return d;
    const c = dx * -b.axis[1] + dz * b.axis[0];
    const w = c > 0 ? b.lee : b.stoss;
    const prof = Math.exp(-((c / w) ** 2)) * (1 - smoothstep(0.7, 1.0, Math.abs(a)));
    let crest = b.crest + (rough ? 2.2 * (noise(a * 5 + 3, b.x * 1e-3, 91) - 0.5) : 0);

    if (b.gap) crest += (b.gap.crest - crest) * Math.exp(-(((a - b.gap.at) / b.gap.w) ** 2));

    return crest < d ? d - (d - crest) * prof : d;
  }

  /** Depth from the shelf and the island shoal (smoothly the shallower of the two), then banks, then the harbour. */
  private depthFn(x: number, z: number, rough: boolean): number {
    const B = this.B,
      Sh = B.shelf,
      So = B.shoal,
      I = this.map.island;

    const dm = this.mainlandDistance(x, z);

    const shelf =
      dm < 0 ? -Math.min(Sh.landMax, 1 - dm * Sh.landRise) : Sh.base + Sh.depth * (1 - Math.exp(-dm / Sh.scale));

    const di = Math.hypot(x - I.x, z - I.z) - I.r * So.rFactor;

    const shoal =
      di < 0 ? -Math.min(So.landMax, 1 - di * So.landRise) : So.base + So.depth * (1 - Math.exp(-di / So.scale));

    let d = smin(shelf, shoal, B.blend);

    for (const b of this.banks) d = this.bank(b, x, z, d, rough);

    if (rough && d > 2) {
      let r = 0; // (summed first, then added: the rounding the baselines were recorded with)

      for (const R of B.roughness) r += (fbm(x / R.scale, z / R.scale, R.seed) - 0.5) * R.amp;
      d += r;
    }

    return this.harbour(x, z, d);
  }

  /** Bilinear sample of a baked grid at world (x, z), texel centres as the GPU samples them. */
  sample(arr: Float32Array, x: number, z: number): number {
    const fx = clamp((x - this.x0) / this.cell - 0.5, 0, this.nx - 1.001),
      fz = clamp((z - this.z0) / this.cell - 0.5, 0, this.nz - 1.001);

    const i = Math.floor(fx),
      j = Math.floor(fz),
      u = fx - i,
      v = fz - j,
      k = j * this.nx + i;

    return (arr[k] * (1 - u) + arr[k + 1] * u) * (1 - v) + (arr[k + this.nx] * (1 - u) + arr[k + this.nx + 1] * u) * v;
  }

  chartDepth(x: number, z: number): number {
    return this.sample(this.chart, x, z);
  }

  /** Sand-wave height (m, up) at (x, z): asymmetric crests (steep lee side), as the shader draws them. */
  sandWave(x: number, z: number): number {
    const S = this.sandWaves;
    const th = S.k * (x * S.dir[0] + z * S.dir[1]) + this.sample(this.phase, x, z);

    return this.sample(this.amp, x, z) * (Math.sin(th) + 0.28 * Math.sin(2 * th));
  }

  /** The seabed as drawn, given how much of it is surveyed (0 = chart only, 1 = surveyed). */
  depthAt(x: number, z: number, reveal = 1): number {
    const c = this.sample(this.chart, x, z);

    if (reveal <= 0) return c;

    return c + (this.sample(this.truth, x, z) - this.sandWave(x, z) - c) * reveal;
  }
}
