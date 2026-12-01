// The crises below the water and in the export system:
//   array cables   each inherits its build's record (days it lay exposed, the sea at its lay, a repair) and has a
//                  cover the storms wear away; they fail at the research's rate a km, weighted by their record and
//                  cover (rock over one weighs it down). A fault takes its string off: the turbine at its end and
//                  every one beyond. The repair is a chain: locate it (a survey vessel and an ROV, in Hs 2.5), the
//                  spread on its way (our own: ten days and dear; the insurer's: a month and the deductible), then
//                  Spindle at sea: a joint in a window (lost if the sea rises past it: start again), and the burial
//   the survey     Sounder on charter sails the cable routes in Hs 2.5: what each cable's cover is, and rock over those
//                  found shallow
//   the export     the OFTO's two circuits along the export route: a fault halves the farm's export for its repair
//                  (their spread, then a week's joint in a window); the substation's two transformers, warned of
//                  months ahead, each half the export: a spare on the shelf makes it weeks, without one its lead time
// The scenario may script an export fault (the full year's does).
import type { EffectFn, RoleDef, SimContext, SimSystem, StepType } from '../../../libs/maritime/context';
import { CABLE, CREW, childOf, type Cable, type Crew } from '../../../libs/maritime/components';
import type { StepSpec } from '../../../libs/maritime/jobs/spec';
import { str } from '../../../libs/maritime/jobs/spec';
import { planNext, sailStep, vesselOf, workStep, wx } from '../../../libs/maritime/jobs/engine';
import { positionStep } from '../construct/roles/turbines';
import { makeCrew } from '../construct/plugin';
import { siteReq } from '../construct/helpers';
import { note, notice } from '../../../libs/maritime/journal';
import { operating } from '../session/phase';
import { ops } from './books';
import { came, storyDef } from './story';
import { restock, wearOf } from './spares';
import { CRISES, DESK, type CableRecord, type CableRepair, type Crises, type GridOutage } from './state';
import { stream } from './draws';
import { found } from '../../../kernel';

/** The roster's cable layer, chartered as the repair spread. */
export const SPREAD = 'clv';

/** The transformer's spare on the shelf (spares.large). */
export const TRANSFORMER = 'substation transformer';

export const crisesOf = (ctx: SimContext): Crises => ctx.store.resource(CRISES);

const { rand, between } = stream('crises');

const arrayCables = (ctx: SimContext): Cable[] => ctx.store.all(CABLE).filter((c) => !c.export && c.child);

/** A cable's weight in the farm's faults: its record and its cover now. */
export function cableWeight(ctx: SimContext, r: CableRecord): number {
  const K = ctx.content.operations.crises.cables,
    R = K.risk;

  return (
    (1 + R.per_exposed_day * r.exposedDays) *
    (1 + Math.max(0, r.layHs - R.lay_hs_over) * R.per_lay_hs) *
    (r.repaired ? R.repaired : 1) *
    (r.cover < R.exposed_m ? R.exposed : 1) *
    (r.rocked ? K.survey.rock_k : 1)
  );
}

/** The crises as a year finds them: each cable's record drawn (its build's), the transformers' lives, the script. */
export function openCrises(ctx: SimContext): Crises {
  const K = ctx.content.operations.crises,
    R = K.cables.record,
    cables: Record<string, CableRecord> = {};

  for (const c of arrayCables(ctx))
    cables[c.id] = {
      exposedDays: -Math.log(1 - rand(ctx)) * R.exposed_days_mean,
      layHs: between(ctx, R.lay_hs),
      repaired: rand(ctx) < R.repaired_share,
      cover: between(ctx, R.cover_m),
      mobility: 2 * rand(ctx),
      seen: null,
      seenT: null,
      rocked: false,
    };

  const life = (p: number) => (-Math.log(1 - rand(ctx)) / p) * 8760,
    S = ctx.scenario.script,
    at = (d?: [number, number]) => (d ? (d[0] + rand(ctx) * (d[1] - d[0])) * 24 : null);

  const C: Crises = {
    cables,
    repairs: [],
    grid: [],
    transformers: [0, 1].map(() => ({ failAt: ctx.t + life(K.transformer.per_year), warned: false, failed: false })),
    strikes: [],
    serial: null,
    storm: { shelter: false, called: -Infinity, tiredUntil: -Infinity },
    survey: { on: false, rock: true, cable: null, left: 0 },
    script: { export: at(S?.export), serial: at(S?.serial) },
    next: 0,
    norm: 1,
    stats: {
      cableFaults: 0,
      exportFaults: 0,
      transformerFaults: 0,
      jointsLost: 0,
      repairCost: 0,
      strikes: 0,
      strikeDamage: 0,
      worse: 0,
      storms: 0,
      shelterH: 0,
      roughH: 0,
      serialDefective: 0,
      serialExchanged: 0,
      surveyed: 0,
      surveyCost: 0,
      rocked: 0,
      rockCost: 0,
    },
  };

  const ws = Object.values(cables).map((r) => cableWeight(ctx, r));
  C.norm = ws.reduce((a, b) => a + b, 0) / Math.max(1, ws.length);

  return C;
}

