// The O&M jack-up (on the map, and a decision). The desk books her by its standing order: at once for each large replacement, or when a batch of them
// waits (one mobilisation for all), or the oldest has waited long enough; and never sooner than she'd find a part to
// fit (the shelf, or the first to come). Booked, she comes after her notice from the yard: the build's Heron,
// chartered and renamed. In the field she takes the jobs whose parts are in, each in turn: sail, position, jack up (Hs 2),
// the exchange (in a hub wind the lift allows: a blade's 10 m/s, the rest 12), jack down. Her charter (the day rate
// from her arrival, and the mobilisation) is the desk's; with nothing left she goes home, and a job booked as she
// goes turns her back.
import type { EffectFn, RoleDef, SimContext, StepType } from '../../../libs/maritime/context';
import type { Crew, Site } from '../../../libs/maritime/components';
import { CREW } from '../../../libs/maritime/components';
import type { StepSpec } from '../../../libs/maritime/jobs/spec';
import { str } from '../../../libs/maritime/jobs/spec';
import { planNext, sailStep, vesselOf, workStep } from '../../../libs/maritime/jobs/engine';
import { jackStep, positionStep } from '../construct/roles/turbines';
import { makeCrew } from '../construct/plugin';
import { siteReq } from '../construct/helpers';
import type { Fault } from '../construct/state';
import { note } from '../../../libs/maritime/journal';
import { operating } from '../session/phase';
import { desk, finishOrder, orderOf, workOrders } from './faults';
import { waitsForPart } from './spares';
import type { Jackup } from './state';
import { found } from '../../../kernel';

/** The roster's vessel chartered as the O&M jack-up. */
export const JACKUP = 'tpj';

/** Where she stands off a turbine to jack up. */
const stationOf = (s: Site) => ({ x: s.x - 65, z: s.z + 41, heading: 0 });

/** When she'd be at a job booked now: her arrival (booked), now (in the field), or after her notice. */
function reach(ctx: SimContext): number {
  const J = desk(ctx).jackup;

  return J ? (J.state === 'booked' ? J.arriveT : ctx.t) : ctx.t + ctx.content.operations.jackup.notice_days * 24;
}

/** The large jobs waiting for her whose parts will be in when she gets to them (a few days' grace). */
export function readyForJackup(ctx: SimContext): Fault[] {
  const by = reach(ctx) + 3 * 24;

  return workOrders(ctx).filter((f) => f.cls === 'large' && !f.by && (f.partAt ?? ctx.t) <= by);
}

/** Book her now (or, booked, add to her queue) for the large jobs whose parts will be in. */
export function bookJackup(ctx: SimContext, why: string): Jackup | null {
  const D = desk(ctx),
    JD = ctx.content.operations.jackup,
    jobs = readyForJackup(ctx);

  if (!jobs.length) return D.jackup;

  if (!D.jackup) {
    D.jackup = { state: 'booked', bookedT: ctx.t, arriveT: ctx.t + JD.notice_days * 24, queue: [], current: null };
    D.stats.jackups++;
    note(ctx, `Ops desk: the jack-up ${JD.name} booked (${why}), ${JD.notice_days} days' notice`, 'warn');
  }

  const J = D.jackup;

  for (const f of jobs) {
    f.by = 'jackup';
    J.queue.push(f.id);
  }

  // (going home: she turns back for it)
  if (J.state === 'home') {
    J.state = 'site';
    const c = ctx.store.get(JACKUP, CREW);

    if (c) planNext(ctx, c);
    note(ctx, `${JD.name} turns back: another large replacement`, 'info', JACKUP);
  }

  return J;
}

/** The desk's booking rule: the batch, or the oldest's days, counting the jobs whose parts will be in for her (one
 *  waiting months for its part is booked when the part is within her notice). */
function book(ctx: SimContext): void {
  const D = desk(ctx),
    O = D.orders,
    jobs = readyForJackup(ctx);

  if (!jobs.length) return;

  if (D.jackup) {
    bookJackup(ctx, 'another job');

    return;
  }

  const oldest = Math.max(...jobs.map((f) => ctx.t - f.t));

  if (jobs.length < O.jackupBatch && !(O.jackupDays > 0 && oldest >= O.jackupDays * 24)) return;

  bookJackup(ctx, jobs.length > 1 ? `${jobs.length} large replacements` : 'a large replacement');
}

/** She arrives from the yard: the roster's jack-up, on hire under the charter's name. */
function arrive(ctx: SimContext): void {
  const JD = ctx.content.operations.jackup,
    a = vesselOf(ctx, JACKUP),
    y = ctx.map.yard;

  Object.assign(a, { hidden: false, name: JD.name, pos: { x: y.x, z: y.z }, path: null, goal: null, jack: 0 });
  Object.assign(a, { stationary: false, alongside: null, dockTo: null, anchor: null, arrive: null });

  const crew = ctx.store.get(JACKUP, CREW) ?? makeCrew(ctx, JACKUP);
  // (her charter is the desk's: the day rate here would count it twice)
  Object.assign(crew, {
    onHire: true,
    finished: false,
    dayRate: 0,
    manual: false,
    standby: 'dp',
    state: 'idle',
    cargo: 0,
  });
  ctx.store.set(JACKUP, CREW, crew);
  planNext(ctx, crew);
}

