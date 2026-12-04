// Seabed works: Rockfall places scour rock round the new piles (to
// her quarry when she runs low); Spindle lays the array cables between foundations; Mole buries a laid cable once the
// scour is in at both ends, clear of a jack-up.
import { handedOver } from '../pack';
import type { EffectFn, RoleDef, SimContext, StepType } from '../../../../libs/maritime/context';
import {
  CREW as CREW_KEY,
  childOf,
  parentOf,
  type Cable,
  type Crew,
  type Site,
  type Vessel,
} from '../../../../libs/maritime/components';
import type { StepSpec } from '../../../../libs/maritime/jobs/spec';
import { sailStep, workStep, vesselOf } from '../../../../libs/maritime/jobs/engine';
import { dropNotice, note } from '../../../../libs/maritime/journal';
import {
  along,
  allCables,
  cable,
  charge,
  dist,
  headingOf,
  jackupNear,
  pick,
  piling,
  siteReq,
  turbineSites,
  unit,
} from '../helpers';
import { cableSurveyed } from '../survey';
import { awayStep, portTrip } from './supply';
import { positionStep } from './turbines';
import { num, stepArgs, stepSite, str } from '../../../../libs/maritime/jobs/spec';
import { termOf } from '../../content';
import { found } from '../../../../kernel';

/** Seabed works: t per pile, t/h, t carried, h away loading; m moonpool to pile; h; real m/h; drawn m clear; h. */
export const WORKS = {
  scourTonnes: 4000,
  placeRate: 1500,
  hold: 24000,
  quarryHours: 20,
  stand: 34,
  pipeDeploy: 0.4,
  positionH: 0.5,
  trenchRate: 250,
  clearEnd: 45,
  launchH: 0.6,
};

// ---- Rockfall ----

function fpvStand(ctx: SimContext, crew: Crew, s: Site) {
  const flow = ctx.windNow().flow,
    h = Math.atan2(flow.z, -flow.x);

  const fx = Math.cos(h),
    fz = -Math.sin(h),
    sx = Math.sin(h),
    sz = Math.cos(h),
    pipeAft = 8,
    hull = ctx.cls(vesselOf(ctx, crew)).hull;

  return {
    x: s.x + sx * WORKS.stand + fx * pipeAft,
    z: s.z + sz * WORKS.stand + fz * pipeAft,
    heading: h,
    approach: { x: s.x + sx * (hull + 90), z: s.z + sz * (hull + 90) },
  };
}

export const fpvRole: RoleDef = {
  id: 'fpv',
  plan(ctx, crew) {
    const a = vesselOf(ctx, crew),
      sites = turbineSites(ctx),
      need = sites.filter((s) => s.found >= 1 && s.scour < 1);

    const later = sites.filter((s) => s.found === 0 && !s.jacket);

    if (!need.length && !later.length) return null;

    if (rockOf(a) < WORKS.scourTonnes * 0.5)
      return [
        sailStep(ctx, crew, ctx.map.quarry, 'To the quarry for rock', { short: 'to the quarry' }),
        awayStep('Load rock at the quarry', WORKS.quarryHours, [{ fn: 'rockLoaded' }]),
      ];

    const can = need.filter((x) => !x.busy && !jackupNear(ctx, x, 400) && piling(ctx).job?.site !== x.id),
      begun = can.filter((x) => x.scour > 0);

    const s = pick(ctx, crew, begun.length ? begun : can); // what she began (before a storm) first

    if (!s) {
      crew.why = need.length ? 'waits for the site to clear' : 'waits for the next pile';

      return [];
    }

    s.busy = crew.id;
    crew.task = { site: s.id };

    const st = fpvStand(ctx, crew, s),
      C = ctx.content.rules.clocks;

    const late = s.hole > C.late_hole,
      tonnes = WORKS.scourTonnes * (1 - s.scour) * (late ? C.late_rock_x : 1);

    const hours = tonnes / WORKS.placeRate + (late ? C.late_extra_h : 0);

    return [
      sailStep(ctx, crew, st.approach, `To ${s.name} with ${Math.round(rockOf(a) / 1000)} kt of rock`, {
        site: s.id,
        short: `to ${s.name}`,
      }),
      positionStep(
        `On DP beside ${s.name}`,
        WORKS.positionH,
        'rock',
        { x: st.x, z: st.z, heading: st.heading },
        { act: 'rock', site: s.id, critical: true, past: 'pause' },
      ),
      workStep('pipe', 'Lower the fall pipe', WORKS.pipeDeploy, 'rock', 'rock', {
        type: 'rock.pipe',
        site: s.id,
        short: 'pipe',
        past: 'pause',
        p: { down: true },
      }),
      workStep('rock', `Place scour rock at ${s.name}${late ? ' (late: more rock)' : ''}`, hours, 'rock', 'rock', {
        type: 'rock.place',
        site: s.id,
        short: `rock ${s.name}`,
        past: 'pause',
        limitMid: 'rock_pause',
        holdLoss: WORKS.pipeDeploy,
        p: { tonnes, late, standX: st.x, standZ: st.z },
      }),
      workStep('pipeup', 'Recover the fall pipe', WORKS.pipeDeploy, 'rock', null, {
        type: 'rock.pipe',
        site: s.id,
        short: 'pipe up',
        past: 'pause',
        p: { down: false },
      }),
    ];
  },
};