// ---- the array cables ----

/** The turbines a cable feeds: the one at its outer end, and every one beyond it. */
export function downstream(ctx: SimContext, cableId: string): string[] {
  const cs = arrayCables(ctx),
    c = cs.find((x) => x.id === cableId);

  if (!c?.child) return [];
  const kids = new Map<string, string[]>();

  for (const x of cs) if (x.parent) kids.set(x.parent, [...(kids.get(x.parent) ?? []), childOf(x)]);

  const out: string[] = [],
    todo = [c.child];

  for (let s = todo.pop(); s !== undefined; s = todo.pop()) {
    out.push(s);
    todo.push(...(kids.get(s) ?? []));
  }

  return out;
}

/** An array cable fails: its string off, the repair chain begun (the spread as the standing order says). */
export function cableFault(ctx: SimContext, cableId: string): CableRepair {
  const C = crisesOf(ctx),
    K = ctx.content.operations.crises.cables,
    c = ctx.store.req(cableId, CABLE),
    own = ctx.store.resource(DESK).orders.cableOwn,
    sites = downstream(ctx, cableId);

  c.state = 'damaged';
  c.live = false;

  for (const id of sites) {
    const s = siteReq(ctx, id);

    if (!s.fault) s.stopped = 'cable';
  }

  const R: CableRepair = {
    id: `cr${C.next++}`,
    cable: cableId,
    t: ctx.t,
    sites,
    stage: 'locate',
    mode: own ? 'own' : 'insurance',
    at: ctx.t + K.locate.days * 24,
    left: K.locate.hours,
    cost: own ? 0 : K.insurance.deductible_eur,
    joints: 0,
  };

  C.repairs.push(R);
  C.stats.cableFaults++;
  C.stats.repairCost += R.cost;
  came(ctx, 'large');
  const name = siteReq(ctx, childOf(c)).name;
  note(ctx, `the cable to ${name} has failed: ${sites.length} turbine${sites.length > 1 ? 's' : ''} off`, 'bad');
  notice(ctx, {
    key: `cable:${R.id}`,
    kind: 'fault',
    advisor: 'ops',
    text: `The array cable to ${name} has failed: ${sites.length} turbine${sites.length > 1 ? 's are' : ' is'} off until it is repaired. First the fault is located (a survey vessel and an ROV, in Hs 2.5 or less); ${own ? `our own spread comes in ~${K.own.days} days (€${(K.own.mobilisation_eur / 1e6).toFixed(1)}M to mobilise, then her day rate)` : `the insurer's spread in ~${K.insurance.days} days (we pay the €${(K.insurance.deductible_eur / 1e6).toFixed(1)}M deductible)`}; the joint needs a ${Math.round(K.joint.hours / 24)}-day window.`,
  });

  return R;
}

/** The repair chain's waits: the fault located, the spread on her way, then Spindle's. */
function repairs(ctx: SimContext, h: number): void {
  const C = crisesOf(ctx),
    K = ctx.content.operations.crises.cables,
    w = wx(ctx);

  for (const R of C.repairs) {
    if (R.stage === 'locate') {
      if (ctx.t < R.at || w.hs > K.locate.hs) continue;
      R.left -= h;

      if (R.left > 0) continue;
      R.stage = 'spread';
      R.at = R.t + (R.mode === 'own' ? K.own.days : K.insurance.days) * 24;
      note(ctx, `the cable fault to ${siteReq(ctx, childOf(ctx.store.req(R.cable, CABLE))).name} located`, 'info');
    }

    if (R.stage === 'spread' && ctx.t >= R.at) {
      R.stage = 'sea';

      if (R.mode === 'own') {
        R.cost += K.own.mobilisation_eur;
        C.stats.repairCost += K.own.mobilisation_eur;
      }

      spreadOut(ctx);
    }
  }
}

