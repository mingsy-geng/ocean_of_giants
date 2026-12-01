// The Ops desk (the command desk's standing orders, carried into operations). It plans each boat's run by its standing orders:
//   - which turbines: those losing the most first (€ an hour at the strike), each visit taking every open order on its
//     turbine (one trip, one stop); a turbine with only minors waits until it has the order's count of them, or the
//     oldest the order's days (bundling);
//   - how many: the boat's technicians, her drops, and a run that fits her shift (out, the drops, back for each team
//     in turn, home); a long job is worked in part and finished another day;
//   - when: a crew boat from the morning plan (and an hour before sunrise) to the afternoon, Beacon round the clock;
//     the run's one GO comes when the forecast gives the whole of it 70%, or the desk stands her down after an hour
//     and tries again.
// Out there it calls the teams back as the sea reaches the boat's floor (95% of her limit, unless the plan says).
// It works the teams on the turbines, within their task's wind limit (and by day, for the outside work); the
// jack-up is jackup.ts's. A day's plan (day.ts) sets each boat's turbines, holds one in port, or
// takes turbines off the desk's hands until the next morning; while a morning waits for its plan the boats wait.
// A job waits for its part (spares.ts); an inspection or an exchange you asked for isn't bundled.
import type { LimitFn, SimContext, SimSystem } from '../../../libs/maritime/context';
import { CREW, type Crew, type Site } from '../../../libs/maritime/components';
import { crews, planNext, sailHours, sequenceConfidence, vesselOf, wx } from '../../../libs/maritime/jobs/engine';
import { daylight, limitHs } from '../../../libs/maritime/env/conditions';
import { hourOf, note } from '../../../libs/maritime/journal';
import { siteReq, turbineSites } from '../construct/helpers';
import { TRANSFERS, type Fault } from '../construct/state';
import { transferOpen } from '../construct/roles/service';
import { operating } from '../session/phase';
import { allRunning } from './wakes';
import { ops } from './books';
import { SCHEDULED, desk, finishOrder, orderOf, workOrders } from './faults';
import { DP_H, TRANSFER_H, recallSteps, visitsOf } from './routes';
import { waitsForPart, wearOf } from './spares';
import { IEA15 } from '../../../libs/maritime/env/wakes';
import { airOf } from './air';
import { marketOf } from './market';
import { logWork, seasonOf, serviceBehind, techPool, techsOut } from './season';
import { crisesOf } from './crises';
import { tiredFactor } from './hazards';
import { jackupDesk } from './jackup';
import type { BoatPlan, Visit } from './state';
import { leaving } from './fleet';
import { stoodDown, teamPace } from './safety';

/** A boat's transfer limit (Hs) at a time: a crew boat's 1.5 m by day and 1.2 m at night; Petrel's (the SWATH) 2.0
 *  and 1.6; Beacon's gangway 3 m. The margin order takes 10% off each. */
export function transferHs(ctx: SimContext, crew: Crew, t = ctx.t): number {
  const OP = ctx.content.operations,
    m = desk(ctx).orders.margin ? OP.safety.margin : 1;

  return m * rawTransferHs(ctx, crew, t);
}

/** A boat's own transfer limit (Hs), without the margin order. */
export function rawTransferHs(ctx: SimContext, crew: Crew | null, t = ctx.t): number {
  const L = ctx.content.rules.limits,
    W = ctx.content.operations.charters.swath,
    day = daylight(hourOf(ctx, t), ctx.sun(t)) > 0.5;

  if (crew?.role === 'sov') return limitHs(L.w2w, 'w2w');

  if (crew?.id === W.id) return day ? W.hs : W.hs_night;

  return day ? limitHs(L.ctv_transfer, 'ctv_transfer') : limitHs(L.ctv_transfer_night, 'ctv_transfer_night');
}

/** The transfer step's limit, by her own: Beacon's gangway, Petrel's, a crew boat's (the margin
 *  order's 10% off). */
export const opsLimits = {
  opsTransfer: (ctx, crew) => ({ hs: crew ? transferHs(ctx, crew) : rawTransferHs(ctx, null) }),
} satisfies Record<string, LimitFn>;

