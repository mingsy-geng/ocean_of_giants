// What the Control Room reads (the read model for operations): the farm now, the farm strip (every turbine's
// state, output and what it is losing), the access strip (72 h of the sea and each vessel class's windows), the price
// strip (48 h, the negative hours marked), the Ops desk (its standing orders and what they did, the work orders, the
// boats and the jack-up), and the report card (availability three ways, the energy waterfall, the faults' losses by
// class and by stage, the money, month by month, the fleet, the desk).
import type { SimContext } from '../../../libs/maritime/context';
import type { DeskOrders, FaultClass } from '../content';
import { CREW, FARM, VESSEL } from '../../../libs/maritime/components';
import { IEA15 } from '../../../libs/maritime/env/wakes';
import { daylight } from '../../../libs/maritime/env/conditions';
import { hourOf } from '../../../libs/maritime/journal';
import type { Fault } from '../construct/state';
import { siteReq, turbineSites } from '../construct/helpers';
import { vesselOf } from '../../../libs/maritime/jobs/engine';
import { costLines, farmMW, ops, totalOpsCost, yearEnd } from './books';
import { marketOf } from './market';
import { allRunning } from './wakes';
import { CLASSES, desk, stageOf, workOrders, type OrderStage } from './faults';
import { JACKUP } from './jackup';
import type { DeskStats, EnergyBooks, FleetDays, LossBooks, MonthBooks, SeasonStats, WearStats } from './state';
import { opsBoats, seasonOf } from './season';
import { waitsForPart, wearOf } from './spares';
import { storyOf } from './story';
import { forecastText } from './wear';
import { crisesReport, type CrisesReport } from './crisisviews';
import { fleetView, type FleetView } from './fleetviews';
import { safetyReport, type SafetyReport } from './safety';
import { calendarOf } from '../../../libs/maritime/env/calendar';
import { found } from '../../../kernel';

/** The farm now, for the ribbon. */
export interface OpsNow {
  date: string;
  sunrise: number;
  sunset: number;
  mw: number;
  ratedMW: number;
  /** The farm's wake loss now (all running), 0..1. */
  wakeLoss: number;
  running: number;
  turbines: number;
  faulted: number;
  /** €/MWh, and whether it is below zero (the farm stopped). */
  price: number;
  negative: boolean;
  /** The farm stopped for the price (the desk's order): below zero and told to run on, it runs. */
  curtailed: boolean;
  /** What the stopped turbines lose an hour (€, at the strike; nothing while the price is below zero). */
  lostPerHour: number;
  /** The export short (a circuit or a transformer out): the MW it holds back now, and their € an hour. */
  gridMW: number;
  gridPerHour: number;
  revenue: number;
  costs: number;
  /** Time-based availability so far. */
  availability: number;
  /** Days run, of the scenario's. */
  day: number;
  days: number;
  done: boolean;
}

export { costLines, totalOpsCost };

export function opsNow(ctx: SimContext): OpsNow {
  const O = ops(ctx),
    cal = calendarOf(ctx),
    sun = ctx.sun(),
    sites = turbineSites(ctx).filter((s) => s.live),
    strike = ctx.content.operations.contract.strike_eur,
    elec = ctx.content.operations.electrical_loss,
    price = marketOf(ctx).at(ctx.t),
    pot = allRunning(ctx),
    all = turbineSites(ctx);

  const lost = all.reduce((a, s, i) => a + (s.live && !s.run && s.stopped !== 'price' ? pot[i] : 0), 0),
    gridMW = sites.reduce((a, s) => a + (s.run ? (s.lossG ?? 0) : 0), 0);

  return {
    date: cal.label(ctx.t),
    sunrise: sun.rise,
    sunset: sun.set,
    mw: sites.reduce((a, s) => a + (s.run ? (s.p ?? 0) : 0), 0),
    ratedMW: farmMW(ctx),
    wakeLoss: ctx.store.resource(FARM).loss,
    running: sites.filter((s) => s.run).length,
    turbines: sites.length,
    faulted: sites.filter((s) => s.fault).length,
    price,
    negative: price < 0,
    curtailed: O.curtailed,
    lostPerHour: price < 0 ? 0 : lost * (1 - elec) * strike,
    gridMW,
    gridPerHour: price < 0 ? 0 : gridMW * (1 - elec) * strike,
    revenue: O.money.revenue,
    costs: totalOpsCost(ctx),
    availability: O.hours.turbine ? O.hours.available / O.hours.turbine : 1,
    day: Math.floor((ctx.t - O.t0) / 24) + 1,
    days: Math.round((yearEnd(ctx) - O.t0) / 24),
    done: O.done,
  };
}