// ---- Spindle ----

/** A cable end is ready for a pull-in: the OSS's topside on, or a foundation with its TP and no jack-up working there. */
export function cableEndReady(ctx: SimContext, id: string): boolean {
  if (id === 'oss') return !!siteReq(ctx, 'oss').topside;
  const s = siteReq(ctx, id);

  return (
    s.found === 2 &&
    handedOver(ctx, s) &&
    !(s.busy && ['tpj', 'wtiv'].includes(ctx.store.get(s.busy, CREW_KEY)?.role ?? s.busy))
  );
}

export const clvRole: RoleDef = {
  id: 'clv',
  plan(ctx, crew) {
    const todo = allCables(ctx).filter((c) => c.build && !c.export && (c.state === 'none' || c.state === 'damaged'));

    if (!todo.length) return null;

    if (crew.cargo === 0) {
      // array cable on her carousel, at the quay
      const R = ctx.content.rules,
        cables = termOf(R, 'clv', 'cables'),
        n = Math.min(cables, todo.length);

      return portTrip(
        ctx,
        crew,
        `Load ${n} lengths of array cable`,
        (termOf(R, 'clv', 'load_h') * n) / cables,
        { cargo: n },
        { short: 'load cable' },
      );
    }

    const able = todo.filter(
      (c) =>
        c.state === 'none' &&
        !c.busy &&
        ctx.t >= (c.repairUntil ?? 0) &&
        cableEndReady(ctx, parentOf(c)) &&
        cableEndReady(ctx, childOf(c)),
    );

    const ready = able.filter((c) => cableSurveyed(ctx, c));

    if (!ready.length && able.length) {
      crew.why = 'waits for the cable route survey (Sounder)';

      return [];
    }

    const begun = ready.filter((c) => c.pulledA); // left half-laid (a storm): its end on the seabed, buoyed

    const c = pick(
      ctx,
      crew,
      (begun.length ? begun : ready).map((x) => ({ ...siteReq(ctx, parentOf(x)), cable: x, id: x.id })),
    )?.cable;

    if (!c) {
      crew.why = todo.some((x) => x.state === 'damaged' || ctx.t < (x.repairUntil ?? 0))
        ? 'waits for cable spares'
        : !siteReq(ctx, 'oss').topside && todo.some((x) => x.parent === 'oss' && cableEndReady(ctx, childOf(x)))
          ? 'waits for the OSS topside'
          : 'waits for TPs';

      return [];
    }

    c.busy = crew.id;
    crew.task = { cable: c.id };

    const p = c.pts[0],
      q = c.pts[1],
      dir = unit(p, q),
      len = dist(p, q),
      h = headingOf(dir);

    const s0 = { ...along(p, dir, 95), heading: h },
      s1 = { ...along(p, dir, len - 150), heading: h };

    const d = ctx.content.ballpark.spreads.clv,
      holdLoss = ctx.content.ballpark.risk.hold_loss_h.value;

    const pname = siteReq(ctx, parentOf(c)).name,
      cname = siteReq(ctx, childOf(c)).name;

    // taken up again where she left it: from the buoyed end, the rest of the lay
    const f0 = c.pulledA ? Math.min(0.89, c.laid ?? 0) / 0.9 : 0,
      sAt = { x: s0.x + (s1.x - s0.x) * f0, z: s0.z + (s1.z - s0.z) * f0, heading: h };

    const start: StepSpec[] = c.pulledA
      ? [
          sailStep(ctx, crew, sAt, `To the cable's buoyed end`, { short: 'to the end', cable: c.id }),
          positionStep('Pick up the cable end', 1.5, 'lay', sAt, { act: 'lay', cable: c.id, critical: true }),
        ]
      : [
          sailStep(ctx, crew, s0, `To ${pname}`, { short: `to ${pname}`, cable: c.id }),
          positionStep(`Position at ${pname}`, 0.5, 'lay', s0, { act: 'lay', cable: c.id, critical: true }),
          workStep('pull1', `Pull in at ${pname}`, d.durations_h.pull_in, 'lay', 'lay', {
            past: 'pause',
            holdLoss,
            cable: c.id,
            short: 'pull-in',
            end: 'a',
            onDone: [{ fn: 'cablePulledA' }],
          }),
        ];

    if (c.pulledA) note(ctx, `back to the cable ${pname}–${cname} where she left it`, 'info', crew.id);

    return [
      ...start,
      workStep(
        'lay',
        `Lay the cable to ${cname}`,
        +Math.max(0.3, (c.km / d.lay_km_h) * (1 - f0)).toFixed(1),
        'lay',
        'lay',
        {
          type: 'cable.lay',
          past: 'pause',
          need: [{ fn: 'cableSeason' }],
          holdLoss,
          cable: c.id,
          short: `lay ${pname} › ${cname}`,
          track: { from: sAt, to: s1 },
          p: { f0 },
        },
      ),
      // (she laid bow-first toward it: she turns on DP to pull the end in over her stern chute)
      positionStep(`Stern to ${cname}`, 0.25, 'lay', { ...s1, heading: h + Math.PI }, { act: 'lay', cable: c.id }),
      workStep('pull2', `Pull in at ${cname}`, d.durations_h.pull_in, 'lay', 'lay', {
        type: 'cable.pull2',
        past: 'pause',
        holdLoss,
        cable: c.id,
        short: 'pull-in',
        end: 'b',
        p: { pname, cname },
      }),
    ];
  },
};