/** What each turbine loses an hour stopped (€: its output running, after the electrical losses, at the strike). */
export function lossPerHour(ctx: SimContext): Map<string, number> {
  const OP = ctx.content.operations,
    pot = allRunning(ctx),
    out = new Map<string, number>();

  turbineSites(ctx).forEach((s, i) => out.set(s.id, pot[i] * (1 - OP.electrical_loss) * OP.contract.strike_eur));

  return out;
}

/** A turbine's open orders as a visit to plan. */
interface Candidate {
  site: Site;
  orders: Fault[];
  score: number;
  techs: number;
  hours: number;
  wind: number;
  day: boolean;
}

/** Which turbines a run may take: only these (the day's plan: your choice, so the desk's rules are yours to break),
 *  or any but these. */
interface Pick {
  only?: ReadonlySet<string>;
  not?: ReadonlySet<string>;
}

/** A work order a team can do now: a team's class, not taken, its part on the shelf. */
export const teamable = (ctx: SimContext, f: Fault): boolean =>
  !!f.cls && f.cls !== 'reset' && f.cls !== 'large' && !f.by && !waitsForPart(ctx, f);

/** The campaign's turbines in its order (rank 0 first): row by row, the cheapest to stop now, or the warned first. */
function serviceRanks(ctx: SimContext, lost: Map<string, number>): Map<string, number> {
  const S = seasonOf(ctx).service,
    warned = new Set(
      wearOf(ctx)
        .warnings.filter((w) => w.state !== 'closed')
        .map((w) => w.site),
    ),
    rows = (a: Site, b: Site) => (a.r ?? 0) - (b.r ?? 0) || (a.q ?? 0) - (b.q ?? 0);

  const order = [...turbineSites(ctx)].sort((a, b) =>
    S.order === 'cheap'
      ? (lost.get(a.id) ?? 0) - (lost.get(b.id) ?? 0)
      : S.order === 'warned'
        ? Number(warned.has(b.id)) - Number(warned.has(a.id)) || rows(a, b)
        : rows(a, b),
  );

  return new Map(order.map((s, i) => [s.id, i]));
}

/** The turbines worth a visit now, best first: the stopped by what they lose, then the campaigns' work
 *  in their order, the minors due by the bundling rule (an inspection or an exchange you asked for is due at once). A
 *  blade repair goes only into warm, dry hours; the service, told to wait for cheap hours, waits for a low wind or a
 *  price below zero while it keeps to its deadline. */
function candidates(ctx: SimContext, crew: Crew, pick: Pick = {}): Candidate[] {
  const F = deskNow(ctx, crew, pick),
    out: Candidate[] = [];

  for (const [id, fs] of ordersBySite(ctx, F, pick)) {
    const c = candidateAt(ctx, F, id, fs);

    if (c) out.push(c);
  }

  return out.sort((a, b) => b.score - a.score);
}

/** What the desk weighs a visit by now: its rules, what each stopped turbine loses, the light, the weather ahead,
 *  the service's cheap hours. `only`: your own plan, in your order (none: the desk's choice). */
interface DeskNow {
  O: ReturnType<typeof desk>['orders'];
  only: readonly string[] | null;
  lost: Map<string, number>;
  ranks: Map<string, number>;
  busy: Set<string>;
  /** € an hour a turbine makes at full power. */
  full: number;
  cheap: boolean;
  free: boolean;
  /** Day work is on: there's light left for it (Beacon's night shift leaves it for the morning). */
  dayOk: boolean;
  /** Hours before a team is on the turbine. */
  lead: number;
  warmOk: boolean;
}