/** A turbine on the farm strip: running; tripped (the desk resetting it); down and waiting, a team planned, a team
 *  at work, waiting for the jack-up; stopped for the price; or stopped for a team's work on a minor. */
export type StripState =
  'run' | 'reset' | 'fault' | 'planned' | 'work' | 'jackup' | 'price' | 'birds' | 'cable' | 'stopped';

export interface StripTurbine {
  id: string;
  name: string;
  q: number;
  r: number;
  /** Where it stands, in hex cells from the OSS (a farm the player drew stands off the cells' centres). */
  at: { x: number; z: number };
  state: StripState;
  mw: number;
  /** What it would make running (MW), and what it loses an hour stopped (€). */
  potential: number;
  lostPerHour: number;
  why: string | null;
  /** The vessel whose team is on it, if any. */
  crew: string | null;
  /** Its open orders that let it run (minors), and its trips this week. */
  minors: number;
  trips: number;
  /** A warning open on one of its parts (what the monitoring says), and derated to spare it. */
  warning: string | null;
  derated: boolean;
  /** Its blades as the last drone saw them (category), and SCADA's hint of an eroded edge unseen (the
   *  share of power it is short of its neighbours, ~); its annual service done. */
  blades: number | null;
  hint: number | null;
  serviced: boolean;
}

const STAGE_STATE: Record<OrderStage, StripState> = {
  reset: 'reset',
  waiting: 'fault',
  planned: 'planned',
  work: 'work',
  jackup: 'jackup',
};

export function farmStrip(ctx: SimContext): StripTurbine[] {
  const strike = ctx.content.operations.contract.strike_eur,
    elec = ctx.content.operations.electrical_loss,
    neg = marketOf(ctx).at(ctx.t) < 0,
    pot = allRunning(ctx),
    D = desk(ctx),
    orders = workOrders(ctx),
    warned = new Map(
      wearOf(ctx)
        .warnings.filter((w) => w.state !== 'closed')
        .map((w) => [w.site, `the ${w.part}: ${forecastText(w, ctx.t)}`]),
    );

  const season = seasonOf(ctx);

  return turbineSites(ctx).map((s, i) => {
    const b = season.blades.blades[s.id],
      f = s.fault ? orders.find((x) => x.id === s.fault) : undefined,
      up = D.visits.find((v) => v.site === s.id && v.state === 'up');

    const state: StripState = s.run
      ? 'run'
      : f
        ? STAGE_STATE[stageOf(ctx, f)]
        : s.stopped === 'price'
          ? 'price'
          : s.stopped === 'birds'
            ? 'birds'
            : s.stopped === 'cable'
              ? 'cable'
              : s.stopped === 'work'
                ? 'work'
                : 'stopped';

    return {
      id: s.id,
      at: { x: s.x / ctx.size, z: s.z / ctx.size },
      name: s.name,
      q: s.q ?? 0,
      r: s.r ?? 0,
      state,
      mw: s.run ? (s.p ?? 0) : 0,
      potential: pot[i],
      lostPerHour: state === 'run' || state === 'price' || state === 'birds' || neg ? 0 : pot[i] * (1 - elec) * strike,
      why: f
        ? `${f.kind}: ${orderState(ctx, f)}`
        : state === 'price'
          ? 'stopped: the price is below zero'
          : state === 'birds'
            ? 'idling for a migration night (the consent)'
            : state === 'cable'
              ? 'its array cable has failed: off until it is repaired'
              : null,
      crew: up?.crew || null,
      minors: orders.filter((x) => x.site === s.id && !x.stops && x.cls).length,
      trips: D.trips[s.id]?.length ?? 0,
      warning: warned.get(s.id) ?? null,
      derated: !!s.derate,
      blades: b?.seen ?? null,
      hint: b && b.seenT == null && (s.erosion ?? 0) >= 0.02 ? Math.round((s.erosion ?? 0) * 100) : null,
      serviced: season.service.done[s.id] != null,
    };
  });
}

