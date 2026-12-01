// The five classes of fault (operations.json's faults).
// Each turbine fails at its classes' rates (Year 1's × the infant factor, but for the large replacements):
//   - a trip stops it, and the Ops desk resets it from shore a few minutes later: four times in five it runs again.
//     One that won't, after the standing order's resets, needs a team; so does a repeat trip (the third in a day),
//     unless the order says reset it blind, which can do damage (a small replacement);
//   - the work orders (a repair inside or outside, a small or a large replacement) wait for a team. Some stop the
//     turbine; the minors run on until a team comes, and each day waiting may stop it after all.
// Work orders are FAULTS (construct/state.ts), with the class's fields; the desk (desk.ts) plans the teams. The
// storyteller (story.ts) holds back a fault that would stop a turbine when it would crowd the others; a
// replacement takes its part from the shelf (spares.ts).
import type { SimContext, SimSystem } from '../../../libs/maritime/context';
import type { FaultClass } from '../content';
import type { Site } from '../../../libs/maritime/components';
import { note, notice } from '../../../libs/maritime/journal';
import { siteReq, turbineSites } from '../construct/helpers';
import { FAULTS, type Fault } from '../construct/state';
import { operating } from '../session/phase';
import { DESK, type Desk } from './state';
import { ops } from './books';
import { takePart } from './spares';
import { came, due, holdBack, storyDef } from './story';
import { seasonOf } from './season';
import { stream } from './draws';
import { found } from '../../../kernel';

export const CLASSES: readonly FaultClass[] = ['reset', 'inside', 'outside', 'small', 'large'];

export const desk = (ctx: SimContext): Desk => ctx.store.resource(DESK);

export const workOrders = (ctx: SimContext): Fault[] => ctx.store.resource(FAULTS);

export const orderOf = (ctx: SimContext, id: string): Fault | undefined => workOrders(ctx).find((f) => f.id === id);

const { rand } = stream('ops');

const nth = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 10 > 3 || Math.floor(n / 10) === 1 ? 0 : n % 10]}`;

function pick<T>(ctx: SimContext, xs: readonly T[]): T {
  return xs[Math.floor(rand(ctx) * xs.length)];
}

/** One of them, by weight (`sum` their total). */
function weighted<T>(ctx: SimContext, xs: readonly T[], w: readonly number[], sum: number): T {
  let x = rand(ctx) * sum;

  for (let i = 0; i < xs.length; i++) if ((x -= w[i]) < 0) return xs[i];

  return xs[xs.length - 1];
}

/** The summer campaigns' work: scheduled, so never bundled, and it never stops its turbine by itself. */
export const SCHEDULED: ReadonlySet<string> = new Set(['service', 'drone', 'blade']);

/** The classes a service eases (the trips and the repairs; the replacements are the parts' own). */
const SERVICED: readonly FaultClass[] = ['reset', 'inside', 'outside'];

/** Give an order a class's work: its hours, technicians and limits. */
function giveWork(ctx: SimContext, f: Fault, cls: FaultClass): void {
  const C = ctx.content.operations.faults.classes[cls],
    hours = Math.round((C.hours[0] + rand(ctx) * (C.hours[1] - C.hours[0])) * 2) / 2;

  Object.assign(f, {
    cls,
    hours,
    left: hours,
    techs: C.techs,
    wind: C.wind,
    day: !!C.day,
    warm: !!C.warm,
    resetAt: null,
  });
  const S = desk(ctx).stats;
  S.opened[cls] = (S.opened[cls] ?? 0) + 1;
  takePart(ctx, f);
}

/** A new fault at a turbine: a trip (for the desk to reset) or a work order. */
export function openOrder(ctx: SimContext, s: Site, cls: FaultClass, kind?: string, stops?: boolean): Fault {
  const D = desk(ctx),
    C = ctx.content.operations.faults.classes[cls];

  const f: Fault = {
    id: `wo${D.next++}`,
    site: s.id,
    kind: kind ?? pick(ctx, C.parts),
    hours: 0,
    t: ctx.t,
    by: null,
    stops: stops ?? rand(ctx) < C.stop_share,
  };

  giveWork(ctx, f, cls);

  if (cls === 'reset') {
    const [a, b] = ctx.content.operations.faults.reset.delay_h;
    f.resets = 0;
    f.resetAt = ctx.t + a + rand(ctx) * (b - a);
  }

  if (f.stops) s.fault = f.id;
  workOrders(ctx).push(f);

  return f;
}

/** A trip the desk can't reset becomes a repair inside: a team's job. */
function toTeam(ctx: SimContext, f: Fault, why: string): void {
  const s = siteReq(ctx, f.site);
  giveWork(ctx, f, 'inside');
  desk(ctx).stats.toTeam++;
  note(ctx, `${s.name}: ${f.kind}, ${why}: a team's job (~${f.hours} h)`, 'warn');
}