function deskNow(ctx: SimContext, crew: Crew, pick: Pick): DeskNow {
  const D = desk(ctx),
    lost = lossPerHour(ctx),
    light = daylight(hourOf(ctx), ctx.sun()) > 0.5,
    SC = seasonOf(ctx).service,
    lead = crew.role === 'sov' ? 0.5 : 1.5;

  return {
    O: D.orders,
    only: pick.only ? [...pick.only] : null,
    lost,
    ranks: serviceRanks(ctx, lost),
    busy: new Set(D.visits.map((v) => v.site)),
    full:
      (ctx.wakeOpts.turbine ?? IEA15).rated *
      (1 - ctx.content.operations.electrical_loss) *
      ctx.content.operations.contract.strike_eur,
    cheap: SC.cheap && !serviceBehind(ctx),
    free: marketOf(ctx).at(ctx.t + 2) < 0,
    dayOk: crew.role !== 'sov' || (light && hourOf(ctx) < ctx.sun().set - 3),
    lead,
    warmOk: airOf(ctx).warmDry(ctx.t + lead, 4, ctx.content.operations.campaigns.blades.warm_c),
  };
}

/** The work orders a team could do now, by turbine. */
function ordersBySite(ctx: SimContext, F: DeskNow, pick: Pick): Map<string, Fault[]> {
  const bySite = new Map<string, Fault[]>();

  for (const f of workOrders(ctx)) {
    if (!teamable(ctx, f) || F.busy.has(f.site) || (f.day && !F.dayOk) || (f.warm && !F.warmOk)) continue;

    if ((pick.only && !pick.only.has(f.site)) || pick.not?.has(f.site)) continue;
    bySite.set(f.site, [...(bySite.get(f.site) ?? []), f]);
  }

  return bySite;
}

/** A turbine's visit, if it is worth one now: its orders bundled by the rule, a service in cheap hours, a wind the
 *  team can work in. */
function candidateAt(ctx: SimContext, F: DeskNow, id: string, fs: Fault[]): Candidate | null {
  const { O, only, lost } = F,
    mine = !!only,
    stopped = fs.some((f) => f.stops),
    asked = fs.some((f) => f.warning || f.bulletin),
    planned = fs.filter((f) => SCHEDULED.has(f.cls ?? '')),
    oldest = Math.max(...fs.map((f) => ctx.t - f.t));

  if (
    !mine &&
    !stopped &&
    !asked &&
    !planned.length &&
    O.bundleCount > 1 &&
    fs.length < O.bundleCount &&
    oldest < O.bundleDays * 24
  )
    return null;

  // (a service alone, told to wait for cheap hours: a low wind, or the price below zero)
  if (!mine && !stopped && F.cheap && planned.length === fs.length && fs.every((f) => f.cls === 'service'))
    if (!F.free && (lost.get(id) ?? 0) > 0.25 * F.full) return null;
  fs.sort((a, b) => Number(!!b.stops) - Number(!!a.stops));

  // the task's wind: a team that can't work when it gets there isn't sent (the forecast for its first hours)
  const wind = Math.min(...fs.map((f) => f.wind ?? 20)),
    hours = fs.reduce((a, f) => a + (f.left ?? f.hours), 0);

  if (!mine && ctx.weather.windowConfidence(ctx.t + F.lead, Math.min(hours, 4), ctx.t, { wind }) < 0.5) return null;

  // the stopped by € an hour (a calm turbine still matters: it won't stay calm), what you asked for, the minors
  // after, oldest first; on your plan, in your order
  const score = only
    ? -only.indexOf(id)
    : stopped
      ? 200 + (lost.get(id) ?? 0)
      : asked
        ? 150
        : planned.length
          ? campaignScore(planned, F.ranks.get(id) ?? 0)
          : oldest / 24;

  return {
    site: siteReq(ctx, id),
    orders: fs,
    score,
    techs: Math.max(...fs.map((f) => f.techs ?? 2)),
    hours,
    wind,
    day: fs.some((f) => f.day),
  };
}

/** A turbine's campaign work, scored below the warned (and the stopped): a blade repair first (it is a candidate
 *  only in a warm, dry, calm spell, the scarcest window there is), a drone's hour (a calm wind), a service under way
 *  (finish what's begun), then the services in the campaign's order. */
function campaignScore(fs: readonly Fault[], rank: number): number {
  if (fs.some((f) => f.cls === 'blade')) return 145;

  if (fs.some((f) => f.cls === 'drone')) return 142;

  if (fs.some((f) => f.cls === 'service' && (f.left ?? 0) < f.hours - 1e-6)) return 140;

  return 120 - rank / 2;
}

