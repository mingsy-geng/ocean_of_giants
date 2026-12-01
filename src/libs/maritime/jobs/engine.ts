// The job engine: it runs any crew's plan of data steps and knows nothing about
// any particular vessel. The rules:
//   - a step starts only inside its limit; one past its limit mid-way aborts (its hours are lost) or pauses (it holds,
//     losing a little, and resumes) by its `past`;
//   - critical steps need a GO: yours wait for the player's call; the others go by themselves when the forecast gives
//     the task their threshold (70%); any crew can be taken over or handed back;
//   - every step runs at an efficiency eta (night, weather, rain) and takes hours / eta;
//   - sailing is physical: the vessel routes herself, slowed in waves.
// What a step does is its step type's (the registry); what a phase adds to these rules comes through the job hooks
// (piling, blade damage, endurance, storm shelter).

import { clamp01, dist, found, isString, lower, type CommandResult } from '../../../kernel';
import { JOBS, type Confidence, type StepForecast } from './state';
import type { GoSource } from '../events';
import { type Limit, type Standby } from '../schemas';
import { type SimContext } from '../context';
import { CREW, SITE, CABLE, VESSEL, type Crew, type StandingOrder, type Vessel } from '../components';
import { efficiency, within, whyNot, daylight, type WeatherNow } from '../env/conditions';
import { dock, sail as sailVessel, berthArrive } from '../fleet/sailing';
import { canAnchor, letGo } from '../fleet/anchoring';
import { note, hourOf } from '../journal';
import { type StepSpec, type Ref } from './spec';
import { sailStep, transitLimit } from './steps';
import { optNum } from './spec';
import { roleOf } from './data-plan';

export { Confidence, GoRecord, JOBS, JobsState, StepForecast } from './state';

export { sailHours, transitLimit, sailStep, dockStep, workStep } from './steps';

// ---- lookups ----
export const crewOf = (ctx: SimContext, id: string): Crew => ctx.store.req(id, CREW);

export const vesselOf = (ctx: SimContext, crew: Crew | string): Vessel =>
  ctx.store.req(isString(crew) ? crew : crew.id, VESSEL);

export const crews = (ctx: SimContext): readonly Crew[] => ctx.store.all(CREW);

/** The first crew with a role (the single-vessel roles: the crane vessel, the monopile vessel...). */
export const crewByRole = (ctx: SimContext, role: string): Crew | undefined => crews(ctx).find((c) => c.role === role);

/** The weather now. */
export const wx = (ctx: SimContext, t = ctx.t): WeatherNow => ctx.weather.at(t);

/** On hire, on the map and not finished. */
export function inPlay(ctx: SimContext, crew: Crew): boolean {
  return crew.onHire && !vesselOf(ctx, crew).hidden && crew.state !== 'done';
}

/** A step's limit now (a key into the rules' limits, a limit function, or none). */
export function limitOf(ctx: SimContext, crew: Crew | null, st: StepSpec, ref = st.limit): Limit | null {
  if (ref == null) return null;

  if (isString(ref)) {
    const l = ctx.content.rules.limits[ref];

    if (!l) throw new Error(`unknown limit '${ref}' (step ${st.id})`);

    return l;
  }

  return ctx.reg.limitFns.require(ref.fn)(ctx, crew, st, ref);
}

/** The first reason a step's conditions give to wait, or null. */
export function needOf(ctx: SimContext, crew: Crew, st: StepSpec): string | null {
  for (const r of st.need ?? []) {
    const why = ctx.reg.conditions.require(r.fn)(ctx, crew, st, r);

    if (why) return why;
  }

  return null;
}

/** Hours the step will take, when its type can say better than its `hours` (serve steps). */
export function estimate(ctx: SimContext, crew: Crew, st: StepSpec): number {
  return ctx.reg.stepTypes.get(st.type)?.estimate?.(ctx, crew, st) ?? st.hours;
}

function runEffects(ctx: SimContext, crew: Crew, st: StepSpec, refs: Ref[] | undefined): void {
  for (const r of refs ?? []) ctx.reg.effects.require(r.fn)(ctx, crew, st, r);
}

