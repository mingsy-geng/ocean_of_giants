// The turbines: Sea Giant (tower, nacelle and three blades on a TP with its scour in) and Heron (transition pieces on
// the monopiles). Both are jack-ups: they jack up beside the site, lift, and jack down.
import { handOver, handedOver } from '../pack';
import type { EffectFn, RoleDef, SimContext, StepType } from '../../../../libs/maritime/context';
import type { Crew, Site } from '../../../../libs/maritime/components';
import type { StepSpec } from '../../../../libs/maritime/jobs/spec';
import { sailStep, workStep, vesselOf } from '../../../../libs/maritime/jobs/engine';
import { note } from '../../../../libs/maritime/journal';
import { dist, jackupNear, pick, siteReq, turbineSites } from '../helpers';
import { awayStep, portTrip } from './supply';
import { num, str } from '../../../../libs/maritime/jobs/spec';
import { termOf } from '../../content';
import { found } from '../../../../kernel';

/** Ease onto a station on DP. */
export function positionStep(
  label: string,
  hours: number,
  limit: StepSpec['limit'],
  station: { x: number; z: number; heading: number } | null,
  o: Partial<StepSpec> = {},
): StepSpec {
  return workStep('position', label, hours, o.act ?? 'work', limit, {
    type: 'position',
    short: 'position',
    past: 'pause',
    ...o,
    p: { ...o.p, station },
  });
}

/** Jacking up or down (Sea Giant, Heron): the legs to the seabed, the hull out of the water, or back. */
export function jackStep(
  dir: 'up' | 'down',
  s: Site | null,
  hours = dir === 'up' ? 6 : 4,
  o: Partial<StepSpec> = {},
): StepSpec {
  const up = dir === 'up';

  const step = workStep(up ? 'jackup' : 'jackdown', up ? 'Jack up' : 'Jack down', hours, 'jack', 'jack', {
    type: 'jack',
    short: 'jack',
    ...o,
    p: { dir },
  });

  if (s) step.site = s.id;

  return step;
}

export const turbineEffects = {
  /** A part on: the turbine's stage at the site. */
  siteStage(ctx, _crew, _st, a) {
    siteReq(ctx, str(a, 'site')).stage = num(a, 'stage');
  },
  /** The last of it: the turbine installed. */
  turbineInstalled(ctx, crew, _st, a) {
    const s = siteReq(ctx, str(a, 'site'));
    s.stage = 6;
    note(ctx, `turbine installed at ${s.name}`, 'good', crew.id);
    ctx.events.emit('turbine.done', { site: s.id });
  },
  /** A TP set on its pile (not yet bolted). */
  tpSet(ctx, crew, _st, a) {
    siteReq(ctx, str(a, 'site')).tpSet = true;
    crew.cargo -= 1;
  },
  /** A TP bolted: the foundation done. */
  tpBolted(ctx, crew, _st, a) {
    const s = siteReq(ctx, str(a, 'site'));
    s.found = 2;
    s.tpSet = false;
    handOver(ctx, s);
    note(ctx, `transition piece on at ${s.name}`, 'good', crew.id);
  },
  /** Loaded TPs at her yard. */
  tpsLoaded(ctx, crew) {
    crew.cargo = termOf(ctx.content.rules, 'tpj', 'tps');
  },
} satisfies Record<string, EffectFn>;

// (the jack-ups' generic types are in jobs/types.ts; their lifts are work steps with effects)
export const turbineTypes: Record<string, StepType> = {};

