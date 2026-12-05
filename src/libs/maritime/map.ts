// A map's geometry, derived from its definition: the port's frame turned to face
// the farm, the mainland coast, the harbour's berths, storm moorings and anchorages, the landfall and its HDD exit,
// the substations' places, off-map places, and the land tests the sim, the views and the chart share. Coordinates are
// the diorama's drawn metres (x east, z south). Scale fudge: the quay is ~16 km from the farm on
// screen; the sim keeps the real ballpark by scaling distances (the campaign's sim_km_per_visual_km).
import type { MapDef, Rect } from './schemas';
import type { P2 } from '../../kernel';

export type { P2 } from '../../kernel';

export interface Berth extends P2 {
  id: string;
  lx: number;
  lz: number;
  heading: number;
}

export interface Mooring extends P2 {
  lx: number;
  lz: number;
  r: number;
}

export class MapGeometry {
  readonly def: MapDef;
  readonly bounds: Rect;
  readonly farmFrame: Rect;
  readonly quay: P2;
  /** The port frame's turn: its quay edge runs along its local x with the sea toward local +z. */
  readonly quayYaw: number;
  readonly coastLocal: [number, number][];
  /** The mainland coast in world coordinates, closed through the hinterland. */
  readonly coast: P2[];
  readonly island: { x: number; z: number; r: number };
  /** Berths by their map id (A, B, ...). */
  readonly berths: Record<string, Berth>;
  readonly moorings: Mooring[];
  /** Anchorages off the port by vessel class ('default' for the rest). */
  readonly anchorages: Record<string, P2>;
  readonly landfall: P2 & { yaw: number };
  readonly hddExit: P2;
  readonly oss: P2;
  readonly rcs: P2;
  readonly exportPath: P2[];
  readonly factory: P2;
  readonly quarry: P2;
  readonly yard: P2;
  /** Where vessels arriving from the east appear (x), off the map's edge. */
  readonly eastEntryX: number;
  private readonly C: number;
  private readonly S: number;

  constructor(def: MapDef) {
    this.def = def;
    this.bounds = { ...def.bounds };
    this.farmFrame = { ...def.farmFrame };
    this.quay = { x: def.quay.x, z: def.quay.z };
    const face = def.quay.face ?? { x: 0, z: 0 };
    this.quayYaw = def.quay.yaw ?? Math.atan2(face.x - def.quay.x, face.z - def.quay.z);
    this.C = Math.cos(this.quayYaw);
    this.S = Math.sin(this.quayYaw);
    this.coastLocal = def.coastLocal;
    this.coast = def.coastLocal.map(([x, z]) => this.portToWorld(x, z));
    this.island = { ...def.island };
    this.berths = {};

    for (const b of def.berths)
      this.berths[b.id] = {
        id: b.id,
        lx: b.lx,
        lz: b.lz,
        ...this.portToWorld(b.lx, b.lz),
        heading: this.quayYaw + (b.flip ? 0 : Math.PI),
      };
    this.moorings = def.moorings.map(([lx, lz, r]) => ({ lx, lz, r, ...this.portToWorld(lx, lz) }));
    this.anchorages = Object.fromEntries(
      Object.entries(def.anchorages).map(([k, [lx, lz]]) => [k, this.portToWorld(lx, lz)]),
    );

    // the landfall: the transition joint bay behind the dunes, square to the beach, and the HDD ducts straight out
    const L = def.landfall,
      lfCoast = this.coastAt(L.lx),
      lfOut = { x: Math.sin(lfCoast.angle), z: Math.cos(lfCoast.angle) };

    this.landfall = {
      ...this.portToWorld(L.lx - lfOut.x * L.back, lfCoast.lz - lfOut.z * L.back),
      yaw: this.quayYaw + lfCoast.angle,
    };
    this.hddExit = this.portToWorld(L.lx + lfOut.x * (L.hddRun - L.back), lfCoast.lz + lfOut.z * (L.hddRun - L.back));
    this.oss = { ...def.oss };
    const f = def.rcs.alongExport;
    this.rcs = { x: this.oss.x + (this.hddExit.x - this.oss.x) * f, z: this.oss.z + (this.hddExit.z - this.oss.z) * f };
    this.exportPath = [{ x: this.landfall.x, z: this.landfall.z }, this.hddExit, this.rcs, this.oss];
    const O = def.offMap;
    this.factory = { x: this.bounds.x0 + O.factory.fromWest, z: O.factory.z };
    this.quarry = { ...O.quarry };
    this.yard = { x: this.bounds.x1 - O.yard.fromEast, z: O.yard.z };
    this.eastEntryX = this.bounds.x1 - O.east.fromEast;
  }

