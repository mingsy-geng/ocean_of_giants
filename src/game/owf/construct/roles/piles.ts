// The monopiles: Anvil drives each pile with its mitigation package (curtain, deterrent, soft start, PAM), and
// Bulldog lays the bubble curtain for the next pile (Anvil's or Atlas's), runs its compressors while the hammer works,
// and recovers the hose after.
import type { ConditionFn, ResolverFn, RoleDef, SimContext, StepType } from '../../../../libs/maritime/context';
import { CREW as CREW_KEY, VESSEL, type Crew, type Site } from '../../../../libs/maritime/components';
import type { StepSpec } from '../../../../libs/maritime/jobs/spec';
import { crewByRole, estimate, sailStep, workStep, vesselOf } from '../../../../libs/maritime/jobs/engine';
import { note } from '../../../../libs/maritime/journal';
import { MITIGATION } from '../../../../libs/maritime/env/noise';
import {
  clamp01,
  dist,
  hoseAt,
  hoseById,
  outward,
  pick,
  piling,
  pileDone,
  queued,
  site,
  siteReq,
  stations,
  turbineSites,
} from '../helpers';
import { PILING_H as H, anvilStand, hoursToHammer, requestCurtain } from '../piling';
import { surveyed } from '../survey';
import { portTrip } from './supply';
import { positionStep } from './turbines';
import type { Hose } from '../state';
import { num, stepArgs, stepSite, str } from '../../../../libs/maritime/jobs/spec';
import { termOf } from '../../content';
import { driveFactor } from '../pack';
import { found } from '../../../../kernel';

/** The pile's steps, from moving in over the site to the hammer off. */
function pileSteps(
  ctx: SimContext,
  s: Site,
  sail: (to: null, label: string, o: Partial<StepSpec>) => StepSpec,
): StepSpec[] {
  const at = { site: s.id };
  const phase = (p: string) => ({ onStart: [{ fn: 'pilePhase', site: s.id, phase: p }] });

  return [
    sail(null, `Move in over ${s.name}`, {
      id: 'approach',
      short: 'move in',
      site: s.id,
      need: [{ fn: 'curtainDown', ...at }, { fn: 'consent' }],
      resolve: { fn: 'anvilStand', ...at },
    }),
    positionStep(`On DP over ${s.name}`, H.position, 'upend', null, {
      act: 'work',
      site: s.id,
      critical: true,
      past: 'abort',
      short: 'position',
      resolve: { fn: 'anvilStand', ...at },
      need: [{ fn: 'consent' }],
      ...phase('position'),
    }),
    workStep('upend', 'Upend and lower the monopile', H.upend, 'lift', 'upend', {
      site: s.id,
      critical: true,
      short: 'upend',
      ...phase('upend'),
    }),
    workStep('watch', 'Marine mammal watch', H.watch, 'pile', null, {
      type: 'pile.watch',
      site: s.id,
      critical: true,
      short: 'watch',
      past: 'pause',
      need: [{ fn: 'watch' }, { fn: 'consent' }],
      p: { hours: H.watch },
      ...phase('watch'),
    }),
    workStep('soft', 'Soft start', H.soft, 'pile', 'pile', {
      type: 'pile.soft',
      site: s.id,
      critical: true,
      past: 'pause',
      short: 'soft start',
      need: [{ fn: 'curtainAir', ...at }, { fn: 'consent' }, { fn: 'hammerFree' }],
      holdLoss: 0,
      p: { which: 'job' },
    }),
    workStep('drive', 'Drive the monopile', +(H.drive * driveFactor(ctx, s)).toFixed(1), 'pile', 'pile', {
      type: 'pile.drive',
      site: s.id,
      critical: true,
      past: 'pause',
      short: 'drive',
      need: [{ fn: 'curtainAir', ...at }, { fn: 'consent' }, { fn: 'hammerFree' }],
      holdLoss: 0,
      p: { which: 'job' },
      ...phase('drive'),
    }),
    // unseen hard ground: the pile refuses short of its depth; the plug is drilled out and it goes on
    ...(s.refusal
      ? [
          workStep(
            'refusal',
            `Refusal at ${s.name}: drill out the plug`,
            ctx.content.develop.zone.ground.refusal_h,
            'pile',
            null,
            {
              site: s.id,
              critical: true,
              short: 'refusal: drill',
              past: 'pause',
              onStart: [{ fn: 'refusalNote', site: s.id }],
            },
          ),
        ]
      : []),
    workStep('finish', 'Hammer off', H.finish, 'work', null, {
      type: 'pile.finish',
      site: s.id,
      critical: true,
      short: 'hammer off',
      past: 'pause',
      ...phase('finish'),
    }),
  ];
}

