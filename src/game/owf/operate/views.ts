// What the morning plan, the Ops desk's Health and Stores pages read: the desk's proposal
// with each turbine's work and what waiting costs (its € an hour until the next window), yesterday's handover; the
// warnings and what the monitoring caught; the jack-up, the large jobs waiting for her, and the shelf.
import type { SimContext } from '../../../libs/maritime/context';
import { CREW } from '../../../libs/maritime/components';
import { vesselOf } from '../../../libs/maritime/jobs/engine';
import { siteReq, turbineSites } from '../construct/helpers';
import { SCHEDULED, desk, workOrders } from './faults';
import { lossPerHour, teamable } from './desk';
import { proposeDay, type BoatProposal, type Morning } from './day';
import { accessStrip, deskView } from './queries';
import { forecastText } from './wear';
import { holdCost, largeParts, leadDays, wearOf } from './spares';
import { readyForJackup } from './jackup';
import { SMALL_KIT, type DayReport, type Hire, type ServiceOrder, type Warning, type WearStats } from './state';
import { airOf } from './air';
import { ops } from './books';
import { daylight, limitHs } from '../../../libs/maritime/env/conditions';
import { dateAt, hireRate, nightsKept, seasonOf, serviceProjection, techPool, techsOut } from './season';
import { calendarOf } from '../../../libs/maritime/env/calendar';

/** What changes the operations views besides the clock (an order, a warning, its state, a morning), as a key. */
export function opsRevision(ctx: SimContext): string {
  const D = desk(ctx),
    W = wearOf(ctx);

  return `${D.next}:${W.next}:${W.warnings.filter((w) => w.state !== 'closed').length}:${W.stats.inspections}:${D.awaiting}:${D.days.length}`;
}

/** A turbine with work a team could do today: what, how long, what it loses an hour, and what waiting costs. */
export interface PlanSite {
  id: string;
  name: string;
  what: string;
  orders: number;
  hours: number;
  techs: number;
  /** It has stopped (else minors, an inspection or an exchange: it runs). */
  stops: boolean;
  /** Only the summer campaigns' work (the service, the blades). */
  campaign: boolean;
  wind: number;
  lostPerHour: number;
  /** The next window after today (any boat: Beacon's or a crew boat's), and what it would lose until then (€). */
  next: number | null;
  nextLabel: string;
  waitCost: number;
}

/** Yesterday's handover, for the morning card. */
export interface HandoverView {
  from: string;
  by: DayReport['by'];
  boats: { name: string; planned: { name: string; done: boolean }[]; extra: string[]; held: boolean }[];
  done: number;
  lostMWh: number;
  lostEur: number;
  cost: number;
  backlog: number;
  down: number;
}

export interface MorningView extends Morning {
  date: string;
  sunrise: number;
  sunset: number;
  boats: BoatProposal[];
  sites: Record<string, PlanSite>;
  yesterday: HandoverView | null;
  floors: number[];
  floor: number;
}

/** The first run of four hours each class could work, after `from` (a crew boat by day), in the 72 h forecast. */
function nextWindows(ctx: SimContext, from: number) {
  const A = accessStrip(ctx, 72),
    first = (k: 'ctv' | 'sov') => {
      for (let i = 0; i + 4 <= A.length; i++)
        if (A[i].t >= from && A.slice(i, i + 4).every((a) => a[k] >= 0.7 && (k === 'sov' || a.day))) return A[i].t;

      return null;
    };

  return { ctv: first('ctv'), sov: first('sov') };
}