/** Is a step's start limit met now (and the night rule, for those told to wait for dawn)? */
export function startOk(ctx: SimContext, crew: Crew, st: StepSpec, w = wx(ctx)): boolean {
  if (!within(limitOf(ctx, crew, st), w)) return false;

  if (crew.nightRule === 'dawn' && st.critical && daylight(hourOf(ctx), ctx.sun()) < 0.5) return false;

  return true;
}

export function needsGo(ctx: SimContext, crew: Crew): boolean {
  const st = crew.plan[crew.i];

  return !!st && crew.state === 'ready' && st.critical && !crew.committed && !needOf(ctx, crew, st);
}

/** A crew's call changes with every new task, step, abort or pause: this names the one she has now. */
export function callKey(c: Crew): string {
  return `${c.task?.site ?? c.task?.cable ?? ''}:${c.plan[c.i]?.id}:${c.i}:${c.stats.aborts}:${c.stats.holds}`;
}

/** Whether a standing order is in force now (the Watch's orders hold for their watch). */
export function orderInForce(ctx: SimContext, o: StandingOrder): boolean {
  return (o.notBefore == null || ctx.t >= o.notBefore) && (o.until == null || ctx.t < o.until);
}

/** Yours waiting for a GO. */
export function pending(ctx: SimContext): Crew[] {
  return crews(ctx).filter((c) => c.manual && inPlay(ctx, c) && needsGo(ctx, c));
}

/**
 * Confidence that the task (or this step, per lift) fits the forecast if started now: the weakest step (a pausable step
 * judged on its first six hours).
 */
export function sequenceConfidence(
  ctx: SimContext,
  crew: Crew,
  onlyThisStep = ctx.store.resource(JOBS).granularity === 'lift',
): Confidence {
  const out: StepForecast[] = [];
  let t0 = ctx.t;
  const end = onlyThisStep ? crew.i + 1 : crew.plan.length;

  for (let i = crew.i; i < end; i++) {
    const d = crew.plan[i];

    if (!d) break;
    const base = i === crew.i ? Math.max(0.1, estimate(ctx, crew, d) - crew.progress) : estimate(ctx, crew, d);
    const lim = d.kind === 'sail' ? null : limitOf(ctx, crew, d);
    const hours = base / forecastEta(ctx, crew, d, t0, base);
    // a step that only pauses past its limit risks a little lost time, not the work: what matters is a start window
    const p = lim ? ctx.weather.windowConfidence(t0, d.past === 'pause' ? Math.min(hours, 6) : hours, ctx.t, lim) : 1;
    out.push({ id: d.id, label: d.label, short: d.short, start: t0, hours, p });
    t0 += hours;
  }

  return {
    steps: out,
    p: out.reduce((m, s) => Math.min(m, s.p), 1),
    end: t0,
    weakest: out.reduce<StepForecast | null>((m, s) => (!m || s.p < m.p ? s : m), null),
  };
}

/** The efficiency a step should see over its window, from the forecast (for the board and the call's hours). */
export function forecastEta(ctx: SimContext, crew: Crew | null, st: StepSpec, t0: number, hours: number): number {
  if (st.kind === 'sail' || st.kind === 'away' || st.kind === 'serve') return 1;
  const n = Math.max(1, Math.min(6, Math.ceil(hours / 2)));
  let s = 0;

  for (let k = 0; k < n; k++) {
    const T = t0 + ((k + 0.5) * hours) / n,
      fc = ctx.weather.forecast(T, ctx.t);

    s += efficiency(ctx.content.rules.efficiency, st.act, limitOf(ctx, crew, st), fc, hourOf(ctx, T), ctx.sun(T)).eta;
  }

  return Math.max(0.3, s / n);
}