  /** Port-local (x, z) to world (a rotation about y, as three.js turns the port model). */
  portToWorld(lx: number, lz: number): P2 {
    return { x: this.quay.x + lx * this.C + lz * this.S, z: this.quay.z - lx * this.S + lz * this.C };
  }

  worldToPort(x: number, z: number): P2 {
    const dx = x - this.quay.x,
      dz = z - this.quay.z;

    return { x: dx * this.C - dz * this.S, z: dx * this.S + dz * this.C };
  }

  /** Where the coast crosses port-local x (its lz) and the coast's direction there (rad). */
  coastAt(lx: number): CoastPoint {
    const c = this.coastLocal;

    for (let i = 1; i < c.length; i++) {
      const [x0, z0] = c[i - 1],
        [x1, z1] = c[i];

      // (an edge with no run along x, two points one above the other, has no single crossing: its first point)
      if (lx >= x0 && lx <= x1)
        return {
          lz: x1 > x0 ? z0 + ((z1 - z0) * (lx - x0)) / (x1 - x0) : z0,
          angle: Math.atan2(-(z1 - z0), x1 - x0),
        };
    }

    return { lz: 0, angle: 0 };
  }

  /** On the mainland or the island. */
  onLand(x: number, z: number): boolean {
    let inside = false;
    const C = this.coast;

    for (let i = 0, j = C.length - 1; i < C.length; j = i++) {
      const a = C[i],
        b = C[j];

      if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }

    return inside || Math.hypot(x - this.island.x, z - this.island.z) < this.island.r * 0.85;
  }

  /** The number of seaward coast edges (the last points close the land through the hinterland). */
  get seawardEdges(): number {
    return this.coast.length - this.def.coastClosure - 1;
  }

  /** Distance to the mainland's seaward coast, or the island's shore. */
  coastDistance(x: number, z: number): number {
    let best = Infinity;
    const C = this.coast;

    for (let i = 0; i < this.seawardEdges; i++) {
      const a = C[i],
        b = C[i + 1];

      const dx = b.x - a.x,
        dz = b.z - a.z;

      // (two points in one place: the distance to it)
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - a.x - t * dx, z - a.z - t * dz));
    }

    return Math.min(best, Math.max(0, Math.hypot(x - this.island.x, z - this.island.z) - this.island.r));
  }

  /** Inside the breakwaters (or in the entrance): where the pilot and tugs take the deep and the wide in and out. */
  inHarbour(p: P2): boolean {
    const l = this.worldToPort(p.x, p.z),
      I = this.def.harbour.inside;

    return Math.abs(l.x) < I.halfWidth && l.z > I.z0 && l.z < I.z1;
  }

  anchorage(cls: string): P2 {
    return this.anchorages[cls] ?? this.anchorages.default;
  }

  /** The chart view's sea route from a point at the farm's edge to a berth: out through the harbour mouth. */
  chartRoute(farmEdge: P2, berth: Berth): { pts: P2[]; cum: number[]; length: number } {
    const R = this.def.chartRoute;

    const pts = [
      farmEdge,
      ...R.waypoints.map(([x, z]) => ({ x, z })),
      ...R.portWaypoints.map(([lx, lz]) => this.portToWorld(lx, lz)),
      this.portToWorld(berth.lx + R.berthApproach[0], berth.lz + R.berthApproach[1]),
      { x: berth.x, z: berth.z },
    ];

    return pathOf(pts);
  }
}

/** Where the coast crosses a port-local x: its port-local z, and the coast's direction there (rad). */
export interface CoastPoint {
  lz: number;
  angle: number;
}

/** A polyline as a route: its points, the length run up to each, and the whole length (m). */
export interface Path {
  pts: P2[];
  cum: number[];
  length: number;
}

/** A polyline as a route with cumulative lengths. */
export function pathOf(pts: P2[]): Path {
  const cum = [0];

  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));

  return { pts, cum, length: cum[cum.length - 1] };
}
