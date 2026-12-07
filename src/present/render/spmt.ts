// The quay's transporters (SPMTs: self-propelled modular transporters) and where they drive. An SPMT steers every
// wheel, so it moves its load in any direction without turning it: straight along an aisle, or crabbing sideways.
// It stops to swing its wheels round at each change of direction. So a route here is a run of straight legs, each
// along the quay or across it, with as few turns as it can make, keeping the load's whole footprint clear of
// everything on the quay by a margin.
//
// The planner works in the port's own frame (lx along the quay, lz seaward; the apron is lz < 0): obstacles and the
// load are rectangles square to the quay, as the yard lays them out. The load keeps its heading, so the obstacles
// grown by its half-size are exactly where its centre may not go (its configuration space). A grid over that, and
// a shortest-path search whose states carry the heading they arrived on, so that a turn costs what a stop costs.

/** A point in the port's frame. */
export interface P2 {
  x: number;
  z: number;
}

/** A rectangle square to the quay, in the port's frame: lx from x0 to x1, lz from z0 to z1. */
export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** What a route is asked for. */
export interface RouteAsk {
  /** The load's centre where it stands now and where it must go. */
  from: P2;
  to: P2;
  /** The load's half-size on its transporters, along the quay (x) and across it (z). */
  half: P2;
  /** What is on the quay (each a footprint), the load's own place excepted. */
  obstacles: readonly Rect[];
  /** Where the transporters may drive (the apron, short of the quay's edge). */
  area: Rect;
  /** The roadway they keep to where they can (the load-out lane): driving elsewhere costs a quarter more, so a load
   *  leaves the stock by the shortest way and travels along the lane. */
  lane?: Rect;
  /** The grid's cell (m), the clearance kept (m), and what a turn costs (m of driving). */
  cell?: number;
  margin?: number;
  turn?: number;
}

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** A rectangle grown by (hx, hz) on each side. */
export const grow = (r: Rect, hx: number, hz = hx): Rect => ({
  x0: r.x0 - hx,
  x1: r.x1 + hx,
  z0: r.z0 - hz,
  z1: r.z1 + hz,
});

/** The footprint of a load of half-size `half` centred at p. */
export const footprint = (p: P2, half: P2): Rect => ({
  x0: p.x - half.x,
  x1: p.x + half.x,
  z0: p.z - half.z,
  z1: p.z + half.z,
});

/** Whether two rectangles overlap (touching edges do not). */
export const overlaps = (a: Rect, b: Rect): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;

/** The area a load sweeps driving straight from a to b (its footprint at both ends and between). */
export function swept(a: P2, b: P2, half: P2): Rect {
  return {
    x0: Math.min(a.x, b.x) - half.x,
    x1: Math.max(a.x, b.x) + half.x,
    z0: Math.min(a.z, b.z) - half.z,
    z1: Math.max(a.z, b.z) + half.z,
  };
}

/** Whether a route's legs keep the load clear of every obstacle (each leg straight: along x, along z, or a nudge). */
export function routeClear(pts: readonly P2[], half: P2, obstacles: readonly Rect[]): boolean {
  for (let i = 1; i < pts.length; i++) {
    const s = swept(pts[i - 1], pts[i], half);

    if (obstacles.some((o) => overlaps(s, o))) return false;
  }

  return true;
}

/** A binary heap of state indices keyed by a cost. */
class Heap {
  private ids: number[] = [];
  private keys: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  push(id: number, key: number): void {
    const { ids, keys } = this;
    let i = ids.length;
    ids.push(id);
    keys.push(key);

    while (i > 0) {
      const p = (i - 1) >> 1;

      if (keys[p] <= key) break;
      ids[i] = ids[p];
      keys[i] = keys[p];
      i = p;
    }

    ids[i] = id;
    keys[i] = key;
  }

