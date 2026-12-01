// Validation (docs/architecture.md section 9): the schema's errors and the validators' warnings, live,
// each linked to its item (a target and a path within it). The schema says what a value may be; a validator says
// what makes sense on the map (a berth in the water, the coast running one way, the harbour on the shore).
import { issues, uncommented, type Json } from '../kernel';
import type { TSchema } from '@sinclair/typebox';
import type { MapGeometry } from '../libs/maritime/map';

export interface Problem {
  target: string;
  path: string;
  level: 'error' | 'warn';
  message: string;
}

/** A validator: the problems it sees in a map (by its geometry). */
export type MapValidator = (map: MapGeometry, target: string) => Problem[];

/** The schema's errors in a target's value. */
export function schemaProblems(target: string, schema: TSchema | undefined, value: Json | undefined): Problem[] {
  if (!schema || value === undefined) return [];

  // (the notes, `_note` and the like, are no schema's)
  return issues(schema, uncommented(value), 12).map((i) => ({
    target,
    path: i.path,
    level: 'error',
    message: i.message,
  }));
}

const inWater =
  (what: string, path: string, at: (m: MapGeometry) => { x: number; z: number }): MapValidator =>
  (m, target) =>
    m.onLand(at(m).x, at(m).z) ? [{ target, path, level: 'warn', message: `${what} is on land` }] : [];

/** The map's validators: what the sim needs of a map to sail it. */
export const MAP_VALIDATORS: readonly MapValidator[] = [
  // the berths, the moorings and the anchorages are in the water
  (m, target) =>
    m.def.berths.flatMap((b, i) => {
      const p = m.portToWorld(b.lx, b.lz);

      return m.onLand(p.x, p.z) && !m.inHarbour(p)
        ? [{ target, path: `/berths/${i}`, level: 'warn', message: `berth ${b.id} is on land` }]
        : [];
    }),
  (m, target) =>
    m.moorings.flatMap((p, i) =>
      m.onLand(p.x, p.z)
        ? [{ target, path: `/moorings/${i}`, level: 'warn', message: `storm mooring ${i + 1} is on land` }]
        : [],
    ),
  (m, target) =>
    Object.entries(m.anchorages).flatMap(([k, p]) =>
      m.onLand(p.x, p.z)
        ? [{ target, path: `/anchorages/${k}`, level: 'warn', message: `the anchorage (${k}) is on land` }]
        : [],
    ),
  inWater('the offshore substation', '/oss', (m) => m.oss),
  // the coast runs west to east, so the shore has one place at each x (the landfall and the harbour find it so)
  (m, target) => {
    const out: Problem[] = [];

    for (let i = 1; i <= m.seawardEdges; i++)
      if (m.coastLocal[i][0] <= m.coastLocal[i - 1][0])
        out.push({
          target,
          path: `/coastLocal/${i}`,
          level: 'error',
          message: `coast point ${i + 1} is not east of point ${i} along the shore`,
        });

    return out;
  },
  // the harbour sits on the shore
  (m, target) => {
    const off = Math.abs(m.coastAt(0).lz);

    return off > 400
      ? [{ target, path: '/quay', level: 'warn', message: `the harbour is ${Math.round(off)} m off the shore` }]
      : [];
  },
  // the landfall is on the coast's run
  (m, target) => {
    const xs = m.coastLocal.slice(0, m.seawardEdges + 1).map(([x]) => x),
      lx = m.def.landfall.lx;

    return lx < Math.min(...xs) || lx > Math.max(...xs)
      ? [{ target, path: '/landfall/lx', level: 'error', message: 'the landfall is past the end of the coast' }]
      : [];
  },
  // the island keeps clear of the offshore substation
  (m, target) =>
    Math.hypot(m.oss.x - m.island.x, m.oss.z - m.island.z) < m.island.r + 200
      ? [{ target, path: '/island', level: 'warn', message: 'the island covers the offshore substation' }]
      : [],
];

/** Every problem of a map: its validators' (the schema's are checked as an edit applies). */
export const mapProblems = (map: MapGeometry, target: string): Problem[] =>
  MAP_VALIDATORS.flatMap((v) => v(map, target));
