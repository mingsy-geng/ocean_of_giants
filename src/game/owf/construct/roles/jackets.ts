// Atlas: the OSS and the RCS, then the turbine jackets. Her barge is towed out with each piece (a jacket, a topside);
// she lifts a jacket onto the seabed, drives its four pin piles through the sleeves (each a watch, a soft start and the
// drive, inside the curtain) and grouts them; on a substation's jacket she then sets its topside from the barge and it
// is secured. The barge itself (fetching each piece from the yard, the tow out and in) is the tow system's.
import { driveFactor, handOver } from '../pack';
import type { ConditionFn, EffectFn, RoleDef, SimContext, StepType } from '../../../../libs/maritime/context';
import type { Site } from '../../../../libs/maritime/components';
import type { StepSpec } from '../../../../libs/maritime/jobs/spec';
import { sailHours, sailStep, workStep, vesselOf } from '../../../../libs/maritime/jobs/engine';
import { note } from '../../../../libs/maritime/journal';
import { restructure } from '../../../../libs/maritime/fleet/structures';
import { hoseAt, jacketOf, outward, pick, piling, queued, siteReq, stations, turbineSites } from '../helpers';
import { chargePackage } from '../piling';
import { surveyed } from '../survey';
import { positionStep } from './turbines';
import { moorOf, tow, towBack, towHome, towOut, towVessel } from '../systems/tow';
import { stepArgs, stepSite, str } from '../../../../libs/maritime/jobs/spec';
import { found } from '../../../../kernel';

/** Atlas's work in her order: the substations, then the turbine jackets. */
export const atlasAssets = (ctx: SimContext): Site[] => [
  ...stations(ctx),
  ...turbineSites(ctx).filter((s) => s.jacket),
];

const assetDone = (s: Site) => (s.station ? !!s.topside : !!s.jkt?.grouted);

export const jacketConditions = {
  /** The barge moored beside her with this piece. */
  onBarge(ctx, _crew, st, a) {
    const t = tow(ctx);

    return t.mode === 'moored' && t.site === st.site && t.piece?.kind === a.kind
      ? null
      : `waits for the barge with the ${str(a, 'kind')}`;
  },
} satisfies Record<string, ConditionFn>;

export const jacketTypes = {
  /** Waiting on station for the barge to be towed in beside her (a serve step: done when it is moored). */
  'barge.in': {
    start(ctx, crew) {
      vesselOf(ctx, crew).hold = 1e9;
    },
    until(ctx, _crew, st) {
      const t = tow(ctx);

      return t.mode === 'moored' && t.site === st.site && t.piece?.kind === stepArgs(st).kind;
    },
    estimate(ctx, _crew, st) {
      const t = tow(ctx),
        a = towVessel(ctx);

      return t.mode === 'moored'
        ? 0
        : t.mode === 'out' || t.mode === 'in'
          ? sailHours(ctx, ctx.cls(a).speed, a.pos, moorOf(siteReq(ctx, stepSite(st))))
          : t.mode === 'loading'
            ? Math.max(0, t.readyAt - ctx.t) + 7
            : 7;
    },
  },
} satisfies Record<string, StepType>;