  pop(): number {
    const { ids, keys } = this,
      top = ids[0],
      lastId = ids.pop() ?? 0,
      lastKey = keys.pop() ?? 0,
      n = ids.length;

    if (n === 0) return top;
    let i = 0;

    for (;;) {
      const l = 2 * i + 1,
        r = l + 1;

      let m = i,
        mk = lastKey;

      if (l < n && keys[l] < mk) {
        m = l;
        mk = keys[l];
      }

      if (r < n && keys[r] < mk) m = r;

      if (m === i) break;
      ids[i] = ids[m];
      keys[i] = keys[m];
      i = m;
    }

    ids[i] = lastId;
    keys[i] = lastKey;

    return top;
  }
}

/**
 * A route for a load from `from` to `to`: its corners, both ends included, each leg along the quay or across it;
 * or null when there is none. The search is confined to the area round the two ends (the whole apron when it must
 * be), so a route across the yard costs a few milliseconds.
 */
export function planRoute(a: RouteAsk): P2[] | null {
  const cell = a.cell ?? 2,
    margin = a.margin ?? 2,
    turn = a.turn ?? 40;

  // a local search first; the whole area if the way round lies further out
  for (const pad of [120, Infinity]) {
    const r = search(a, cell, margin, turn, pad);

    if (r) return r;
  }

  return null;
}

function search(a: RouteAsk, cell: number, margin: number, turn: number, pad: number): P2[] | null {
  const { from, to, half } = a;

  // where the load's centre may be: the area less its half-size, round the two ends
  const free: Rect = {
    x0: Math.max(a.area.x0 + half.x, Math.min(from.x, to.x) - pad),
    x1: Math.min(a.area.x1 - half.x, Math.max(from.x, to.x) + pad),
    z0: Math.max(a.area.z0 + half.z, Math.min(from.z, to.z) - pad),
    z1: Math.min(a.area.z1 - half.z, Math.max(from.z, to.z) + pad),
  };

  if (free.x1 < free.x0 || free.z1 < free.z0) return null;

  const nx = Math.max(1, Math.floor((free.x1 - free.x0) / cell) + 1),
    nz = Math.max(1, Math.floor((free.z1 - free.z0) / cell) + 1);

  const cx = (i: number) => free.x0 + i * cell,
    cz = (k: number) => free.z0 + k * cell;

  // the obstacles grown by the load's half-size and the clearance: where its centre may not go
  const blocked = new Uint8Array(nx * nz);

  for (const o of a.obstacles) {
    const g = grow(o, half.x + margin, half.z + margin);

    const i0 = Math.max(0, Math.ceil((g.x0 - free.x0) / cell)),
      i1 = Math.min(nx - 1, Math.floor((g.x1 - free.x0) / cell));

    const k0 = Math.max(0, Math.ceil((g.z0 - free.z0) / cell)),
      k1 = Math.min(nz - 1, Math.floor((g.z1 - free.z0) / cell));

    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) blocked[k * nx + i] = 1;
  }

  const at = (p: P2) => {
    const i = Math.max(0, Math.min(nx - 1, Math.round((p.x - free.x0) / cell))),
      k = Math.max(0, Math.min(nz - 1, Math.round((p.z - free.z0) / cell)));

    return k * nx + i;
  };

  const s = at(from),
    g = at(to);

  // a step's cost into each cell: a cell's length on the roadway, a quarter more off it
  const step = new Float64Array(nx * nz).fill(cell);

  if (a.lane) {
    const L = a.lane;

    for (let k = 0; k < nz; k++)
      for (let i = 0; i < nx; i++) {
        const x = cx(i),
          z = cz(k);

        if (x < L.x0 || x > L.x1 || z < L.z0 || z > L.z1) step[k * nx + i] = cell * 1.25;
      }
  }

  // the load stands where it stands, and is wanted where it is wanted: its own cells are never refused
  blocked[s] = 0;
  blocked[g] = 0;

  const gi = g % nx,
    gk = Math.floor(g / nx);

  // a state is a cell and the heading it was reached on (0 +x, 1 -x, 2 +z, 3 -z; 4 at the start)
  const N = nx * nz * 5,
    cost = new Float64Array(N).fill(Infinity),
    prev = new Int32Array(N).fill(-1),
    done = new Uint8Array(N);

  const h = (c: number, d: number) => {
    const di = Math.abs((c % nx) - gi),
      dk = Math.abs(Math.floor(c / nx) - gk);

    // the distance left, and a turn still to make when both are left (or the heading is across the way)
    const turns = di && dk ? 1 : (di && d >= 2 && d < 4) || (dk && d < 2) ? 1 : 0;

    return (di + dk) * cell + turns * turn;
  };

  const open = new Heap();
  const s0 = s * 5 + 4;
  cost[s0] = 0;
  open.push(s0, h(s, 4));

  let end = -1;

  while (open.size) {
    const st = open.pop();

    if (done[st]) continue;
    done[st] = 1;

    const c = Math.floor(st / 5),
      d = st % 5;

    if (c === g) {
      end = st;
      break;
    }

    const i = c % nx,
      k = Math.floor(c / nx);

    for (let nd = 0; nd < 4; nd++) {
      const [di, dk] = DIRS[nd],
        ni = i + di,
        nk = k + dk;

      if (ni < 0 || nk < 0 || ni >= nx || nk >= nz) continue;
      const nc = nk * nx + ni;

      if (blocked[nc]) continue;

      const ns = nc * 5 + nd,
        w = cost[st] + step[nc] + (d !== 4 && d !== nd ? turn : 0);

      if (w >= cost[ns]) continue;
      cost[ns] = w;
      prev[ns] = st;
      open.push(ns, w + h(nc, nd));
    }
  }

  if (end < 0) return null;

  // the cells back to the start, then their corners (where the heading changes)
  const cells: number[] = [];
  const heads: number[] = [];

  for (let st = end; st >= 0; st = prev[st]) {
    cells.push(Math.floor(st / 5));
    heads.push(st % 5);
  }

  cells.reverse();
  heads.reverse();
  const corners: P2[] = [];

  for (let n = 1; n < cells.length - 1; n++)
    if (heads[n + 1] !== heads[n]) corners.push({ x: cx(cells[n] % nx), z: cz(Math.floor(cells[n] / nx)) });

  return square(from, corners, to, cells.length > 1 ? heads[1] : 4, heads[heads.length - 1]);
}