// ---- Mole ----

export const tsvRole: RoleDef = {
  id: 'tsv',
  plan(ctx, crew) {
    const todo = allCables(ctx).filter((c) => c.build && !c.export && c.state !== 'buried');

    if (!todo.length) return null;
    const scoured = (id: string) => id === 'oss' || siteReq(ctx, id).scour >= 1;

    const ready = todo.filter(
      (c) =>
        c.state === 'laid' &&
        !c.busy &&
        scoured(parentOf(c)) &&
        scoured(childOf(c)) &&
        !c.pts.some((p) => jackupNear(ctx, p, 300)),
    );

    const g = vesselOf(ctx, crew),
      c = pick(
        ctx,
        crew,
        ready.map((x) => ({ ...x.pts[0], cable: x, id: x.id })),
      )?.cable;

    if (!c) {
      const laid = todo.find((x) => x.state === 'laid');
      crew.why = laid
        ? !scoured(childOf(laid)) || !scoured(parentOf(laid))
          ? `waits for rock at ${siteReq(ctx, childOf(laid)).name}`
          : `waits for the jack-up to clear ${siteReq(ctx, childOf(laid)).name}`
        : 'waits for cable to bury';

      return [];
    }

    c.busy = crew.id;
    crew.task = { cable: c.id };
    const [p0, p1] = dist(c.pts[0], g.pos) < dist(c.pts[1], g.pos) ? [c.pts[0], c.pts[1]] : [c.pts[1], c.pts[0]];

    const L0 = dist(p0, p1),
      ux = (p1.x - p0.x) / L0,
      uz = (p1.z - p0.z) / L0;

    const A = { x: p0.x + ux * WORKS.clearEnd, z: p0.z + uz * WORKS.clearEnd },
      B = { x: p1.x - ux * WORKS.clearEnd, z: p1.z - uz * WORKS.clearEnd };

    const reversed = p0 !== c.pts[0],
      h = Math.atan2(-uz, ux),
      off = ctx.cls(g).hull * 0.9;

    const st0 = { x: A.x + ux * off, z: A.z + uz * off, heading: h },
      st1 = { x: B.x + ux * off, z: B.z + uz * off, heading: h };

    const Ltrench = dist(A, B),
      hours = (Ltrench * ctx.K) / WORKS.trenchRate;

    const cname = siteReq(ctx, childOf(c)).name;
    const tool = { ax: A.x, az: A.z, ux, uz, h, Ltrench, L0, reversed, endX: p1.x, endZ: p1.z, cname };

    return [
      sailStep(ctx, crew, { x: st0.x + ux * 60, z: st0.z + uz * 60 }, `To the cable at ${cname}`, {
        short: `to ${cname}`,
        cable: c.id,
      }),
      positionStep('On DP over the cable', 0.3, 'launch', st0, { act: 'trench', cable: c.id, critical: true }),
      workStep('launch', 'Launch the trencher', WORKS.launchH, 'trench', 'launch', {
        type: 'trench.tool',
        cable: c.id,
        short: 'launch',
        past: 'pause',
        p: { ...tool, phase: 'launch' },
      }),
      workStep('trench', `Bury the cable to ${cname}`, +hours.toFixed(1), 'trench', 'trench', {
        type: 'trench.tool',
        cable: c.id,
        short: `bury ${cname}`,
        past: 'pause',
        holdLoss: ctx.content.ballpark.risk.hold_loss_h.value,
        track: { from: st0, to: st1 },
        p: { ...tool, phase: 'trench' },
      }),
      workStep('recover', 'Recover the trencher', WORKS.launchH, 'trench', 'launch', {
        type: 'trench.tool',
        cable: c.id,
        short: 'recover',
        past: 'pause',
        p: { ...tool, phase: 'recover' },
      }),
    ];
  },
};

