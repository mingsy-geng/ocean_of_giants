// The zone and what is hidden in it: the depth, the ground under every cell, the sand waves, the magnetic
// contacts (a few of them munitions), the kittiwakes' true hotspots, the fishing grounds, the reef, the lane and the
// radar's view. All of it is drawn from the seed, so it is never saved: the same seed gives the same sea. What the
// player knows of it (the fog) lives in the game's state (state.ts); the chart and the ledger read the truth only
// through what has been surveyed.
import { Rng, distToSegment, gaussian } from '../../../kernel';
import { GROUND_KINDS, type Blob, type ChartPoint, type DevelopDef, type GroundKind, type ZoneDef } from '../content';

/** A cluster of magnetic contacts the geophysics finds; some are munitions (UXO). */
export interface ContactCluster {
  i: number;
  x: number;
  z: number;
  /** The contacts' places, and which of them are munitions. */
  pts: ChartPoint[];
  uxo: number[];
}

export interface Zone {
  readonly def: ZoneDef;
  readonly cols: number;
  readonly rows: number;
  /** Per cell, row by row from the north-west. */
  readonly ground: GroundKind[];
  readonly sandwave: boolean[];
  readonly depth: number[];
  readonly contacts: ContactCluster[];
  /** The true strength of each bird hotspot over the desk's guess. */
  readonly birdTruth: number[];
  /** The wind's true mean over the desk's (a share: 0.03 = 3% windier). */
  readonly windErr: number;
  /** The fee the zone can truly bear (EUR a MW a year). */
  readonly leaseValue: number;
}

const blob = (b: Blob, x: number, z: number) => b.w * Math.exp(-((x - b.x) ** 2 + (z - b.z) ** 2) / (2 * b.sd * b.sd));

/** Smooth value noise in [-1, 1] from a seed (a lattice of random values, bilinear with a smoothstep). */
function noise(seed: number, scale: number) {
  const r = new Rng(seed),
    N = 64,
    lat = Array.from({ length: N * N }, () => r.next() * 2 - 1);

  const at = (i: number, j: number) => lat[(((j % N) + N) % N) * N + (((i % N) + N) % N)];

  return (x: number, z: number) => {
    const u = x / scale + 1000,
      v = z / scale + 1000,
      i = Math.floor(u),
      j = Math.floor(v),
      fx = u - i,
      fz = v - j,
      sx = fx * fx * (3 - 2 * fx),
      sz = fz * fz * (3 - 2 * fz);

    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * sx,
      b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;

    return a + (b - a) * sz;
  };
}

export function makeZone(D: DevelopDef, seed: number): Zone {
  const Z = D.zone,
    r = new Rng((seed * 7919 + 17) >>> 0),
    cols = Math.round((2 * Z.half_w) / Z.cell),
    rows = Math.round((2 * Z.half_h) / Z.cell);

  const n1 = noise(r.next() * 1e9, 1800);

  // the ground: blobs of each harder kind, sized so each covers about its prior share; sand where none wins
  const fields: { kind: GroundKind; b: Blob }[] = [];

  for (const kind of GROUND_KINDS) {
    if (kind === 'sand') continue;
    const share = Z.ground[kind].prior;

    for (let k = 0; k < Z.ground.fields; k++)
      fields.push({
        kind,
        b: {
          x: r.range(-Z.half_w, Z.half_w),
          z: r.range(-Z.half_h, Z.half_h),
          sd: Math.sqrt((share * 4 * Z.half_w * Z.half_h) / (Z.ground.fields * Math.PI)) * r.range(0.45, 0.75),
          w: 1,
        },
      });
  }

  const waves: Blob[] = Array.from({ length: Z.sandwaves.fields }, () => ({
    x: r.range(-Z.half_w, Z.half_w),
    z: r.range(-Z.half_h, Z.half_h),
    sd: Z.sandwaves.sd * r.range(0.7, 1.3),
    w: 1,
  }));

  const ground: GroundKind[] = [],
    sandwave: boolean[] = [],
    depth: number[] = [];

  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x = -Z.half_w + (i + 0.5) * Z.cell,
        z = -Z.half_h + (j + 0.5) * Z.cell;

      let best: GroundKind = 'sand',
        bv = 0.55;

      for (const f of fields) {
        const v = blob(f.b, x, z) + 0.12 * n1(x + f.b.x, z);

        if (v > bv) {
          bv = v;
          best = f.kind;
        }
      }

      ground.push(best);
      sandwave.push(waves.some((w) => blob(w, x, z) > 0.5));
      depth.push(depthOf(Z, x, z, n1));
    }

  const contacts: ContactCluster[] = [];

  for (let c = 0; c < Z.contacts.clusters; c++) {
    const cx = r.range(-Z.half_w * 0.9, Z.half_w * 0.9),
      cz = r.range(-Z.half_h * 0.9, Z.half_h * 0.9),
      n = Math.round(r.range(Z.contacts.per_cluster[0], Z.contacts.per_cluster[1]));

    const pts: ChartPoint[] = [],
      uxo: number[] = [];

    for (let k = 0; k < n; k++) {
      pts.push({ x: cx + gaussian(r.next) * Z.contacts.spread, z: cz + gaussian(r.next) * Z.contacts.spread });

      if (r.next() < Z.contacts.uxo_share) uxo.push(k);
    }

    contacts.push({ i: c, x: cx, z: cz, pts, uxo });
  }

  const birdTruth = Z.birds.hot.map(() => Math.max(0.3, 1 + gaussian(r.next) * Z.birds.truth_sd));
  const windErr = gaussian(r.next) * D.wind.desk_err;
  const leaseValue = D.lease.value_eur_mw * (1 + windErr * 2.5) * (1 + gaussian(r.next) * D.lease.value_sd * 0.5);

  return { def: Z, cols, rows, ground, sandwave, depth, contacts, birdTruth, windErr, leaseValue };
}