/** The turbine at a site from where it stands (stage 0..5); jacked = already up on her legs there. */
function turbineSteps(ctx: SimContext, crew: Crew, s: Site, jacked: boolean): StepSpec[] {
  const D = ctx.content.ballpark.wtiv.durations_h,
    st = { x: s.x - 95, z: s.z + 46, heading: 0 };

  const out: StepSpec[] = [];

  if (!jacked) {
    out.push(sailStep(ctx, crew, st, `To ${s.name}`, { site: s.id, short: `to ${s.name}` }));
    out.push(positionStep(`Position at ${s.name}`, 0.5, null, st, { site: s.id }));
    out.push(jackStep('up', s, D.jack_up_incl_preload, { critical: true }));
  }

  const lift = (id: string, label: string, hours: number, limit: string, part: string, stage: number, n?: number) => {
    const step = workStep(id, label, hours, 'lift', limit, {
      critical: true,
      part,
      site: s.id,
      short: label.replace('Lift ', ''),
      stopsNeighbour: true,
      onDone: [
        { fn: 'siteStage', site: s.id, stage },
        ...(part === 'tower' ? [{ fn: 'cargo', add: -1 }] : []),
        { fn: 'note', text: `${label.replace('Lift', '').trim()} on at ${s.name}`, kind: 'good' },
      ],
    });

    if (n != null) step.n = n;

    return step;
  };

  const stage = s.stage ?? 0;

  if (stage < 1) out.push(lift('tower', 'Lift tower', D.tower, 'lift_tower', 'tower', 1));

  if (stage < 2) out.push(lift('nacelle', 'Lift nacelle', D.nacelle, 'lift_nacelle', 'nacelle', 2));

  for (let n = 1; n <= 3; n++)
    if (stage < 2 + n) out.push(lift(`blade${n}`, `Lift blade ${n}`, D.blade_each, 'lift_blade', 'blade', 2 + n, n));
  out.push(jackStep('down', s, D.jack_down, { critical: true, onDone: [{ fn: 'turbineInstalled', site: s.id }] }));

  return out;
}

/** Sea Giant: tower, nacelle and three blades on a TP with its scour in. */
export const wtivRole: RoleDef = {
  id: 'wtiv',
  plan(ctx, crew) {
    const a = vesselOf(ctx, crew),
      todo = turbineSites(ctx).filter((s) => (s.stage ?? 0) < 6);

    if (!todo.length) return null;
    // a turbine she left part-built (sent in to port in a storm): its nacelle and blades are still on her deck, so she
    // goes back to finish it before anything else
    const part = todo.filter((x) => (x.stage ?? 0) > 0 && (!x.busy || x.busy === crew.id));

    if (part.length) {
      const s = found(pick(ctx, crew, part), 'a part-built turbine'),
        stand = { x: s.x - 95, z: s.z + 46 },
        here = a.stationary && dist(a.pos, stand) < 60;

      s.busy = crew.id;
      crew.task = { site: s.id };

      if (!here)
        note(
          ctx,
          `back to finish the turbine at ${s.name}: its ${(s.stage ?? 0) < 2 ? 'nacelle and blades are' : 'blades are'} aboard`,
          'info',
          crew.id,
        );

      return here
        ? turbineSteps(ctx, crew, s, true)
        : [...((a.jack ?? 0) > 0 ? [jackStep('down', null)] : []), ...turbineSteps(ctx, crew, s, false)];
    }

    const pre = (a.jack ?? 0) > 0 ? [jackStep('down', null)] : [];

    if (crew.cargo === 0) {
      // the sets on the quay (the maker's deliveries)
      const R = ctx.content.rules,
        perSet = termOf(R, 'wtiv', 'load_h_per_set'),
        want = Math.min(termOf(R, 'wtiv', 'sets'), todo.filter((s) => !s.busy || s.busy === crew.id).length);

      return [
        ...pre,
        ...portTrip(
          ctx,
          crew,
          'Load turbine sets',
          perSet * want,
          { item: 'sets', want, perItem: perSet },
          { need: [{ fn: 'quaySets', want }] },
        ),
      ];
    }

    const ready = todo.filter(
      (s) =>
        s.found === 2 &&
        s.stage === 0 &&
        s.scour >= 1 &&
        !s.busy &&
        ctx.t >= (s.checkUntil ?? 0) &&
        handedOver(ctx, s) &&
        !jackupNear(ctx, s, 300, crew),
    );

    const s = pick(ctx, crew, ready);

    if (!s) {
      const tp = todo.find((x) => x.found === 2 && x.stage === 0 && !x.busy);
      crew.why = tp
        ? tp.scour < 1
          ? `waits for scour rock at ${tp.name}`
          : (tp.checkUntil ?? 0) > ctx.t
            ? `waits for the design check at ${tp.name}`
            : !handedOver(ctx, tp)
              ? `waits for the foundation's handover at ${tp.name} (multi-contract: the interface is ours)`
              : 'waits for a free site'
        : 'waits for a TP';

      return pre;
    }

    s.busy = crew.id;
    crew.task = { site: s.id };

    return [...pre, ...turbineSteps(ctx, crew, s, false)];
  },
};