/** GO on a crew's waiting call (yours: the player; contractors: auto at their threshold). */
export function go(ctx: SimContext, id: string, source: GoSource = 'player'): CommandResult {
  const crew = ctx.store.get(id, CREW);

  if (!crew || !needsGo(ctx, crew)) return { ok: false, why: 'Nothing to start' };

  const st = crew.plan[crew.i],
    w = wx(ctx);

  const lim = limitOf(ctx, crew, st);

  if (!within(lim, w)) return { ok: false, why: whyNot(lim, w) };
  const conf = sequenceConfidence(ctx, crew);
  const J = ctx.store.resource(JOBS);
  J.gos.push({ t: ctx.t, p: conf.p, crew: crew.id, step: st.id, source, outcome: null });

  if (source === 'player') crew.stats.gos++;
  crew.committed = true;
  crew.decisionPending = false;
  const n = J.granularity === 'task' ? crew.plan.slice(crew.i).filter((x) => x.critical).length : 1;
  note(
    ctx,
    `${source === 'auto' ? 'auto-go' : source === 'order' ? 'GO by your standing order' : 'GO'}: ${n > 1 ? `${n} steps, the first: ${st.label.toLowerCase()}` : st.label.toLowerCase()} at ${(conf.p * 100).toFixed(0)}%`,
    source === 'player' ? 'info' : 'auto',
    crew.id,
  );
  ctx.events.emit('go', { crew: crew.id, source });

  return { ok: true };
}

function closeGo(ctx: SimContext, crew: Crew, outcome: 'completed' | 'aborted'): void {
  const gos = ctx.store.resource(JOBS).gos;

  for (let k = gos.length - 1; k >= 0; k--)
    if (gos[k].crew === crew.id) {
      gos[k].outcome ??= outcome;

      return;
    }
}

// ---- planning ----

/** Release whatever the crew held (sites, cables) when her job ends or is interrupted. */
export function release(ctx: SimContext, crew: Crew): void {
  for (const s of ctx.store.all(SITE)) if (s.busy === crew.id) s.busy = null;

  for (const c of ctx.store.all(CABLE)) if (c.busy === crew.id && !c.export) c.busy = null;

  for (const s of ctx.store.all(SITE)) if (!s.station && s.stopped === crew.id) s.stopped = null;
  crew.task = null;
}

/** Her next job: from her role's planner, after the phase's guards (shelter) and before its checks (bunkering). */
export function planNext(ctx: SimContext, crew: Crew): void {
  release(ctx, crew);
  crew.i = 0;
  crew.progress = 0;
  crew.committed = false;
  crew.decisionPending = false;
  crew.why = '';
  crew.plan = [];

  if (crew.finished) {
    crew.state = 'done';

    return;
  }

  for (const guard of ctx.reg.hooks.planGuards) if (guard(ctx, crew)) return;
  const role = roleOf(ctx, crew.role); // its code's plan, or its plan as data

  if (!role) throw new Error(`no role '${crew.role}' (none registered, and no plan for it in the fleet's roles)`);
  const plan = role.plan(ctx, crew);

  if (plan === null) {
    demobilise(ctx, crew); // (no more work: she goes off hire)

    return;
  }

  if (crew.state === 'done') return;

  for (const check of ctx.reg.hooks.planChecks) if (check(ctx, crew, plan)) return;
  crew.plan = plan;
  crew.state = plan.length ? 'ready' : 'idle';

  if (!plan.length) standby(ctx, crew);
}

/** Off hire: she sails off the map (or stays where she is, onshore) and leaves the board for good. */
export function demobilise(ctx: SimContext, crew: Crew): void {
  crew.finished = true;
  note(ctx, 'work done: off hire', 'good', crew.id);

  if (crew.onshore) {
    crew.state = 'done';
    crew.onHire = false;
    release(ctx, crew);
    ctx.events.emit('demob', { crew: crew.id });

    return;
  }

  crew.plan = [sailStep(ctx, crew, ctx.map.yard, 'Demobilise', { id: 'demob', short: 'off hire', limit: null })];
  crew.state = 'ready';
}