export const jacketEffects = {
  /** The jacket set on the seabed: the barge goes back for the next piece. */
  jacketSet(ctx, crew, st) {
    const s = siteReq(ctx, stepSite(st)),
      t = tow(ctx);

    jacketOf(s).set = true;
    t.cargo = 0;
    t.piece = null;
    restructure(ctx);
    towBack(ctx);
    note(ctx, `jacket set at ${s.name}`, 'good', crew.id);
  },
  /** A substation's topside on its jacket. */
  topsideSet(ctx, crew, st) {
    const s = siteReq(ctx, stepSite(st)),
      t = tow(ctx);

    s.topside = true;
    t.cargo = 0;
    t.piece = null;
    towBack(ctx);
    note(ctx, `${s.name} topside set on its jacket`, 'good', crew.id);
    ctx.events.emit('topside', { site: s.id });
  },
  topsideSecured(ctx, crew, st) {
    const s = siteReq(ctx, stepSite(st));
    vesselOf(ctx, crew).ignore = { x: s.x, z: s.z };
    note(ctx, `${s.name} topside secured: ready for its cables and hook-up`, 'good', crew.id);
  },
  /** The pin piles grouted: the jacket stands (a turbine's carries its own TP). */
  grouted(ctx, crew, st) {
    const s = siteReq(ctx, stepSite(st));
    jacketOf(s).grouted = true;
    s.found = 2;
    handOver(ctx, s);
    s.future = false;
    s.scour = 1;
    s.hole = 0;
    const h = hoseAt(ctx, s.id);

    if (h) h.done = true;
    chargePackage(ctx, crew);
    piling(ctx).pin = null;
    vesselOf(ctx, crew).ignore = { x: s.x, z: s.z };
    restructure(ctx);
    note(
      ctx,
      s.station
        ? `${s.name} jacket piled and grouted: its topside next`
        : `jacket at ${s.name} piled and grouted: ready for its cable and turbine`,
      'good',
      crew.id,
    );
    ctx.events.emit('pile.done', { site: s.id });
  },
} satisfies Record<string, EffectFn>;