export function handoverView(ctx: SimContext, R: DayReport | undefined): HandoverView | null {
  if (!R) return null;

  const name = (id: string) => (ctx.store.get(id, CREW) ? vesselOf(ctx, id).name : id),
    site = (id: string) => siteReq(ctx, id).name,
    ids = [...new Set([...Object.keys(R.planned), ...Object.keys(R.visited), ...R.held])];

  return {
    from: ctx.calendar?.label(R.t0) ?? '',
    by: R.by,
    boats: ids.map((id) => {
      const P = R.planned[id] ?? [],
        V = R.visited[id] ?? [];

      return {
        name: name(id),
        planned: P.map((x) => ({ name: site(x), done: V.includes(x) })),
        extra: V.filter((x) => !P.includes(x)).map(site),
        held: R.held.includes(id),
      };
    }),
    done: Object.entries(R.done)
      .filter(([k]) => k !== 'reset')
      .reduce((a, [, n]) => a + n, 0),
    lostMWh: R.lostMWh,
    lostEur: R.lostEur,
    cost: R.cost,
    backlog: R.backlog,
    down: R.down,
  };
}

export function morningView(ctx: SimContext, M: Morning = proposeDay(ctx)): MorningView {
  const D = desk(ctx),
    K = ctx.content.operations.desk,
    lost = lossPerHour(ctx),
    W = nextWindows(ctx, D.dayNext),
    next = W.sov == null ? W.ctv : W.ctv == null ? W.sov : Math.min(W.sov, W.ctv),
    nextLabel =
      next == null
        ? 'none in 72 h'
        : `${ctx.calendar?.label(next) ?? ''} ${String(ctx.calendar?.date(next).hour ?? 0).padStart(2, '0')}:00`,
    sun = ctx.sun(),
    bySite = new Map<string, ReturnType<typeof workOrders>>();

  for (const f of workOrders(ctx)) if (teamable(ctx, f)) bySite.set(f.site, [...(bySite.get(f.site) ?? []), f]);

  const sites: Record<string, PlanSite> = {};

  for (const [id, fs] of bySite) {
    const stops = fs.some((f) => f.stops),
      lph = stops ? (lost.get(id) ?? 0) : 0;

    fs.sort((a, b) => Number(!!b.stops) - Number(!!a.stops));
    sites[id] = {
      id,
      name: siteReq(ctx, id).name,
      what: `${fs[0].kind}${fs.length > 1 ? ` and ${fs.length - 1} more` : ''}`,
      orders: fs.length,
      hours: fs.reduce((a, f) => a + (f.left ?? f.hours), 0),
      techs: Math.max(...fs.map((f) => f.techs ?? 2)),
      stops,
      campaign: fs.every((f) => SCHEDULED.has(f.cls ?? '')),
      wind: Math.min(...fs.map((f) => f.wind ?? 20)),
      lostPerHour: lph,
      next,
      nextLabel,
      waitCost: next == null ? lph * 72 : lph * (next - ctx.t),
    };
  }

  return {
    ...M,
    date: ctx.calendar?.label(ctx.t) ?? '',
    sunrise: sun.rise,
    sunset: sun.set,
    sites,
    yesterday: handoverView(ctx, D.days.at(-1)),
    floors: K.floors,
    floor: K.recall_at,
  };
}

/** A warning on the Health page. */
export interface WarningRow {
  id: string;
  site: string;
  name: string;
  part: string;
  source: Warning['source'];
  forecast: string;
  ageDays: number;
  state: string;
  confirmed: boolean;
  derated: boolean;
  watch: boolean;
  /** A large part (the jack-up's) or a small one (a team's). */
  large: boolean;
  outcome: 'right' | 'false' | null;
  end: string;
}

export interface HealthView {
  cms: boolean;
  sensitivity: 'sensitive' | 'calibrated';
  label: string;
  /** The monitoring's fee a year (€). */
  costYear: number;
  stats: WearStats;
  open: WarningRow[];
  closed: WarningRow[];
  /** Turbines derated now. */
  derated: number;
}

