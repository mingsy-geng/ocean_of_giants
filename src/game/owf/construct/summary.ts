// The report card's numbers: the cost and its breakdown, and everything reported but not priced.
import type { SimContext } from '../../../libs/maritime/context';
import { MARINE_BOOKS } from '../../../libs/maritime/components';
import { JOBS, crews, vesselOf } from '../../../libs/maritime/jobs/engine';
import { books, totalCost, turbineSites } from './helpers';

export interface CrewSummary {
  name: string;
  cost: number;
  wow: number;
  aborts: number;
  holds: number;
  lostNight: number;
  lostWx: number;
  manual: boolean;
}

export interface Summary {
  days: number;
  live: number;
  target: number;
  done: boolean;
  cost: number;
  ledger: Record<string, number>;
  bySpread: Record<string, CrewSummary>;
  wow: number;
  idleGood: number;
  aborts: number;
  holds: number;
  lostNight: number;
  lostWx: number;
  damages: number;
  cablesDamaged: number;
  gos: number;
  autoGos: number;
  meanGoConfidence: number | null;
  firstPowerDay: number | null;
  energy: ReturnType<typeof books>['energy'] & { availability: number };
  exportLiveDay: number | null;
  faults: number;
  faultsFixed: number;
  breaches: number;
  checks: number;
  wildlife: { harm: Record<string, { tts: number; pts: number }>; displacedAnimalH: number };
  storms: number;
  seed: number;
  granularity: 'task' | 'lift';
}

export function summary(ctx: SimContext): Summary {
  const B = books(ctx),
    all = crews(ctx),
    J = ctx.store.resource(JOBS);

  const sum = (k: 'wow' | 'aborts' | 'holds' | 'lostNight' | 'lostWx') => all.reduce((a, c) => a + c.stats[k], 0);
  const mine = all.filter((c) => c.group === 'yours');
  const gos = J.gos.filter((g) => g.source === 'player');
  const wild: Record<string, { tts: number; pts: number }> = {};

  for (const [k, v] of Object.entries(ctx.store.resource(MARINE_BOOKS).harm)) if (v.tts || v.pts) wild[k] = { ...v };

  return {
    days: ctx.t / 24,
    live: turbineSites(ctx).filter((s) => s.live).length,
    target: B.target,
    done: B.done,
    cost: totalCost(ctx),
    ledger: { ...B.ledger },
    bySpread: Object.fromEntries(
      all.map((c) => [
        c.id,
        {
          name: vesselOf(ctx, c).name,
          cost: Math.round(c.stats.cost),
          wow: +c.stats.wow.toFixed(1),
          aborts: c.stats.aborts,
          holds: c.stats.holds,
          lostNight: +c.stats.lostNight.toFixed(1),
          lostWx: +c.stats.lostWx.toFixed(1),
          manual: c.manual,
        },
      ]),
    ),
    wow: sum('wow'),
    idleGood: mine.reduce((a, c) => a + c.stats.idleGood, 0),
    aborts: sum('aborts'),
    holds: sum('holds'),
    lostNight: sum('lostNight'),
    lostWx: sum('lostWx'),
    damages: B.stats.damages,
    cablesDamaged: B.stats.cablesDamaged,
    gos: gos.length,
    autoGos: J.gos.length - gos.length,
    meanGoConfidence: gos.length ? gos.reduce((a, g) => a + g.p, 0) / gos.length : null,
    firstPowerDay: B.stats.firstPowerT == null ? null : B.stats.firstPowerT / 24 + 1,
    energy: { ...B.energy, availability: B.energy.liveHours ? B.energy.runHours / B.energy.liveHours : 1 },
    exportLiveDay: B.exportLiveT == null ? null : B.exportLiveT / 24 + 1,
    faults: B.stats.faults,
    faultsFixed: B.stats.faultsFixed,
    breaches: B.consent.breaches.length,
    checks: B.stats.checks,
    wildlife: { harm: wild, displacedAnimalH: Math.round(B.wildlife.displacedAnimalH) },
    storms: B.storms.length,
    seed: ctx.seed,
    granularity: J.granularity,
  };
}