/** Nothing to do: the standing order for standby (alongside, at anchor or on DP). */
export function standby(ctx: SimContext, crew: Crew, mode: Standby = crew.standby): void {
  const a = vesselOf(ctx, crew);

  if (a.hidden || a.stationary || a.path || crew.away) return;

  if (mode === 'alongside') {
    if (a.alongside || a.dockTo) return;

    if (!ctx.homeBerth(a.id)) mode = 'anchor';
    else {
      dock(ctx, a, 'to her berth');
      a.arrive = { kind: 'standbyBerth' };

      return;
    }
  }

  if (mode === 'anchor') {
    if (a.anchor) return;
    const spot = ctx.content.fleet.roster.find((v) => v.id === a.id)?.standbySpot ?? ctx.map.anchorage(a.kind);

    if (dist(a.pos, spot) > 500) {
      sailVessel(ctx, a, spot, 'to stand by');
      a.arrive = { kind: 'standbyAnchor' };

      return;
    }

    a.hold = 1e9;

    if (canAnchor(ctx, a)) letGo(ctx, a);

    return;
  }

  a.hold = 1e9; // on DP where she is
}

/** Broken off her job (the storm call): what she held is settled by the phase's hooks, then she plans again. */
export function interrupt(ctx: SimContext, crew: Crew): void {
  for (const h of ctx.reg.hooks.interrupt) h(ctx, crew);
  crew.plan = [];
  crew.i = 0;
  crew.state = 'idle';
  planNext(ctx, crew);
}

// ---- running a crew ----

/** One substep of a crew's work (after costs and endurance, which are the phase's). */
export function tickCrew(ctx: SimContext, crew: Crew, h: number): void {
  const a = vesselOf(ctx, crew);
  a.working = crew.state === 'working' && crew.plan[crew.i]?.kind !== 'sail';

  if (!crew.onHire || crew.state === 'done') return;

  if (crew.i >= crew.plan.length) {
    planNext(ctx, crew);

    // SAFETY: a widening, not a narrowing: planning may have finished her, which the check above cannot know.
    if ((crew.state as Crew['state']) === 'done') return;
  }

  const st = crew.plan[crew.i];

  if (!st) idle(ctx, crew, h);
  else if (crew.state === 'ready' || crew.state === 'blocked') ready(ctx, crew, st, h);
  else if (crew.state === 'working') work(ctx, crew, st, h, wx(ctx));
}

/** Nothing in her plan: idle a while, then plan again. */
function idle(ctx: SimContext, crew: Crew, h: number): void {
  if (crew.state !== 'idle') return;
  crew.idleT += h;

  if (crew.idleT > 0.5) {
    crew.idleT = 0;
    planNext(ctx, crew);
  }
}

/** Ready for her step (or blocked from it): what she needs, the weather, and for a critical step, your call. */
function ready(ctx: SimContext, crew: Crew, st: StepSpec, h: number): void {
  const w = wx(ctx),
    why = needOf(ctx, crew, st);

  if (why) {
    crew.state = 'blocked';
    crew.why = why;
    crew.blockedT += h;

    if (st.kind !== 'sail' && crew.i === 0 && crew.blockedT > 24 && !st.critical) {
      crew.blockedT = 0;
      planNext(ctx, crew);
    }

    return;
  }

  crew.state = 'ready';
  crew.why = '';
  crew.blockedT = 0;
  const ok = startOk(ctx, crew, st, w);

  if (!ok) {
    crew.stats.wow += h;
    crew.wxWait += h;
  }

  if (!st.critical) {
    if (ok) startStep(ctx, crew);

    return;
  }

  if (!crew.committed && !awaitGo(ctx, crew, ok, h)) return;

  // committed: the crew starts when the weather allows and their own look at the forecast isn't grim
  const lim = limitOf(ctx, crew, st),
    rem = Math.max(0.25, st.hours - crew.progress);

  if (ok && (st.seize || !lim || ctx.weather.windowConfidence(ctx.t, rem, ctx.t, lim) >= 0.5)) startStep(ctx, crew);
}

/** A critical step's call: yours (or your standing order's) for your crews, the contractor's auto-go for theirs.
 *  True once she has her GO. */