// ---- their step types and effects ----

const cab = (ctx: SimContext, st: StepSpec): Cable => found(cable(ctx, st.cable), `the cable of step '${st.id}'`);

/** The rock aboard a fall-pipe vessel (she is given her hold as she joins). */
const rockOf = (a: Vessel): number => found(a.rock, `the rock aboard ${a.id}`);

export const seabedTypes = {
  'rock.pipe': {
    tick(ctx, crew, st, f) {
      const a = vesselOf(ctx, crew);

      if (stepArgs(st).down) a.pipe = f;
      else {
        a.pipe = 1 - f;
        a.dumping = false;
      }
    },
    done(ctx, crew, st) {
      if (stepArgs(st).down) return;

      const a = vesselOf(ctx, crew),
        s = siteReq(ctx, stepSite(st));

      a.pipe = 0;
      a.dumpAt = null;
      a.ignore = { x: s.x, z: s.z };
    },
  },
  'rock.place': {
    start(ctx, crew, st) {
      const a = vesselOf(ctx, crew),
        s = siteReq(ctx, stepSite(st));

      a.pipe = 1;

      const dx = num(st.p, 'standX') - s.x,
        dz = num(st.p, 'standZ') - s.z,
        d = Math.hypot(dx, dz) || 1;

      a.dumpAt = { x: s.x + (dx / d) * 11, z: s.z + (dz / d) * 11 };
    },
    tick(ctx, crew, st, _f, _h, dp) {
      const a = vesselOf(ctx, crew),
        s = siteReq(ctx, stepSite(st)),
        C = ctx.content.rules.clocks,
        tonnes = num(st.p, 'tonnes'),
        late = !!stepArgs(st).late;

      const t = Math.min(rockOf(a), (tonnes * dp) / st.hours);
      a.rock = rockOf(a) - t;
      a.dumping = true;
      s.scour = Math.min(1, s.scour + t / (WORKS.scourTonnes * (late ? C.late_rock_x : 1)));
      charge(ctx, 'rock', t * ctx.content.rules.costs.rock_t, crew);
    },
    done(ctx, crew, st) {
      const s = siteReq(ctx, stepSite(st));
      vesselOf(ctx, crew).dumping = false;
      s.scour = 1;
      note(ctx, `scour rock placed at ${s.name}${stepArgs(st).late ? ' (late)' : ''}`, 'good', crew.id);
    },
  },
  'cable.lay': {
    tick(ctx, _crew, st, f) {
      const c = cab(ctx, st),
        f0 = num(st.p, 'f0');

      c.laid = Math.max(c.laid ?? 0, (f0 + (1 - f0) * f) * 0.9);
      c.layFrom = 0;
    },
  },
  'cable.pull2': {
    tick(ctx, _crew, st, f) {
      cab(ctx, st).laid = 0.9 + 0.1 * f;
    },
    done(ctx, crew, st) {
      const c = cab(ctx, st),
        q = c.pts[1];

      c.state = 'laid';
      c.laid = 1;
      c.pulledA = false;
      c.exposedSince = ctx.t;
      crew.cargo = Math.max(0, crew.cargo - 1);
      vesselOf(ctx, crew).ignore = { x: q.x, z: q.z };
      note(ctx, `cable ${str(st.p, 'pname')}–${str(st.p, 'cname')} laid`, 'good', crew.id);
      ctx.events.emit('cable.laid', { cable: c.id });
    },
  },
  /** The trencher: launched, burying along the cable, recovered. */
  'trench.tool': {
    tick(ctx, crew, st, f) {
      const g = vesselOf(ctx, crew),
        P = stepArgs(st),
        ph = P.phase,
        L = num(P, 'Ltrench');

      const tool = (s: number, down: number, jetting: boolean) => {
        g.tool = {
          x: num(P, 'ax') + num(P, 'ux') * s,
          z: num(P, 'az') + num(P, 'uz') * s,
          heading: num(P, 'h'),
          down,
          jetting,
        };
      };

      if (ph === 'launch') tool(0, f, false);
      else if (ph === 'recover') tool(L, 1 - f, false);
      else {
        tool(L * f, 1, true);
        const c = cab(ctx, st);
        c.buried = Math.max(c.buried ?? 0, (WORKS.clearEnd + L * f) / (num(P, 'L0') || 1));
        c.buryFrom = P.reversed ? 1 : 0;
      }
    },
    done(ctx, crew, st) {
      if (stepArgs(st).phase !== 'recover') return;

      const g = vesselOf(ctx, crew),
        c = cab(ctx, st);

      g.tool = null;
      c.buried = 1;
      c.state = 'buried';
      c.exposedSince = null;
      c.guard = false;
      dropNotice(ctx, `exposed:${c.id}`);
      g.ignore = { x: num(st.p, 'endX'), z: num(st.p, 'endZ') };
      note(ctx, `cable to ${str(st.p, 'cname')} buried`, 'good', crew.id);
    },
  },
} satisfies Record<string, StepType>;

export const seabedEffects = {
  rockLoaded(ctx, crew) {
    vesselOf(ctx, crew).rock = WORKS.hold;
  },
  cablePulledA(ctx, _crew, st) {
    cab(ctx, st).pulledA = true;
  },
} satisfies Record<string, EffectFn>;
