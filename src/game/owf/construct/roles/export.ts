// The export system: the landfall crew drills the HDD ducts under the beach and builds the transition joint
// bay; Lodestar pulls the export cable ashore through the duct on a high tide, lays and ploughs it to the RCS and on
// to the OSS, pulling in each end once the topsides are on; the crew joints it ashore; once Beacon has hooked up both
// stations the system is energised from shore, and only then can turbines be commissioned.
import type { ConditionFn, EffectFn, RoleDef, SimContext, StepType } from '../../../../libs/maritime/context';
import { endsOf, shoreFracOf, type Cable, type P2 } from '../../../../libs/maritime/components';
import type { StepSpec } from '../../../../libs/maritime/jobs/spec';
import { sailStep, workStep, vesselOf } from '../../../../libs/maritime/jobs/engine';
import { note, when } from '../../../../libs/maritime/journal';
import { tideState } from '../../../../libs/maritime/env/conditions';
import { along, books, cable, exportCables, exportPair, headingOf, oss, rcs, siteReq, unit } from '../helpers';
import { cableSurveyed } from '../survey';
import { tow } from '../systems/tow';
import { positionStep } from './turbines';
import { num, stepArgs, str } from '../../../../libs/maritime/jobs/spec';
import { GRID, SHORE } from '../../components';
import { found } from '../../../../kernel';

/** The export system is live once both stations are hooked up, the cable is in at every end and jointed ashore. */
export function checkLive(ctx: SimContext): void {
  const G = ctx.store.resource(GRID),
    ex = exportCables(ctx);

  if (
    G.exportLive ||
    !(
      oss(ctx).hooked &&
      rcs(ctx).hooked &&
      ctx.store.resource(SHORE).jointed &&
      ex.every((e) => endsOf(e).a && endsOf(e).b)
    )
  )
    return;
  G.exportLive = true;
  books(ctx).exportLiveT = ctx.t;

  for (const e of ex) e.live = true;
  note(ctx, 'The export system is energised from shore: the farm can take power', 'good');
  ctx.events.emit('exportLive', undefined);
}

const exp = (ctx: SimContext, st: StepSpec): Cable => found(cable(ctx, st.cable), `the cable of step '${st.id}'`);

/** Why Lodestar can't come in to a substation to pull a cable in yet, or null: its topside isn't on, or the barge
 *  that brought it is still alongside Atlas there (it moors where she would lie). */
function substationClear(ctx: SimContext, site: string): string | null {
  const s = siteReq(ctx, site),
    t = tow(ctx);

  if (!s.topside) return `waits for the ${s.name} topside (Atlas)`;

  return (t.mode === 'in' || t.mode === 'moored') && t.site === s.id
    ? `waits for the barge to clear the ${s.name}`
    : null;
}

export const exportConditions = {
  routeSurveyed: (ctx, _c, _st, a) =>
    cableSurveyed(ctx, cable(ctx, str(a, 'cable'))) ? null : 'waits for the export route survey (Sounder)',
  hddDone: (ctx) => (ctx.store.resource(SHORE).hdd < 1 ? 'waits for the HDD ducts (landfall crew)' : null),
  tjbDone: (ctx) => (ctx.store.resource(SHORE).tjb < 1 ? 'waits for the joint bay (landfall crew)' : null),
  /** The shore pull-in starts on the rising tide near high water, so she can stand close in. */
  tide(ctx) {
    const T = tideState(ctx.t),
      m = ctx.content.rules.export.shore_tide_m;

    if (T.level >= m) return null;

    return `waits for the tide (high water ${when(ctx, T.nextHW).split(' ')[1]})`;
  },
  /** The substation's topside on, and the barge that brought it gone (it moors where she would lie). */
  topside: (ctx, _c, _st, a) => substationClear(ctx, str(a, 'site')),
  cableAshore: (ctx) =>
    endsOf(exportCables(ctx)[0]).a ? null : 'waits for the export cable to come ashore (Lodestar)',
} satisfies Record<string, ConditionFn>;