export function healthView(ctx: SimContext): HealthView {
  const W = wearOf(ctx),
    WD = ctx.content.operations.wear,
    M = WD.monitoring,
    n = Object.keys(W.parts).length;

  const row = (w: (typeof W.warnings)[number]): WarningRow => ({
    id: w.id,
    site: w.site,
    name: siteReq(ctx, w.site).name,
    part: w.part,
    source: w.source,
    forecast: forecastText(w, ctx.t),
    ageDays: (ctx.t - w.t) / 24,
    state:
      w.state === 'inspecting'
        ? 'an inspection on its way'
        : w.state === 'planned'
          ? `its exchange planned${w.order ? `: ${deskView(ctx).rows.find((r) => r.id === w.order)?.state ?? ''}` : ''}`
          : w.state === 'closed'
            ? w.end
            : w.confirmed
              ? 'confirmed by an inspection'
              : 'open',
    confirmed: w.confirmed,
    derated: w.derated,
    watch: w.watch,
    large: WD.parts[w.part]?.cls === 'large',
    outcome: w.outcome,
    end: w.end,
  });

  return {
    cms: W.cms,
    sensitivity: W.sensitivity,
    label: M.settings[W.sensitivity].label,
    costYear: W.cms ? M.cost_per_turbine_year * n : 0,
    stats: W.stats,
    // (the nearest failure first)
    open: W.warnings
      .filter((w) => w.state !== 'closed')
      .sort((a, b) => a.at + a.months * 730 - (b.at + b.months * 730))
      .map(row),
    closed: W.warnings
      .filter((w) => w.state === 'closed')
      .slice(-8)
      .reverse()
      .map(row),
    derated: Object.keys(W.parts).filter((id) => siteReq(ctx, id).derate).length,
  };
}

/** A part on the shelf. */
export interface ShelfRow {
  key: string;
  label: string;
  stock: number;
  incoming: number;
  /** When the next on order comes. */
  next: string | null;
  target: number;
  leadDays: number;
  holdYear: number;
}

export interface StoresView {
  jackup: string | null;
  /** The large jobs not yet in her queue: their part (due, or on the shelf), and how long they have waited. */
  waiting: {
    id: string;
    site: string;
    name: string;
    kind: string;
    part: string | null;
    ageDays: number;
    planned: boolean;
  }[];
  /** Jobs she could be booked for now, and why not if none. */
  ready: number;
  shelf: ShelfRow[];
  holdYear: number;
  stats: WearStats;
}

export function storesView(ctx: SimContext): StoresView {
  const W = wearOf(ctx),
    label = (t: number) => ctx.calendar?.label(t) ?? '';

  const shelf = [...largeParts(ctx), SMALL_KIT].map((key): ShelfRow => {
    const inc = W.incoming.filter((x) => x.part === key);

    return {
      key,
      label: key === SMALL_KIT ? 'small replacement kits' : key,
      stock: W.stock[key] ?? 0,
      incoming: inc.length,
      next: inc[0] ? label(inc[0].at) : null,
      target: W.target[key] ?? 0,
      leadDays: leadDays(ctx, key),
      holdYear: holdCost(ctx, key),
    };
  });

  return {
    jackup: deskView(ctx).jackup,
    waiting: workOrders(ctx)
      .filter((f) => f.cls === 'large' && f.by !== 'jackup')
      .map((f) => ({
        id: f.id,
        site: f.site,
        name: siteReq(ctx, f.site).name,
        kind: f.kind,
        part: f.partAt && f.partAt > ctx.t ? label(f.partAt) : null,
        ageDays: (ctx.t - f.t) / 24,
        planned: !!f.warning && !f.stops,
      })),
    ready: readyForJackup(ctx).length,
    shelf,
    holdYear: shelf.reduce((a, r) => a + r.stock * r.holdYear, 0),
    stats: W.stats,
  };
}

/** A week on the season board: its days a crew boat and Beacon could work (6 h of daylight within their
 *  limit, past days only), the campaigns' hours done, and the migration nights in it. */
export interface SeasonWeek {
  t0: number;
  label: string;
  past: boolean;
  ctvDays: number;
  sovDays: number;
  serviceH: number;
  bladeH: number;
  birds: number;
}

/** A turbine's row on the season board: the week its service was done (or under way), its blades as seen and the
 *  week, a repair due or done (the week). */
export interface SeasonRow {
  id: string;
  name: string;
  serviced: number | null;
  inService: boolean;
  blades: number | null;
  seenWeek: number | null;
  repair: 'due' | 'done' | null;
  repairedWeek: number | null;
  hint: number | null;
}