function awaitGo(ctx: SimContext, crew: Crew, ok: boolean, h: number): boolean {
  if (crew.manual) {
    if (!crew.decisionPending) {
      crew.decisionPending = true;
      ctx.events.emit('decision', { crew: crew.id });
    }

    if (ok) crew.stats.idleGood += h;
    const o = crew.order; // her standing order GOes for you once the call reaches it

    if (o?.once && o.key != null && o.key !== callKey(crew)) crew.order = null; // armed for a call since gone

    if (!crew.order || !orderInForce(ctx, crew.order) || !ok || sequenceConfidence(ctx, crew).p < crew.order.goAt)
      return false;
    go(ctx, crew.id, 'order');

    if (crew.order.once) crew.order = null;
  } else if (ok && sequenceConfidence(ctx, crew).p >= crew.threshold) go(ctx, crew.id, 'auto');

  return crew.committed;
}

export function startStep(ctx: SimContext, crew: Crew): void {
  const st = crew.plan[crew.i],
    a = vesselOf(ctx, crew);

  crew.state = 'working';
  crew.stepStartT = ctx.t;

  if (st.kind === 'sail') {
    if (st.resolve) st.to = ctx.reg.resolvers.require(st.resolve.fn)(ctx, crew, st, st.resolve);

    if (st.survey) a.surveying = true;
    crew.arrived = false;
    crew.bestD = null;
    crew.bestT = ctx.t;
    a.hold = 0;

    const went = st.berth
      ? dock(ctx, a, st.label)
      : sailVessel(ctx, a, found(st.to, `where step '${st.id}' goes`), st.label);

    a.arrive = { kind: 'step', berth: !!st.berth };

    if (!st.berth && !st.mooring) a.piloted = ctx.map.inHarbour(a.pos) && ctx.cls(a).draft >= 8; // the deep ones are taken out by the pilot

    if (!went && !a.piloted && ctx.map.inHarbour(a.pos)) {
      a.piloted = true;
      note(ctx, 'the harbour pilot and tugs take her out', 'info', crew.id);
      startStep(ctx, crew);

      return;
    }

    if (!went) {
      crew.state = 'blocked';
      crew.why = 'no route: too shallow or blocked';
      a.surveying = false;
      const rt = (st.rt ??= {});
      rt.noRoute = (optNum(rt, 'noRoute') ?? 0) + 1;

      if (rt.noRoute >= 8 && !st.berth) {
        note(ctx, `no way to ${lower(st.label)}: she gives it up where she is`, 'warn', crew.id);
        crew.state = 'working';
        finishStep(ctx, crew);
      }

      return;
    }
  } else {
    a.path = null;

    if (st.kind !== 'away') a.hold = 1e9;
  }

  ctx.reg.stepTypes.require(st.type).start?.(ctx, crew, st);
  runEffects(ctx, crew, st, st.onStart);

  if (st.stopsNeighbour) stopNeighbour(ctx, crew, st);
  const resumed = crew.wxStopped || crew.wxWait >= 1;
  crew.wxStopped = false;
  crew.wxWait = 0;
  ctx.events.emit('step.start', { crew: crew.id, step: st.id, i: crew.i });

  if (resumed) ctx.events.emit('step.resume', { crew: crew.id, step: st.id, i: crew.i });
}