/** Anvil: the monopiles, each with its mitigation package. */
export const fivRole: RoleDef = {
  id: 'fiv',
  plan(ctx, crew) {
    const todo = turbineSites(ctx).filter((s) => s.found === 0 && !s.jacket);

    if (!todo.length) return null;

    const R = ctx.content.rules,
      cap = termOf(R, 'fiv', 'capacity'),
      perPile = termOf(R, 'fiv', 'load_h_per_pile');

    if (crew.cargo === 0)
      return portTrip(
        ctx,
        crew,
        'Load monopiles',
        perPile * Math.min(cap, todo.length),
        { item: 'piles', cap, todo: todo.length, perItem: perPile },
        { need: [{ fn: 'quayPiles', todo: todo.length }] },
      );

    const free = todo.filter((x) => !x.busy && surveyed(ctx, x)),
      laid = free.filter((x) => hoseAt(ctx, x.id));

    if (!free.length && todo.some((x) => !x.busy)) {
      crew.why = 'waits for the pre-installation survey (Sounder)';

      return [];
    }

    const s = pick(ctx, crew, queued(crew, free) ? free : laid.length ? laid : free); // yours first, then a curtain already down

    if (!s) {
      crew.why = 'waits for a free site';

      return [];
    }

    s.busy = crew.id;
    const pkg = { ...found(crew.pkgDefault, `${crew.id}'s mitigation package`) };
    crew.task = { site: s.id, pkg, cost: 0, breach: false };

    const o = outward(s),
      wait = { x: s.x + o.x * 450, z: s.z + o.z * 450 };

    requestCurtain(s, pkg);

    return [
      sailStep(ctx, crew, wait, `To ${s.name}`, { site: s.id, short: `to ${s.name}` }),
      ...pileSteps(ctx, s, (to, label, op) => sailStep(ctx, crew, to, label, op)),
    ];
  },
};

// ---- Bulldog: the bubble curtain ----

/** Who drives the piles at a site: Atlas at a jacket, Anvil at a monopile. */
const pilerOf = (ctx: SimContext, s: Site): Crew | undefined =>
  s.jacket ? crewByRole(ctx, 'sscv') : crewByRole(ctx, 'fiv');

/** Hours of a crew's plan left (her current step from where it stands). */
export const remainingHours = (crew: Crew): number =>
  crew.plan.slice(crew.i).reduce((a, st, k) => a + (k === 0 ? Math.max(0, st.hours - crew.progress) : st.hours), 0);

const ring = (h: Hose, r: number) =>
  found(
    h.rings.find((x) => x.r === r),
    `ring ${r} of hose ${h.id}`,
  );

/** A hose's outer ring. */
const outerRing = (h: Hose) => found(h.rings.at(-1), `the outer ring of hose ${h.id}`);

/** The mitigation curtain a piler's task is under. */
const curtainOf = (c: Crew) => found(c.task?.pkg, `${c.id}'s mitigation package`).curtain;

/** No vessel lies at rest on the rings of a hose still to come in (a jack-up on station for the next job there): she
 *  goes round them, so she waits until it is clear. */
function ringsClear(ctx: SimContext, crew: Crew, h: Hose): boolean {
  const me = vesselOf(ctx, crew),
    hull = ctx.cls(me).hull;

  return ctx.store
    .all(VESSEL)
    .every(
      (b) =>
        b === me ||
        b.hidden ||
        b.onshore ||
        b.v > 0.3 ||
        h.rings.every((rg) => rg.laid <= 0 || Math.abs(dist(b.pos, h) - rg.r) > ctx.cls(b).hull + hull),
    );
}

/** Lay or recover one hose ring: round it at a crawl, the hose paying out (or coming in) behind her. */
function ringSteps(ctx: SimContext, crew: Crew, hose: Hose, r: number, lay: boolean): StepSpec[] {
  return [
    sailStep(ctx, crew, null, `To ${lay ? 'lay' : 'recover'} the curtain`, {
      short: lay ? 'to lay' : 'to recover',
      resolve: { fn: 'ringStart', hose: hose.id, r },
    }),
    workStep(
      lay ? 'lay' : 'recover',
      `${lay ? 'Lay' : 'Recover'} the curtain hose (${r} m ring)`,
      lay ? H.ringLay : H.ringRecover,
      'curtain',
      'curtain_lay',
      {
        type: 'curtain.ring',
        past: 'pause',
        holdLoss: 0,
        short: lay ? 'lay' : 'recover',
        site: hose.site,
        p: { hose: hose.id, r, lay },
      },
    ),
  ];
}

