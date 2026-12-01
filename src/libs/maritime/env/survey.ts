// Survey coverage: how much of each 25 m cell of seabed a survey vessel's multibeam echosounder has mapped (0-255).
// Unmapped seabed shows only the chart, under the fog of war. Sounder's multibeam is a dual-head system at the top of
// today's range (as the Kongsberg EM 2040 with two heads: 10x the water depth across on a flat bottom, at most ~700 m
// wide): 10x the depth (real metres), so 2.5x the depth on screen with distances compressed 4x. Lines are run with 15%
// overlap; a survey of an area is a lawnmower of lines along its longer side.
// The coverage grid is game state (a store resource, run-length coded in saves); this service reads and paints it.
import type { Rect } from '../schemas';
import type { MapGeometry } from '../map';
import type { Bathymetry } from './bathymetry';
import type { P2 } from '../../../kernel';

export type { P2 } from '../../../kernel';

export type Line = [P2, P2];

/** Survey lines along a route: the legs, alternately out and back, and the corridor's mapped half-width (m). */
export interface CorridorPlan {
  legs: Line[];
  half: number;
}

/** A block of survey lines over sites: each line's offset v across the block and its ends, the tie lines, the spacing. */
export interface BlockPlan {
  lines: { v: number; a: P2; b: P2 }[];
  ties: Line[];
  step: number;
}

/** The coverage grid as state: bytes per cell, and a version that bumps on every change (the seabed re-uploads). */
export interface Coverage {
  cov: Uint8Array;
  version: number;
}

export const SCELL = 25;

const SWATH_PER_DEPTH = 10,
  SWATH_MAX = 700,
  OVERLAP = 0.85;

/** The swath's width across the track in real metres, for a water depth (the sonar's fan uses it too). */
export function swathReal(depth: number): number {
  return Math.min(SWATH_MAX, SWATH_PER_DEPTH * Math.max(0, depth));
}

export class Survey {
  readonly nx: number;
  readonly nz: number;
  private readonly x0: number;
  private readonly z0: number;

  constructor(
    map: MapGeometry,
    private readonly bathy: Bathymetry,
    /** visual -> real distance factor */
    readonly k: number,
    private readonly state: () => Coverage,
  ) {
    this.x0 = map.bounds.x0;
    this.z0 = map.bounds.z0;
    this.nx = Math.round((map.bounds.x1 - map.bounds.x0) / SCELL);
    this.nz = Math.round((map.bounds.z1 - map.bounds.z0) / SCELL);
  }

  /** A fresh, empty grid for this map. */
  empty(): Coverage {
    return { cov: new Uint8Array(this.nx * this.nz), version: 0 };
  }

  get cov(): Uint8Array {
    return this.state().cov;
  }
  get version(): number {
    return this.state().version;
  }

  swathAt(x: number, z: number): number {
    return Math.max(8, swathReal(this.bathy.chartDepth(x, z)) / this.k);
  }

  at(x: number, z: number): number {
    const i = Math.floor((x - this.x0) / SCELL),
      j = Math.floor((z - this.z0) / SCELL);

    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? 0 : this.cov[j * this.nx + i] / 255;
  }