/** Where an order stands, in words: "resetting from shore (try 2 of 2)", "Swift's team on it"... */
export function orderState(ctx: SimContext, f: Fault): string {
  const D = desk(ctx),
    O = D.orders,
    J = D.jackup,
    JD = ctx.content.operations.jackup,
    vessel = (id: string) => (ctx.store.get(id, CREW) ? vesselOf(ctx, id).name : id);

  if (f.cls === 'reset') return `resetting from shore (try ${(f.resets ?? 0) + 1} of ${O.resets})`;

  const part = waitsForPart(ctx, f)
    ? `, its part due ${ctx.calendar?.label(found(f.partAt, `order ${f.id}'s part`)) ?? ''}`
    : '';

  if (f.by === 'oem') return 'the OEM’s exchange: its own jack-up';

  if (f.cls === 'large') {
    const planned = f.warning && !f.stops ? 'exchange planned: ' : '';

    if (!J || f.by !== 'jackup') return `${planned}waiting for ${JD.name} (not booked)${part}`;

    if (J.state === 'booked')
      return `${planned}waiting for ${JD.name} (due ${ctx.calendar?.label(J.arriveT) ?? ''})${part}`;

    if (J.current !== f.id) return part ? `${JD.name} in the field${part}` : `next for ${JD.name}`;

    const c = ctx.store.get(JACKUP, CREW),
      st = c?.plan[c.i];

    return st?.type === 'ops.exchange' && c?.state === 'working' ? `${JD.name} at work` : `${JD.name} on her way to it`;
  }

  const v = D.visits.find((x) => x.orders.includes(f.id));

  if (v)
    return v.state === 'up'
      ? `${vessel(v.crew)}'s team on it${v.recall ? ', called back' : ''}`
      : `${vessel(v.crew)} to go`;

  if (part) return `waiting${part}`;

  if (ctx.weather.at(ctx.t).hook > (f.wind ?? 99)) return `waiting: the wind is over its ${f.wind} m/s`;

  if (f.warning)
    return f.inspect
      ? 'an inspection you asked for: waiting for a boat'
      : 'an exchange you asked for: waiting for a boat';

  if (f.bulletin) return 'the OEM’s bulletin: waiting for a boat';

  if (f.stops) return 'waiting for a boat';
  const n = workOrders(ctx).filter((x) => x.site === f.site && !x.stops && x.cls).length;

  return O.bundleCount > 1 && n < O.bundleCount && ctx.t - f.t < O.bundleDays * 24
    ? `running on, to bundle (${n} of ${O.bundleCount}, or ${O.bundleDays} days)`
    : 'running on, waiting for a boat';
}

/** A work order, for the desk's list. */
export interface OrderRow {
  id: string;
  site: string;
  name: string;
  cls: FaultClass;
  label: string;
  kind: string;
  /** Hours of work left (of all), the technicians, whether it has stopped the turbine. */
  left: number;
  hours: number;
  techs: number;
  stops: boolean;
  /** Hours since it came in. */
  age: number;
  stage: OrderStage;
  state: string;
  /** What its turbine loses an hour (€; nothing for a minor, or below zero). */
  lostPerHour: number;
}

/** The Ops desk: its standing orders and what they did, the backlog (the most at stake first), the boats. */
export interface DeskView {
  orders: DeskOrders;
  stats: DeskStats;
  rows: OrderRow[];
  boats: { id: string; name: string; line: string }[];
  jackup: string | null;
  /** Hours stopped below zero this year. */
  curtailedH: number;
}

