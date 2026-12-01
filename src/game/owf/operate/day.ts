// The morning plan. Operations run on days:
// at 06:00 the desk proposes the day (each boat's turbines, the most at stake first, as it would plan them), and you
// sign it as it is or change it: a turbine onto another boat or off the plan until tomorrow, a boat held in port,
// her floor (how close to her limit she lets the sea come before calling her teams back). While you plan, the boats
// wait. A morning with nothing to decide is quiet (no boat can go; or the desk's plan takes all the work there is,
// the forecast is clear, and no warning or jack-up waits on you): the game can skip it, the desk signing for you.
// Each day's handover, from one morning to the next, sets what was planned against what was done: the visits, the
// orders finished, the energy lost and the money spent, the backlog carried forward.
import type { SimContext, SimSystem } from '../../../libs/maritime/context';
import { CREW, type Crew } from '../../../libs/maritime/components';
import { vesselOf, wx } from '../../../libs/maritime/jobs/engine';
import { siteReq } from '../construct/helpers';
import { operating } from '../session/phase';
import { ops, totalOpsCost } from './books';
import { desk, workOrders } from './faults';
import { boatPlan, canStart, proposeRun, teamable, transferHs } from './desk';
import { quietWeek } from './story';
import { marketOf } from './market';
import { airOf } from './air';
import { readyForJackup } from './jackup';
import { crisesOf } from './crises';
import { safetyOf } from './safety';
import { nightsKept, opsBoats, seasonOf, serviceProjection } from './season';
import { wearOf } from './spares';
import type { BoatPlan, DayLog, DayPlan, DayReport } from './state';
import { calendarOf } from '../../../libs/maritime/env/calendar';

/** A boat in the morning's proposal. */
export interface BoatProposal {
  id: string;
  name: string;
  role: string;
  /** The turbines the desk would send her to, in her order; her technicians and her limit; the run's hours. */
  sites: string[];
  techs: number;
  cap: number;
  hours: number;
  /** The chance the sea lets her start (a crew boat when she can leave, Beacon now), and that it holds for her run. */
  start: number;
  run: number;
  /** Where she is (in port, out with teams, away for a crew change...). */
  now: string;
  /** She can't be planned today (off hire, away). */
  out: boolean;
}

/** The morning: what the desk proposes, and whether there is anything to decide. */
export interface Morning extends Call {
  t: number;
  boats: BoatProposal[];
  /** Turbines with work a team could do now, none of the boats taking it today (by the proposal). */
  left: string[];
}

/** The plan hour's time on or after t. */
export function nextPlanTime(ctx: SimContext, t: number): number {
  const ph = ctx.content.operations.desk.plan_hour,
    cal = calendarOf(ctx),
    d = cal.date(t),
    plan = t - d.hour + ph;

  return plan >= t - 1e-6 ? plan : plan + 24;
}

const fleetCrews = (ctx: SimContext): Crew[] =>
  opsBoats(ctx).flatMap((id) => {
    const c = ctx.store.get(id, CREW);

    return c && (c.role === 'ctv' || c.role === 'sov') ? [c] : [];
  });

/** When a crew boat may leave today (from the plan hour, and an hour before sunrise). */
function departs(ctx: SimContext): number {
  const K = ctx.content.operations.desk,
    cal = calendarOf(ctx),
    d = cal.date(ctx.t);

  return ctx.t - d.hour + Math.max(K.plan_hour, ctx.sun().rise - K.depart_before_sunrise_h);
}

/** Today's hours (from now to 18:00) the day-ahead auction has below zero. */
export function negativeToday(ctx: SimContext): number[] {
  const M = marketOf(ctx),
    cal = calendarOf(ctx),
    end = ctx.t - cal.date(ctx.t).hour + 18,
    out: number[] = [];

  for (let T = Math.ceil(ctx.t); T < end; T++) {
    const p = M.seen(T, ctx.t);

    if (p.known && p.price < 0) out.push(T);
  }

  return out;
}