  /** Map the capsule of half-width w around segment a-b (a vessel's track between two steps). */
  paintSegment(a: P2, b: P2, w: number): boolean {
    const S = this.state(),
      cov = S.cov;

    const x0 = Math.min(a.x, b.x) - w,
      x1 = Math.max(a.x, b.x) + w,
      z0 = Math.min(a.z, b.z) - w,
      z1 = Math.max(a.z, b.z) + w;

    const i0 = Math.max(0, Math.floor((x0 - this.x0) / SCELL)),
      i1 = Math.min(this.nx - 1, Math.floor((x1 - this.x0) / SCELL));

    const j0 = Math.max(0, Math.floor((z0 - this.z0) / SCELL)),
      j1 = Math.min(this.nz - 1, Math.floor((z1 - this.z0) / SCELL));

    const dx = b.x - a.x,
      dz = b.z - a.z,
      L2 = dx * dx + dz * dz || 1;

    let changed = false;

    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const x = this.x0 + (i + 0.5) * SCELL,
          z = this.z0 + (j + 0.5) * SCELL;

        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2));
        const d = Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
        const v = Math.round(255 * Math.max(0, Math.min(1, (w - d) / 6 + 0.5))); // mapped where the swath reaches the cell's centre
        const k = j * this.nx + i;

        if (v > cov[k]) {
          cov[k] = v;
          changed = true;
        }
      }

    if (changed) S.version++;

    return changed;
  }

  /** Already surveyed at the start: a polyline corridor (half-width w) or a disc. */
  paintPath(pts: P2[], w: number): void {
    for (let i = 1; i < pts.length; i++) this.paintSegment(pts[i - 1], pts[i], w);
  }
  paintDisc(c: P2, r: number): void {
    this.paintSegment(c, c, r);
  }

  /** Fraction of an area already mapped. */
  coverage(rect: Rect): number {
    let n = 0,
      s = 0;

    for (let z = rect.z0; z <= rect.z1; z += SCELL * 2)
      for (let x = rect.x0; x <= rect.x1; x += SCELL * 2) {
        n++;
        s += this.at(x, z);
      }

    return n ? s / n : 1;
  }

  /** Coverage of a route's corridor (half-width half): sampled every 40 m along it, on the centre line and either side. */
  corridorCoverage(pts: P2[], half: number): number {
    let n = 0,
      s = 0;

    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i],
        L = Math.hypot(b.x - a.x, b.z - a.z) || 1,
        nx = -(b.z - a.z) / L,
        nz = (b.x - a.x) / L;

      for (let d = 20; d < L; d += 40)
        for (const o of [-half, 0, half]) {
          n++;
          s += this.at(a.x + ((b.x - a.x) * d) / L + nx * o, a.z + ((b.z - a.z) * d) / L + nz * o);
        }
    }

    return n ? s / n : 1;
  }

  /**
   * Survey lines along a route (a cable's corridor): n runs parallel to it, spaced by the narrowest swath on it (85%:
   * the runs overlap), alternately out and back. Returns the legs and the corridor's mapped half-width.
   */
  planCorridor(pts: P2[], n = 1): CorridorPlan {
    let minSwath = Infinity;

    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i],
        L = Math.hypot(b.x - a.x, b.z - a.z);

      for (let d = 0; d <= L; d += 200)
        minSwath = Math.min(
          minSwath,
          this.swathAt(a.x + ((b.x - a.x) * d) / (L || 1), a.z + ((b.z - a.z) * d) / (L || 1)),
        );
    }

    const step = Math.max(6, minSwath * OVERLAP),
      runs: Line[][] = [];

    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * step,
        legs: Line[] = [];

      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1],
          b = pts[i],
          L = Math.hypot(b.x - a.x, b.z - a.z) || 1,
          nx = -(b.z - a.z) / L,
          nz = (b.x - a.x) / L,
          ux = (b.x - a.x) / L,
          uz = (b.z - a.z) / L;

        const r0 = i === 1 ? 60 : 0,
          r1 = i === pts.length - 1 ? 60 : 0; // run in and out past the ends

        legs.push([
          { x: a.x + nx * off - ux * r0, z: a.z + nz * off - uz * r0 },
          { x: b.x + nx * off + ux * r1, z: b.z + nz * off + uz * r1 },
        ]);
      }

      runs.push(k % 2 ? legs.reverse().map(([p, q]): Line => [q, p]) : legs);
    }

    return { legs: runs.flat(), half: Math.max(4, minSwath * 0.3) };
  }

  /** Parallel runs a route's corridor of the given width (drawn m) needs, over the route's median swath. */
  corridorRuns(pts: P2[], width: number): number {
    const sw: number[] = [];

    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i],
        L = Math.hypot(b.x - a.x, b.z - a.z);

      for (let d = 0; d <= L; d += 200)
        sw.push(this.swathAt(a.x + ((b.x - a.x) * d) / (L || 1), a.z + ((b.z - a.z) * d) / (L || 1)));
    }

    sw.sort((p, q) => p - q);

    return Math.max(1, Math.ceil(width / ((sw[Math.floor(sw.length / 2)] ?? 20) * OVERLAP)));
  }

  /**
   * The array surveyed as one block, as real campaigns run it: parallel lines along the depth contours (along `dir`),
   * spaced for full coverage by the narrowest swath over the area, each run between the outermost foundations near it
   * (`r` round each) with 60 m run-in; and tie-lines across them. Lines carry their offset across the block (v, 0
   * through the origin) so the campaign can order them.
   */
  planBlock(sites: P2[], r: number, dir: P2, ties = 3): BlockPlan {
    const ux = dir.x,
      uz = dir.z,
      vx = -uz,
      vz = ux,
      at = (u: number, v: number): P2 => ({ x: u * ux + v * vx, z: u * uz + v * vz });

    const P = sites.map((s) => ({ u: s.x * ux + s.z * uz, v: s.x * vx + s.z * vz }));

    type UV = { u: number; v: number };

    // the array's outline: the convex hull of its foundations
    const pts = P.slice().sort((a, b) => a.u - b.u || a.v - b.v),
      cross = (o: UV, a: UV, b: UV) => (a.u - o.u) * (b.v - o.v) - (a.v - o.v) * (b.u - o.u),
      lo: UV[] = [],
      hi: UV[] = [];

    for (const p of pts) {
      while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }

    for (const p of pts.slice().reverse()) {
      while (hi.length > 1 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop();
      hi.push(p);
    }

    const hull = [...lo.slice(0, -1), ...hi.slice(0, -1)];

    const hv0 = Math.min(...hull.map((p) => p.v)),
      hv1 = Math.max(...hull.map((p) => p.v));

    const urange = (v: number): [number, number] => {
      // where a line at v crosses the outline
      const w = Math.max(hv0, Math.min(hv1, v));

      let a = Infinity,
        b = -Infinity;

      for (let i = 0; i < hull.length; i++) {
        const p = hull[i],
          q = hull[(i + 1) % hull.length];

        if ((w - p.v) * (w - q.v) > 0 || (p.v === q.v && w !== p.v)) continue;

        const u = p.v === q.v ? Math.min(p.u, q.u) : p.u + ((q.u - p.u) * (w - p.v)) / (q.v - p.v),
          u2 = p.v === q.v ? Math.max(p.u, q.u) : u;

        a = Math.min(a, u);
        b = Math.max(b, u2);
      }

      return [a, b];
    };

    // spaced for the shallowest water in the block (the narrowest swath), so no strip is missed between the lines
    let minSwath = Infinity;

    const umin = Math.min(...P.map((p) => p.u)) - r,
      umax = Math.max(...P.map((p) => p.u)) + r,
      vmin = hv0 - r,
      vmax = hv1 + r;

    for (let v = vmin; v <= vmax; v += 120) {
      const [a, b] = urange(v);

      for (let u = a - r; u <= b + r; u += 120) {
        const p = at(u, v);
        minSwath = Math.min(minSwath, this.swathAt(p.x, p.z));
      }
    }

    const step = Math.max(6, minSwath * OVERLAP),
      lines: { v: number; a: P2; b: P2 }[] = [];

    for (let v = vmin + step / 2; v < vmax; v += step) {
      const [a, b] = urange(v);
      lines.push({ v, a: at(a - r - 60, v), b: at(b + r + 60, v) });
    }

    const tie: Line[] = [];

    for (let k = 1; k <= ties; k++) {
      const u = umin + ((umax - umin) * k) / (ties + 1);
      tie.push([at(u, vmin - 60), at(u, vmax + 60)]);
    }

    return { lines, ties: tie, step };
  }

  /** How much of a line (a to b) is already mapped (sampled every 25 m). */
  lineCoverage(a: P2, b: P2): number {
    const L = Math.hypot(b.x - a.x, b.z - a.z),
      n = Math.max(2, Math.ceil(L / 25));

    let s = 0;

    for (let i = 0; i <= n; i++) s += this.at(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n);

    return s / (n + 1);
  }

  /** Survey lines for an axis-aligned rectangle: along its longer side, spaced by the narrowest swath in it. */
  planLines(rect: Rect, runIn = 60): Line[] {
    const along = rect.x1 - rect.x0 >= rect.z1 - rect.z0 ? 'x' : 'z';
    let minSwath = Infinity;

    for (let z = rect.z0; z <= rect.z1; z += 100)
      for (let x = rect.x0; x <= rect.x1; x += 100) minSwath = Math.min(minSwath, this.swathAt(x, z));
    const step = Math.max(6, minSwath * OVERLAP);
    const lines: Line[] = [];
    const [c0, c1] = along === 'x' ? [rect.z0, rect.z1] : [rect.x0, rect.x1];
    let flip = false;

    for (let c = c0 + step / 2; c < c1; c += step) {
      const [a, b]: Line =
        along === 'x'
          ? [
              { x: rect.x0 - runIn, z: c },
              { x: rect.x1 + runIn, z: c },
            ]
          : [
              { x: c, z: rect.z0 - runIn },
              { x: c, z: rect.z1 + runIn },
            ];

      lines.push(flip ? [b, a] : [a, b]);
      flip = !flip;
    }

    return lines;
  }
}
