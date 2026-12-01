// The books each substep: what every crew costs (day rates, fuel and dues by what she is doing: the score),
// her endurance and her work; the farm's energy, what faults and stops cost, availability (MWh, not money); the
// wildlife displaced by the noise; a marine mammal's permanent hearing injury breaches the consent.
import type { SimContext, SimSystem } from '../../../../libs/maritime/context';
import { MARINE_BOOKS, type Crew } from '../../../../libs/maritime/components';
import { crewByRole, crews, tickCrew, vesselOf } from '../../../../libs/maritime/jobs/engine';
import { FARM } from '../../../../libs/maritime/components';
import { books, charge, site, turbineSites, allCables } from '../helpers';
import { endurance, transfersTick } from './endurance';
import { breach } from '../piling';
import { operating } from '../../session/phase';
import { slotEnds, slotFactor } from '../pack';
import { found } from '../../../../kernel';

/** What she is doing, for fuel and dues: in transit, on DP, at work, at anchor, alongside, jacked up, away. */
function modeOf(ctx: SimContext, crew: Crew): string {
  const a = vesselOf(ctx, crew),
    st = crew.plan[crew.i];

  if (crew.away) return 'away';

  if (a.alongside) return 'alongside';

  if (a.anchor) return 'anchor';

  if (a.stationary) return 'jacked';

  if (a.path && a.v > 0.05) return 'transit';

  if (crew.state === 'working' && st?.kind === 'work') return 'work';

  return 'dp';
}

function costs(ctx: SimContext, crew: Crew, h: number): void {
  if (!crew.onHire) return;

  const C = ctx.content.rules.costs,
    d = h / 24,
    B = books(ctx);

  const rate = crew.dayRate * d * slotFactor(ctx, crew.role);

  if (crew.role === 'wtiv') slotEnds(ctx, crew.id, h);
  B.ledger.dayRates += rate;
  crew.stats.cost += rate;

  if (crew.onshore) {
    crew.mode = 'onshore';
    crew.stats.fuelDay = 0;

    return;
  }

  crew.mode = modeOf(ctx, crew);

  const fuelDay =
    vesselOf(ctx, crew).kind === 'ctv'
      ? crew.mode === 'alongside'
        ? 300
        : C.fuel_day.ctv
      : (C.fuel_day[crew.mode] ?? C.fuel_day.dp);

  crew.stats.fuelDay = fuelDay;
  charge(ctx, 'fuel', fuelDay * d, crew);
  crew.stats.fuel += fuelDay * d;

  if (crew.mode === 'alongside') charge(ctx, 'dues', C.port_dues_day * d, crew);
}

/** The fleet's cost per day now (day rates and fuel, for the ribbon). */
export function burnRate(ctx: SimContext): number {
  const C = ctx.content.rules.costs;

  return (
    crews(ctx)
      .filter((c) => c.onHire)
      .reduce((s, c) => s + c.dayRate + (c.stats.fuelDay ?? 0) + (c.mode === 'alongside' ? C.port_dues_day : 0), 0) +
    allCables(ctx).filter((c) => c.guard && c.state === 'laid').length * C.guard_day
  );
}

export const transfers: SimSystem = {
  id: 'construct.transfers',
  order: 160,
  enabled: (ctx) => !books(ctx).done || operating(ctx), // (Beacon's crew changes all year)
  run(ctx) {
    const B = books(ctx);

    if (Math.floor(ctx.t) !== B.lastTransferScan) {
      B.lastTransferScan = Math.floor(ctx.t);
      transfersTick(ctx);
    }
  },
};

/** Every crew: her costs; and, while the campaign runs, her endurance and her work. */
export const crewsSystem: SimSystem = {
  id: 'construct.crews',
  order: 180,
  run(ctx, h) {
    const done = books(ctx).done && !operating(ctx); // (in operations the crews work on after the build)

    for (const crew of crews(ctx)) {
      costs(ctx, crew, h);

      if (done) continue;
      endurance(ctx, crew, h);
      tickCrew(ctx, crew, h);
    }
  },
};

export const energy: SimSystem = {
  id: 'construct.energy',
  order: 190,
  run(ctx, h) {
    const F = ctx.store.resource(FARM),
      E = books(ctx).energy;

    E.new += (F.new ?? 0) * h;

    const live = turbineSites(ctx).filter((s) => s.live),
      run = live.filter((s) => s.run);

    const avg = run.length ? run.reduce((a, s) => a + found(s.p, `${s.id}'s power`), 0) / run.length : 0;
    E.lostFaults += live.filter((s) => s.fault).length * avg * h;
    E.lostStops += live.filter((s) => s.stopped && !s.fault).length * avg * h;
    E.liveHours += live.length * h;
    E.runHours += run.length * h;
  },
};

export const wildlife: SimSystem = {
  id: 'construct.wildlife',
  order: 200,
  enabled: (ctx) => !books(ctx).done,
  run(ctx, h) {
    const B = books(ctx),
      M = ctx.marine;

    // animal-hours displaced (groups fleeing or keeping away from the noise)
    for (const g of M.groups()) if (g.fear) B.wildlife.displacedAnimalH += M.visibleN(g) * h;
    // a marine mammal's permanent hearing injury breaches the consent
    let pts = 0;

    for (const [k, v] of Object.entries(ctx.store.resource(MARINE_BOOKS).harm))
      if (M.groups().find((g) => g.sp === k) && ctx.content.species[k]?.mammal) pts += v.pts;

    if (pts > B.ptsSeen) {
      const fiv = crewByRole(ctx, 'fiv') ?? null,
        s = fiv?.task?.site ? (site(ctx, fiv.task.site) ?? null) : null;

      B.ptsSeen = pts;
      breach(ctx, fiv, s, 'permanent hearing injury to a marine mammal');
    }
  },
};
