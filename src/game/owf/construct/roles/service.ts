// Service at sea: Beacon (the SOV) hooks up and commissions the substations and then each turbine (the build's last
// step), and does walk-to-work repairs for the Ops desk; Swift and Tern, the crew boats, take technicians to faulted
// turbines and crew changes and stores out to the vessels working at sea.
import type {
  ConditionFn,
  EffectFn,
  LimitFn,
  ResolverFn,
  RoleDef,
  SimContext,
  StepType,
} from '../../../../libs/maritime/context';
import {
  CABLE as CABLE_KEY,
  CREW as CREW_KEY,
  WIND,
  parentOf,
  type Crew,
  type Site,
} from '../../../../libs/maritime/components';
import type { StepSpec } from '../../../../libs/maritime/jobs/spec';
import { crewByRole, dockStep, sailStep, workStep, vesselOf } from '../../../../libs/maritime/jobs/engine';
import { daylight } from '../../../../libs/maritime/env/conditions';
import { dropNotice, hourOf, note } from '../../../../libs/maritime/journal';
import { standoff } from '../../../../libs/maritime/fleet/sailing';
import { books, dist, pick, site, siteReq, stations, turbineSites } from '../helpers';
import { checkLive } from './export';
import { positionStep } from './turbines';
import { FAULTS, TRANSFERS, type Fault, type Transfer } from '../state';
import { str } from '../../../../libs/maritime/jobs/spec';
import { termOf } from '../../content';
import { GRID } from '../../components';
import { found } from '../../../../kernel';

/** A turbine's string of array cables to the OSS is buried all the way. */
export function stringBuried(ctx: SimContext, s: Site): boolean {
  for (
    let c = s.cable ? ctx.store.get(s.cable, CABLE_KEY) : undefined;
    c;
    c =
      c.parent === 'oss'
        ? undefined
        : ctx.store.get(found(siteReq(ctx, parentOf(c)).cable, `the cable from ${parentOf(c)}`), CABLE_KEY)
  )
    if (c.state !== 'buried') return false;

  return true;
}

/** A turbine commissioned and exporting: its string goes live; First Power; the farm complete. */
function energise(ctx: SimContext, s: Site, crew: Crew): void {
  const B = books(ctx);
  s.live = true;
  s.yaw = Math.PI - (ctx.store.resource(WIND).from * Math.PI) / 180 + 0.6; // released: she turns into the wind
  const n = turbineSites(ctx).filter((x) => x.live).length;

  for (
    let k = s.cable ? ctx.store.get(s.cable, CABLE_KEY) : undefined;
    k;
    k =
      k.parent === 'oss'
        ? undefined
        : ctx.store.get(found(siteReq(ctx, parentOf(k)).cable, `the cable from ${parentOf(k)}`), CABLE_KEY)
  )
    k.live = true;
  note(ctx, `${s.name} commissioned and exporting (${n} of ${B.target})`, 'good', crew.id);

  if (B.stats.firstPowerT == null) {
    B.stats.firstPowerT = ctx.t;
    note(ctx, `First Power at ${s.name}!`, 'good');
    ctx.events.emit('firstPower', { site: s.id });
  }

  ctx.events.emit('turbine.live', { site: s.id });

  if (n >= B.target && !B.done) {
    B.done = true;
    B.doneT = ctx.t;
    note(ctx, `The farm is complete: all ${B.target} turbines exporting`, 'good');
    ctx.events.emit('phase.complete', { phase: 'construct' });
  }
}

const faultOf = (ctx: SimContext, id: string) => ctx.store.resource(FAULTS).find((f) => f.id === id);

/** Beacon's station for walk-to-work at a structure, (dx, dz) off it: her starboard side to it, where her gangway is
 *  (it telescopes 18 to 28.5 m from its slew ring, abaft her bridge: a turbine's transition-piece platform from 33 m
 *  off its centre, a substation's topside from 62 m, are within its stroke). */
export const w2wStation = (s: { x: number; z: number }, dx: number, dz: number) => ({
  x: s.x + dx,
  z: s.z + dz,
  heading: Math.atan2(-dx, -dz),
});

/** Beacon at a turbine, and at a substation. */
export const W2W_TURBINE = { dx: 5.5, dz: 33 },
  W2W_STATION = { dx: -53.5, dz: 32 };

/** A crew boat's bow on a turbine's boat landing: the pile's 5 m and her own half-length out from its centre. */
const PUSH_ON = 19;

/** A crew boat transferring at a turbine pushes on: her bow on its boat landing, held there by her thrust, from the
 *  side she came in on (each tick of the transfer; Beacon at her gangway station is left as she is). */