/** A run's timeline: when each team goes up, when she stands by for it and picks it up, and the run's hours. */
function timeline(ctx: SimContext, crew: Crew, cs: Candidate[]) {
  const a = vesselOf(ctx, crew),
    sov = crew.role === 'sov',
    kn = ctx.cls(a).speed,
    xfer = sov ? TRANSFER_H.sov : TRANSFER_H.ctv;

  let p = { x: a.pos.x, z: a.pos.z },
    t = ctx.t,
    at: string | null = null;

  const go = (s: Site) => {
    if (at === s.id) return;
    t += sailHours(ctx, kn, p, s) + (sov ? DP_H : 0);
    p = { x: s.x, z: s.z };
    at = s.id;
  };

  const up: number[] = [],
    due: number[] = [],
    wait: number[] = [];

  cs.forEach((c, i) => {
    go(c.site);
    t += xfer;
    up[i] = t;
  });
  cs.forEach((c, i) => {
    go(c.site);
    wait[i] = Math.max(0, up[i] + c.hours - t);
    t += wait[i];
    due[i] = t;
    t += xfer;
  });

  if (!sov) {
    const b = ctx.homeBerth(crew.id),
      B = b ? ctx.map.berths[b] : null;

    if (B) t += sailHours(ctx, kn, p, B);
  }

  return { hours: t - ctx.t, up, due, wait };
}

/** Visit them nearest first, from where she is. */
function nearestFirst(from: { x: number; z: number }, cs: Candidate[]): Candidate[] {
  const left = [...cs],
    out: Candidate[] = [];

  let p = from;

  while (left.length) {
    let k = 0;

    for (let i = 1; i < left.length; i++)
      if (
        Math.hypot(left[i].site.x - p.x, left[i].site.z - p.z) < Math.hypot(left[k].site.x - p.x, left[k].site.z - p.z)
      )
        k = i;
    const [c] = left.splice(k, 1);
    out.push(c);
    p = c.site;
  }

  return out;
}

/** A long job's part of a day while a run's teams are chosen (h). */
const PART_H = 4;

/** A run chosen for her: the turbines in the order she visits them, her technicians, and its timeline. */
export interface RunChoice {
  chosen: Candidate[];
  techs: number;
  hours: number;
  up: number[];
  due: number[];
  wait: number[];
}

/** The best turbines that fit her technicians, drops and shift (nothing changed: a proposal); null if none. */
function chooseRun(ctx: SimContext, crew: Crew, pick: Pick = {}): RunChoice | null {
  const K = ctx.content.operations.desk,
    // (her seats or berths, and the technicians on shift not already out)
    cap = Math.min(crew.role === 'sov' ? K.sov_techs : K.ctv_techs, techPool(ctx) - techsOut(ctx)),
    // (a crew boat has her teams back by the end of civil twilight: the night's transfer limit is lower)
    shift = crew.role === 'sov' ? K.shift_h : Math.min(K.shift_h, ctx.sun().set - hourOf(ctx) + 0.5),
    from = vesselOf(ctx, crew).pos;

  if (shift < 2) return null;

  let chosen: Candidate[] = [],
    techs = 0;

  // a long job counts at first as a part of a day, so that it doesn't take the whole shift alone; the
  // run's other teams chosen, it grows back into the time left (below)
  const full = new Map<Candidate, number>();

  for (const c of candidates(ctx, crew, pick)) {
    if (chosen.length >= K.max_drops) break;

    if (c.hours > PART_H) {
      full.set(c, c.hours);
      c.hours = PART_H;
    }

    if (techs + c.techs > cap) continue;
    const trial = nearestFirst(from, [...chosen, c]);

    let T = timeline(ctx, crew, trial);

    if (T.hours > shift) {
      // part of a long job today, the rest another day (if a useful part fits)
      const all = c.hours,
        keep = all - (T.hours - shift);

      if (keep < 1.5) continue;
      c.hours = keep;
      T = timeline(ctx, crew, trial);

      if (T.hours > shift + 1e-6) {
        c.hours = all;
        continue;
      }
    }

    chosen = trial;
    techs += c.techs;
  }

  if (!chosen.length) return null;

  // the long jobs grow back, an hour at a time, as far as the shift allows
  for (const c of chosen) {
    const all = full.get(c);

    while (all != null && c.hours < all) {
      const was = c.hours;
      c.hours = Math.min(all, was + 1);

      if (timeline(ctx, crew, chosen).hours > shift + 1e-6) {
        c.hours = was;
        break;
      }
    }
  }

  return { chosen, techs, ...timeline(ctx, crew, chosen) };
}

