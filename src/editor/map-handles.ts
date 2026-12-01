// The map's handles: every point an editor can move (docs/architecture.md section 9, the map editor), as
// data the 2D chart editor and the 3D gizmos share. A handle knows where it is (world metres) and the JSON Patch
// that moves it, within the map ('maps/<id>'). Most points are the port's (berths, moorings, anchorages: in the port's
// frame) or the world's (the island, the substation, the banks). Two move along the coast: the landfall, and the
// harbour itself, which slides along the shore while the coast stays where it is (the coast is drawn in the port's
// frame, so moving the port alone would carry the coast with it).
import type { MapGeometry } from '../libs/maritime/map';
import type { PatchOp } from '../platform/content';
import type { P2 } from '../kernel';
import { axialToWorld, worldToAxial } from '../libs/maritime/env/hex';

export type HandleKind =
  'harbour' | 'berth' | 'mooring' | 'anchorage' | 'island' | 'oss' | 'landfall' | 'coast' | 'bank' | 'site';

export interface MapHandle {
  /** Unique within the map ('berth:C', 'coast:4'). */
  id: string;
  kind: HandleKind;
  label: string;
  at: P2;
  /** The JSON pointer of what it edits, within the map (for the inspector). */
  path: string;
  /** The ops that put it at `to` (world metres), within the map. */
  move: (to: P2) => PatchOp[];
  /** The ops that take it away, if it can go (a coast point, while the coast keeps four). */
  remove?: () => PatchOp[];
  /** What it edits, when not the map (an editor's own handles: the layout's sites, in the scenario). */
  target?: string;
}

const r1 = (v: number): number => Math.round(v);

/** A point on the coast: where, and the seaward edge it lies on (after point `edge`). */
export interface CoastHit {
  at: P2;
  edge: number;
}

/** The nearest point on the coast's seaward edges to `p` (world), and the edge it lies on. */
export function nearestOnCoast(map: MapGeometry, p: P2): CoastHit {
  const C = map.coast;
  let best = { at: C[0], edge: 0, d: Infinity };

  for (let i = 0; i < map.seawardEdges; i++) {
    const a = C[i],
      b = C[i + 1],
      dx = b.x - a.x,
      dz = b.z - a.z,
      t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1))),
      at = { x: a.x + t * dx, z: a.z + t * dz },
      d = Math.hypot(p.x - at.x, p.z - at.z);

    if (d < best.d) best = { at, edge: i, d };
  }

  return { at: best.at, edge: best.edge };
}

/** Slide the harbour to the coast's point nearest `to`: the port moves, the coast (and the landfall on it) stay. */
export function moveHarbour(map: MapGeometry, to: P2): PatchOp[] {
  const on = nearestOnCoast(map, to).at,
    d = map.worldToPort(on.x, on.z),
    q = map.def.quay,
    dx = on.x - q.x,
    dz = on.z - q.z;

  const ops: PatchOp[] = [
    { op: 'replace', path: '/quay/x', value: r1(on.x) },
    { op: 'replace', path: '/quay/z', value: r1(on.z) },
  ];

  // (the port keeps its heading: what it faces moves with it)
  if (q.face) ops.push({ op: 'replace', path: '/quay/face', value: { x: r1(q.face.x + dx), z: r1(q.face.z + dz) } });
  ops.push(
    { op: 'replace', path: '/coastLocal', value: map.coastLocal.map(([x, z]) => [r1(x - d.x), r1(z - d.z)]) },
    { op: 'replace', path: '/landfall/lx', value: r1(map.def.landfall.lx - d.x) },
  );

  return ops;
}