/** The work of one step for h hours. */
function work(ctx: SimContext, crew: Crew, st: StepSpec, h: number, w: WeatherNow): void {
  const a = vesselOf(ctx, crew),
    T = ctx.reg.stepTypes.require(st.type);

  if (st.kind === 'sail') {
    sailing(ctx, crew, a, st, w);

    return;
  }

  if (st.kind === 'serve') {
    const lim = limitOf(ctx, crew, st),
      rt = (st.rt ??= {});

    if (!within(lim, w)) {
      rt.off = true;

      if (!crew.servePaused) {
        crew.servePaused = true;
        crew.stats.holds++;
        note(ctx, `${st.label.toLowerCase()} off: ${whyNot(lim, w)}`, 'warn', crew.id);
        ctx.events.emit('step.hold', { crew: crew.id, step: st.id, i: crew.i });
      }
    } else {
      rt.off = false;
      crew.servePaused = false;
    }

    crew.progress += h;
    T.tick?.(ctx, crew, st, 0, h, h);

    if (T.until?.(ctx, crew, st)) finishStep(ctx, crew);

    return;
  }

  if (st.kind === 'away') {
    crew.progress += h;

    if (crew.progress >= st.hours - 1e-9) finishStep(ctx, crew);

    return;
  }

  const lim = st.limitMid != null ? limitOf(ctx, crew, st, st.limitMid) : limitOf(ctx, crew, st);

  if (!within(lim, w)) {
    if (st.past === 'pause') pause(ctx, crew, st, w);
    else abort(ctx, crew, st, w);

    return;
  }

  if (st.need && ['soft', 'drive', 'watch'].includes(st.id)) {
    // the curtain's air, the consent: checked mid-step too
    const why = needOf(ctx, crew, st);

    if (why) {
      pause(ctx, crew, st, w, why);

      return;
    }
  }

  let e = efficiency(ctx.content.rules.efficiency, st.act, limitOf(ctx, crew, st), w, hourOf(ctx), ctx.sun());

  for (const m of ctx.reg.hooks.eta) e = m(ctx, crew, e);
  crew.eta = e;
  const dp = h * e.eta;
  crew.progress += dp;
  crew.stats.lostNight += h * (1 - e.light) * e.weather * e.vis;
  crew.stats.lostWx += h * e.light * (1 - e.weather * e.vis);
  const f = clamp01(crew.progress / st.hours);

  if (st.track) {
    // laying, trenching: along the cable
    const p = {
      x: st.track.from.x + (st.track.to.x - st.track.from.x) * f,
      z: st.track.from.z + (st.track.to.z - st.track.from.z) * f,
    };

    const k = Math.min(1, h / 0.1);
    a.pos.x += (p.x - a.pos.x) * k;
    a.pos.z += (p.z - a.pos.z) * k;
    a.heading +=
      Math.atan2(Math.sin(st.track.from.heading - a.heading), Math.cos(st.track.from.heading - a.heading)) * k;
    a.v = 0;
  }

  T.tick?.(ctx, crew, st, f, h, dp);

  for (const hook of ctx.reg.hooks.work) hook(ctx, crew, st, f);

  if (crew.progress >= st.hours - 1e-9) finishStep(ctx, crew);
}

/** A sail step under way: arrived, piloted in or out, stalled, or lost her way. */
function sailing(ctx: SimContext, crew: Crew, a: Vessel, st: StepSpec, w: WeatherNow): void {
  const L = ctx.content.rules.limits;

  const e = efficiency(
    ctx.content.rules.efficiency,
    st.act,
    st.survey ? L.survey : L[transitLimit(ctx, crew)],
    w,
    hourOf(ctx),
    ctx.sun(),
  );

  a.speedK = st.survey ? 1 : Math.max(0.4, e.weather * e.vis);
  crew.eta = e;

  if (lineSpoiled(ctx, crew, a, st, w)) return;

  if (crew.arrived) {
    arrive(ctx, crew, a, st);

    return;
  }

  pilotLeaves(ctx, a, st);

  // stalled (giving way to a vessel that won't move, say): close enough is there; otherwise route again
  const d = st.to ? dist(a.pos, st.to) : 0;

  if (d < (crew.bestD ?? Infinity) - 30) {
    crew.bestD = d;
    crew.bestT = ctx.t;
  }

  if (ctx.t - (crew.bestT ?? ctx.t) > 1.5 && unstall(ctx, crew, a, st, d)) return;

  if (!a.path && !a.anchor && a.hold <= 0 && !crew.arrived && ctx.t - crew.stepStartT > 0.05) crew.state = 'ready'; // lost her way: route again
}

