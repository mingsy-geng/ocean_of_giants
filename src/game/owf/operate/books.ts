// The operations books each substep: the market's hour and the standing order to stop below zero; the energy
// from the wind's potential to what was sold, by cause (the faults' by class, and by where their work stood; the
// derated turbines'); the revenue under the contract; the costs (the jack-up's, the monitoring's and the spares'
// among them); the turbine-hours; what each of the O&M fleet did; month by month; and the year's end.
import type { SimContext, SimSystem } from '../../../libs/maritime/context';
import { CREW, VESSEL, type Crew } from '../../../libs/maritime/components';
import { IEA15, power } from '../../../libs/maritime/env/wakes';
import { daylight, limitHs } from '../../../libs/maritime/env/conditions';
import { MONTHS, calendarOf } from '../../../libs/maritime/env/calendar';
import { hourOf, note } from '../../../libs/maritime/journal';
import { books, turbineSites } from '../construct/helpers';
import { operating } from '../session/phase';
import { marketOf } from './market';
import { allRunning } from './wakes';
import { OPS, emptyEnergy, emptyValue, type FleetDays, type LossBooks, type MonthBooks, type OpsBooks } from './state';
import { desk, stageOf, workOrders } from './faults';
import { holdingPerYear, wearOf } from './spares';
import { birdNight, seasonOf } from './season';
import { crisesOf } from './crises';
import { warrantyCard } from './warranty';
import { safetyOf } from './safety';

export const ops = (ctx: SimContext): OpsBooks => ctx.store.resource(OPS);

/** The vessels' day rates, fuel and port dues so far (the crews' own books). */
export function vesselCosts(ctx: SimContext): number {
  const L = books(ctx).ledger;

  return L.dayRates + L.fuel + L.dues;
}

/** The O&M costs so far, by line: the fixed lines, the seabed rent, the jack-up, the monitoring and spares, the
 *  vessels. */
export function costLines(ctx: SimContext) {
  const O = ops(ctx);

  return { ...O.money.costs, vessels: vesselCosts(ctx) - O.money.vesselsAt0 };
}

export const totalOpsCost = (ctx: SimContext): number => Object.values(costLines(ctx)).reduce((a, b) => a + b, 0);

export function openOps(ctx: SimContext): OpsBooks {
  return {
    t0: ctx.t,
    energy: emptyEnergy(),
    value: emptyValue(),
    money: { revenue: 0, costs: {}, vesselsAt0: vesselCosts(ctx) },
    hours: { turbine: 0, available: 0, negative: 0, negativeRuns: 0, cutout: 0 },
    months: [],
    fleet: {},
    byClass: { mwh: {}, eur: {} },
    byStage: { mwh: {}, eur: {} },
    curtailed: false,
    vesselsLast: vesselCosts(ctx),
    jackupLast: 0,
    contract: { hours: 0, down: 0, relief: 0, excluded: 0 },
    done: false,
  };
}

/** The stretch an operating scenario runs: the year, or (a season's scenario) its first winter or its summer. */
export const stretch = (scenarioId: string): 'year' | 'summer' | 'winter' =>
  scenarioId.endsWith('summer') ? 'summer' : scenarioId.endsWith('winter') ? 'winter' : 'year';

/** When the scenario ends: midnight before its start date comes round again, `days` on (the year's last day whole). */
export function yearEnd(ctx: SimContext): number {
  const cal = ctx.calendar,
    days = ctx.scenario.days ?? 365;

  return cal ? cal.timeOf(cal.def.month, cal.def.day) + days * 24 : days * 24;
}

/** The farm's rated power (MW). */
export const farmMW = (ctx: SimContext): number =>
  turbineSites(ctx).filter((s) => s.live).length * (ctx.wakeOpts.turbine ?? IEA15).rated;