/** Every handle of the map, in drawing order. */
export function mapHandles(map: MapGeometry): MapHandle[] {
  const D = map.def,
    out: MapHandle[] = [];

  const local = (to: P2): P2 => {
    const l = map.worldToPort(to.x, to.z);

    return { x: r1(l.x), z: r1(l.z) };
  };

  // the coast's seaward points (the last ones close the land through the hinterland, off the map)
  const seaward = map.seawardEdges + 1;

  for (let i = 0; i < seaward; i++)
    out.push({
      id: `coast:${i}`,
      kind: 'coast',
      label: `Coast point ${i + 1}`,
      at: map.coast[i],
      path: `/coastLocal/${i}`,
      move: (to) => {
        const l = local(to);

        return [{ op: 'replace', path: `/coastLocal/${i}`, value: [l.x, l.z] }];
      },
      remove: seaward > 4 ? () => [{ op: 'remove', path: `/coastLocal/${i}` }] : undefined,
    });

  out.push({
    id: 'harbour',
    kind: 'harbour',
    label: 'The harbour',
    at: map.quay,
    path: '/quay',
    move: (to) => moveHarbour(map, to),
  });

  D.berths.forEach((b, i) =>
    out.push({
      id: `berth:${b.id}`,
      kind: 'berth',
      label: `Berth ${b.id}`,
      at: map.portToWorld(b.lx, b.lz),
      path: `/berths/${i}`,
      move: (to) => {
        const l = local(to);

        return [
          { op: 'replace', path: `/berths/${i}/lx`, value: l.x },
          { op: 'replace', path: `/berths/${i}/lz`, value: l.z },
        ];
      },
    }),
  );

  D.moorings.forEach(([lx, lz, r], i) =>
    out.push({
      id: `mooring:${i}`,
      kind: 'mooring',
      label: `Storm mooring ${i + 1}`,
      at: map.portToWorld(lx, lz),
      path: `/moorings/${i}`,
      move: (to) => {
        const l = local(to);

        return [{ op: 'replace', path: `/moorings/${i}`, value: [l.x, l.z, r] }];
      },
    }),
  );

  for (const [k, [lx, lz]] of Object.entries(D.anchorages))
    out.push({
      id: `anchorage:${k}`,
      kind: 'anchorage',
      label: k === 'default' ? 'The anchorage' : `Anchorage (${k})`,
      at: map.portToWorld(lx, lz),
      path: `/anchorages/${k}`,
      move: (to) => {
        const l = local(to);

        return [{ op: 'replace', path: `/anchorages/${k}`, value: [l.x, l.z] }];
      },
    });

  out.push(
    {
      id: 'landfall',
      kind: 'landfall',
      label: 'The landfall',
      at: map.landfall,
      path: '/landfall',
      move: (to) => {
        const on = nearestOnCoast(map, to).at;

        return [{ op: 'replace', path: '/landfall/lx', value: r1(map.worldToPort(on.x, on.z).x) }];
      },
    },
    {
      id: 'island',
      kind: 'island',
      label: 'The island',
      at: { x: D.island.x, z: D.island.z },
      path: '/island',
      move: (to) => [
        { op: 'replace', path: '/island/x', value: r1(to.x) },
        { op: 'replace', path: '/island/z', value: r1(to.z) },
      ],
    },
    {
      id: 'oss',
      kind: 'oss',
      label: 'The offshore substation',
      at: { x: D.oss.x, z: D.oss.z },
      path: '/oss',
      move: (to) => [{ op: 'replace', path: '/oss', value: { x: r1(to.x), z: r1(to.z) } }],
    },
  );

  D.bathymetry.banks.forEach((b, i) =>
    out.push({
      id: `bank:${i}`,
      kind: 'bank',
      label: b.name,
      at: { x: b.x, z: b.z },
      path: `/bathymetry/banks/${i}`,
      move: (to) => [
        { op: 'replace', path: `/bathymetry/banks/${i}/x`, value: r1(to.x) },
        { op: 'replace', path: `/bathymetry/banks/${i}/z`, value: r1(to.z) },
      ],
    }),
  );

  return out;
}

/** The op that adds a coast point on a seaward edge (after point `edge`), at `at` (world). */
export function insertCoastPoint(map: MapGeometry, edge: number, at: P2): PatchOp[] {
  const l = map.worldToPort(at.x, at.z);

  return [{ op: 'add', path: `/coastLocal/${edge + 1}`, value: [r1(l.x), r1(l.z)] }];
}

/** How a dragged point snaps: to a square grid (m), to the hex grid's centres (its size, centre to
 *  corner), or onto the nearest depth contour (every `step` metres of the chart's depth). */
export interface Snapping {
  grid?: number;
  hex?: number;
  contour?: { step: number; depthAt: (x: number, z: number) => number };
}

/** A point onto its nearest depth contour: Newton's steps along the depth's slope to the nearest whole `step`. */
function ontoContour(p: P2, step: number, depthAt: (x: number, z: number) => number): P2 {
  const d0 = depthAt(p.x, p.z),
    level = Math.round(d0 / step) * step,
    e = 5;

  let q = p;

  for (let i = 0; i < 8; i++) {
    const d = depthAt(q.x, q.z) - level,
      gx = (depthAt(q.x + e, q.z) - depthAt(q.x - e, q.z)) / (2 * e),
      gz = (depthAt(q.x, q.z + e) - depthAt(q.x, q.z - e)) / (2 * e),
      g2 = gx * gx + gz * gz;

    // (flat ground: no contour near; a step no further than 200 m)
    if (g2 < 1e-8 || Math.abs(d) < 0.01) break;
    const k = Math.max(-200, Math.min(200, d / Math.sqrt(g2)));
    q = { x: q.x - (k * gx) / Math.sqrt(g2), z: q.z - (k * gz) / Math.sqrt(g2) };
  }

  return Math.abs(depthAt(q.x, q.z) - level) < 0.5 ? { x: r1(q.x), z: r1(q.z) } : p;
}

/** A point snapped: to the nearest other handle within `near` metres, else as `o` says (a grid, the hex grid's
 *  centres, a depth contour). */
export function snap(p: P2, o: Snapping & { points?: readonly P2[]; near?: number }): P2 {
  const near = o.near ?? 0;

  if (near > 0) for (const q of o.points ?? []) if (Math.hypot(q.x - p.x, q.z - p.z) < near) return { x: q.x, z: q.z };

  if (o.hex) {
    const a = worldToAxial(p.x, p.z, o.hex);

    return axialToWorld(a.q, a.r, o.hex);
  }

  if (o.contour) return ontoContour(p, o.contour.step, o.contour.depthAt);

  const g = o.grid ?? 0;

  return g > 0 ? { x: Math.round(p.x / g) * g, z: Math.round(p.z / g) * g } : p;
}