/** Spindle on charter: out from the yard to the repairs at sea (her day rate ours unless the insurer's). */
function spreadOut(ctx: SimContext): void {
  const C = crisesOf(ctx),
    a = vesselOf(ctx, SPREAD),
    own = C.repairs.some((r) => r.stage === 'sea' && r.mode === 'own'),
    y = ctx.map.yard;

  let crew = ctx.store.get(SPREAD, CREW);

  if (crew?.onHire) {
    crew.dayRate = own ? (ctx.content.rules.vessels[SPREAD]?.day_rate ?? 0) : crew.dayRate;

    return;
  }

  Object.assign(a, { hidden: false, pos: { x: y.x, z: y.z }, path: null, goal: null });
  Object.assign(a, { stationary: false, alongside: null, dockTo: null, anchor: null, arrive: null });
  crew ??= makeCrew(ctx, SPREAD);
  Object.assign(crew, { onHire: true, finished: false, manual: false, standby: 'dp', state: 'idle', cargo: 0 });
  crew.dayRate = own ? (ctx.content.rules.vessels[SPREAD]?.day_rate ?? 0) : 0;
  ctx.store.set(SPREAD, CREW, crew);
  planNext(ctx, crew);
  note(ctx, `${a.name}, the cable repair spread, on her way out`, 'info', SPREAD);
}

/** A cable's middle, where she works. */
const middle = (c: Cable) => c.pts[Math.floor(c.pts.length / 2)];

/** Spindle's work: each repair at sea in turn (sail, position, the joint in a window, the burial), then home. */
function spreadPlan(ctx: SimContext, crew: Crew): StepSpec[] {
  const C = crisesOf(ctx),
    K = ctx.content.operations.crises.cables,
    R = C.repairs.find((r) => r.stage === 'sea');

  if (!crew.onHire) return [];

  if (!R)
    return [
      sailStep(ctx, crew, ctx.map.yard, 'Home: the repairs done', { short: 'home', onDone: [{ fn: 'spreadHome' }] }),
    ];

  const c = ctx.store.req(R.cable, CABLE),
    m = middle(c),
    st = { x: m.x + 40, z: m.z, heading: 0 },
    name = siteReq(ctx, childOf(c)).name;

  return [
    sailStep(ctx, crew, st, `To the cable fault to ${name}`, { short: 'to the fault' }),
    positionStep(`On DP over the cable to ${name}`, 0.5, null, st, {}),
    workStep('joint', `Joint the cable to ${name}`, K.joint.hours, 'work', K.joint.limit, {
      type: 'ops.joint',
      short: 'the joint',
      critical: true,
      past: 'abort',
      limitMid: K.joint.mid,
      p: { repair: R.id },
    }),
    workStep('bury', `Bury the repaired length to ${name}`, K.bury.hours, 'work', K.bury.limit, {
      type: 'ops.bury',
      short: 'burial',
      past: 'pause',
      p: { repair: R.id },
    }),
  ];
}

/** A repair done: the cable live and buried, its string back on. */
function repaired(ctx: SimContext, R: CableRepair): void {
  const C = crisesOf(ctx),
    c = ctx.store.req(R.cable, CABLE),
    rec = C.cables[R.cable];

  Object.assign(c, { state: 'buried', live: true, buried: 1 });

  if (rec) Object.assign(rec, { repaired: true, cover: Math.max(rec.cover, 1) });

  for (const id of R.sites) {
    const s = siteReq(ctx, id);

    if (s.stopped === 'cable') s.stopped = null;
  }

  C.repairs = C.repairs.filter((x) => x !== R);
  C.stats.jointsLost += Math.max(0, R.joints - 1);
  note(
    ctx,
    `the cable to ${siteReq(ctx, childOf(c)).name} repaired after ${((ctx.t - R.t) / 24).toFixed(0)} days: its turbines back`,
    'good',
  );
}

export const spreadTypes = {
  'ops.joint': {
    start(ctx, _crew, st) {
      const R = crisesOf(ctx).repairs.find((r) => r.id === str(st.p, 'repair'));

      if (R) R.joints++;
    },
  },
  'ops.bury': {
    done(ctx, _crew, st) {
      const R = crisesOf(ctx).repairs.find((r) => r.id === str(st.p, 'repair'));

      if (R) repaired(ctx, R);
    },
  },
} satisfies Record<string, StepType>;