export const exportTypes = {
  'export.shore': {
    start(ctx, crew, st) {
      const a = vesselOf(ctx, crew);
      a.path = null;
      a.hold = 1e9;
      exp(ctx, st).busy = crew.id;
    },
    tick(ctx, _crew, st, f) {
      const e = exp(ctx, st);
      e.laid = Math.max(e.laid, shoreFracOf(e) * f);
    },
    done(ctx, crew, st) {
      const e = exp(ctx, st);
      endsOf(e).a = true;
      e.laid = Math.max(e.laid, shoreFracOf(e));
      note(ctx, 'export cable pulled ashore into the joint bay', 'good', crew.id);
      ctx.events.emit('shoreEnd', { cable: e.id });
    },
  },
  'export.lay': {
    start(ctx, crew, st) {
      exp(ctx, st).busy = crew.id;
    },
    tick(ctx, _crew, st, f) {
      const e = exp(ctx, st),
        f0 = num(st.p, 'f0');

      e.laid = Math.max(e.laid, f0 + (1 - f0) * f * 0.97);
    },
  },
  'export.pull': {
    start(ctx, crew) {
      const a = vesselOf(ctx, crew);
      a.path = null;
      a.hold = 1e9;
    },
    done(ctx, crew, st) {
      const e = exp(ctx, st),
        end = found(st.end, `the cable end of step '${st.id}'`);

      endsOf(e)[end] = true;

      if (end === 'b') {
        e.laid = 1;
        e.state = 'buried';
        e.buried = 1;
        e.busy = null;
        crew.cargo = Math.max(0, crew.cargo - 1);
      }

      note(ctx, `export cable pulled in at ${str(st.p, 'at')}`, 'good', crew.id);
      checkLive(ctx);
    },
  },
  /** The landfall crew's works ashore: the HDD ducts, the joint bay, the joint (taken up where they stand). */
  landfall: {
    tick(ctx, _crew, st, f) {
      const S = ctx.store.resource(SHORE),
        f0 = num(st.p, 'f0');

      if (stepArgs(st).part === 'hdd') S.hdd = Math.max(S.hdd, f);
      else if (stepArgs(st).part === 'tjb') S.tjb = Math.max(S.tjb, f0 + (1 - f0) * f);
      else S.joint = Math.max(S.joint, f0 + (1 - f0) * f);
    },
    done(ctx, crew, st) {
      const S = ctx.store.resource(SHORE);

      if (stepArgs(st).part === 'hdd') {
        S.hdd = 1;
        note(ctx, 'the HDD ducts are through under the beach', 'good', crew.id);
      } else if (stepArgs(st).part === 'tjb') {
        S.tjb = 1;
        note(ctx, 'the transition joint bay is ready for the cable', 'good', crew.id);
      } else {
        S.jointed = true;
        S.joint = 1;
        note(ctx, 'the export cable is jointed to the onshore cables', 'good', crew.id);
        checkLive(ctx);
      }
    },
  },
} satisfies Record<string, StepType>;

export const exportEffects: Record<string, EffectFn> = {};