function depthOf(Z: ZoneDef, x: number, z: number, n: (x: number, z: number) => number): number {
  const d = Z.depth;

  return (
    d.base + (-z / 1000) * d.north_slope + d.banks.reduce((a, b) => a + blob(b, x, z), 0) + d.noise * n(x * 1.7, z)
  );
}

/** The cell a point is in, or -1 outside the zone. */
export function cellOf(zone: Zone, p: ChartPoint): number {
  const Z = zone.def,
    i = Math.floor((p.x + Z.half_w) / Z.cell),
    j = Math.floor((p.z + Z.half_h) / Z.cell);

  return i < 0 || j < 0 || i >= zone.cols || j >= zone.rows ? -1 : j * zone.cols + i;
}

/** A cell's centre. */
export function cellCentre(zone: Zone, c: number): ChartPoint {
  const Z = zone.def;

  return { x: -Z.half_w + ((c % zone.cols) + 0.5) * Z.cell, z: -Z.half_h + (Math.floor(c / zone.cols) + 0.5) * Z.cell };
}

export const inZone = (zone: Zone, p: ChartPoint): boolean =>
  Math.abs(p.x) <= zone.def.half_w && Math.abs(p.z) <= zone.def.half_h;

/** A segment cut to the lease, `inset` metres inside its edges (Liang-Barsky); null when
 *  none of it is in. */
export function clipToZone(zone: Zone, a: ChartPoint, b: ChartPoint, inset = 0): [ChartPoint, ChartPoint] | null {
  const w = zone.def.half_w - inset,
    h = zone.def.half_h - inset,
    dx = b.x - a.x,
    dz = b.z - a.z;

  let t0 = 0,
    t1 = 1;

  for (const [p, q] of [
    [-dx, a.x + w],
    [dx, w - a.x],
    [-dz, a.z + h],
    [dz, h - a.z],
  ] as const) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }

    const r = q / p;

    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);

    if (t0 > t1) return null;
  }

  const at = (t: number): ChartPoint => ({ x: a.x + dx * t, z: a.z + dz * t });

  return [at(t0), at(t1)];
}

/** The depth (m) at a point: smooth, from the cells' centres (outside the zone, the nearest edge's). */
export function depthAt(zone: Zone, p: ChartPoint): number {
  const Z = zone.def,
    fx = Math.min(zone.cols - 1, Math.max(0, (p.x + Z.half_w) / Z.cell - 0.5)),
    fz = Math.min(zone.rows - 1, Math.max(0, (p.z + Z.half_h) / Z.cell - 0.5)),
    i = Math.min(zone.cols - 2, Math.floor(fx)),
    j = Math.min(zone.rows - 2, Math.floor(fz)),
    u = fx - i,
    v = fz - j,
    d = (a: number, b: number) => zone.depth[b * zone.cols + a];

  return d(i, j) * (1 - u) * (1 - v) + d(i + 1, j) * u * (1 - v) + d(i, j + 1) * (1 - u) * v + d(i + 1, j + 1) * u * v;
}

/** The true ground at a point (sand outside the zone). */
export function groundAt(zone: Zone, p: ChartPoint): GroundKind {
  const c = cellOf(zone, p);

  return c < 0 ? 'sand' : zone.ground[c];
}

export function sandwaveAt(zone: Zone, p: ChartPoint): boolean {
  const c = cellOf(zone, p);

  return c >= 0 && zone.sandwave[c];
}

/** Kittiwakes (birds a km2): the desk's even guess plus its hotspots, each at `strength` (1 the desk's, else the truth). */
export function birdsAt(zone: Zone, p: ChartPoint, truth: number): number {
  const B = zone.def.birds;

  return (
    B.desk * 0.5 +
    B.hot.reduce((a, h, k) => a + blob(h, p.x, p.z) * (1 + (zone.birdTruth[k] - 1) * truth), 0) +
    B.gannet * 0.2
  );
}

export const trawlAt = (zone: Zone, p: ChartPoint): number =>
  zone.def.fishing.trawl.reduce((a, b) => a + blob(b, p.x, p.z), 0);

export const potsAt = (zone: Zone, p: ChartPoint): number =>
  zone.def.fishing.pots.reduce((a, b) => a + blob(b, p.x, p.z), 0);

export const reefAt = (zone: Zone, p: ChartPoint): number => blob(zone.def.reef, p.x, p.z);

/** Distance (m) from a point to a segment (the engine's). */
export const segDistance = distToSegment;

export const inLane = (zone: Zone, p: ChartPoint): boolean =>
  segDistance(p, zone.def.lane.a, zone.def.lane.b) < zone.def.lane.half_w;

export const inRadar = (zone: Zone, p: ChartPoint): boolean =>
  segDistance(p, zone.def.radar.a, zone.def.radar.b) < zone.def.radar.half_w;

/** Do two segments cross (not just touch at an end)? */
export function segmentsCross(a: ChartPoint, b: ChartPoint, c: ChartPoint, d: ChartPoint): boolean {
  const o = (p: ChartPoint, q: ChartPoint, r: ChartPoint) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);

  const d1 = o(c, d, a),
    d2 = o(c, d, b),
    d3 = o(a, b, c),
    d4 = o(a, b, d);

  return d1 * d2 < -1e-6 && d3 * d4 < -1e-6;
}