export interface SeasonView {
  /** The summer's span (1 April to 1 October), its weeks, the turbines. */
  from: number;
  to: number;
  weeks: SeasonWeek[];
  rows: SeasonRow[];
  /** The week we are in (-1 before the summer). */
  now: number;
  service: ReturnType<typeof serviceProjection> & {
    start: number;
    startLabel: string;
    deadlineLabel: string;
    endLabel: string | null;
    order: ServiceOrder;
    cheap: boolean;
    opened: boolean;
    closed: boolean;
    missed: number;
  };
  blades: {
    drones: number;
    dronesLabel: string;
    fly: boolean;
    opened: boolean;
    repairAt: number;
    safe: boolean;
    inspected: number;
    due: number;
    repaired: number;
    lostMWh: number;
    lostEur: number;
  };
  techs: {
    base: number;
    pool: number;
    out: number;
    hire: (Hire & { fromLabel: string; toLabel: string; cost: number; begun: boolean }) | null;
    offers: number[];
    /** The crew boat to charter with her team: her name, the team, her day rate (€). */
    boat: { name: string; techs: number; dayRate: number };
  };
  birds: { called: string[]; nights: number; hours: number; lostMWh: number };
  /** Dates the service could start on (ahead, before the deadline), and the hires' periods on offer (ahead). */
  starts: { t: number; label: string }[];
  periods: { from: number; to: number; label: string; rate: number }[];
}

