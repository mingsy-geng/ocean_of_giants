// The map, for the views (the scenario's MapGeometry): bound once at boot with useMap(), before
// any view is built. Live bindings: importers see the values set here.
import type { Berth, CoastPoint, MapGeometry, Mooring, P2 } from '../../game/owf/content';

export let MAP: MapGeometry;

export let QUAY: P2;

export let QUAY_YAW: number;

export let COAST: P2[];

export let COAST_LOCAL: [number, number][];

export let BERTHS: Record<string, Berth>;

export let MOORINGS: Mooring[];

export let LANDFALL: P2 & { yaw: number };

export let HDD_EXIT: P2;

export let OSS: P2;

export let RCS: P2;

export let BOUNDS: { x0: number; x1: number; z0: number; z1: number };

export let FARM_FRAME: { x0: number; x1: number; z0: number; z1: number };

export let ISLAND: { x: number; z: number; r: number };

export let HARBOUR: MapGeometry['def']['harbour'];

export function useMap(m: MapGeometry): void {
  MAP = m;
  QUAY = m.quay;
  QUAY_YAW = m.quayYaw;
  COAST = m.coast;
  COAST_LOCAL = m.coastLocal;
  BERTHS = m.berths;
  MOORINGS = m.moorings;
  LANDFALL = m.landfall;
  HDD_EXIT = m.hddExit;
  OSS = m.oss;
  RCS = m.rcs;
  BOUNDS = m.bounds;
  FARM_FRAME = m.farmFrame;
  ISLAND = m.island;
  HARBOUR = m.def.harbour;
}

export const portToWorld = (lx: number, lz: number): P2 => MAP.portToWorld(lx, lz);

export const worldToPort = (x: number, z: number): P2 => MAP.worldToPort(x, z);

export const coastAt = (lx: number): CoastPoint => MAP.coastAt(lx);

export const onLand = (x: number, z: number): boolean => MAP.onLand(x, z);

export const coastDistance = (x: number, z: number): number => MAP.coastDistance(x, z);

/** The chart's sea route from the farm's edge to a berth. */
export const buildRoute = (farmEdge: P2, berth: Berth = BERTHS.A) => MAP.chartRoute(farmEdge, berth);