/** A work order done: out of the backlog, and its turbine back in service if it had stopped it. */
export function finishOrder(ctx: SimContext, f: Fault, by: string): void {
  const s = siteReq(ctx, f.site),
    S = desk(ctx).stats;

  ctx.store.setResource(
    FAULTS,
    workOrders(ctx).filter((x) => x !== f),
  );

  if (s.fault === f.id) s.fault = null;
  const cls = found(f.cls, `order ${f.id}'s class`);
  S.done[cls] = (S.done[cls] ?? 0) + 1;

  if (f.cls !== 'reset')
    note(ctx, `${s.name}: ${f.kind} done${f.stops ? ', the turbine back in service' : ''}`, 'good', by);
}

/** A turbine's trips in the last repeat_h hours, with this one (the week's are kept, for its card). */
function tripsAt(ctx: SimContext, s: Site): number {
  const D = desk(ctx),
    R = ctx.content.operations.faults.reset;

  const ts = (D.trips[s.id] ?? []).filter((t) => ctx.t - t < 168);
  ts.push(ctx.t);
  D.trips[s.id] = ts;

  return ts.filter((t) => ctx.t - t < R.repeat_h).length;
}

/** A trip: the turbine stops; the desk resets it, or (a repeat trip, unless reset blind) sends a team. */
export function trip(ctx: SimContext, s: Site): void {
  const D = desk(ctx),
    R = ctx.content.operations.faults.reset,
    f = openOrder(ctx, s, 'reset');

  D.stats.trips++;

  if (tripsAt(ctx, s) < R.repeat_n) return;
  D.stats.repeats++;

  if (D.orders.blind) {
    f.blind = true;
    note(ctx, `${s.name}: ${f.kind}, the ${nth(R.repeat_n)} trip in a day: the desk resets it blind`, 'warn');

    return;
  }

  toTeam(ctx, f, `the ${nth(R.repeat_n)} trip in a day`);
}

/** The desk's remote resets falling due: it runs again, it trips again (try again or send a team), or (blind) breaks. */
function resets(ctx: SimContext): void {
  const D = desk(ctx),
    R = ctx.content.operations.faults.reset;

  // (finishing one replaces the list: this goes on over the one it started with)
  for (const f of workOrders(ctx)) {
    if (f.cls !== 'reset' || f.resetAt == null || ctx.t < f.resetAt) continue;
    const s = siteReq(ctx, f.site);
    D.stats.resets++;
    f.resets = (f.resets ?? 0) + 1;

    if (rand(ctx) < R.success) {
      if (f.blind && rand(ctx) < R.blind_damage) {
        D.stats.blindDamage++;
        f.kind = `${pick(ctx, ctx.content.operations.faults.classes.small.parts)}, damaged by a blind reset`;
        giveWork(ctx, f, 'small');
        note(ctx, `${s.name}: the blind reset did damage: ${f.kind} (~${f.hours} h)`, 'bad');
        continue;
      }

      if (f.blind) D.stats.blind++;
      D.stats.resetsOk++;
      finishOrder(ctx, f, 'desk');
      continue;
    }

    if (f.resets < D.orders.resets) {
      const [a, b] = R.delay_h;
      f.resetAt = ctx.t + a + rand(ctx) * (b - a);
    } else toTeam(ctx, f, `${f.resets === 1 ? 'the reset' : `${f.resets} resets`} didn't clear it`);
  }
}