export const spreadEffects = {
  /** Home: her charter ends (off the map, off hire), unless another repair needs her. */
  spreadHome(ctx, crew) {
    if (crisesOf(ctx).repairs.some((r) => r.stage === 'sea')) {
      planNext(ctx, crew);

      return;
    }

    Object.assign(crew, { onHire: false, plan: [], i: 0, state: 'idle' });
    vesselOf(ctx, crew).hidden = true;
    note(ctx, `${vesselOf(ctx, crew).name} is off charter`, 'good');
  },
} satisfies Record<string, EffectFn>;

/** Spindle, operating: the cable repair spread. */
export const spreadRole = (base: RoleDef): RoleDef => ({
  ...base,
  plan: (ctx, crew) => (operating(ctx) ? spreadPlan(ctx, crew) : base.plan(ctx, crew)),
});

// ---- the survey ----

/** The subsea survey, each substep it is on: a cable at a time in Hs 2.5, its cover seen, rock over it if shallow. */
function survey(ctx: SimContext, h: number): void {
  const C = crisesOf(ctx),
    K = ctx.content.operations.crises.cables,
    V = C.survey;

  if (!V.on) return;
  C.stats.surveyCost += (K.survey.day_rate_eur * h) / 24;

  if (!V.cable) {
    const next = Object.entries(C.cables)
      .filter(([, r]) => r.seenT == null)
      .map(([id]) => id)[0];

    if (!next) {
      V.on = false;
      note(ctx, 'the subsea survey is done: every array cable seen', 'good');

      return;
    }

    Object.assign(V, { cable: next, left: K.survey.per_cable_h });
  }

  if (wx(ctx).hs > K.survey.hs) return;
  V.left -= h;

  if (V.left > 0) return;

  const surveying = found(V.cable, 'the cable under survey'),
    r = C.cables[surveying];

  Object.assign(r, { seen: Math.round(r.cover * 10) / 10, seenT: ctx.t });
  C.stats.surveyed++;
  const name = siteReq(ctx, childOf(ctx.store.req(surveying, CABLE))).name;

  if (r.cover < K.risk.exposed_m * 2 && V.rock && !r.rocked) {
    r.rocked = true;
    C.stats.rocked++;
    C.stats.rockCost += K.survey.rock_eur;
    note(ctx, `the survey finds the cable to ${name} at ${r.seen} m: rock placed over it`, 'warn');
  } else if (r.cover < K.risk.exposed_m * 2) note(ctx, `the survey finds the cable to ${name} at ${r.seen} m`, 'warn');

  V.cable = null;
}

// ---- the export system ----

/** The export lost now (a share of the farm's, 0..1). */
export const exportLost = (ctx: SimContext): number =>
  Math.min(
    1,
    crisesOf(ctx).grid.reduce((a, g) => a + g.share, 0),
  );

/** An outage of the export system begins. */
export function gridOutage(ctx: SimContext, kind: GridOutage['kind']): GridOutage {
  const C = crisesOf(ctx),
    K = ctx.content.operations.crises,
    W = wearOf(ctx),
    spare = kind === 'transformer' && (W.stock[TRANSFORMER] ?? 0) > 0,
    lead = ctx.content.operations.spares.large[TRANSFORMER]?.lead_days ?? 300;

  const G: GridOutage =
    kind === 'export'
      ? {
          id: `g${C.next++}`,
          kind,
          t: ctx.t,
          share: K.export.share,
          stage: 'wait',
          at: ctx.t + K.export.days * 24,
          left: K.export.joint_h,
          hs: K.export.joint_hs,
          spare: false,
        }
      : {
          id: `g${C.next++}`,
          kind,
          t: ctx.t,
          share: K.transformer.share,
          stage: 'wait',
          at: ctx.t + (spare ? K.transformer.spare_days : lead) * 24,
          left: K.transformer.lift_h,
          hs: K.transformer.lift_hs,
          spare,
        };

  if (spare) {
    W.stock[TRANSFORMER]--;
    restock(ctx, TRANSFORMER);
  }

  C.grid.push(G);

  if (kind === 'export') C.stats.exportFaults++;
  else C.stats.transformerFaults++;
  came(ctx, 'large');

  notice(ctx, {
    key: `grid:${G.id}`,
    kind: 'fault',
    advisor: 'ops',
    text:
      kind === 'export'
        ? `One of the export cable's two circuits has failed: the farm can export only half its power until the OFTO repairs it (their spread in ~${K.export.days} days, then a week's joint in a calm window). The cable is theirs: their penalty is capped, and nothing comes to us.`
        : `A transformer on the offshore substation has failed: half the farm's export lost. ${spare ? `The spare on the shelf goes in: ~${K.transformer.spare_days} days and a heavy lift in a calm window.` : `No spare on the shelf: a new one is ~${Math.round(lead / 30)} months away.`}`,
  });
  note(
    ctx,
    kind === 'export' ? 'an export circuit has failed: half the export lost' : 'a substation transformer has failed',
    'bad',
  );

  return G;
}