/** Lodestar: the export cable in its lengths, laid and ploughed in one pass. */
export const eclvRole: RoleDef = {
  id: 'eclv',
  plan(ctx, crew) {
    const X = ctx.content.rules.export,
      m = ctx.map,
      [e1, e2] = exportPair(ctx);

    const d1 = unit(m.hddExit, m.rcs),
      d2 = unit(m.rcs, m.oss);

    const s0 = { ...along(m.hddExit, d1, 110), heading: headingOf(d1) },
      s1 = { ...along(m.rcs, d1, -140), heading: headingOf(d1) };

    const s2 = { ...along(m.rcs, d2, 140), heading: headingOf(d2) },
      s3 = { ...along(m.oss, d2, -150), heading: headingOf(d2) };

    const holdLoss = ctx.content.ballpark.risk.hold_loss_h.value;

    const lay = (e: Cable, from: typeof s0, to: typeof s0, f0: number, label: string) =>
      workStep('lay', label, +((e.km * (1 - f0)) / X.lay_km_h).toFixed(1), 'lay', 'lay_export', {
        type: 'export.lay',
        critical: true,
        past: 'pause',
        need: [{ fn: 'routeSurveyed', cable: e.id }, { fn: 'cableSeason' }],
        holdLoss,
        cable: e.id,
        short: label.replace('Lay and plough ', 'lay '),
        track: { from, to },
        p: { f0 },
      });

    const pull = (e: Cable, end: 'a' | 'b', at: string, label: string, station: string) =>
      workStep('pull', label, X.pull_in_h, 'lay', 'lay_export', {
        type: 'export.pull',
        critical: true,
        past: 'pause',
        cable: e.id,
        short: 'pull-in',
        need: [{ fn: 'topside', site: station }],
        end,
        p: { at },
      });

    // (at a substation she pulls the end in over her stern chute: on DP stern to it, however she came)
    const sternTo = (at: P2, heading: number, name: string, e: Cable) =>
      positionStep(`Stern to ${name}`, 0.25, 'lay_export', { ...at, heading }, { act: 'lay', cable: e.id });

    // (to a substation whose topside isn't on yet, or with the barge still alongside Atlas there, she stands off
    // back along her route, out of their way, and comes in once it is clear)
    const comeIn = (e: Cable, at: P2, off: P2, name: string, site: string): StepSpec[] => [
      ...(substationClear(ctx, site)
        ? [sailStep(ctx, crew, off, `Off ${name} until it is clear`, { short: 'stand off', cable: e.id })]
        : []),
      sailStep(ctx, crew, at, `To ${name}`, { short: `to ${name}`, cable: e.id, need: [{ fn: 'topside', site }] }),
    ];

    crew.task = { cable: (!endsOf(e1).b ? e1 : e2).id };

    if (!endsOf(e1).a)
      return [
        sailStep(ctx, crew, s0, 'To the landfall', { short: 'to the landfall', cable: e1.id }),
        positionStep('On DP off the beach', 0.5, 'shore_pull', s0, {
          act: 'lay',
          cable: e1.id,
          critical: true,
          past: 'pause',
        }),
        workStep('shore', 'Pull the cable ashore through the HDD duct', X.shore_pull_h, 'lay', 'shore_pull', {
          type: 'export.shore',
          critical: true,
          past: 'pause',
          cable: e1.id,
          short: 'shore pull-in',
          end: 'a',
          need: [{ fn: 'routeSurveyed', cable: e1.id }, { fn: 'hddDone' }, { fn: 'tjbDone' }, { fn: 'tide' }],
        }),
      ];

    if (e1.laid < 0.96) return [lay(e1, s0, s1, e1.laid, 'Lay and plough to the RCS')];

    if (!endsOf(e1).b)
      return [
        ...comeIn(e1, s1, along(m.rcs, d1, -450), 'the RCS', 'rcs'),
        sternTo(s1, headingOf(d1) + Math.PI, 'the RCS', e1),
        pull(e1, 'b', 'the RCS', 'Pull in at the RCS', 'rcs'),
      ];

    if (!endsOf(e2).a)
      return [
        sailStep(ctx, crew, s2, 'To the RCS for the second length', { short: 'to the RCS', cable: e2.id }),
        sternTo(s2, headingOf(d2), 'the RCS', e2),
        pull(e2, 'a', 'the RCS (second length)', 'Pull in the second length at the RCS', 'rcs'),
      ];

    if (e2.laid < 0.96) return [lay(e2, s2, s3, e2.laid, 'Lay and plough to the OSS')];

    if (!endsOf(e2).b)
      return [
        ...comeIn(e2, s3, along(m.oss, d2, -450), 'the OSS', 'oss'),
        sternTo(s3, headingOf(d2) + Math.PI, 'the OSS', e2),
        pull(e2, 'b', 'the OSS', 'Pull in at the OSS', 'oss'),
      ];

    return null;
  },
};

/** The landfall crew: the HDD ducts under the beach, the transition joint bay, then the joint (the onshore team). */
export const landfallRole: RoleDef = {
  id: 'crew',
  plan(ctx, crew) {
    const S = ctx.store.resource(SHORE),
      LF = ctx.content.rules.landfall;

    if (S.jointed) return null;
    const steps: StepSpec[] = [];

    const work = (id: string, label: string, hours: number, short: string, part: string, f0: number) =>
      workStep(id, label, hours, 'work', null, {
        type: 'landfall',
        short,
        past: 'pause',
        holdLoss: 0,
        p: { part, f0 },
      });

    if (S.hdd < 1)
      steps.push(
        work('hdd', 'Drill the HDD ducts under the beach', LF.hdd_h * (1 - S.hdd), 'HDD drilling', 'hdd', S.hdd),
      );

    const t0 = S.tjb,
      j0 = S.joint ?? 0; // (taken up where it stands)

    if (S.tjb < 1)
      steps.push(work('tjb', 'Build the transition joint bay', LF.tjb_h * (1 - t0), 'joint bay', 'tjb', t0));

    if (steps.length) return steps;

    if (!endsOf(exportCables(ctx)[0]).a) {
      crew.why = 'waits for the export cable to come ashore (Lodestar)';

      return [];
    }

    return [
      work('joint', 'Joint the export cable to the onshore cables', LF.joint_h * (1 - j0), 'jointing', 'joint', j0),
    ];
  },
};