/** Whether the sea will let her start a run (the transfer forecast an hour or so out). */
export function canStart(ctx: SimContext, crew: Crew): number {
  const lead = crew.role === 'sov' ? 0.5 : 1.5;

  return ctx.weather.windowConfidence(ctx.t + lead, 1, ctx.t, { hs: transferHs(ctx, crew, ctx.t + lead) });
}

/** The day's plan for her, if it has one. */
export const boatPlan = (ctx: SimContext, crew: Crew): BoatPlan | undefined => desk(ctx).plan?.boats[crew.id];

/** What the day's plan keeps from the desk's own runs: the turbines on the other boats' lists (while each may still
 *  go today: not held, here, and a crew boat before her last departure), and those you took off. */
function kept(ctx: SimContext, crew: Crew): Set<string> {
  const P = desk(ctx).plan,
    K = ctx.content.operations.desk,
    late = hourOf(ctx) > ctx.sun().set - K.last_depart_before_sunset_h;

  if (!P) return new Set();

  const mayGo = (id: string, b: BoatPlan) => {
    const c = ctx.store.get(id, CREW);

    return !!c && c.onHire && !c.away && !b.hold && !(c.role === 'ctv' && late && !desk(ctx).runs[id]);
  };

  return new Set([
    ...P.skip,
    ...Object.entries(P.boats).flatMap(([id, b]) => (id === crew.id || !mayGo(id, b) ? [] : b.sites)),
  ]);
}

/** Her run as the desk would plan it now (the day's plan first, then its own choice), without planning it. */
export function proposeRun(ctx: SimContext, crew: Crew, not: ReadonlySet<string> = new Set()): RunChoice | null {
  const P = boatPlan(ctx, crew);

  if (P?.sites.length) {
    const run = chooseRun(ctx, crew, { only: new Set(P.sites.filter((x) => !not.has(x))) });

    if (run) return run;
  }

  return chooseRun(ctx, crew, { not: new Set([...kept(ctx, crew), ...not]) });
}

/** Plan a run for her (the day's plan, or the best turbines that fit); false if there is none. */
function planRun(ctx: SimContext, crew: Crew): boolean {
  const D = desk(ctx);

  // not a run the sea won't let her start
  if (canStart(ctx, crew) < 0.5) return false;

  // teams left out on a turbine first: she goes to fetch them
  const left = D.visits.filter((v) => v.state === 'up' && !v.crew);

  if (left.length) {
    for (const v of left) v.crew = crew.id;
    D.runs[crew.id] = { planned: ctx.t, depart: null, end: ctx.t + 6, recalled: true };
    crew.plan = recallSteps(ctx, crew, left);
    Object.assign(crew, { i: 0, progress: 0, state: 'ready', committed: false });
    note(
      ctx,
      `Ops desk: ${vesselOf(ctx, crew).name} to fetch the team${left.length > 1 ? 's' : ''} left out`,
      'warn',
      crew.id,
    );

    return true;
  }

  const run = proposeRun(ctx, crew);

  if (!run) return false;
  const P = boatPlan(ctx, crew);

  run.chosen.forEach((c, i) => {
    const v: Visit = {
      id: `v${D.next++}`,
      crew: crew.id,
      site: c.site.id,
      orders: c.orders.map((f) => f.id),
      techs: c.techs,
      hours: c.hours,
      worked: 0,
      wind: c.wind,
      day: c.day,
      state: 'planned',
      upT: null,
      recall: false,
      due: run.due[i],
      wait: run.wait[i],
    };

    for (const f of c.orders) f.by = crew.id;
    D.visits.push(v);
  });

  // (the day's plan: those she takes are off her list)
  if (P) P.sites = P.sites.filter((x) => !run.chosen.some((c) => c.site.id === x));
  D.runs[crew.id] = { planned: ctx.t, depart: null, end: ctx.t + run.hours, recalled: false };
  const names = run.chosen.map((c) => c.site.name).join(', ');
  note(
    ctx,
    `Ops desk: ${vesselOf(ctx, crew).name} to take ${run.techs} technicians to ${names} (~${run.hours.toFixed(1)} h)`,
    'auto',
    crew.id,
  );
  planNext(ctx, crew);

  return true;
}