/** The jack-up, each substep: booked by the rule; on her way; on charter (her day rate) until she is home. */
export function jackupDesk(ctx: SimContext, h: number): void {
  book(ctx);

  const D = desk(ctx),
    JD = ctx.content.operations.jackup,
    J = D.jackup;

  if (!J) return;

  if (J.state === 'booked') {
    if (ctx.t < J.arriveT) return;
    J.state = 'site';
    D.stats.jackupCost += JD.mobilisation_eur;
    note(
      ctx,
      `the jack-up ${JD.name} is on her way out: ${J.queue.length} large replacement${J.queue.length > 1 ? 's' : ''}`,
      'info',
      JACKUP,
    );
    arrive(ctx);
  }

  D.stats.jackupCost += (JD.day_rate_eur * h) / 24;
  D.stats.jackupDays += h / 24;
}

/** An exchange's steps at its turbine. */
function exchangeSteps(ctx: SimContext, crew: Crew, f: Fault): StepSpec[] {
  const s = siteReq(ctx, f.site),
    st = stationOf(s);

  return [
    sailStep(ctx, crew, st, `To ${s.name}`, { site: s.id, short: `to ${s.name}`, limit: 'transit_heavy' }),
    positionStep(`Position at ${s.name}`, 0.5, null, st, { site: s.id }),
    jackStep('up', s, ctx.content.operations.jackup.move_h, { critical: true, onDone: [{ fn: 'exchangeStop' }] }),
    workStep(
      'exchange',
      `Exchange the ${f.kind}`,
      f.left ?? f.hours,
      'lift',
      (f.wind ?? Infinity) <= 10 ? 'lift_blade' : 'lift_nacelle',
      {
        type: 'ops.exchange',
        short: 'exchange',
        site: s.id,
        past: 'pause',
        p: { order: f.id },
      },
    ),
    jackStep('down', s, 4, { critical: true }),
  ];
}

/** Her next job (a part in for it), or her wait for one, or home. */
function jackupPlan(ctx: SimContext, crew: Crew): StepSpec[] {
  const J = desk(ctx).jackup,
    a = vesselOf(ctx, crew),
    pre = (a.jack ?? 0) > 0 ? [jackStep('down', null)] : [];

  if (!J) return []; // (off charter: nothing until she is booked again)

  if (J.state === 'site') {
    J.current = null;
    const jobs = J.queue.map((id) => orderOf(ctx, id)).filter((f): f is Fault => !!f);

    J.queue = jobs.map((f) => f.id);
    const f = jobs.find((x) => !waitsForPart(ctx, x));

    if (f) {
      J.current = f.id;
      J.queue = J.queue.filter((x) => x !== f.id);

      return [...pre, ...exchangeSteps(ctx, crew, f)];
    }

    if (jobs.length) {
      const first = Math.min(...jobs.map((x) => x.partAt ?? ctx.t));
      crew.why = `waits for the part, due ${ctx.calendar?.label(first) ?? ''}`;

      return pre;
    }

    J.state = 'home';
  }

  return [
    ...pre,
    sailStep(ctx, crew, ctx.map.yard, 'Home: her charter done', {
      short: 'home',
      limit: 'transit_heavy',
      onDone: [{ fn: 'jackupHome' }],
    }),
  ];
}

export const jackupTypes = {
  'ops.exchange': {
    tick(ctx, _crew, st, f) {
      const o = orderOf(ctx, str(st.p, 'order'));

      if (o) o.left = Math.max(0, o.hours * (1 - f));
    },
    done(ctx, crew, st) {
      const o = orderOf(ctx, str(st.p, 'order')),
        s = st.site ? siteReq(ctx, st.site) : null;

      if (o) finishOrder(ctx, o, crew.id);

      if (s?.stopped === 'work') s.stopped = null;
      found(desk(ctx).jackup, 'the jack-up').current = null;
    },
  },
} satisfies Record<string, StepType>;

export const jackupEffects = {
  /** Jacked up beside it: the turbine stops for the exchange (a planned one was still running). */
  exchangeStop(ctx, _crew, st) {
    const s = st.site ? siteReq(ctx, st.site) : null;

    if (s && !s.fault && !s.stopped) s.stopped = 'work';
  },
  /** Home: her charter ends (off the map, off hire). */
  jackupHome(ctx, crew) {
    const D = desk(ctx);

    if (D.jackup?.state !== 'home') return;
    D.jackup = null;
    Object.assign(crew, { onHire: false, plan: [], i: 0, state: 'idle' });
    vesselOf(ctx, crew).hidden = true;
    note(ctx, `the jack-up ${ctx.content.operations.jackup.name} is off charter, her work done`, 'good');
  },
} satisfies Record<string, EffectFn>;

/** Heron, operating: the O&M jack-up's work. */
export const jackupRole = (base: RoleDef): RoleDef => ({
  ...base,
  plan: (ctx, crew) => (operating(ctx) ? jackupPlan(ctx, crew) : base.plan(ctx, crew)),
});