/** The desk's proposal for the day: each boat's run as it would plan it now (the first takes the best). */
export function proposeDay(ctx: SimContext): Morning {
  const D = desk(ctx),
    K = ctx.content.operations.desk,
    taken = new Set<string>(),
    boats: BoatProposal[] = [];

  for (const c of fleetCrews(ctx)) {
    const a = vesselOf(ctx, c),
      sov = c.role === 'sov',
      ups = D.visits.filter((v) => v.crew === c.id && v.state !== 'down');

    const now = !c.onHire
      ? 'off hire'
      : c.away
        ? 'away (a crew change)'
        : ups.length
          ? `out, ${ups.length} team${ups.length > 1 ? 's' : ''} with her`
          : a.alongside
            ? 'in port'
            : sov
              ? 'on station'
              : 'at sea';

    // her start: a crew boat's when she may leave, Beacon's now
    const out = !c.onHire || !!c.away,
      t0 = sov ? ctx.t : Math.max(ctx.t, departs(ctx)),
      lim = { hs: transferHs(ctx, c, t0 + 1) },
      start = out ? 0 : sov ? canStart(ctx, c) : ctx.weather.windowConfidence(t0 + 0.5, 1, ctx.t, lim);

    // (a boat the sea won't let start gets nothing: the others take it)
    const run = out || start < 0.5 ? null : proposeRun(ctx, c, taken);

    for (const x of run?.chosen ?? []) taken.add(x.site.id);

    boats.push({
      id: c.id,
      name: a.name,
      role: c.role,
      sites: run?.chosen.map((x) => x.site.id) ?? [],
      techs: run?.techs ?? 0,
      cap: sov ? K.sov_techs : K.ctv_techs,
      hours: run?.hours ?? 0,
      start,
      run: run ? ctx.weather.windowConfidence(t0 + 0.5, Math.max(1, run.hours - 1), ctx.t, lim) : 0,
      now,
      out,
    });
  }

  const left = [
    ...new Set(
      workOrders(ctx)
        .filter((f) => teamable(ctx, f) && (f.stops || f.warning) && !taken.has(f.site))
        .map((f) => f.site),
    ),
  ];

  return { t: ctx.t, boats, left, ...call(ctx, boats, left) };
}

/** A morning's call: nothing to decide (quiet), or something; and why. */
interface Call {
  quiet: boolean;
  reasons: string[];
}

/** Whether the morning has anything to decide, and why (or why not). */
function call(ctx: SimContext, boats: BoatProposal[], left: string[]): Call {
  const D = desk(ctx),
    W = wearOf(ctx),
    go = boats.filter((b) => b.sites.length && b.start >= 0.5),
    reasons: string[] = [];

  const lastPlan = D.days.at(-1)?.t0 ?? ops(ctx).t0;

  // new warnings since the last plan; a large job the desk's booking order is holding (the jack-up is yours to book)
  const fresh = W.warnings.filter((w) => w.state !== 'closed' && w.t >= lastPlan - 1e-6 && !w.watch);

  if (fresh.length)
    reasons.push(
      `${fresh.length === 1 ? 'a new warning' : `${fresh.length} new warnings`}: ${fresh.map((w) => `${siteReq(ctx, w.site).name} ${w.part}`).join(', ')}`,
    );

  // (a large job the jack-up could take: its part in for her)
  const large = readyForJackup(ctx);

  if (large.length && !D.jackup)
    reasons.push(`${large.length} large replacement${large.length > 1 ? 's' : ''} for the jack-up, not booked`);

  reasons.push(...summer(ctx, go.length > 0), ...crises(ctx, lastPlan));

  if (go.length) {
    // (a squeeze worth a look when a turbine in it went down since the last plan: the rest were decided then)
    const seen = new Set(D.seen),
      stopped = (id: string, sinceLast = false) =>
        workOrders(ctx).some((f) => f.site === id && f.stops && (!sinceLast || !seen.has(f.id))),
      downLeft = left.filter((id) => stopped(id)).length;

    if (left.some((id) => stopped(id, true)))
      reasons.push(`${downLeft} turbine${downLeft > 1 ? 's' : ''} down that the boats can't all take today`);

    // (a marginal run matters when a stopped turbine rides on it)
    for (const b of go)
      if (b.run < 0.8 && b.sites.some((id) => stopped(id)))
        reasons.push(`${b.name}'s run is marginal (${Math.round(b.run * 100)}% the sea holds for it)`);

    const idle = ctx.t - D.lastRun;

    if (idle >= 48 && go.some((b) => b.role === 'ctv'))
      reasons.push(`the first window for the crew boats in ${Math.floor(idle / 24)} days`);

    // the price below zero today in the boats' hours, minors waiting: stop-work is free then
    const neg = negativeToday(ctx),
      minors = new Set(
        workOrders(ctx)
          .filter((f) => teamable(ctx, f) && !f.stops)
          .map((f) => f.site),
      );

    if (neg.length && minors.size)
      reasons.push(
        `the price is below zero today from ${String(calendarOf(ctx).date(neg[0]).hour).padStart(2, '0')}:00 (${neg.length} h), and ${minors.size} running turbine${minors.size > 1 ? 's have' : ' has'} work waiting (minors, the service): stopping them then costs nothing`,
      );
  }

  if (reasons.length) return { quiet: false, reasons };

  const down = workOrders(ctx).filter((f) => f.stops && f.cls !== 'reset').length,
    w = wx(ctx);

  return {
    quiet: true,
    reasons: [
      !down && !go.length
        ? 'every turbine is running and nothing is due'
        : !go.length
          ? `no boat can go (Hs ${w.hs.toFixed(1)} m)`
          : 'the desk’s plan takes all the work, and the forecast is clear',
    ],
  };
}

