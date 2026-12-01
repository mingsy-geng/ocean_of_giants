// The player's targets: what the copilot's recommendations must meet. Each
// has a default (a beginner needn't set any), a sensible range, a direction, and a scale that makes a margin on one
// comparable with a margin on another (a euro of floor against a point of Harmony).
import { fromJSON, isNumber, objectOf } from '../../../../kernel';
import type { DevGame } from '../../develop';
import type { TargetId, Targets } from './types';

interface TargetDef {
  label: string;
  /** Higher is better (else lower). */
  up: boolean;
  /** One unit of margin, in the measure's own units. */
  scale: number;
  min: number;
  max: number;
  step: number;
  /** The default, from the game's data. */
  base(G: DevGame): number;
  /** A value as the card and the lines say it. */
  show(v: number): string;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export const TARGETS: Record<TargetId, TargetDef> = {
  floor: {
    label: 'Strike floor at most',
    up: false,
    scale: 5,
    min: 60,
    max: 130,
    step: 1,
    // (a floor likely to clear the CfD round: under the cheapest rival farm's)
    base: (G) => Math.min(...G.D.cfd.others.map((o) => o.floor)) - 2,
    show: (v) => `€${v.toFixed(1)}/MWh`,
  },
  harmony: {
    label: 'Harmony at least',
    up: true,
    scale: 10,
    min: 0,
    max: 100,
    step: 1,
    base: () => 40,
    show: (v) => v.toFixed(0),
  },
  concern: {
    label: 'No concern above',
    up: false,
    scale: 1,
    min: 0,
    max: 3,
    step: 1,
    base: () => 2,
    show: (v) => `${v.toFixed(0)} of 3`,
  },
  lease: {
    label: 'Chance to win the lease at least',
    up: true,
    scale: 0.1,
    min: 0.1,
    max: 0.99,
    step: 0.01,
    base: () => 0.67,
    show: pct,
  },
  cfd: {
    label: 'Chance to clear the CfD round at least',
    up: true,
    scale: 0.1,
    min: 0.1,
    max: 0.99,
    step: 0.01,
    base: () => 0.6,
    show: pct,
  },
  irr: {
    label: 'Equity return at least',
    up: true,
    scale: 0.01,
    min: 0,
    max: 0.3,
    step: 0.005,
    base: (G) => G.D.bank.hurdle,
    show: (v) => `${(v * 100).toFixed(1)}%`,
  },
  budget: {
    label: 'Within the development budget',
    up: true,
    scale: 5e6,
    min: 0,
    max: 1,
    step: 1,
    base: () => 1,
    show: (v) => `€${(v / 1e6).toFixed(1)}M left`,
  },
};

export const TARGET_IDS: readonly TargetId[] = ['floor', 'harmony', 'concern', 'lease', 'cfd', 'irr', 'budget'];

export const defaultTargets = (G: DevGame): Targets => ({
  floor: TARGETS.floor.base(G),
  harmony: TARGETS.harmony.base(G),
  concern: TARGETS.concern.base(G),
  lease: TARGETS.lease.base(G),
  cfd: TARGETS.cfd.base(G),
  irr: TARGETS.irr.base(G),
  budget: TARGETS.budget.base(G),
});

const clamp = (k: TargetId, v: number): number => Math.max(TARGETS[k].min, Math.min(TARGETS[k].max, v));

/** The targets the player kept (a settings value, JSON), over the defaults; anything unreadable is the default's. */
export function readTargets(G: DevGame, kept: string | null): Targets {
  const t = defaultTargets(G);

  if (!kept) return t;

  try {
    const o = objectOf(fromJSON(kept));

    for (const k of TARGET_IDS) {
      const v = o[k];

      if (isNumber(v) && Number.isFinite(v)) t[k] = clamp(k, v);
    }
  } catch {
    // (a settings value from another version: the defaults)
  }

  return t;
}

/** One target set (clamped to its range). */
export const withTarget = (t: Targets, k: TargetId, v: number): Targets => ({ ...t, [k]: clamp(k, v) });