export function pushOn(ctx: SimContext, crew: Crew, st: StepSpec, h: number): void {
  const a = vesselOf(ctx, crew),
    s = st.site ? site(ctx, st.site) : undefined;

  if (a.kind !== 'ctv' || !s || s.station) return;

  const dx = a.pos.x - s.x,
    dz = a.pos.z - s.z,
    d = Math.hypot(dx, dz) || 1,
    k = Math.min(1, h / 0.05),
    want = Math.atan2(dz, -dx);

  a.path = null;
  a.v = 0;
  a.pos.x += (s.x + (dx / d) * PUSH_ON - a.pos.x) * k;
  a.pos.z += (s.z + (dz / d) * PUSH_ON - a.pos.z) * k;
  a.heading += Math.atan2(Math.sin(want - a.heading), Math.cos(want - a.heading)) * k;
}

/** A turbine's fault: technicians by crew boat (a transfer each way) or by walk-to-work from Beacon. */
function repairSteps(ctx: SimContext, crew: Crew, f: Fault, how: 'ctv' | 'w2w'): StepSpec[] {
  const s = siteReq(ctx, f.site),
    a = vesselOf(ctx, crew);

  const st = how === 'ctv' ? standoff(s, a, 11 + 22) : w2wStation(s, W2W_TURBINE.dx, W2W_TURBINE.dz);

  const steps = [
    sailStep(ctx, crew, how === 'ctv' ? st : { x: st.x - 60, z: st.z + 80 }, `To ${s.name}: ${f.kind}`, {
      short: `to ${s.name}`,
    }),
  ];

  const fixed = [{ fn: 'faultFixed', fault: f.id }];

  if (how === 'ctv') {
    // critical: the Ops desk only puts technicians on a turbine when the forecast will let them be picked up
    steps.push(
      workStep(
        'transfer',
        `Transfer the technicians at ${s.name}`,
        0.25,
        'ctv',
        { fn: 'ctvTransfer' },
        { type: 'ctv.landing', short: 'transfer', past: 'abort', site: s.id, critical: true },
      ),
    );
    steps.push(
      workStep('repair', `Repair at ${s.name}: ${f.kind}`, f.hours, 'work', null, {
        short: `repair ${s.name}`,
        past: 'pause',
        site: s.id,
        critical: true,
        onDone: fixed,
      }),
    );
    steps.push(
      workStep(
        'pickup',
        `Pick up the technicians at ${s.name}`,
        0.25,
        'ctv',
        { fn: 'ctvTransfer' },
        { type: 'ctv.landing', short: 'pick up', past: 'abort', site: s.id, critical: true },
      ),
    );
  } else {
    const at = w2wStation(s, W2W_TURBINE.dx, W2W_TURBINE.dz);

    steps.push(positionStep(`On DP at ${s.name}`, 0.4, 'w2w', at, { act: 'w2w', site: s.id }));
    steps.push(
      workStep('repair', `Walk-to-work repair at ${s.name}: ${f.kind}`, f.hours, 'w2w', 'w2w', {
        short: `w2w ${s.name}`,
        past: 'pause',
        gangway: s.id,
        site: s.id,
        onDone: fixed,
      }),
    );
  }

  return steps;
}

/** Beacon: commissioning (the build's last step) and the Ops desk's walk-to-work repairs. */
export const sovRole: RoleDef = {
  id: 'sov',
  plan(ctx, crew) {
    const ST = ctx.content.rules.stations,
      atlas = crewByRole(ctx, 'sscv');

    for (const st of stations(ctx)) {
      // hook-up and commissioning of a substation
      if (!st.topside || st.hooked || st.busy || (atlas?.task?.site === st.id && atlas.plan[atlas.i]?.id === 'secure'))
        continue;
      st.busy = crew.id;
      crew.task = { site: st.id };
      const at = w2wStation(st, W2W_STATION.dx, W2W_STATION.dz);

      return [
        sailStep(ctx, crew, { x: at.x - 60, z: at.z + 80 }, `To the ${st.name}`, {
          site: st.id,
          short: `to the ${st.name}`,
        }),
        positionStep(`On DP at the ${st.name}`, 0.4, 'hook_up', at, { act: 'w2w', site: st.id }),
        workStep(
          'hookup',
          `Hook up and commission the ${st.name}`,
          st.id === 'oss' ? ST.oss_hook_up_h : ST.rcs_hook_up_h,
          'w2w',
          'hook_up',
          {
            site: st.id,
            short: `hook-up ${st.name}`,
            past: 'pause',
            holdLoss: 1,
            gangway: st.id,
            onDone: [{ fn: 'hookedUp', site: st.id }],
          },
        ),
      ];
    }

    const live = ctx.store.resource(GRID).exportLive;

    const ready = live
      ? turbineSites(ctx).filter((s) => s.stage === 6 && !s.live && !s.busy && stringBuried(ctx, s))
      : [];

    const s = pick(ctx, crew, ready);

    if (s) {
      s.busy = crew.id;
      crew.task = { site: s.id };
      const st = w2wStation(s, W2W_TURBINE.dx, W2W_TURBINE.dz);

      return [
        sailStep(ctx, crew, { x: st.x - 60, z: st.z + 80 }, `To ${s.name}`, { site: s.id, short: `to ${s.name}` }),
        positionStep(`On DP at ${s.name}`, 0.4, 'w2w', st, { act: 'w2w', site: s.id }),
        workStep('commission', `Commission ${s.name}`, termOf(ctx.content.rules, 'sov', 'commission_h'), 'w2w', 'w2w', {
          site: s.id,
          short: `commission ${s.name}`,
          past: 'pause',
          holdLoss: 1,
          gangway: s.id,
          onDone: [{ fn: 'energise', site: s.id }],
        }),
      ];
    }

    const f = ctx.store.resource(FAULTS).find((x) => x.by === crew.id);

    if (f) return repairSteps(ctx, crew, f, 'w2w');
    crew.why = !live
      ? siteReq(ctx, 'oss').hooked && siteReq(ctx, 'rcs').hooked
        ? 'waits for the export system'
        : 'waits for a substation topside'
      : turbineSites(ctx).some((x) => !x.live)
        ? 'waits for a turbine to commission'
        : 'on rotation';

    return [];
  },
};