/** The route's corners squared to its two ends: the first leg runs straight out from where the load stands, the
 *  last straight into where it goes (the grid's corners are moved by under half a cell, inside the margin). */
function square(from: P2, corners: P2[], to: P2, first: number, last: number): P2[] {
  const pts = [{ ...from }, ...corners.map((c) => ({ ...c })), { ...to }];

  if (corners.length) {
    const c1 = pts[1],
      cn = pts[pts.length - 2];

    if (first < 2) c1.z = from.z;
    else if (first < 4) c1.x = from.x;

    if (last < 2) cn.z = to.z;
    else if (last < 4) cn.x = to.x;
  }

  // drop legs of no length (a corner squared onto an end)
  return pts.filter((p, n) => n === 0 || Math.hypot(p.x - pts[n - 1].x, p.z - pts[n - 1].z) > 1e-6);
}

/** The length of each leg of a route. */
const legs = (pts: readonly P2[]): number[] => pts.slice(1).map((p, n) => Math.hypot(p.x - pts[n].x, p.z - pts[n].z));

const smooth = (e: number) => e * e * (3 - 2 * e);

/**
 * Where a load is at e (0..1) of the time it takes to drive a route: each leg eased from a stop to a stop, and a
 * pause at each corner while the wheels swing round (worth `stop` metres of driving).
 */
export function routeAt(pts: readonly P2[], e: number, stop = 14): P2 {
  if (pts.length < 2) return { ...pts[0] };

  const L = legs(pts),
    T = L.reduce((a, b) => a + b, 0) + stop * (L.length - 1);

  let t = Math.max(0, Math.min(1, e)) * T;

  for (let n = 0; n < L.length; n++) {
    if (t <= L[n] || n === L.length - 1) {
      const u = L[n] > 0 ? smooth(Math.max(0, Math.min(1, t / L[n]))) : 1,
        p = pts[n],
        q = pts[n + 1];

      return { x: p.x + (q.x - p.x) * u, z: p.z + (q.z - p.z) * u };
    }

    t -= L[n];

    if (t <= stop) return { ...pts[n + 1] };
    t -= stop;
  }

  return { ...pts[pts.length - 1] };
}