/** The summer's reasons: a campaign starting, the service falling behind (said again only when worse),
 *  a migration night tonight, a warm, dry, calm day with blade repairs waiting. */
function summer(ctx: SimContext, canGo: boolean): string[] {
  const S = seasonOf(ctx),
    cal = calendarOf(ctx),
    out: string[] = [],
    soon = (t: number) => t >= ctx.t - 1e-6 && t < ctx.t + 24;

  if (!S.service.opened && soon(S.service.start)) out.push('the annual service starts today');

  if (S.blades.fly && !S.blades.opened && soon(S.blades.drones)) out.push('the drones start on the blades today');

  const P = serviceProjection(ctx);

  if (P.late > S.service.lateSaid)
    out.push(
      `at this pace the annual service ends ${P.end ? cal.label(P.end) : 'never'}: ${P.late} turbine${P.late > 1 ? 's' : ''} would miss the deadline`,
    );

  const night = nightsKept(ctx) && airOf(ctx).nights.find((n) => soon(n.from) && S.called.includes(n.from));

  if (night)
    out.push(
      `a migration night tonight from ${String(cal.date(night.from).hour).padStart(2, '0')}:00: the farm idles, and stop-work then is free`,
    );

  const repairs = workOrders(ctx).filter((f) => f.cls === 'blade' && !f.by).length;

  if (canGo && repairs && airOf(ctx).warmDry(ctx.t + 2, 6, ctx.content.operations.campaigns.blades.warm_c))
    out.push(`warm and dry today: ${repairs} blade repair${repairs > 1 ? 's' : ''} wait for a day like it`);

  return out;
}

/** The crises begun since the last plan: a cable down, the export short, a storm called, a blade's
 *  failure or the OEM's bulletin, turbines struck and waiting for their inspection; an incident. */
function crises(ctx: SimContext, since: number): string[] {
  const C = crisesOf(ctx),
    cal = calendarOf(ctx),
    out: string[] = [],
    fresh = (t: number) => t >= since - 1e-6 && t <= ctx.t;

  for (const R of C.repairs)
    if (fresh(R.t))
      out.push(`a cable has failed: ${R.sites.length} turbine${R.sites.length > 1 ? 's' : ''} off until its repair`);

  for (const G of C.grid)
    if (fresh(G.t))
      out.push(
        `${G.kind === 'export' ? 'an export circuit' : 'a substation transformer'} has failed: ${Math.round(G.share * 100)}% of the export lost`,
      );

  if (C.storm.shelter && C.storm.called > ctx.t)
    out.push(`a storm peaking ${cal.label(C.storm.called)}: Beacon is in port until it passes`);

  if (C.serial && fresh(C.serial.t)) out.push('a blade’s bond line has failed: the OEM is looking at the batch');

  if (C.serial?.issued && fresh(C.serial.bulletinT))
    out.push('the OEM’s bulletin: every turbine’s blades to be inspected, derated until then');

  // (struck since the last plan and still waiting for their look)
  const struck = C.strikes.filter((x) => fresh(x.t) && x.order && workOrders(ctx).some((f) => f.id === x.order)).length;

  if (struck) out.push(`${struck} turbine${struck > 1 ? 's' : ''} struck by lightning, stopped until inspected`);

  // an incident: a technician hurt, the boat stood down
  for (const x of safetyOf(ctx).incidents)
    if (fresh(x.t)) out.push(`an incident at ${siteReq(ctx, x.site).name}: a technician hurt, the boat stood down`);

  return out;
}