/** Take a visit off the plan: its orders back in the backlog. */
function dropVisit(ctx: SimContext, v: Visit): void {
  const D = desk(ctx);

  for (const o of v.orders) {
    const f = orderOf(ctx, o);

    if (f) f.by = null;
  }

  D.visits = D.visits.filter((x) => x !== v);
}

/** Stand her down before she sets off: the forecast didn't give the run its GO. */
function standDown(ctx: SimContext, crew: Crew): void {
  const D = desk(ctx),
    p = sequenceConfidence(ctx, crew, false).p;

  for (const v of visitsOf(ctx, crew)) {
    if (v.state === 'planned') dropVisit(ctx, v);
    else v.crew = ''; // (a team she was to fetch: still out)
  }

  delete D.runs[crew.id];
  D.tried[crew.id] = ctx.t;
  note(
    ctx,
    `Ops desk: ${vesselOf(ctx, crew).name} stood down, the forecast gives the run ${(p * 100).toFixed(0)}%`,
    'auto',
    crew.id,
  );
  crew.plan = [];
  planNext(ctx, crew);
}

/** Her run from here: the pick-ups of her teams still out (no more drops), or home. */
function rebuild(ctx: SimContext, crew: Crew): void {
  crew.plan = recallSteps(ctx, crew, visitsOf(ctx, crew, 'up'));
  Object.assign(crew, { i: 0, progress: 0, state: 'ready', committed: true });
  vesselOf(ctx, crew).hold = 0;
}

/** Call her teams back (the sea rising): the drops still to come are dropped; her run becomes the pick-ups. */
export function recallRun(ctx: SimContext, crew: Crew, why: string): boolean {
  const D = desk(ctx),
    run = D.runs[crew.id],
    st = crew.plan[crew.i];

  if (!run || run.recalled) return false;

  // (a transfer in hand is finished first)
  if (crew.state === 'working' && (st?.type === 'ops.drop' || st?.type === 'ops.pickup')) return false;
  run.recalled = true;

  for (const v of visitsOf(ctx, crew)) {
    if (v.state === 'planned') dropVisit(ctx, v);
    else if (v.state === 'up' && !v.recall && v.orders.length) {
      v.recall = true;
      D.stats.recalls++;
    }
  }

  const up = visitsOf(ctx, crew, 'up');
  rebuild(ctx, crew);
  note(
    ctx,
    `${why}: ${up.length ? `${vesselOf(ctx, crew).name} calls her ${up.length === 1 ? 'team' : `${up.length} teams`} back` : `${vesselOf(ctx, crew).name} comes back`}`,
    'warn',
    crew.id,
  );

  return true;
}