export function deskView(ctx: SimContext): DeskView {
  const D = desk(ctx),
    F = ctx.content.operations.faults.classes,
    strip = new Map(farmStrip(ctx).map((t) => [t.id, t]));

  const rows = workOrders(ctx)
    .filter((f) => f.cls)
    .map((f): OrderRow => {
      const s = siteReq(ctx, f.site);

      return {
        id: f.id,
        site: s.id,
        name: s.name,
        cls: found(f.cls, `order ${f.id}'s class`),
        label: F[found(f.cls, `order ${f.id}'s class`)].label,
        kind: f.kind,
        left: f.left ?? f.hours,
        hours: f.hours,
        techs: f.techs ?? 0,
        stops: !!f.stops,
        age: ctx.t - f.t,
        stage: stageOf(ctx, f),
        state: orderState(ctx, f),
        lostPerHour: f.stops && s.fault === f.id ? (strip.get(s.id)?.lostPerHour ?? 0) : 0,
      };
    })
    .sort((a, b) => b.lostPerHour - a.lostPerHour || Number(b.stops) - Number(a.stops) || b.age - a.age);

  const boats = opsBoats(ctx).flatMap((id) => {
    const c = ctx.store.get(id, CREW);

    if (!c) return [];

    const ups = D.visits.filter((v) => v.crew === id && v.state === 'up').length,
      planned = D.visits.filter((v) => v.crew === id && v.state === 'planned').length,
      st = c.plan[c.i];

    const line = ups
      ? `${ups} team${ups > 1 ? 's' : ''} out${planned ? `, ${planned} to drop` : ''}${st ? ` · ${st.short || st.label}` : ''}`
      : planned
        ? `${planned} team${planned > 1 ? 's' : ''} to drop${st ? ` · ${st.short || st.label}` : ''}`
        : st
          ? st.label
          : c.why || 'on call';

    return [{ id, name: vesselOf(ctx, id).name, line }];
  });

  const J = D.jackup,
    JD = ctx.content.operations.jackup;

  const at = J?.current ? workOrders(ctx).find((f) => f.id === J.current)?.site : undefined;

  const jackup = !J
    ? null
    : J.state === 'booked'
      ? `${JD.name} booked, due ${ctx.calendar?.label(J.arriveT) ?? ''} (${J.queue.length} waiting)`
      : J.state === 'home'
        ? `${JD.name} going home, her charter done`
        : `${JD.name} in the field${at ? ` at ${siteReq(ctx, at).name}` : ''}${J.queue.length ? `, ${J.queue.length} more` : ''}`;

  return { orders: D.orders, stats: D.stats, rows, boats, jackup, curtailedH: ops(ctx).hours.negative };
}

/** An hour on the access strip: the sea and the wind forecast, and each class's chance of working in it. */
export interface AccessHour {
  t: number;
  hs: number;
  h10: number;
  h90: number;
  wind: number;
  day: boolean;
  /** The chance a crew boat can transfer (Hs 1.5 by day, 1.2 by night), and Beacon's gangway (Hs 3). */
  ctv: number;
  sov: number;
}

export function accessStrip(ctx: SimContext, hours = 72): AccessHour[] {
  const W = ctx.weather,
    L = ctx.content.rules.limits,
    out: AccessHour[] = [],
    t0 = Math.floor(ctx.t);

  for (let T = t0; T < t0 + hours; T++) {
    const fc = W.forecast(T, ctx.t),
      day = daylight(hourOf(ctx, T), ctx.sun(T)) > 0.5,
      k = 1.2816 * fc.sdLnH;

    out.push({
      t: T,
      hs: fc.hs,
      h10: fc.hs * Math.exp(-k),
      h90: fc.hs * Math.exp(k),
      wind: fc.hook,
      day,
      ctv: W.pWithin(T, ctx.t, day ? L.ctv_transfer : L.ctv_transfer_night),
      sov: W.pWithin(T, ctx.t, L.w2w),
    });
  }

  return out;
}

/** An hour on the price strip: the price (€/MWh), known (the auction's) or expected (the wind forecast's). */
export interface PriceHour {
  t: number;
  price: number;
  known: boolean;
}

export function priceStrip(ctx: SimContext, hours = 48): PriceHour[] {
  const M = marketOf(ctx),
    t0 = Math.floor(ctx.t),
    out: PriceHour[] = [];

  for (let T = t0; T < t0 + hours; T++) out.push({ t: T, ...M.seen(T, ctx.t) });

  return out;
}

/** A step of the energy waterfall: from the wind's potential to what was sold. */
export interface WaterfallStep {
  key: keyof EnergyBooks;
  label: string;
  mwh: number;
  /** What it was worth (€; for the losses, the revenue they cost). */
  eur: number | null;
  why: string;
}

/** The report card for the year so far (or a month's books, by index). */
export interface ReportCard {
  from: string;
  to: string;
  days: number;
  done: boolean;
  ratedMW: number;
  /** Availability three ways: time-based, energy-based (production-based), market-based. */
  availability: { time: number; energy: number; market: number };
  capacityFactor: number;
  waterfall: WaterfallStep[];
  revenue: number;
  costs: Record<string, number>;
  cost: number;
  net: number;
  perMW: number;
  /** € of O&M per MWh sold. */
  perMWh: number;
  negativeHours: number;
  negativeRuns: number;
  cutoutHours: number;
  faults: number;
  months: MonthRow[];
  fleet: (FleetDays & { id: string; name: string })[];
  /** The faults' losses by class and by where the work stood. */
  lostByClass: LossRow[];
  lostByStage: LossRow[];
  /** What the desk did; what the monitoring caught, the parts' waits; the storyteller. */
  desk: DeskStats;
  wear: WearStats;
  story: string;
  /** The summer: the services done and missed, the blades inspected and repaired, the nights idled,
   *  the contractors. */
  season: SeasonStats & { serviced: number; missed: number; turbines: number };
  /** Teams put on turbines per turbine a year (SPARTA's transfers: ~72 with the scheduled work), and the summer
   *  half's against the winter's (SPARTA: ~3×). */
  transfersPerTurbineYear: number;
  summerWinter: number;
  /** The crises: the cables, the export, lightning, storms, the serial defect; the warranty card. */
  crises: CrisesReport;
  /** The safety log; the fleet's charters. */
  safety: SafetyReport;
  charters: FleetView;
}

