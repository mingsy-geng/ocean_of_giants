// What makes sense on a map (docs/architecture.md section 9): the checks past its schema, by its geometry.
// An error is what the sim cannot sail or build (the coast running back on itself, the bounds inside out, a seabed
// grid too fine to hold): an edit that makes a new one is refused (the game's content check). A warning is what the
// designer should see (a berth on land, the island over the substation), and the edit stands.
import type { MapDef } from './schemas';
import { MapGeometry } from './map';
import { NCELL } from './fleet/nav';

export interface MapIssue {
  /** The JSON pointer of what is wrong, within the map. */
  path: string;
  level: 'error' | 'warn';
  message: string;
}

/** A check: the issues it sees in a map (by its geometry). */
export type MapCheck = (map: MapGeometry) => MapIssue[];

/** The most cells a grid over the map may have (the seabed's, the navigation's): 16 times the North Sea map's. */
export const MAX_CELLS = 4_000_000;

/** The fewest points the coast keeps along the shore (the chart editor's handles keep as many). */
export const MIN_SHORE_POINTS = 4;

const inWater =
  (what: string, path: string, at: (m: MapGeometry) => { x: number; z: number }): MapCheck =>
  (m) =>
    m.onLand(at(m).x, at(m).z) ? [{ path, level: 'warn', message: `${what} is on land` }] : [];

/** Whether segments ab and cd cross (touching ends do not). */
function crosses(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): boolean {
  const side = (p: [number, number], q: [number, number], r: [number, number]): number =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));

  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/** The checks that must pass before the map's geometry is built (it would not build, or wrongly). */
export function buildIssues(def: MapDef): MapIssue[] {
  const out: MapIssue[] = [],
    B = def.bounds;

  for (const [name, R] of [
    ['bounds', B],
    ['farmFrame', def.farmFrame],
  ] as const)
    if (!(R.x1 > R.x0 && R.z1 > R.z0))
      out.push({
        path: `/${name}`,
        level: 'error',
        message: `the ${name === 'bounds' ? "map's bounds" : "farm's frame"} are inside out (x1 and z1 past x0 and z0)`,
      });

  const area = Math.max(0, B.x1 - B.x0) * Math.max(0, B.z1 - B.z0),
    cells = Math.max(area / def.bathymetry.cell ** 2, area / NCELL ** 2);

  if (cells > MAX_CELLS)
    out.push({
      path: '/bathymetry/cell',
      level: 'error',
      message: `the map is too big for its grids: ${Math.round(cells).toLocaleString('en')} cells (at most ${MAX_CELLS.toLocaleString('en')})`,
    });

  const n = def.coastLocal.length,
    closure = def.coastClosure,
    shore = n - closure;

  if (!Number.isInteger(closure) || closure < 0 || shore < MIN_SHORE_POINTS)
    out.push({
      path: '/coastClosure',
      level: 'error',
      message: `the coast keeps ${MIN_SHORE_POINTS} points along the shore at least, past the ${closure} that close the land (it has ${n})`,
    });

  const seen = new Map<string, number>();

  def.berths.forEach((b, i) => {
    if (seen.has(b.id)) out.push({ path: `/berths/${i}/id`, level: 'error', message: `two berths are called ${b.id}` });
    seen.set(b.id, i);
  });

  return out;
}

/** The map's checks: what the sim needs of a map to sail it, and what a designer should see. */
export const MAP_CHECKS: readonly MapCheck[] = [
  // the berths, the moorings and the anchorages are in the water
  (m) =>
    m.def.berths.flatMap((b, i) => {
      const p = m.portToWorld(b.lx, b.lz);

      return m.onLand(p.x, p.z) && !m.inHarbour(p)
        ? [{ path: `/berths/${i}`, level: 'warn', message: `berth ${b.id} is on land` }]
        : [];
    }),
  (m) =>
    m.moorings.flatMap((p, i) =>
      m.onLand(p.x, p.z)
        ? [{ path: `/moorings/${i}`, level: 'warn', message: `storm mooring ${i + 1} is on land` }]
        : [],
    ),
  (m) =>
    Object.entries(m.anchorages).flatMap(([k, p]) =>
      m.onLand(p.x, p.z)
        ? [{ path: `/anchorages/${k}`, level: 'warn', message: `the anchorage (${k}) is on land` }]
        : [],
    ),
  inWater('the offshore substation', '/oss', (m) => m.oss),
  // the coast runs west to east, so the shore has one place at each x (the landfall and the harbour find it so)
  (m) => {
    const out: MapIssue[] = [];

    for (let i = 1; i <= m.seawardEdges; i++)
      if (m.coastLocal[i][0] <= m.coastLocal[i - 1][0])
        out.push({
          path: `/coastLocal/${i}`,
          level: 'error',
          message: `coast point ${i + 1} is not east of point ${i} along the shore`,
        });

    return out;
  },
  // the harbour sits on the shore
  (m) => {
    const off = Math.abs(m.coastAt(0).lz);

    return off > 400
      ? [{ path: '/quay', level: 'warn', message: `the harbour is ${Math.round(off)} m off the shore` }]
      : [];
  },
  // the landfall is on the coast's run
  (m) => {
    const xs = m.coastLocal.slice(0, m.seawardEdges + 1).map(([x]) => x),
      lx = m.def.landfall.lx;

    return lx < Math.min(...xs) || lx > Math.max(...xs)
      ? [{ path: '/landfall/lx', level: 'error', message: 'the landfall is past the end of the coast' }]
      : [];
  },
  // the island keeps clear of the offshore substation
  (m) =>
    Math.hypot(m.oss.x - m.island.x, m.oss.z - m.island.z) < m.island.r + 200
      ? [{ path: '/island', level: 'warn', message: 'the island covers the offshore substation' }]
      : [],
  // the harbour's basin is one outline (its sides do not cross: inside it would not be one place)
  (m) => {
    const P = m.def.harbour.basin;

    for (let i = 0; i < P.length; i++)
      for (let j = i + 2; j < P.length; j++) {
        if (i === 0 && j === P.length - 1) continue; // (the closing side meets the first)

        if (crosses(P[i], P[(i + 1) % P.length], P[j], P[(j + 1) % P.length]))
          return [{ path: '/harbour/basin', level: 'warn', message: "the harbour's basin crosses itself" }];
      }

    return [];
  },
];

/** Every issue of a map: those that stop it being built, then (if it builds) its geometry's. */
export function mapIssues(def: MapDef): MapIssue[] {
  const before = buildIssues(def);

  if (before.some((i) => i.level === 'error')) return before;

  return [...before, ...MAP_CHECKS.flatMap((c) => c(new MapGeometry(def)))];
}