export const sscvRole: RoleDef = {
  id: 'sscv',
  plan(ctx, crew) {
    const todo = atlasAssets(ctx).filter((s) => !assetDone(s));

    if (!todo.length) {
      towHome(ctx);

      return null;
    }

    const t = tow(ctx),
      free = todo.filter((x) => !x.busy);

    const piece = t.piece ? siteReq(ctx, t.piece.site) : null;

    const s =
      t.cargo > 0 && piece && todo.includes(piece) && !piece.busy
        ? piece
        : queued(crew, free)
          ? pick(ctx, crew, free)
          : free[0]; // the piece aboard, yours, or in order

    if (!s) {
      crew.why = 'waits for a free site';

      return [];
    }

    if (!surveyed(ctx, s)) {
      crew.why = `waits for the survey of ${s.name} (Sounder)`;

      return [];
    }

    s.busy = crew.id;

    const pkg =
      crew.task?.site === s.id && crew.task.pkg
        ? crew.task.pkg
        : { ...found(crew.pkgDefault, `${crew.id}'s mitigation package`) };

    crew.task = { site: s.id, pkg, cost: 0, breach: false };

    const J = ctx.content.rules.jackets,
      ST = ctx.content.rules.stations,
      st = { x: s.x + 36, z: s.z + 81, heading: 0 },
      o = outward(s),
      at = { site: s.id };

    const barge = (kind: 'jacket' | 'topside'): StepSpec => ({
      id: 'tow',
      type: 'barge.in',
      kind: 'serve',
      label: `The barge in to ${s.name} with the ${kind}`,
      short: 'barge tow',
      act: 'transit',
      limit: null,
      hours: 3,
      site: s.id,
      critical: false,
      past: 'continue',
      p: { kind },
    });

    const steps: StepSpec[] = [];

    if (jacketOf(s).grouted) {
      // a substation's topside onto its jacket
      steps.push(sailStep(ctx, crew, { x: st.x, z: st.z }, `To ${s.name}`, { site: s.id, short: `to ${s.name}` }));
      steps.push(positionStep(`On DP at ${s.name}`, 0.5, 'topside_lift', st, { act: 'lift', site: s.id }));
      steps.push(barge('topside'));
      steps.push(
        workStep('topside', `Lift the ${s.name} topside onto its jacket`, ST.topside_lift_h, 'lift', 'topside_lift', {
          critical: true,
          part: 'topside',
          site: s.id,
          short: 'topside lift',
          need: [{ fn: 'onBarge', kind: 'topside' }],
          onDone: [{ fn: 'topsideSet' }],
        }),
      );
      steps.push(
        workStep('secure', `Secure the ${s.name} topside`, ST.topside_secure_h, 'work', null, {
          site: s.id,
          short: 'secure',
          past: 'pause',
          onDone: [{ fn: 'topsideSecured' }],
        }),
      );

      return steps;
    }

    if (!jacketOf(s).set) {
      // she waits off the site, with her barge, until the curtain is down (Bulldog must get round the rings)
      if (t.mode === 'port' && t.cargo > 0 && t.piece?.site === s.id) towOut(ctx, s);
      steps.push(
        sailStep(ctx, crew, { x: s.x + o.x * 520 + o.z * 150, z: s.z + o.z * 520 - o.x * 150 }, `To ${s.name}`, {
          site: s.id,
          short: `to ${s.name}`,
        }),
      );
      steps.push(
        sailStep(ctx, crew, { x: st.x, z: st.z }, `Move in over ${s.name}`, {
          id: 'approach',
          site: s.id,
          short: 'move in',
          need: [{ fn: 'curtainDown', ...at }, { fn: 'consent' }],
        }),
      );
      steps.push(positionStep(`On DP at ${s.name}`, 0.5, 'jacket_lift', st, { act: 'lift', site: s.id }));
      steps.push(barge('jacket'));
      steps.push(
        workStep('jacket', `Lift and set the jacket at ${s.name}`, J.lift_h, 'lift', 'jacket_lift', {
          critical: true,
          part: 'jacket',
          site: s.id,
          short: 'jacket lift',
          need: [{ fn: 'onBarge', kind: 'jacket' }],
          onDone: [{ fn: 'jacketSet' }],
        }),
      );
    } else {
      steps.push(sailStep(ctx, crew, { x: st.x, z: st.z }, `To ${s.name}`, { site: s.id, short: `to ${s.name}` }));
      steps.push(positionStep(`On DP at ${s.name}`, 0.5, 'pin_pile', st, { act: 'lift', site: s.id }));
    }

    const pinPhase = (phase: string, leg: number) => ({ onStart: [{ fn: 'pinPhase', site: s.id, phase, leg }] });
    const hammer = [{ fn: 'pinAir', ...at }, { fn: 'consent' }, { fn: 'hammerFree' }];

    for (let leg = jacketOf(s).legs + 1; leg <= 4; leg++) {
      steps.push(
        workStep('watch', `Marine mammal watch (pin pile ${leg})`, J.watch_h, 'pile', null, {
          type: 'pile.watch',
          site: s.id,
          critical: true,
          past: 'pause',
          short: 'watch',
          leg,
          need: [{ fn: 'curtainDown', ...at }, { fn: 'watch' }, { fn: 'consent' }],
          p: { hours: J.watch_h },
          ...pinPhase('watch', leg),
        }),
      );
      steps.push(
        workStep('soft', `Soft start, pin pile ${leg}`, J.soft_h, 'pile', 'pin_pile', {
          type: 'pile.soft',
          site: s.id,
          critical: true,
          past: 'pause',
          holdLoss: 0,
          short: 'soft start',
          leg,
          need: hammer,
          p: { which: 'pin' },
        }),
      );
      steps.push(
        workStep('drive', `Drive pin pile ${leg}`, +(J.drive_h * driveFactor(ctx, s)).toFixed(1), 'pile', 'pin_pile', {
          type: 'pile.drive',
          site: s.id,
          critical: true,
          past: 'pause',
          holdLoss: 0,
          short: `pin ${leg}`,
          leg,
          need: hammer,
          p: { which: 'pin' },
          ...pinPhase('drive', leg),
        }),
      );

      // unseen hard ground: the first pin refuses short, drilled out (a pin pile: half a monopile's drilling)
      if (leg === 1 && s.refusal)
        steps.push(
          workStep(
            'refusal',
            `Refusal at ${s.name}: drill out pin pile 1`,
            ctx.content.develop.zone.ground.refusal_h / 2,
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
        );

      if (leg < 4)
        steps.push(
          workStep('reposition', 'Move the hammer to the next sleeve', J.reposition_h, 'lift', 'pin_pile', {
            site: s.id,
            critical: true,
            past: 'pause',
            short: 'reposition',
          }),
        );
    }

    steps.push(
      workStep('grout', `Grout the pin piles at ${s.name}`, J.grout_h, 'work', null, {
        site: s.id,
        critical: true,
        past: 'pause',
        short: 'grout',
        onDone: [{ fn: 'grouted' }],
      }),
    );

    return steps;
  },
};