/** The desk's proposal as a plan to sign (every boat's turbines as proposed, floors at the desk's). */
export function deskPlan(ctx: SimContext, M = proposeDay(ctx)): Omit<DayPlan, 't' | 'by'> {
  const K = ctx.content.operations.desk;

  return {
    boats: Object.fromEntries(
      M.boats.map((b): [string, BoatPlan] => [b.id, { sites: b.sites, hold: false, floor: K.recall_at }]),
    ),
    skip: [],
  };
}

/** Sign the day's plan: the boats go by it until the next morning. */
export function signDay(ctx: SimContext, plan: Omit<DayPlan, 't'>): void {
  const D = desk(ctx);

  D.plan = { t: ctx.t, ...plan, boats: structuredClone(plan.boats), skip: [...plan.skip] };
  D.awaiting = false;

  if (plan.by === 'you') D.stats.daysYou++;
  else D.stats.daysDesk++;

  // (the service's lateness, as this morning said it: said again only when worse)
  const S = seasonOf(ctx).service;
  S.lateSaid = Math.max(S.lateSaid, serviceProjection(ctx).late);
  D.seen = workOrders(ctx).map((f) => f.id);
  D.log.by = plan.by;
  D.log.planned = Object.fromEntries(Object.entries(plan.boats).map(([id, b]) => [id, [...b.sites]]));
  D.log.held = Object.entries(plan.boats)
    .filter(([, b]) => b.hold)
    .map(([id]) => id);
}

/** The books a day's report is measured from. */
function at(ctx: SimContext): DayLog['at'] {
  const O = ops(ctx);

  return {
    done: { ...desk(ctx).stats.done },
    lostMWh: O.energy.faults + O.energy.stops,
    lostEur: O.value.faults + O.value.stops,
    cost: totalOpsCost(ctx),
  };
}

export const openLog = (ctx: SimContext): DayLog => ({
  t0: ctx.t,
  by: null,
  planned: {},
  held: [],
  visited: {},
  at: at(ctx),
});

/** The day's handover: the plan against what was done, and what it cost. */
function closeDay(ctx: SimContext): DayReport {
  const D = desk(ctx),
    L = D.log,
    now = at(ctx),
    done: Record<string, number> = {};

  for (const [k, n] of Object.entries(now.done)) if (n - (L.at.done[k] ?? 0) > 0) done[k] = n - (L.at.done[k] ?? 0);

  return {
    t0: L.t0,
    t1: ctx.t,
    by: L.by,
    planned: L.planned,
    visited: L.visited,
    held: L.held,
    done,
    lostMWh: now.lostMWh - L.at.lostMWh,
    lostEur: now.lostEur - L.at.lostEur,
    cost: now.cost - L.at.cost,
    backlog: workOrders(ctx).filter((f) => f.cls && f.cls !== 'reset').length,
    down: workOrders(ctx).filter((f) => f.stops && f.cls !== 'reset').length,
  };
}

/** The morning comes: yesterday's handover kept, the day opened, its plan due (you plan it: the boats wait). */
export const opsDay: SimSystem = {
  id: 'operate.day',
  order: 148,
  enabled: operating,
  run(ctx) {
    const D = desk(ctx);

    // (a few seconds early is the morning: a clock run to it in steps can stop a hair short)
    if (ops(ctx).done || ctx.t < D.dayNext - 1e-3) return;

    D.days.push(closeDay(ctx));

    if (D.days.length > 14) D.days.shift();
    D.log = openLog(ctx);
    D.plan = null;
    D.awaiting = D.planning;
    D.dayNext = nextPlanTime(ctx, ctx.t + 1);
    quietWeek(ctx);
  },
};

/** (For the views) the boat's part of today's plan. */
export { boatPlan };