/** A work order comes in at a turbine (not a trip): the desk is told, and a large one is the jack-up's. */
export function fault(ctx: SimContext, s: Site, cls: FaultClass, stops: boolean, kind?: string): Fault {
  const F = ctx.content.operations.faults,
    JD = ctx.content.operations.jackup,
    f = openOrder(ctx, s, cls, kind, stops);

  if (stops) came(ctx, cls);

  if (cls === 'large') {
    note(ctx, `${s.name}: ${f.kind} failed: a jack-up's job (${f.techs} technicians, ~${f.hours} h)`, 'bad');
    notice(ctx, {
      key: `large:${f.id}`,
      kind: 'info',
      advisor: 'ops',
      text: `${s.name}: the ${f.kind} has failed. It's a jack-up's job${f.partAt ? `, and the part comes ${ctx.calendar?.label(f.partAt) ?? 'later'} (none on the shelf)` : ', the part on the shelf'}: ${JD.name} is ${desk(ctx).jackup ? 'booked' : `on ${JD.notice_days} days' notice`}.`,
    });
  } else
    note(
      ctx,
      `${s.name}: ${f.kind} (${F.classes[cls].label.toLowerCase()}, ~${f.hours} h)${f.stops ? ', the turbine has stopped' : ', it runs on'}`,
      f.stops ? 'warn' : 'info',
    );

  return f;
}

/** The year's faults, each substep: new ones at the classes' rates, the resets due, the minors that stop a turbine. */
export const opsFaults: SimSystem = {
  id: 'operate.faults',
  order: 140,
  enabled: operating,
  run(ctx, h) {
    if (ops(ctx).done) return;

    const F = ctx.content.operations.faults,
      sites = turbineSites(ctx).filter((s) => s.live),
      young = (ctx.t - ops(ctx).t0) / 8760 < 1,
      story = storyDef(ctx);

    // a turbine serviced this year trips and needs repairs less
    const done = seasonOf(ctx).service.done,
      eased = ctx.content.operations.campaigns.service.fault_factor,
      weights = sites.map((s) => (done[s.id] != null ? eased : 1)),
      sum = weights.reduce((a, b) => a + b, 0);

    for (const cls of CLASSES) {
      const serv = SERVICED.includes(cls),
        k = young && F.year1_classes.includes(cls) ? F.year1_factor : 1,
        lambda = (F.classes[cls].per_turbine_year * k * story.rate * (serv ? sum : sites.length) * h) / 8760;

      for (let n = Math.floor(lambda) + (rand(ctx) < lambda % 1 ? 1 : 0); n > 0; n--) {
        // a turbine already stopped by a fault gets only a minor
        const s = serv ? weighted(ctx, sites, weights, sum) : pick(ctx, sites),
          stops = cls === 'reset' || rand(ctx) < F.classes[cls].stop_share;

        if (stops && s.fault) continue;

        if (cls === 'reset') trip(ctx, s);
        else if (!stops || !holdBack(ctx, cls)) fault(ctx, s, cls, stops);
      }
    }

    // those the storyteller held back, whose time has come: on a turbine running now
    for (const cls of due(ctx)) {
      const free = sites.filter((s) => !s.fault);

      if (free.length) fault(ctx, pick(ctx, free), cls, true);
    }

    resets(ctx);

    // a minor waiting for a team may stop its turbine after all (not an inspection or a planned exchange: the part
    // itself says when it fails)
    const p = (F.minor_stop_per_day * h) / 24,
      D = desk(ctx),
      up = new Set(D.visits.filter((v) => v.state === 'up').flatMap((v) => v.orders));

    for (const f of workOrders(ctx)) {
      if (f.stops || !f.cls || f.warning || SCHEDULED.has(f.cls) || up.has(f.id) || rand(ctx) >= p) continue;
      const s = siteReq(ctx, f.site);

      if (s.fault) continue;
      f.stops = true;
      s.fault = f.id;
      D.stats.minorsStopped++;
      note(ctx, `${s.name}: the ${f.kind} has stopped the turbine while it waited for a team`, 'warn');
    }
  },
};

/** Where a stopped turbine's work stands, for the books and the strip. */
export type OrderStage = 'reset' | 'waiting' | 'planned' | 'work' | 'jackup';

export function stageOf(ctx: SimContext, f: Fault): OrderStage {
  if (f.cls === 'reset') return 'reset';

  if (f.cls === 'large') return 'jackup';

  const v = desk(ctx).visits.find((x) => x.orders.includes(f.id));

  return v ? (v.state === 'up' ? 'work' : 'planned') : 'waiting';
}