/** A loss by a key: MWh, and what it cost (€ at the strike). */
export interface LossRow {
  key: string;
  label: string;
  mwh: number;
  eur: number;
}

export interface MonthRow {
  key: string;
  month: number;
  year: number;
  exportedMWh: number;
  revenue: number;
  costs: number;
  availability: number;
  lostFaultsMWh: number;
  lostFaultsEur: number;
  curtailedMWh: number;
  negativeH: number;
  capacityFactor: number;
  meanHs: number;
  meanWind: number;
  /** Shares of the month's hours a crew boat and Beacon could work. */
  ctv: number;
  sov: number;
  /** Teams put on turbines. */
  drops: number;
}

function monthRow(ctx: SimContext, m: MonthBooks): MonthRow {
  const MW = farmMW(ctx);

  return {
    key: m.key,
    month: m.month,
    year: m.year,
    exportedMWh: m.energy.exported,
    revenue: m.revenue,
    costs: m.costs,
    availability: m.turbineH ? m.availableH / m.turbineH : 1,
    lostFaultsMWh: m.energy.faults,
    lostFaultsEur: m.value.faults,
    curtailedMWh: m.energy.price,
    negativeH: m.negativeH,
    capacityFactor: m.hours ? m.energy.exported / (MW * m.hours) : 0,
    meanHs: m.hours ? m.hsSum / m.hours : 0,
    meanWind: m.hours ? m.windSum / m.hours : 0,
    ctv: m.hours ? m.ctvH / m.hours : 0,
    sov: m.hours ? m.sovH / m.hours : 0,
    drops: m.drops,
  };
}