function monthOf(ctx: SimContext, O: OpsBooks, t: number): MonthBooks {
  const d = calendarOf(ctx).date(t),
    key = `Y${d.year}-${d.month}`;

  let m = O.months.at(-1);

  if (m?.key === key) return m;

  if (m) {
    const avail = m.turbineH ? m.availableH / m.turbineH : 1;

    note(
      ctx,
      `${MONTHS[m.month - 1]} closed: ${(m.energy.exported / 1000).toFixed(0)} GWh sold for €${(m.revenue / 1e6).toFixed(1)}M, ${(avail * 100).toFixed(1)}% of turbine-hours available`,
      'info',
    );
  }

  m = {
    key,
    year: d.year,
    month: d.month,
    hours: 0,
    energy: emptyEnergy(),
    value: emptyValue(),
    revenue: 0,
    costs: 0,
    turbineH: 0,
    availableH: 0,
    negativeH: 0,
    ctvH: 0,
    sovH: 0,
    drops: 0,
    hsSum: 0,
    windSum: 0,
  };

  O.months.push(m);

  return m;
}

/** A team put on a turbine, for the month's transfers. */
export function bookDrop(ctx: SimContext): void {
  const m = ops(ctx).months.at(-1); // (the books' month: it turns over as they read it)

  if (m) m.drops++;
}

function addLoss(L: LossBooks, key: string, mwh: number, eur: number): void {
  L.mwh[key] = (L.mwh[key] ?? 0) + mwh;
  L.eur[key] = (L.eur[key] ?? 0) + eur;
}

/** What a crew is doing, for her year's account. */
function doing(ctx: SimContext, crew: Crew): keyof FleetDays {
  const a = ctx.store.req(crew.id, VESSEL),
    st = crew.plan[crew.i];

  if (crew.state === 'working' && st?.kind === 'work') return 'work';

  if (a.path && a.v > 0.05) return 'transit';

  if (crew.plan.length && (crew.state === 'blocked' || crew.state === 'ready')) return 'waiting';

  return 'idle';
}

/** Stop the farm while the price is below zero (the desk's standing order), and start it again after. */
export const curtail: SimSystem = {
  id: 'operate.curtail',
  order: 15,
  enabled: operating,
  run(ctx, h) {
    const O = ops(ctx);

    if (O.done) return;

    // (the substep's middle, as the books read it: the clock has already moved to its end)
    const p = marketOf(ctx).at(ctx.t - h / 2),
      neg = p < 0,
      stop = neg && desk(ctx).orders.curtail;

    if (neg && !O.negative) O.hours.negativeRuns++;
    O.negative = neg;

    if (stop !== O.curtailed) {
      note(
        ctx,
        stop
          ? `the price is below zero (€${p.toFixed(0)}/MWh): the farm stops, as the contract pays nothing in these hours`
          : neg
            ? `the desk runs on below zero (€${p.toFixed(0)}/MWh): the farm starts again, and pays to export`
            : `the price is back above zero (€${p.toFixed(0)}/MWh): the farm starts again`,
        'auto',
      );
    }

    O.curtailed = stop; // (the farm stopped, not merely the price below zero: run on, and the note isn't repeated)

    for (const s of turbineSites(ctx)) {
      if (stop && s.live && !s.stopped) s.stopped = 'price';
      else if (!stop && s.stopped === 'price') s.stopped = null;
    }
  },
};