export const curtainResolvers = {
  /** Where to start a ring: the point on it nearest where she is. */
  ringStart(ctx, crew, _st, a) {
    const h = found(hoseById(ctx, str(a, 'hose')), `hose ${str(a, 'hose')}`),
      rg = ring(h, num(a, 'r')),
      v = vesselOf(ctx, crew);

    rg.a0 = Math.atan2(v.pos.z - h.z, v.pos.x - h.x);

    return { x: h.x + Math.cos(rg.a0 ?? 0) * rg.r, z: h.z + Math.sin(rg.a0 ?? 0) * rg.r };
  },
  anvilStand: (ctx, _crew, _st, a) => anvilStand(ctx, siteReq(ctx, str(a, 'site'))),
} satisfies Record<string, ResolverFn>;

export const curtainTypes = {
  'curtain.ring': {
    start(ctx, crew) {
      const a = vesselOf(ctx, crew);
      a.path = null;
      a.hold = 1e9;
    },
    tick(ctx, crew, st, f, h) {
      const hose = hoseById(ctx, str(st.p, 'hose'));

      if (!hose) return;

      const rg = ring(hose, num(st.p, 'r')),
        a = vesselOf(ctx, crew),
        lay = !!stepArgs(st).lay;

      const ang = (rg.a0 ?? 0) + f * Math.PI * 2,
        tx = hose.x + Math.cos(ang) * rg.r,
        tz = hose.z + Math.sin(ang) * rg.r;

      const k = Math.min(1, h / 0.05);
      a.pos.x += (tx - a.pos.x) * k;
      a.pos.z += (tz - a.pos.z) * k;
      a.heading = Math.atan2(-Math.cos(ang), -Math.sin(ang)); // along the ring, counter-clockwise on the chart
      a.v = 0.4;

      if (lay) {
        rg.laid = Math.max(rg.laid, f);
        rg.a = rg.a0 ?? 0;
        rg.span = rg.laid * Math.PI * 2;
      } else {
        rg.laid = Math.min(rg.laid, 1 - f);
        rg.a = (rg.a0 ?? 0) + (1 - rg.laid) * Math.PI * 2;
        rg.span = rg.laid * Math.PI * 2;
      }
    },
    done(ctx, crew, st) {
      const P = piling(ctx),
        hose = hoseById(ctx, str(st.p, 'hose')),
        lay = !!stepArgs(st).lay;

      vesselOf(ctx, crew).v = 0;

      if (!hose) return;
      const rg = ring(hose, num(st.p, 'r'));
      rg.laid = lay ? 1 : 0;
      rg.span = rg.laid * Math.PI * 2;

      if (!lay && hose.rings.every((r) => r.laid <= 0)) P.hoses = P.hoses.filter((x) => x !== hose);

      if (lay && hose.rings.every((r) => r.laid >= 1))
        note(ctx, `${MITIGATION[hose.curtain].label} laid at ${siteReq(ctx, hose.site).name}`, 'good', crew.id);
    },
  },
  /** The compressors running the curtain while the hammer works (a serve step: done when the pile is). */
  'curtain.air': {
    start(ctx, crew) {
      vesselOf(ctx, crew).hold = 1e9;
    },
    tick(ctx, crew, st, _f, h) {
      const hose = hoseById(ctx, crew.task?.hose);

      if (hose) hose.air = clamp01(hose.air + (st.rt?.off ? -h / 0.2 : h / 0.25));
    },
    until(ctx, _crew, st) {
      const s = siteReq(ctx, stepSite(st)),
        piler = ctx.store.get(str(st.p, 'piler'), CREW_KEY);

      return pileDone(s) || piler?.task?.site !== s.id;
    },
    estimate: (ctx, _crew, st) => remainingHours(ctx.store.req(str(st.p, 'piler'), CREW_KEY)),
    done(ctx, crew) {
      const hose = hoseById(ctx, crew.task?.hose);

      if (hose) hose.air = 0;
    },
  },
} satisfies Record<string, StepType>;

export const curtainConditions = {
  /** The piler at the hammer's steps (or the pile done). */
  pilerAtWork(ctx, _crew, st, a) {
    const piler = ctx.store.req(str(a, 'piler'), CREW_KEY),
      s = siteReq(ctx, stepSite(st));

    return ['watch', 'soft', 'drive', 'reposition', 'finish', 'grout'].includes(piler.plan[piler.i]?.id ?? '') ||
      pileDone(s)
      ? null
      : `waits for ${vesselOf(ctx, piler).name}`;
  },
} satisfies Record<string, ConditionFn>;