/** A survey line spoiled by the weather: she runs it again (true if so). */
function lineSpoiled(ctx: SimContext, crew: Crew, a: Vessel, st: StepSpec, w: WeatherNow): boolean {
  const surveyLimit = ctx.content.rules.limits.survey;

  if (!st.survey || st.past !== 'abort' || within(surveyLimit, w)) return false;

  a.surveying = false;
  crew.stats.aborts++;
  crew.wxStopped = true;
  note(ctx, `survey line spoiled: ${whyNot(surveyLimit, w)}; it will be run again`, 'warn', crew.id);
  ctx.events.emit('step.hold', { crew: crew.id, step: st.id, i: crew.i });
  crew.plan.splice(
    crew.i,
    0,
    sailStep(ctx, crew, found(st.line, "the survey's line")[0], 'Back to the start of the line', { short: 'transit' }),
  );
  crew.state = 'ready';
  a.path = null;
  a.hold = 0.5 * 3600;

  return true;
}

/** Arrived: done, unless bound into the harbour her route ended outside it, or she came in short of her berth: the
 *  pilot and tugs bring her the rest of the way. */
function arrive(ctx: SimContext, crew: Crew, a: Vessel, st: StepSpec): void {
  const berth = a.alongside ? ctx.map.berths[a.alongside] : null;

  const short =
    (st.berth || st.mooring) && st.to && dist(a.pos, st.berth ? (berth ?? st.to) : st.to) > (st.berth ? 90 : 120);

  if (short && !a.alongside && crew.pilotTries < 2) {
    crew.pilotTries++;
    crew.arrived = false;
    a.piloted = true;
    crew.bestD = null;
    crew.bestT = ctx.t;
    note(ctx, 'the harbour pilot and tugs bring her in', 'info', crew.id);

    if (st.berth) dock(ctx, a, st.label);
    else sailVessel(ctx, a, found(st.to, 'her mooring'), st.label);

    return;
  }

  a.surveying = false;
  a.speedK = 1;
  a.piloted = false;
  crew.pilotTries = 0;
  finishStep(ctx, crew);
}

/** Outbound under pilotage: the pilot leaves her once she is out past the breakwaters, and she routes herself on. */
function pilotLeaves(ctx: SimContext, a: Vessel, st: StepSpec): void {
  if (
    a.piloted &&
    !st.berth &&
    !st.mooring &&
    !ctx.map.inHarbour(a.pos) &&
    ctx.map.worldToPort(a.pos.x, a.pos.z).z > ctx.map.def.harbour.pilotOutZ
  ) {
    a.piloted = false;

    if (st.to) sailVessel(ctx, a, st.to, st.label);
  }
}

/** Stalled for a while, `d` from where she is bound: the pilot takes her out or in, close enough is there, or she
 *  routes again (true if any). */
function unstall(ctx: SimContext, crew: Crew, a: Vessel, st: StepSpec, d: number): boolean {
  const harbourBound = st.berth || st.mooring;

  if (!a.piloted && ctx.map.inHarbour(a.pos) && !harbourBound) {
    // jammed inside the harbour on her way out: the pilot takes her out
    a.piloted = true;
    crew.bestT = ctx.t;
    crew.bestD = null;
    note(ctx, 'the harbour pilot and tugs take her out', 'info', crew.id);

    if (st.to) sailVessel(ctx, a, st.to, st.label);

    return true;
  }

  if (harbourBound && !a.piloted && d < 4000) {
    // jammed at the entrance: the pilot and tugs bring her in
    a.piloted = true;
    crew.bestT = ctx.t;
    crew.bestD = null;
    note(ctx, 'the harbour pilot and tugs bring her in', 'info', crew.id);

    if (!a.path) crew.state = 'ready';

    return true;
  }

  if (d < 450 && !harbourBound) {
    a.path = null;
    a.v = 0;
    crew.arrived = true;
    crew.bestD = null;

    return true;
  }

  if (ctx.t - (crew.bestT ?? ctx.t) > 3) {
    crew.bestD = null;
    crew.bestT = ctx.t;
    crew.state = 'ready';

    return true;
  }

  return false;
}