// ---- the crew boats ----

/** A crew change still wanted: she is on hire, at sea and on the map. */
export function transferOpen(ctx: SimContext, r: Transfer): boolean {
  const T = ctx.store.get(r.crew, CREW_KEY);

  if (!T) return false;
  const a = vesselOf(ctx, T);

  return T.onHire && !a.hidden && !a.alongside && !T.away && T.state !== 'done';
}

/** Beside a vessel, on her lee side (half her beam and a fender's length off); null if no clear water there. */
function beside(ctx: SimContext, T: Crew): { x: number; z: number } | null {
  const a = vesselOf(ctx, T),
    h = a.heading,
    off = ctx.cls(a).hull * 0.22 + 16,
    lim = { draft: 2.5, clearance: 8 };

  for (const side of [1, -1]) {
    const p = { x: a.pos.x + Math.sin(h) * off * side, z: a.pos.z + Math.cos(h) * off * side };

    if (ctx.nav.freeAt(p.x, p.z, lim)) return p;
  }

  return null;
}

const transferOf = (ctx: SimContext, id: string) => ctx.store.resource(TRANSFERS).find((x) => x.id === id);

function transferSteps(ctx: SimContext, crew: Crew, r: Transfer): StepSpec[] {
  const T = ctx.store.req(r.crew, CREW_KEY),
    name = vesselOf(ctx, T).name,
    E = ctx.content.rules.endurance;

  const what = r.kind === 'crew' ? 'crew change and stores' : 'stores';
  crew.task = { transfer: r.id };
  const near = { fn: 'besideOr', transfer: r.id };

  return [
    sailStep(ctx, crew, null, `To ${name}: ${what}`, { short: `to ${name}`, resolve: near }),
    sailStep(ctx, crew, null, `Alongside ${name}`, { short: 'alongside', resolve: near }), // (she may have moved meanwhile)
    workStep(
      'transfer',
      `${r.kind === 'crew' ? 'Crew change' : 'Stores'} for ${name}`,
      E.transfer_h,
      'ctv',
      { fn: 'ctvTransfer' },
      {
        type: 'ctv.transfer',
        short: r.kind === 'crew' ? 'crew change' : 'stores',
        past: 'pause',
        need: [{ fn: 'targetStopped', transfer: r.id }],
        p: { transfer: r.id },
      },
    ),
    dockStep(ctx, crew, 'Back to port', { short: 'to port' }),
  ];
}

/** A crew boat with no repair: a crew change or stores for a vessel at sea, else back to port, else on call. */
export function transferPlan(ctx: SimContext, crew: Crew): StepSpec[] {
  const R = ctx.store.resource(TRANSFERS);
  const r = R.find((x) => x.by === crew.id) ?? R.find((x) => !x.by && transferOpen(ctx, x));

  if (r) {
    r.by = crew.id;

    return transferSteps(ctx, crew, r);
  }

  const a = vesselOf(ctx, crew);

  if (!a.alongside && !a.dockTo) return [dockStep(ctx, crew, 'Back to port', { short: 'to port' })];
  crew.why = 'alongside, on call';

  return [];
}

/** Swift and Tern: the Ops desk's crew boats. */
export const ctvRole: RoleDef = {
  id: 'ctv',
  plan(ctx, crew) {
    const f = ctx.store.resource(FAULTS).find((x) => x.by === crew.id);

    if (f) return repairSteps(ctx, crew, f, 'ctv');

    return transferPlan(ctx, crew);
  },
};