/** The boats out: called back as the sea rises; a plan that lost her run (a port call) given up; runs over, closed. */
function watchRuns(ctx: SimContext): void {
  const D = desk(ctx),
    K = ctx.content.operations.desk,
    w = wx(ctx);

  for (const id of Object.keys(D.runs)) {
    const c = ctx.store.get(id, CREW);

    if (!c) {
      delete D.runs[id];
      continue;
    }

    const run = D.runs[id],
      vs = visitsOf(ctx, c);

    if (!vs.length) {
      delete D.runs[id];
      continue;
    }

    // a plan that no longer holds her visits (a port call came first): the planned ones back to the backlog
    const inPlan = new Set(c.plan.slice(c.i).map((st) => st.p?.visit));

    for (const v of vs) if (v.state === 'planned' && !inPlan.has(v.id)) dropVisit(ctx, v);

    if (vs.some((v) => v.state === 'up' && !inPlan.has(v.id))) {
      run.recalled = false;
      recallRun(ctx, c, 'her plan changed');
      continue;
    }

    // a storm past Beacon's limit: her run given up, her teams called back
    const storm = c.role === 'sov' && crisesOf(ctx).storm.shelter;

    if (run.depart == null) {
      if (storm || ctx.t - run.planned > 1) standDown(ctx, c);
      continue;
    }

    if (run.recalled) continue;

    if (storm) {
      recallRun(ctx, c, 'a storm coming');
      continue;
    }

    // the forecast read as far ahead as fetching them all will take (an hour or so a team)
    const lim = transferHs(ctx, c),
      floor = boatPlan(ctx, c)?.floor ?? K.recall_at,
      ahead = 1 + 0.75 * vs.filter((v) => v.state === 'up').length,
      p = (dt: number) => ctx.weather.pWithin(ctx.t + dt, ctx.t, { hs: floor * lim }),
      rising = w.hs >= floor * lim || p(ahead / 2) < 0.6 || p(ahead) < 0.6;

    if (rising) recallRun(ctx, c, `the sea is rising (Hs ${w.hs.toFixed(1)} m, her limit ${lim} m)`);
  }
}

/**
 * Teams a crew boat can't fetch (the sea past her limit for an hour): Beacon fetches them if she can, free or not (on
 * a run of her own she calls her teams back and goes); else, the sea past what the boat can sail in or three hours
 * on, she goes in and they wait on the turbine.
 */
function rescue(ctx: SimContext): void {
  const D = desk(ctx),
    w = wx(ctx),
    sov = crews(ctx).find((c) => c.role === 'sov' && c.onHire && !c.away),
    transit = limitHs(ctx.content.rules.limits.transit_ctv, 'transit_ctv');

  for (const v of D.visits) {
    const c = v.crew ? ctx.store.get(v.crew, CREW) : undefined;

    if (v.state !== 'up' || !v.recall || !c || c.role === 'sov') continue;

    if (w.hs <= transferHs(ctx, c)) {
      v.stuckT = null;
      continue;
    }

    v.stuckT ??= ctx.t;

    if (ctx.t - v.stuckT < 1) continue;
    const s = siteReq(ctx, v.site).name;

    if (sov && !D.runs[sov.id] && sov.plan.length <= sov.i && w.hs <= transferHs(ctx, sov)) {
      v.crew = sov.id;
      v.stuckT = null;
      D.stats.rescues++;
      rebuild(ctx, c);
      D.runs[sov.id] = { planned: ctx.t, depart: ctx.t, end: ctx.t + 4, recalled: true };
      rebuild(ctx, sov);
      note(
        ctx,
        `${vesselOf(ctx, c).name} can't fetch the team on ${s} (Hs ${w.hs.toFixed(1)} m): Beacon goes for them`,
        'warn',
        sov.id,
      );
      continue;
    }

    // (Beacon on her own run: the stranded team comes first)
    if (sov && D.runs[sov.id] && w.hs <= transferHs(ctx, sov)) {
      v.crew = sov.id;
      v.stuckT = null;
      D.stats.rescues++;
      rebuild(ctx, c);
      D.runs[sov.id].recalled = false;
      recallRun(ctx, sov, `${vesselOf(ctx, c).name} can't fetch the team on ${s} (Hs ${w.hs.toFixed(1)} m): Beacon`);
      continue;
    }

    if (w.hs > transit || ctx.t - v.stuckT > 3) {
      v.crew = '';
      v.stuckT = null;
      D.stats.overnight++;
      rebuild(ctx, c);
      note(ctx, `the team on ${s} stays there: no boat can fetch them (Hs ${w.hs.toFixed(1)} m)`, 'bad', c.id);
    }
  }
}

/** Plan a run for each boat that is free: a crew boat in port in the day (from the morning plan, and an hour before
 *  sunrise), Beacon on station; none while a morning waits for its plan, nor a boat it holds in port. */