/**
 * Bulldog's order: a curtain a hammer will want, the soonest first, unless another hammer is due before she could lay
 * it; then an old hose recovered while no hammer is due; then the compressors at the hammer due next (only once it is
 * due within a few hours, so she isn't held at one site while another vessel waits for its curtain).
 */
export const ahtsRole: RoleDef = {
  id: 'ahts',
  plan(ctx, crew) {
    const P = piling(ctx),
      LAY = 2 * H.ringLay + 1.5;

    const old = P.hoses.find(
      (h) =>
        h.done &&
        dist(vesselOf(ctx, found(pilerOf(ctx, siteReq(ctx, h.site)), `the piler at ${h.site}`)).pos, h) >
          outerRing(h).r + 150 &&
        ringsClear(ctx, crew, h),
    );

    const asks = [crewByRole(ctx, 'fiv'), crewByRole(ctx, 'sscv')]
      .flatMap((p) => {
        if (!p?.onHire || !p.task?.pkg || p.task.pkg.curtain === 'none') return [];

        const s = site(ctx, p.task.site);

        return s && !pileDone(s) ? [{ p, s, due: hoursToHammer(p, (st) => estimate(ctx, p, st)) }] : [];
      })
      .sort((x, y) => x.due - y.due);

    type Ask = (typeof asks)[number];

    const hoseFor = ({ p, s }: Ask): Hose => {
      let h = hoseAt(ctx, s.id);
      const curtain = curtainOf(p);

      if (!h) {
        h = { id: `hose${P.nextHose++}`, site: s.id, x: s.x, z: s.z, rings: [], air: 0, curtain };
        P.hoses.push(h);
      }

      for (const r of MITIGATION[curtain].rings)
        if (!h.rings.some((x) => x.r === r)) h.rings.push({ r, laid: 0, a: 0, span: 0 });
      h.rings.sort((a, b) => a.r - b.r);
      h.curtain = curtain;

      return h;
    };

    const unlaid = (x: Ask) => {
      const h = hoseAt(ctx, x.s.id);

      return !h || h.rings.length < MITIGATION[curtainOf(x.p)].rings.length || h.rings.some((r) => r.laid < 1);
    };

    const soonest = asks[0];
    const toLay = asks.find((x) => unlaid(x) && (x === soonest || unlaid(soonest) || soonest.due > LAY + 2));

    if (toLay) {
      const h = hoseFor(toLay);
      crew.task = { hose: h.id, site: toLay.s.id };

      return h.rings.filter((r) => r.laid < 1).flatMap((rg) => ringSteps(ctx, crew, h, rg.r, true));
    }

    if (old && !(soonest && soonest.due < 2.5)) {
      old.recovering = true;
      crew.task = { hose: old.id };

      return old.rings
        .slice()
        .reverse()
        .filter((r) => r.laid > 0)
        .flatMap((rg) => ringSteps(ctx, crew, old, rg.r, false));
    }

    if (!soonest) {
      if (!P.hoses.length && ![...turbineSites(ctx), ...stations(ctx)].some((s) => !pileDone(s))) return null;
      crew.why = 'waits for the next pile';

      return [];
    }

    const { p: piler, s } = soonest,
      h = hoseAt(ctx, s.id);

    if (soonest.due > 6 && !h?.air) {
      crew.why = `waits for ${vesselOf(ctx, piler).name}'s hammer (due in ${Math.round(soonest.due)} h)`;

      return [];
    }

    const hose = found(h, `the hose at ${s.id}`);

    crew.task = { hose: hose.id, site: s.id };

    const o = outward(s),
      R = outerRing(hose).r + 110,
      side = { x: -o.z, z: o.x };

    const stby = { x: s.x + side.x * R, z: s.z + side.z * R };

    return [
      sailStep(ctx, crew, stby, 'To stand by with the compressors', { short: 'to station', site: s.id }),
      {
        id: 'air',
        type: 'curtain.air',
        kind: 'serve',
        label: `Curtain air at ${s.name}`,
        short: 'air',
        act: 'curtain',
        limit: 'curtain_air',
        hours: 9,
        site: s.id,
        critical: false,
        past: 'pause',
        holdLoss: 0,
        need: [{ fn: 'pilerAtWork', piler: piler.id }],
        p: { piler: piler.id },
      },
    ];
  },
};