export function reportCard(ctx: SimContext): ReportCard {
  const O = ops(ctx),
    E = O.energy,
    V = O.value,
    strike = ctx.content.operations.contract.strike_eur,
    elec = ctx.content.operations.electrical_loss,
    MW = farmMW(ctx),
    hours = Math.max(1e-9, ctx.t - O.t0),
    costs = costLines(ctx),
    cost = Object.values(costs).reduce((a, b) => a + b, 0);

  const worth = (mwh: number) => mwh * (1 - elec) * strike;

  const waterfall: WaterfallStep[] = [
    {
      key: 'gross',
      label: 'The wind’s potential',
      mwh: E.gross,
      eur: worth(E.gross),
      why: 'every turbine on its power curve at the free-stream wind',
    },
    { key: 'wake', label: 'Wakes', mwh: -E.wake, eur: null, why: 'the turbines’ wakes on each other (the farm’s own)' },
    {
      key: 'faults',
      label: 'Faults',
      mwh: -E.faults,
      eur: -V.faults,
      why: 'turbines stopped by a fault: a trip until the desk reset it, a work order until a team (or the jack-up) finished it',
    },
    {
      key: 'stops',
      label: 'Stopped for work',
      mwh: -E.stops,
      eur: -V.stops,
      why: 'running turbines stopped while a team worked on their minors',
    },
    {
      key: 'derate',
      label: 'Derated',
      mwh: -E.derate,
      eur: -V.derate,
      why: 'turbines derated to spare a warned part (their power capped)',
    },
    {
      key: 'erosion',
      label: 'Blade erosion',
      mwh: -E.erosion,
      eur: -V.erosion,
      why: 'the blades’ leading edges, eroded by rain at tip speed (a drone sees how far; a repair wins it back)',
    },
    {
      key: 'birds',
      label: 'Migration nights',
      mwh: -E.birds,
      eur: -V.birds,
      why: 'the farm idled for migrating birds on the nights the forecast called (the consent’s: unpaid)',
    },
    {
      key: 'grid',
      label: 'The export short',
      mwh: -E.grid,
      eur: -V.grid,
      why: 'an export circuit (the OFTO’s) or a transformer out: every turbine turned down to what the rest could carry',
    },
    {
      key: 'price',
      label: 'Negative prices',
      mwh: -E.price,
      eur: 0,
      why: 'the farm stopped while the price was below zero: the contract pays nothing then, so it cost nothing',
    },
    {
      key: 'electrical',
      label: 'Electrical losses',
      mwh: -E.electrical,
      eur: null,
      why: 'the array, the substation and the export cable',
    },
    {
      key: 'exported',
      label: 'Sold',
      mwh: E.exported,
      eur: O.money.revenue,
      why: 'at the strike price in every hour the price was not below zero',
    },
  ];

  const crewName = (id: string) => ctx.store.get(id, VESSEL)?.name ?? id;

  const cal = calendarOf(ctx),
    D = desk(ctx),
    F = ctx.content.operations.faults.classes;

  // the teams put on turbines in the summer half (April to September) against the winter's
  const half = (warm: boolean) =>
    O.months.filter((m) => (m.month >= 4 && m.month <= 9) === warm).reduce((a, m) => a + m.drops, 0);

  const summer = half(true),
    winter = half(false);

  return {
    from: cal.label(O.t0),
    to: cal.label(ctx.t),
    days: Math.max(0, ctx.t - O.t0) / 24, // (hours is kept off zero for the rates)
    done: O.done,
    ratedMW: MW,
    availability: {
      time: O.hours.turbine ? O.hours.available / O.hours.turbine : 1,
      energy: E.potential ? 1 - (E.faults + E.stops + E.derate) / E.potential : 1,
      market: V.potential ? 1 - (V.faults + V.stops + V.derate) / V.potential : 1,
    },
    capacityFactor: E.exported / (MW * hours),
    waterfall,
    revenue: O.money.revenue,
    costs,
    cost,
    net: O.money.revenue - cost,
    perMW: (cost / MW) * (8760 / hours),
    perMWh: E.exported ? cost / E.exported : 0,
    negativeHours: O.hours.negative,
    negativeRuns: O.hours.negativeRuns,
    cutoutHours: O.hours.cutout,
    faults: Object.values(D.stats.opened).reduce((a, b) => a + b, 0),
    months: O.months.map((m) => monthRow(ctx, m)),
    fleet: Object.entries(O.fleet).map(([id, f]) => ({ id, name: crewName(id), ...f })),
    lostByClass: lossRows(O.byClass, [...CLASSES, 'drone', 'blade', 'cable'], (k) =>
      k === 'cable' ? 'Array cables (ours)' : F[k].label,
    ).filter((r) => r.mwh > 0 || CLASSES.some((c) => c === r.key)),
    lostByStage: lossRows(O.byStage, STAGES, (k) => STAGE_LABEL[k]),
    desk: D.stats,
    wear: wearOf(ctx).stats,
    story: storyOf(ctx).name,
    season: {
      ...seasonOf(ctx).stats,
      serviced: Object.keys(seasonOf(ctx).service.done).length,
      missed: seasonOf(ctx).service.missed.length,
      turbines: turbineSites(ctx).filter((s) => s.live).length,
    },
    transfersPerTurbineYear: (D.stats.drops / Math.max(1, turbineSites(ctx).length)) * (8760 / hours),
    summerWinter: winter ? summer / winter : 0,
    crises: crisesReport(ctx),
    safety: safetyReport(ctx),
    charters: fleetView(ctx),
  };
}

const STAGES: readonly (OrderStage | 'cable')[] = ['reset', 'waiting', 'planned', 'work', 'jackup', 'cable'];

const STAGE_LABEL: Record<OrderStage | 'cable', string> = {
  cable: 'A cable fault and its repair chain',
  reset: 'Tripped, the desk resetting',
  waiting: 'Waiting for a boat or the weather',
  planned: 'A team on its way',
  work: 'A team at work',
  jackup: 'Waiting for the jack-up, and her work',
};

function lossRows<K extends string>(L: LossBooks, keys: readonly K[], label: (k: K) => string): LossRow[] {
  return keys.map((k) => ({ key: k, label: label(k), mwh: L.mwh[k] ?? 0, eur: L.eur[k] ?? 0 }));
}

/** A turbine's rated power (MW), for the views. */
export const turbineRated = (ctx: SimContext): number => (ctx.wakeOpts.turbine ?? IEA15).rated;