function dispatch(ctx: SimContext): void {
  const D = desk(ctx),
    K = ctx.content.operations.desk,
    hour = hourOf(ctx),
    sun = ctx.sun();

  if (D.awaiting) return;

  const crewChange = ctx.store.resource(TRANSFERS).some((r) => !r.by && transferOpen(ctx, r)),
    first = Math.max(K.plan_hour, sun.rise - K.depart_before_sunrise_h);

  for (const crew of crews(ctx)) {
    if (!crew.onHire || (crew.role !== 'ctv' && crew.role !== 'sov') || D.runs[crew.id]) continue;

    if (crew.plan.length > crew.i || crew.away || crew.shelter || boatPlan(ctx, crew)?.hold) continue;

    if (crew.role === 'sov' && crisesOf(ctx).storm.shelter) continue;

    // going off charter, or stood down after an incident
    if (leaving(ctx, crew.id) || stoodDown(ctx, crew.id)) continue;

    if (ctx.t - (D.tried[crew.id] ?? -Infinity) < 1) continue;
    const a = vesselOf(ctx, crew);

    if (crew.role === 'ctv') {
      if (!a.alongside || hour < first || hour > sun.set - K.last_depart_before_sunset_h) continue;

      if (crewChange) continue; // (her plan does the crew change first)
    }

    D.tried[crew.id] = ctx.t;
    planRun(ctx, crew);
  }
}

/** The teams at work: each order in turn that its limits allow now (its task's wind; by day, outside; warm and dry,
 *  for a resin), the others waiting on the turbine with them. */
function teamsWork(ctx: SimContext, h: number): void {
  const D = desk(ctx),
    w = wx(ctx),
    light = daylight(hourOf(ctx), ctx.sun()) > 0.5,
    air = airOf(ctx).at(ctx.t),
    warm = air.temp >= ctx.content.operations.campaigns.blades.warm_c && !air.rain;

  for (const v of D.visits) {
    if (v.state !== 'up') continue;

    const s = siteReq(ctx, v.site),
      crew = ctx.store.get(v.crew, CREW);

    if (!s.fault && !s.stopped) s.stopped = 'work'; // (its fault fixed, the minors still in hand)

    if (v.recall || !v.orders.length) {
      if (crew && v.recall && w.hs > transferHs(ctx, crew)) D.stats.strandedH += h;
      continue;
    }

    // (Beacon's teams after a rough night on DP work slower; a crew boat's after a rough crossing; a fouled ladder
    // cleaned first)
    let dt = h * (crew?.role === 'sov' ? tiredFactor(ctx) : 1) * teamPace(ctx, v, h);

    // (finishing one replaces v.orders: this goes on over the list it started with)
    for (const id of v.orders) {
      const f = orderOf(ctx, id);

      if (!f) {
        v.orders = v.orders.filter((x) => x !== id);
        continue;
      }

      if (w.hook > (f.wind ?? 20) || (f.day && !light) || (f.warm && !warm)) continue;
      const use = Math.min(dt, f.left ?? 0);
      f.left = (f.left ?? 0) - use;
      dt -= use;
      v.worked += use;
      logWork(ctx, f.cls ?? '', use);

      if (f.left <= 1e-6) {
        finishOrder(ctx, f, v.crew);
        v.orders = v.orders.filter((x) => x !== id);
      }

      if (dt <= 1e-9) break;
    }
  }
}

/** The desk, each substep before the crews: the boats out watched, the free ones sent. */
export const opsDesk: SimSystem = {
  id: 'operate.desk',
  order: 150,
  enabled: operating,
  run(ctx) {
    if (ops(ctx).done) return;
    watchRuns(ctx);
    rescue(ctx);
    dispatch(ctx);
  },
};

/** The work, each substep after the crews: the teams on their turbines, the jack-up. */
export const opsWork: SimSystem = {
  id: 'operate.work',
  order: 185,
  enabled: operating,
  run(ctx, h) {
    if (ops(ctx).done) return;
    teamsWork(ctx, h);
    jackupDesk(ctx, h);
  },
};