export const serviceLimits = {
  /** Crew transfers: a tighter limit at night. */
  ctvTransfer: (ctx) =>
    daylight(hourOf(ctx), ctx.sun()) > 0.5
      ? ctx.content.rules.limits.ctv_transfer
      : ctx.content.rules.limits.ctv_transfer_night,
} satisfies Record<string, LimitFn>;

export const serviceResolvers = {
  /** Beside the vessel she serves, or partway there if there is no clear water beside her. */
  besideOr(ctx, crew, _st, a) {
    const r = transferOf(ctx, str(a, 'transfer'));

    if (!r) return vesselOf(ctx, crew).pos;

    const T = ctx.store.req(r.crew, CREW_KEY),
      tp = vesselOf(ctx, T).pos,
      me = vesselOf(ctx, crew).pos;

    return beside(ctx, T) ?? { x: tp.x + (me.x - tp.x) * 0.3, z: tp.z + (me.z - tp.z) * 0.3 };
  },
} satisfies Record<string, ResolverFn>;

export const serviceConditions = {
  /** The vessel she serves has stopped (or is gone: then nothing to wait for). */
  targetStopped(ctx, _crew, _st, a) {
    const r = transferOf(ctx, str(a, 'transfer'));

    if (!r || !transferOpen(ctx, r)) return null;
    const T = vesselOf(ctx, r.crew);

    return T.path && T.v > 0.3 ? `waits for ${T.name} to stop` : null;
  },
} satisfies Record<string, ConditionFn>;

export const serviceTypes = {
  /** A crew boat's transfer at a turbine: pushed on at its boat landing. */
  'ctv.landing': { tick: (ctx, crew, st, _f, h) => pushOn(ctx, crew, st, h) },
  /** A crew change or stores alongside a vessel at sea, the boat held beside her. */
  'ctv.transfer': {
    start(ctx, crew, st) {
      const a = vesselOf(ctx, crew),
        r = transferOf(ctx, str(st.p, 'transfer'));

      a.hold = 1e9;
      a.path = null;

      if (!r || !transferOpen(ctx, r)) crew.progress = st.hours;
      else {
        const T = ctx.store.req(r.crew, CREW_KEY),
          b = beside(ctx, T);

        if (b && dist(a.pos, b) < 800) {
          a.pos.x = b.x;
          a.pos.z = b.z;
          a.heading = vesselOf(ctx, T).heading;
        }
      }
    },
    tick(ctx, crew, st) {
      const r = transferOf(ctx, str(st.p, 'transfer'));

      if (!r || !transferOpen(ctx, r)) return;

      const a = vesselOf(ctx, crew),
        b = beside(ctx, ctx.store.req(r.crew, CREW_KEY));

      if (b && dist(a.pos, b) < 800) {
        a.pos.x = b.x;
        a.pos.z = b.z;
      }
    },
    done(ctx, crew, st) {
      const R = ctx.store.resource(TRANSFERS),
        r = transferOf(ctx, str(st.p, 'transfer'));

      if (!r) return;
      const gone = !transferOpen(ctx, r);
      ctx.store.setResource(
        TRANSFERS,
        R.filter((x) => x !== r),
      );

      if (gone) return;
      const T = ctx.store.req(r.crew, CREW_KEY);
      T.stores = 1;

      if (r.kind === 'crew') T.crewT = ctx.t;

      const tn = vesselOf(ctx, T).name,
        me = vesselOf(ctx, crew).name;

      note(
        ctx,
        r.kind === 'crew' ? `crew changed on ${tn}, her stores topped up` : `stores topped up on ${tn}`,
        'good',
        crew.id,
      );
      note(ctx, r.kind === 'crew' ? `a fresh crew aboard from ${me}` : `stores aboard from ${me}`, 'good', T.id);
    },
  },
} satisfies Record<string, StepType>;

export const serviceEffects = {
  hookedUp(ctx, crew, _st, a) {
    const st = siteReq(ctx, str(a, 'site'));
    st.hooked = true;
    note(ctx, `${st.name} hooked up and commissioned`, 'good', crew.id);
    checkLive(ctx);
  },
  energise: (ctx, crew, _st, a) => energise(ctx, siteReq(ctx, str(a, 'site')), crew),
  /** A turbine back in service. */
  faultFixed(ctx, crew, _st, a) {
    const f = faultOf(ctx, str(a, 'fault'));

    if (!f) return;
    const s = siteReq(ctx, f.site);
    s.fault = null;
    ctx.store.setResource(
      FAULTS,
      ctx.store.resource(FAULTS).filter((x) => x !== f),
    );
    books(ctx).stats.faultsFixed++;
    dropNotice(ctx, `fault:${s.id}`);
    note(ctx, `${s.name} back in service (${f.kind})`, 'good', crew.id);
  },
} satisfies Record<string, EffectFn>;