export function seasonView(ctx: SimContext): SeasonView {
  const S = seasonOf(ctx),
    cal = calendarOf(ctx),
    O = ops(ctx),
    lim = ctx.content.rules.limits,
    from = dateAt(ctx, [4, 1]),
    to = dateAt(ctx, [10, 1], 0) > from ? dateAt(ctx, [10, 1]) : from + 183 * 24,
    nWeeks = Math.ceil((to - from) / 168),
    // (done before the summer: its first week)
    weekOf = (t: number | null) => (t == null ? null : Math.max(0, Math.min(nWeeks - 1, Math.floor((t - from) / 168)))),
    A = airOf(ctx);

  // the days each class could work, past days only (6 h of daylight within the limit)
  const workable = (t0: number, hs: number) => {
    let run = 0,
      best = 0;

    for (let h = 0; h < 24; h++) {
      const T = t0 + h,
        day = daylight(cal.date(T).hour, ctx.sun(T)) > 0.5,
        ok = day && ctx.weather.at(T).hs <= hs;

      run = ok ? run + 1 : 0;
      best = Math.max(best, run);
    }

    return best >= 6;
  };

  const sumFrom = (daily: readonly number[], since: number, t0: number) => {
    let x = 0;

    for (let d = 0; d < 7; d++) x += daily[Math.floor((t0 + d * 24 - since) / 24)] ?? 0;

    return x;
  };

  const weeks: SeasonWeek[] = [];

  for (let w = 0; w < nWeeks; w++) {
    const t0 = from + w * 168,
      past = t0 + 168 <= ctx.t;

    let ctvDays = 0,
      sovDays = 0;

    for (let d = 0; d < 7; d++) {
      const day0 = t0 + d * 24 - cal.date(t0).hour;

      if (day0 + 24 > ctx.t) break;
      ctvDays += Number(workable(day0, limitHs(lim.ctv_transfer, 'ctv_transfer')));
      sovDays += Number(workable(day0, limitHs(lim.w2w, 'w2w')));
    }

    weeks.push({
      t0,
      label: cal.label(t0),
      past,
      ctvDays,
      sovDays,
      serviceH: sumFrom(S.service.daily, S.service.start, t0),
      bladeH: sumFrom(S.blades.daily, S.blades.drones, t0),
      birds: nightsKept(ctx) ? A.nights.filter((n) => n.from >= t0 && n.from < t0 + 168).length : 0,
    });
  }

  const orders = workOrders(ctx);

  const rows = turbineSites(ctx)
    .filter((s) => s.live)
    .map((s): SeasonRow => {
      const b = S.blades.blades[s.id];

      return {
        id: s.id,
        name: s.name,
        serviced: weekOf(S.service.done[s.id] ?? null),
        inService: orders.some((f) => f.site === s.id && f.cls === 'service' && (f.left ?? 0) < f.hours - 1e-6),
        blades: b?.seen ?? null,
        seenWeek: weekOf(b?.seenT ?? null),
        repair: b?.repairedT === -1 ? 'due' : b?.repairedT != null ? 'done' : null,
        repairedWeek: b?.repairedT != null && b.repairedT >= 0 ? weekOf(b.repairedT) : null,
        hint: b && b.seenT == null && (s.erosion ?? 0) >= 0.02 ? Math.round((s.erosion ?? 0) * 100) : null,
      };
    });

  const P = serviceProjection(ctx),
    H = S.hire,
    T = ctx.content.operations.techs;

  const starts = [
    { t: ctx.t, label: 'now' },
    ...[
      [4, 1],
      [4, 15],
      [5, 1],
      [5, 15],
      [6, 1],
      [6, 15],
    ].map(([m, d]) => ({ t: dateAt(ctx, [m, d], 6), label: cal.label(dateAt(ctx, [m, d], 6)) })),
  ].filter((x) => x.t >= ctx.t - 1e-6 && x.t < S.service.deadline);

  const periods = [
    { a: [4, 1], b: [10, 1], label: 'April to September' },
    { a: [5, 1], b: [9, 1], label: 'May to August' },
    { a: [6, 1], b: [9, 1], label: 'June to August' },
    { a: [7, 1], b: [10, 1], label: 'July to September' },
  ].flatMap((p) => {
    const a = dateAt(ctx, [p.a[0], p.a[1]], 6),
      b = dateAt(ctx, [p.b[0], p.b[1]]),
      end = b > a ? b : b + 365 * 24; // (1 October: the season's end, the year after its start)

    return a > ctx.t ? [{ from: a, to: end, label: p.label, rate: hireRate(ctx, (a - ctx.t) / 24) }] : [];
  });

  return {
    from,
    to,
    weeks,
    rows,
    now: ctx.t < from ? -1 : Math.floor((ctx.t - from) / 168),
    service: {
      ...P,
      start: S.service.start,
      startLabel: cal.label(S.service.start),
      deadlineLabel: cal.label(S.service.deadline - 24),
      endLabel: P.end == null ? null : cal.label(P.end),
      order: S.service.order,
      cheap: S.service.cheap,
      opened: S.service.opened,
      closed: S.service.closed,
      missed: S.service.missed.length,
    },
    blades: {
      drones: S.blades.drones,
      dronesLabel: cal.label(S.blades.drones),
      fly: S.blades.fly,
      opened: S.blades.opened,
      repairAt: S.blades.repairAt,
      safe: S.blades.safe,
      inspected: S.stats.inspected,
      due: rows.filter((r) => r.repair === 'due').length,
      repaired: S.stats.repaired,
      lostMWh: O.energy.erosion,
      lostEur: O.value.erosion,
    },
    techs: {
      base: T.base,
      pool: techPool(ctx),
      out: techsOut(ctx),
      hire: H
        ? {
            ...H,
            fromLabel: cal.label(H.from),
            toLabel: cal.label(H.to - 1),
            cost: S.stats.contractorCost,
            begun: ctx.t >= H.from,
          }
        : null,
      offers: T.offers,
      boat: { name: T.boat.name, techs: T.boat.techs, dayRate: ctx.content.rules.vessels[T.boat.id]?.day_rate ?? 0 },
    },
    birds: {
      called: A.nights
        .filter((n) => S.called.includes(n.from) && n.from > ctx.t)
        .map((n) => `${cal.label(n.from)} night`),
      nights: S.stats.birdNights,
      hours: S.stats.birdHours,
      lostMWh: O.energy.birds,
    },
    starts,
    periods,
  };
}