export function finishStep(ctx: SimContext, crew: Crew): void {
  const st = crew.plan[crew.i],
    a = vesselOf(ctx, crew),
    J = ctx.store.resource(JOBS);

  crew.state = 'ready';
  crew.progress = 0;
  crew.eta = null;
  ctx.reg.stepTypes.require(st.type).done?.(ctx, crew, st);
  runEffects(ctx, crew, st, st.onDone);

  if (st.stopsNeighbour) for (const s of ctx.store.all(SITE)) if (!s.station && s.stopped === crew.id) s.stopped = null;
  ctx.events.emit('step.done', { crew: crew.id, step: st.id, i: crew.i });

  if (st.critical && (J.granularity === 'lift' || !crew.plan.slice(crew.i + 1).some((x) => x.critical)))
    closeGo(ctx, crew, 'completed');
  crew.i += 1;

  if (J.granularity === 'lift' && st.critical) crew.committed = false;

  if (st.id === 'demob') {
    crew.state = 'done';
    crew.onHire = false;
    a.hidden = true;
    release(ctx, crew);
    ctx.events.emit('demob', { crew: crew.id });

    return;
  }

  if (crew.i >= crew.plan.length) planNext(ctx, crew);
}

/**
 * Cable lay, trenching, rock, the hammer, walk-to-work pause instead of aborting: the end secured, the trencher parked,
 * the pipe up, the gangway lifted; a little progress is lost and the step resumes when the weather allows.
 */
export function pause(ctx: SimContext, crew: Crew, st: StepSpec, w: WeatherNow, why: string | null = null): void {
  const loss = st.holdLoss ?? ctx.content.ballpark.risk.hold_loss_h.value;
  crew.state = 'ready';
  crew.progress = Math.max(0, crew.progress - loss);
  crew.stats.holds++;
  crew.wxStopped = true;

  for (const h of ctx.reg.hooks.pause) h(ctx, crew, st);
  const lim = st.limitMid != null ? limitOf(ctx, crew, st, st.limitMid) : limitOf(ctx, crew, st);
  note(ctx, `${st.label.toLowerCase()} paused: ${why ?? whyNot(lim, w)}`, crew.manual ? 'warn' : 'auto', crew.id);
  ctx.events.emit('step.hold', { crew: crew.id, step: st.id, i: crew.i });

  if (ctx.store.resource(JOBS).granularity === 'lift') crew.committed = false;
}

export function abort(ctx: SimContext, crew: Crew, st: StepSpec, w: WeatherNow): void {
  const lost = crew.progress,
    lim = limitOf(ctx, crew, st);

  if (crew.shelter && crew.plan[crew.i + 1]?.id === 'jackdown') crew.i += 1; // heading in for the storm: no second try, down now
  crew.state = 'ready';
  crew.progress = 0;
  crew.stats.aborts++;
  crew.wxStopped = true;
  closeGo(ctx, crew, 'aborted');

  if (st.stopsNeighbour) for (const s of ctx.store.all(SITE)) if (!s.station && s.stopped === crew.id) s.stopped = null;
  note(ctx, `${st.label} aborted: ${whyNot(lim, w)}; ${lost.toFixed(1)} h lost`, 'warn', crew.id);
  ctx.events.emit('step.abort', { crew: crew.id, step: st.id, i: crew.i, lost });

  for (const h of ctx.reg.hooks.abort) h(ctx, crew, st, w, lim);

  if (ctx.store.resource(JOBS).granularity === 'lift') crew.committed = false;
}

/** A lift stops the nearest operating neighbour for its duration (crane and blade swing; the game's rule). */
function stopNeighbour(ctx: SimContext, crew: Crew, st: StepSpec): void {
  const s = st.site ? ctx.store.get(st.site, SITE) : undefined;

  if (!s) return;
  const a = vesselOf(ctx, crew);

  const n = ctx.store
    .all(SITE)
    .filter((x) => !x.station && x !== s && x.live && !x.stopped && !x.fault && dist(x, s) < 480)
    .sort((p, q) => dist(p, a.pos) - dist(q, a.pos))[0];

  if (n) n.stopped = crew.id;
}

export { berthArrive };