/** The outages' repairs: the wait, then the work in its window (a joint lost if the sea rises past it). */
function gridRepairs(ctx: SimContext, h: number): void {
  const C = crisesOf(ctx),
    w = wx(ctx);

  for (const G of C.grid) {
    if (G.stage === 'wait') {
      if (ctx.t < G.at) continue;
      G.stage = 'work';
    }

    if (w.hs <= G.hs) G.left -= h;
    else if (G.kind === 'export' && w.hs > G.hs + 0.5) G.left = ctx.content.operations.crises.export.joint_h;

    if (G.left > 0) continue;
    C.grid = C.grid.filter((x) => x !== G);
    note(
      ctx,
      `${G.kind === 'export' ? 'the export circuit' : 'the transformer'} back after ${((ctx.t - G.t) / 24).toFixed(0)} days: the full export`,
      'good',
    );
  }
}

/** The transformers: warned of months ahead by the substation's monitoring, then failing. */
function transformers(ctx: SimContext): void {
  const C = crisesOf(ctx),
    K = ctx.content.operations.crises.transformer;

  C.transformers.forEach((T, i) => {
    if (T.failed) return;

    if (!T.warned && ctx.t >= T.failAt - between(ctx, K.warn_months) * 730) {
      T.warned = true;
      notice(ctx, {
        key: `transformer:${i}`,
        kind: 'info',
        advisor: 'ops',
        text: `The substation's monitoring warns of transformer ${i + 1}: gas in its oil, failure likely within months. With a spare on the shelf (Stores) its failure is weeks of half the export; without one, most of a year.`,
      });
    }

    if (ctx.t >= T.failAt) {
      T.failed = true;
      gridOutage(ctx, 'transformer');
    }
  });
}

// ---- the system ----

/** The crises, each substep: the cables' covers and faults, their repairs, the survey, the export system. */
export const opsCrises: SimSystem = {
  id: 'operate.crises',
  order: 146,
  enabled: operating,
  run(ctx, h) {
    if (ops(ctx).done) return;

    const C = crisesOf(ctx),
      K = ctx.content.operations.crises,
      w = wx(ctx),
      story = storyDef(ctx).rate,
      norm = C.norm;

    // the covers the storms wear, and the faults (a cable's weight in the farm's rate)
    for (const c of arrayCables(ctx)) {
      const r = C.cables[c.id];

      if (!r) continue;

      if (w.hs > K.cables.storm_hs) r.cover = Math.max(0, r.cover - K.cables.scour_m_per_storm_h * r.mobility * h);

      if (c.state === 'damaged' || !c.live) continue;
      const p = (K.cables.rate_km_year * c.km * (cableWeight(ctx, r) / norm) * story * h) / 8760;

      if (rand(ctx) < p) cableFault(ctx, c.id);
    }

    // the export circuits (the route's length each), and the scripted fault
    const route = ctx.store
        .all(CABLE)
        .filter((c) => c.export)
        .reduce((a, c) => a + c.km, 0),
      pE = (K.export.rate_km_year * route * K.export.circuits * story * h) / 8760;

    if (!C.grid.some((g) => g.kind === 'export') && rand(ctx) < pE) gridOutage(ctx, 'export');

    if (C.script.export != null && ctx.t >= C.script.export) {
      C.script.export = null;

      if (!C.grid.some((g) => g.kind === 'export')) gridOutage(ctx, 'export');
    }

    repairs(ctx, h);
    survey(ctx, h);
    gridRepairs(ctx, h);
    transformers(ctx);
  },
};