/** The books, each substep. */
export const opsBooks: SimSystem = {
  id: 'operate.books',
  order: 195,
  enabled: operating,
  run(ctx, h) {
    const O = ops(ctx);

    if (O.done) return;

    const OP = ctx.content.operations,
      strike = OP.contract.strike_eur,
      elec = OP.electrical_loss,
      tm = ctx.t - h / 2,
      price = marketOf(ctx).at(tm),
      neg = price < 0,
      T = ctx.wakeOpts.turbine ?? IEA15,
      w = ctx.windNow(),
      hub = Math.round(w.hub * 4) / 4;

    const sites = turbineSites(ctx),
      pot = allRunning(ctx),
      free = power(T, hub),
      orders = new Map(workOrders(ctx).map((f) => [f.id, f]));

    let actual = 0,
      potential = 0,
      lostF = 0,
      lostP = 0,
      lostS = 0,
      lostD = 0,
      lostE = 0,
      lostB = 0,
      lostG = 0,
      down = 0,
      n = 0;

    const birds = !!birdNight(ctx, tm),
      relief = ctx.weather.at(tm).hs > ctx.content.operations.warranty.relief_hs,
      K = O.contract;

    sites.forEach((s, i) => {
      if (!s.live) return;
      n++;
      potential += pot[i];

      K.hours += h;

      if (s.run) {
        actual += s.p ?? 0;
        lostD += s.lossD ?? 0;
        lostE += s.lossE ?? 0;
        lostG += s.lossG ?? 0;
      } else if (s.fault) {
        lostF += pot[i];
        down++;

        const f = orders.get(s.fault),
          worth = neg ? 0 : pot[i] * (1 - elec) * h * strike,
          stage = f?.cls ? stageOf(ctx, f) : 'waiting';

        if (f?.cls) {
          addLoss(O.byClass, f.cls, pot[i] * h, worth);
          addLoss(O.byStage, stage, pot[i] * h, worth);
        }

        // (the OEM's count: its own faults, but a wait in a sea past the contract's is relief, and a serial defect and
        // lightning are outside it)
        if (f?.excluded) K.excluded += h;
        else if (stage === 'waiting' && relief) K.relief += h;
        else K.down += h;
      } else if (s.stopped === 'cable') {
        // a cable fault's string: a fault, the owner's (the cables are ours)
        lostF += pot[i];
        down++;
        const worth = neg ? 0 : pot[i] * (1 - elec) * h * strike;
        addLoss(O.byClass, 'cable', pot[i] * h, worth);
        addLoss(O.byStage, 'cable', pot[i] * h, worth);
      } else if (s.stopped === 'price') lostP += pot[i];
      else {
        // (a migration night idles it whatever else would have: the night's, a team's work then free)
        if (birds) lostB += pot[i];
        else lostS += pot[i];

        if (s.stopped === 'work') down++;
      }
    });

    const E = {
      gross: n * free,
      potential,
      actual,
      faults: lostF,
      price: lostP,
      stops: lostS,
      derate: lostD,
      erosion: lostE,
      birds: lostB,
      grid: lostG,
    };

    const m = monthOf(ctx, O, tm);

    for (const X of [O.energy, m.energy]) {
      X.gross += E.gross * h;
      X.potential += E.potential * h;
      X.faults += E.faults * h;
      X.price += E.price * h;
      X.stops += E.stops * h;
      X.derate += E.derate * h;
      X.erosion += E.erosion * h;
      X.birds += E.birds * h;
      X.grid += E.grid * h;
      X.wake += (E.gross - E.actual - E.faults - E.price - E.stops - E.derate - E.erosion - E.birds - E.grid) * h;
      X.electrical += E.actual * elec * h;
      X.exported += E.actual * (1 - elec) * h;
    }

    // the contract: the strike in every hour the price is not below zero; in those, the market's price
    const rev = E.actual * (1 - elec) * h * (neg ? price : strike);
    O.money.revenue += rev;
    m.revenue += rev;

    if (!neg)
      for (const V of [O.value, m.value]) {
        V.faults += E.faults * (1 - elec) * h * strike;
        V.stops += E.stops * (1 - elec) * h * strike;
        V.derate += E.derate * (1 - elec) * h * strike;
        V.erosion += E.erosion * (1 - elec) * h * strike;
        V.birds += E.birds * (1 - elec) * h * strike;
        V.grid += E.grid * (1 - elec) * h * strike;
        V.potential += E.potential * (1 - elec) * h * strike;
      }

    // the fixed costs by the hour, and the seabed rent on the revenue
    const MW = n * T.rated,
      C = O.money.costs;

    let cost = 0;

    for (const [k, perMw] of Object.entries(OP.costs.per_mw_year)) {
      const c = (perMw * MW * h) / 8760;
      C[k] = (C[k] ?? 0) + c;
      cost += c;
    }

    const rent = Math.max(0, rev) * OP.costs.seabed_rent_share;
    C.rent = (C.rent ?? 0) + rent;
    cost += rent;

    const vessels = vesselCosts(ctx);
    cost += vessels - O.vesselsLast;
    O.vesselsLast = vessels;

    // the condition monitoring (a turbine-year's fee), the spares' keep
    const W = wearOf(ctx),
      cms = W.cms ? (ctx.content.operations.wear.monitoring.cost_per_turbine_year * n * h) / 8760 : 0,
      keep = (holdingPerYear(ctx) * h) / 8760;

    C.monitoring = (C.monitoring ?? 0) + cms;
    C.spares = (C.spares ?? 0) + keep;
    cost += cms + keep;

    // the summer's contractors, and the warranty's penalties for a service missed
    const SS = seasonOf(ctx).stats;

    // the cable repairs (mobilisation, deductibles), the survey and its rock
    const CS = crisesOf(ctx).stats;

    for (const [k, v] of [
      ['contractors', SS.contractorCost],
      ['warranty', SS.penalties],
      ['cables', CS.repairCost + CS.surveyCost + CS.rockCost],
      ['safety', safetyOf(ctx).stats.cost],
    ] as const) {
      cost += v - (C[k] ?? 0);
      C[k] = v;
    }

    // the jack-up (her mobilisation and days on charter)
    const jk = desk(ctx).stats.jackupCost;

    if (jk > O.jackupLast) {
      C.jackup = jk;
      cost += jk - O.jackupLast;
      O.jackupLast = jk;
    }

    m.costs += cost;

    // the hours
    O.hours.turbine += n * h;
    O.hours.available += (n - down) * h;

    if (neg) O.hours.negative += h;

    if (hub > T.cutOut) O.hours.cutout += h;
    m.hours += h;
    m.turbineH += n * h;
    m.availableH += (n - down) * h;

    if (neg) m.negativeH += h;

    const sea = ctx.weather.at(tm),
      L = ctx.content.rules.limits,
      day = daylight(hourOf(ctx, tm), ctx.sun(tm)) > 0.5;

    if (sea.hs <= (day ? limitHs(L.ctv_transfer, 'ctv_transfer') : limitHs(L.ctv_transfer_night, 'ctv_transfer_night')))
      m.ctvH += h;

    if (sea.hs <= limitHs(L.w2w, 'w2w')) m.sovH += h;
    m.hsSum += sea.hs * h;
    m.windSum += sea.hook * h;

    // what each of the O&M fleet did
    for (const crew of ctx.store.all(CREW)) {
      if (!crew.onHire) continue;
      const F = (O.fleet[crew.id] ??= { work: 0, transit: 0, waiting: 0, idle: 0 });
      F[doing(ctx, crew)] += h;
    }

    // the year's end: the OEM's damages for a shortfall come in
    if (ctx.t >= yearEnd(ctx) - 1e-6) {
      const lds = warrantyCard(ctx).lds;

      if (lds > 0) {
        C.lds = -lds;
        m.costs -= lds;
        note(
          ctx,
          `the OEM's availability fell short of its warranty: €${(lds / 1e6).toFixed(2)}M of damages due to us`,
          'info',
        );
      }

      O.done = true;
      // (the summer's or the winter's, in a season's scenario)
      note(
        ctx,
        `The ${stretch(ctx.scenario.id)} is done: €${(O.money.revenue / 1e6).toFixed(1)}M of revenue. The report card is in.`,
        'good',
      );
      ctx.events.emit('phase.complete', { phase: 'operate' });
    }
  },
};
