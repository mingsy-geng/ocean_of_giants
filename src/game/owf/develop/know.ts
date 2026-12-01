// What the player knows of the zone: the fog (every unknown is a band). The
// geophysics reveals each cell's surface (boulders, rock, sand waves, contacts); a CPT fixes the ground within its
// radius; the lidar's months narrow the wind; the bird counts' months bring the kittiwakes' estimate to the truth.
// `hindsight` reads the truth instead (the dossier: what each survey was worth).

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';
import { ChartPoint } from '../content';
import { GROUND_KINDS, type DevelopDef, type GroundKind } from '../content';
import { cellOf, groundAt, type Zone } from './zone';

export const Known = Type.Object({
  desk: doc(Type.Boolean(), 'Did the desk study run (before the lease bid)?'),
  geo: doc(Type.Array(Type.Number()), 'The cells the geophysics has mapped (1), row by row.'),
  cpts: doc(Type.Array(ChartPoint), 'Where the CPTs were pushed.'),
  lidar: doc(Type.Number(), 'Months of lidar and of bird counts in hand.'),
  birds: Type.Number(),
  investigated: doc(Type.Array(Type.Number()), 'Contact clusters investigated (their indices).'),
});

export type Known = Static<typeof Known>;

export function emptyKnown(zone: Zone): Known {
  return {
    desk: false,
    geo: Array.from({ length: zone.cols * zone.rows }, () => 0),
    cpts: [],
    lidar: 0,
    birds: 0,
    investigated: [],
  };
}

/** Everything known: the dossier's hindsight. */
export function allKnown(zone: Zone): Known {
  return {
    desk: true,
    geo: Array.from({ length: zone.cols * zone.rows }, () => 1),
    cpts: [],
    lidar: 24,
    birds: 24,
    investigated: zone.contacts.map((c) => c.i),
  };
}

export const mapped = (zone: Zone, k: Known, p: ChartPoint): boolean => {
  const c = cellOf(zone, p);

  return c >= 0 && k.geo[c] === 1;
};

export const hasCpt = (D: DevelopDef, k: Known, p: ChartPoint): boolean =>
  k.cpts.some((c) => Math.hypot(c.x - p.x, c.z - p.z) <= D.costs.cpt_m);

/** The ground's odds at a point, as known: certain under a CPT (or for a mapped surface kind), else the prior's. */
export function groundOdds(
  D: DevelopDef,
  zone: Zone,
  k: Known,
  p: ChartPoint,
  hindsight: boolean,
): Map<GroundKind, number> {
  const G = D.zone.ground,
    truth = groundAt(zone, p);

  if (hindsight || hasCpt(D, k, p)) return new Map([[truth, 1]]);

  if (mapped(zone, k, p)) {
    if (G[truth].surface && truth !== 'sand') return new Map([[truth, 1]]);

    // mapped, and nothing hard on the surface: sand, clay or dense sand below
    const hidden = GROUND_KINDS.filter((g) => !G[g].surface || g === 'sand'),
      s = hidden.reduce((a, g) => a + G[g].prior, 0);

    return new Map(hidden.map((g) => [g, G[g].prior / s]));
  }

  return new Map(GROUND_KINDS.map((g) => [g, G[g].prior]));
}

/** How much of the lidar's and the counts' knowledge is in hand (0..1, 1 at the full campaign). */
export const lidarLevel = (k: Known): 0 | 1 | 2 => (k.lidar >= 24 ? 2 : k.lidar >= 12 ? 1 : 0);

/** The wind's mean over the desk's, as known: the desk's (none), the lidar's reading (the truth with its error). */
export function windEstimate(D: DevelopDef, zone: Zone, k: Known, hindsight: boolean, seed: number): number {
  if (hindsight) return 1 + zone.windErr;
  const lv = lidarLevel(k);

  if (!lv) return 1;
  // the lidar's own error, fixed by the seed so the reading doesn't wander as months pass
  const e = (((seed * 2654435761) >>> 0) / 4294967296 - 0.5) * 2 * D.wind.lidar_err[lv - 1];

  return 1 + zone.windErr + e;
}

/** How far the bird counts have brought the kittiwakes' estimate to the truth (0 the desk's, 1 the counts'). */
export const birdTruth = (k: Known, hindsight: boolean): number => (hindsight ? 1 : Math.min(1, k.birds / 24));