/** Heron: transition pieces on the piles. */
export const tpjRole: RoleDef = {
  id: 'tpj',
  plan(ctx, crew) {
    const a = vesselOf(ctx, crew),
      todo = turbineSites(ctx).filter((s) => s.found < 2 && !s.jacket);

    if (!todo.length) return null;
    const pre = (a.jack ?? 0) > 0 ? [jackStep('down', null)] : [];
    const D = ctx.content.ballpark.spreads.tpj.durations_h;

    const tps = termOf(ctx.content.rules, 'tpj', 'tps'),
      perTp = termOf(ctx.content.rules, 'tpj', 'load_h_per_tp');

    const bolt = (s: Site) =>
      workStep('bolt', 'Bolt transition piece', D.bolt_tp, 'work', null, {
        site: s.id,
        short: 'bolt',
        past: 'pause',
        onDone: [{ fn: 'tpBolted', site: s.id }],
      });

    const unbolted = todo.filter((x) => x.tpSet && (!x.busy || x.busy === crew.id)); // left in a storm: set, not bolted

    if (unbolted.length) {
      const s = found(pick(ctx, crew, unbolted), 'an unbolted TP'),
        st = { x: s.x - 65, z: s.z + 41, heading: 0 },
        here = a.stationary && dist(a.pos, st) < 60;

      s.busy = crew.id;
      crew.task = { site: s.id };

      if (here) return [bolt(s), jackStep('down', s, D.jack_down, { critical: true })];
      note(ctx, `back to bolt the transition piece at ${s.name}`, 'info', crew.id);

      return [
        ...pre,
        sailStep(ctx, crew, st, `To ${s.name}`, { site: s.id, short: `to ${s.name}` }),
        positionStep(`Position at ${s.name}`, 0.5, null, st, { site: s.id }),
        jackStep('up', s, D.jack_up, { critical: true }),
        bolt(s),
        jackStep('down', s, D.jack_down, { critical: true }),
      ];
    }

    if (crew.cargo === 0) {
      return [
        ...pre,
        sailStep(ctx, crew, ctx.map.yard, 'To the yard for TPs', { short: 'to the yard', limit: 'transit_heavy' }),
        awayStep(`Load ${tps} TPs at the yard`, perTp * tps + 12, [{ fn: 'tpsLoaded' }]),
      ];
    }

    const s = pick(
      ctx,
      crew,
      todo.filter((x) => x.found === 1 && !x.tpSet && !x.busy && !jackupNear(ctx, x, 300, crew)),
    );

    if (!s) {
      crew.why = 'waits for a monopile';

      return pre;
    }

    s.busy = crew.id;
    crew.task = { site: s.id };
    const st = { x: s.x - 65, z: s.z + 41, heading: 0 };

    return [
      ...pre,
      sailStep(ctx, crew, st, `To ${s.name}`, { site: s.id, short: `to ${s.name}` }),
      positionStep(`Position at ${s.name}`, 0.5, null, st, { site: s.id }),
      jackStep('up', s, D.jack_up, { critical: true }),
      workStep('tp', 'Lift transition piece', D.lift_tp, 'lift', 'lift_tp', {
        critical: true,
        part: 'tp',
        site: s.id,
        short: 'TP',
        stopsNeighbour: true,
        onDone: [{ fn: 'tpSet', site: s.id }],
      }),
      bolt(s),
      jackStep('down', s, D.jack_down, { critical: true }),
    ];
  },
};
