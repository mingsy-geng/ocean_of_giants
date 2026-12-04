// The survey gates the work: only the harbour is charted at the start. Sounder runs the pre-installation
// survey as real campaigns do (IHO S-44 full coverage: the array as one block of systematic lines along the depth
// contours with tie-lines across; the export route as a corridor ~300 m wide), in the order the work wants it: the
// array's half on the OSS's side, run outward from the OSS (Atlas comes first); the export route to the RCS and the
// RCS's own site (Lodestar); the other half; the tie-lines; the route on to the OSS. Sites and cable routes open as
// her lines pass over them. Your orders come first: a box dragged on the sea, or a site from its job menu. Lines run at
// 4.5 kn; a line spoiled by the sea is run again (the job engine). She keeps clear of works under way (keep_clear_m):
// a line that would pass too close waits until they are done and the others run first; with nothing else to run she
// waits clear of them.
import type { ResultOf } from '../../../kernel';
import type { SimCommandResults } from '../session/commands';
import type { ConditionFn, EffectFn, RoleDef, SimContext, SimSystem } from '../../../libs/maritime/context';
import {
  CABLE as CABLE_KEY,
  VESSEL,
  childOf,
  type Cable,
  type Crew,
  type P2,
  type Site,
  type SurveyJob,
  type SurveyTarget,
} from '../../../libs/maritime/components';
import type { StepSpec } from '../../../libs/maritime/jobs/spec';
import {
  crewByRole,
  crews,
  dockStep,
  planNext,
  sailHours,
  sailStep,
  vesselOf,
} from '../../../libs/maritime/jobs/engine';
import { note } from '../../../libs/maritime/journal';
import { books, cable, dist, exportPair, oss, rcs, site, siteReq, turbineSites } from './helpers';
import { num, str, optStr } from '../../../libs/maritime/jobs/spec';
import { distToSegment, found } from '../../../kernel';

/** A site is surveyed once its box is covered enough (checked as the lines pass). */
export function surveyed(ctx: SimContext, s: Site | undefined): boolean {
  if (!s || s.surveyed) return true;

  const P = ctx.content.rules.survey_programme,
    r = P.site_r * 0.75;

  if (ctx.survey.coverage({ x0: s.x - r, x1: s.x + r, z0: s.z - r, z1: s.z + r }) >= P.covered) {
    s.surveyed = true;
    ctx.events.emit('surveyed', { id: s.id });
  }

  return !!s.surveyed;
}

/** A cable's route is surveyed once its corridor is covered (an array cable's, between its foundations' boxes). */
export function cableSurveyed(ctx: SimContext, c: Cable | undefined): boolean {
  if (!c || c.surveyed) return true;

  const P = ctx.content.rules.survey_programme,
    half = ctx.survey.planCorridor(c.pts, 1).half;

  let pts = c.pts;

  if (!c.export) {
    const [a, b] = c.pts,
      L = dist(a, b),
      k = Math.min(0.4, P.site_r / (L || 1));

    pts = [
      { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k },
      { x: b.x - (b.x - a.x) * k, z: b.z - (b.z - a.z) * k },
    ];
  }

  if (ctx.survey.corridorCoverage(pts, half) >= P.covered) c.surveyed = true;

  return !!c.surveyed;
}

interface ArrayPlan {
  a: [P2, P2][];
  b: [P2, P2][];
  ties: [P2, P2][];
  dir: P2;
}

const plans = new WeakMap<SimContext, ArrayPlan>();

/** The array as one block (derived from the sites: cached). */
function arraySurveyPlan(ctx: SimContext): ArrayPlan {
  const cached = plans.get(ctx);

  if (cached) return cached;

  const P = ctx.content.rules.survey_programme,
    sites = [oss(ctx), ...turbineSites(ctx)];

  // the depth contours' run over the array: across the chart's depth gradient (a plane fitted to the depths)
  let n = 0,
    sx = 0,
    sz = 0,
    sd = 0,
    sxx = 0,
    szz = 0,
    sxz = 0,
    sxd = 0,
    szd = 0;

  for (const s of sites) {
    const d = ctx.bathy.chartDepth(s.x, s.z);
    n++;
    sx += s.x;
    sz += s.z;
    sd += d;
    sxx += s.x * s.x;
    szz += s.z * s.z;
    sxz += s.x * s.z;
    sxd += s.x * d;
    szd += s.z * d;
  }

  const mx = sx / n,
    mz = sz / n,
    md = sd / n,
    cxx = sxx / n - mx * mx,
    czz = szz / n - mz * mz,
    cxz = sxz / n - mx * mz,
    cxd = sxd / n - mx * md,
    czd = szd / n - mz * md;

  const det = cxx * czz - cxz * cxz,
    gx = det ? (cxd * czz - czd * cxz) / det : 0,
    gz = det ? (czd * cxx - cxd * cxz) / det : 0,
    gl = Math.hypot(gx, gz);

  const dir = gl > 1e-6 ? { x: -gz / gl, z: gx / gl } : { x: 1, z: 0 };
  const B = ctx.survey.planBlock(sites, P.site_r, dir, P.ties);
  // two halves, each a lawnmower run outward from the line through the OSS (v = 0), the lines alternating direction
  const half = (list: { a: P2; b: P2 }[]) => list.map((l, k): [P2, P2] => (k % 2 ? [l.b, l.a] : [l.a, l.b]));
  const cut = -P.site_r - B.step; // (the first half takes in the OSS's own box)

  const A = B.lines.filter((l) => l.v >= cut).sort((p, q) => p.v - q.v),
    Bh = B.lines.filter((l) => l.v < cut).sort((p, q) => q.v - p.v);

  const plan = { a: half(A), b: half(Bh), ties: B.ties, dir };
  plans.set(ctx, plan);

  return plan;
}

/** A survey target for planning: data, plus how to tell it is done and its lines (computed when asked). */
interface Target extends SurveyTarget {
  done(): boolean;
  lines(): [P2, P2][];
}

function siteTarget(ctx: SimContext, s: Site): Target {
  const P = ctx.content.rules.survey_programme;

  return {
    key: s.id,
    kind: 'site',
    obj: s.id,
    name: s.name,
    done: () => surveyed(ctx, s),
    lines: () =>
      ctx.survey.planLines({ x0: s.x - P.site_r, x1: s.x + P.site_r, z0: s.z - P.site_r, z1: s.z + P.site_r }),
  };
}

function surveyTargets(ctx: SimContext): Target[] {
  const [e1, e2] = exportPair(ctx),
    P = ctx.content.rules.survey_programme,
    S = ctx.survey,
    AP = arraySurveyPlan(ctx),
    B = books(ctx);

  const covered = (lines: [P2, P2][]) => lines.every(([p, q]) => S.lineCoverage(p, q) >= 0.9);

  const block = (key: string, name: string, lines: [P2, P2][]): Target => ({
    key,
    kind: 'block',
    obj: null,
    name,
    done: () => B.blockDone[key] || (B.blockDone[key] = covered(lines)),
    lines: () => lines,
  });

  const cab = (c: Cable, name: string): Target => ({
    key: c.id,
    kind: 'cable',
    obj: c.id,
    name,
    done: () => cableSurveyed(ctx, c),
    lines: () => S.planCorridor(c.pts, S.corridorRuns(c.pts, P.export_corridor_m / ctx.K)).legs,
  });

  const main = [
    block('array-a', 'the array (first half, out from the OSS)', AP.a),
    cab(e1, 'the export route to the RCS'),
    siteTarget(ctx, rcs(ctx)),
    block('array-b', 'the array (second half, out from the OSS)', AP.b),
    block('array-ties', 'the array’s tie-lines', AP.ties),
    cab(e2, 'the export route to the OSS'),
  ];

  // then infill: a gap left where she had to give way, or steer round a structure, gets a line of its own
  if (main.some((t) => !t.done())) return main;

  const infill = (c: Cable): Target => ({
    key: c.id,
    kind: 'cable',
    obj: c.id,
    name: `infill: the cable route to ${siteReq(ctx, childOf(c)).name}`,
    done: () => cableSurveyed(ctx, c),
    lines: () => S.planCorridor(c.pts, 1).legs,
  });

  return [
    ...main,
    ...[oss(ctx), rcs(ctx), ...turbineSites(ctx)].flatMap((s) => (surveyed(ctx, s) ? [] : [siteTarget(ctx, s)])),
    ...ctx.store.all(CABLE_KEY).flatMap((c) => (c.export || cableSurveyed(ctx, c) ? [] : [infill(c)])),
  ];
}

/** Works under way: a site, and the vessels standing at it. */
interface Works {
  name: string;
  at: P2[];
}

/** How far (world m) her lines keep from works under way. */
const keepClear = (ctx: SimContext): number => ctx.content.rules.survey_programme.keep_clear_m / ctx.K;

/** The works under way she keeps clear of: each site with a vessel by it on her job there (not still on her way),
 *  at work, moving into position or waiting there on the weather or your call; with the site, every vessel standing
 *  still by it (her barge moored alongside, a crew boat, a vessel waiting her turn). Not a crew held up for something
 *  she needs: that may be this very survey (a cable layer waiting on her route's), and each would wait for the
 *  other. */
function worksUnderWay(ctx: SimContext, self: Crew): Works[] {
  const R = keepClear(ctx),
    mine = vesselOf(ctx, self),
    out: Works[] = [];

  for (const c of crews(ctx)) {
    const st = c.plan[c.i],
      s = c.task?.site ? site(ctx, c.task.site) : undefined;

    if (c === self || !st || !s || (c.state !== 'working' && c.state !== 'ready')) continue;

    const a = vesselOf(ctx, c);

    if (a.hidden || dist(a.pos, s) > 2 * R || out.some((w) => w.name === s.name)) continue;

    const by = ctx.store
      .all(VESSEL)
      .filter((b) => b !== mine && !b.hidden && !b.onshore && b.v < 0.1 && dist(b.pos, s) < 2 * R);

    out.push({ name: s.name, at: [s, ...by.map((b) => b.pos)] });
  }

  return out;
}

/** The works a line would pass too close to, if any. */
const worksOn = (ctx: SimContext, works: Works[], [p, q]: [P2, P2]): Works | undefined =>
  works.find((w) => w.at.some((x) => distToSegment(x, p, q) < keepClear(ctx)));

/** A line's run clear of the works: the whole line; or, works standing off one end (or both), what is left of it
 *  between (her route up to a substation at work); or null, works across its middle or over it all: it waits for
 *  them. (Cut a little wide, so a vessel's drift on DP doesn't send her round again.) */
function clearRun(ctx: SimContext, works: Works[], line: [P2, P2]): [P2, P2] | null {
  if (!worksOn(ctx, works, line)) return line;

  const [p, q] = line,
    dx = q.x - p.x,
    dz = q.z - p.z,
    L2 = dx * dx + dz * dz,
    R = keepClear(ctx) * 1.15;

  // the stretches of the line (0..1 along it) within R of each point of the works
  const near: [number, number][] = [];

  for (const x of works.flatMap((w) => w.at)) {
    const fx = p.x - x.x,
      fz = p.z - x.z,
      b = fx * dx + fz * dz,
      disc = b * b - L2 * (fx * fx + fz * fz - R * R);

    if (disc > 0) near.push([(-b - Math.sqrt(disc)) / L2, (-b + Math.sqrt(disc)) / L2]);
  }

  // what is left clear: one stretch long enough to be worth a line, or nothing to run now
  const MIN = 100,
    free: [number, number][] = [];

  let u = 0;

  for (const [a, b] of near.sort((m, n) => m[0] - n[0])) {
    if (a > u) free.push([u, Math.min(a, 1)]);
    u = Math.max(u, b);
  }

  if (u < 1) free.push([u, 1]);

  const runs = free.filter(([a, b]) => b > a && (b - a) * Math.sqrt(L2) >= MIN);

  if (runs.length !== 1) return null;

  const [[a, b]] = runs,
    at = (k: number): P2 => ({ x: p.x + dx * k, z: p.z + dz * k });

  return [at(a), at(b)];
}

/** A target's lines still to run. */
const linesLeft = (ctx: SimContext, lines: [P2, P2][]): [P2, P2][] =>
  lines.filter(([p, q]) => ctx.survey.lineCoverage(p, q) < 0.9);

function nextSurvey(ctx: SimContext, crew: Crew, works: Works[]): Target | null {
  const T = surveyTargets(ctx).filter((t) => !t.done());

  if (crew.after) {
    const t = T.find((x) => x.key === crew.after);
    crew.after = null;

    if (t) return t;
  }

  for (const id of crew.queue) {
    // your orders first: a site's box, then on
    crew.queue = crew.queue.filter((x) => x !== id);
    const s = site(ctx, id);

    if (s && !surveyed(ctx, s)) return siteTarget(ctx, s);
  }

  // her programme in its order, first what she can run clear of the works
  return T.find((t) => linesLeft(ctx, t.lines()).some((l) => clearRun(ctx, works, l))) ?? T[0] ?? null;
}

const targetData = (t: Target): SurveyTarget => ({ key: t.key, kind: t.kind, obj: t.obj, name: t.name });

export const surveyEffects = {
  /** Her last line of a target: it is surveyed. */
  surveyDone(ctx, crew, _st, a) {
    const B = books(ctx),
      obj = optStr(a, 'obj') ?? null;

    if (obj) {
      const s = site(ctx, obj) ?? cable(ctx, obj);

      if (s) s.surveyed = true;
    } else B.blockDone[str(a, 'key')] = true;
    note(ctx, `${str(a, 'name')}: surveyed${a.kind === 'block' ? '' : ', clear for the work'}`, 'good', crew.id);

    if (obj) ctx.events.emit('surveyed', { id: obj });
  },
} satisfies Record<string, EffectFn>;

export const surveyConditions = {
  /** Her next line clear of the works under way (or of them at its ends: she can run it up to them). */
  clearOfWorks(ctx, crew, _st, a) {
    const line: [P2, P2] = [
      { x: num(a, 'x0'), z: num(a, 'z0') },
      { x: num(a, 'x1'), z: num(a, 'z1') },
    ];

    const works = worksUnderWay(ctx, crew),
      w = worksOn(ctx, works, line);

    return w && !clearRun(ctx, works, line) ? `keeps clear of the works at ${w.name}` : null;
  },
} satisfies Record<string, ConditionFn>;

/** Works that start while she runs her lines (a vessel coming on station by one): she plans her lines again round
 *  them. (Her own targets only: a box you order is run as you drew it.) */
export const surveyClear: SimSystem = {
  id: 'construct.survey-clear',
  order: 125,
  run(ctx) {
    const crew = crewByRole(ctx, 'survey');

    if (!crew?.task?.survey?.target || (crew.state !== 'working' && crew.state !== 'ready')) return;

    // the lines still ahead of her (of the one she is on, what is left of it)
    const a = vesselOf(ctx, crew),
      ahead = crew.plan
        .slice(crew.i)
        .flatMap((st, k): [P2, P2][] =>
          !st.line ? [] : k === 0 && crew.state === 'working' ? [[{ x: a.pos.x, z: a.pos.z }, st.line[1]]] : [st.line],
        );

    if (!ahead.length) return;

    const works = worksUnderWay(ctx, crew);

    if (works.length && ahead.some((l) => worksOn(ctx, works, l))) planNext(ctx, crew);
  },
};

/** Sounder: your boxes first, then her programme; alongside and off hire when it is done. */
export const surveyRole: RoleDef = {
  id: 'survey',
  plan(ctx, crew) {
    const a = vesselOf(ctx, crew),
      orders = (crew.orders ??= []);

    let o: SurveyJob | undefined = orders[0],
      target: Target | null = null;

    // (a box you order is run as you drew it; her own targets keep clear of the works)
    const works = o ? [] : worksUnderWay(ctx, crew);

    if (o) orders.shift();
    else {
      target = nextSurvey(ctx, crew, works);

      if (target) o = { lines: target.lines(), target: targetData(target) };
    }

    if (!o) {
      if (!a.alongside && !a.dockTo && crew.onHire) return [dockStep(ctx, crew, 'Back to port', { short: 'to port' })];

      if (a.alongside && crew.onHire) {
        crew.onHire = false;
        crew.onCall = true;
        note(ctx, 'the survey programme is done: alongside, off hire until you order a survey', 'good', crew.id);
      }

      crew.why = 'alongside, on call';

      return [];
    }

    if (!crew.onHire) {
      crew.onHire = true;
      note(ctx, 'on hire for a survey', 'info', crew.id);
    }

    crew.task = {
      survey: o,
      ...(target?.kind === 'site'
        ? { site: found(target.obj, "the survey's site") }
        : target?.kind === 'cable'
          ? { cable: found(target.obj, "the survey's cable") }
          : target
            ? { block: target.key }
            : {}),
    };

    const left = target ? linesLeft(ctx, o.lines) : o.lines; // (taken up again after a storm: lines run are done)

    if (!left.length) {
      if (target?.obj) {
        const s = site(ctx, target.obj) ?? cable(ctx, target.obj);

        if (s) s.surveyed = true;
      } else if (target) books(ctx).blockDone[target.key] = true;

      return [];
    }

    const what = target
      ? target.kind === 'site'
        ? target.name
        : target.kind === 'block'
          ? 'the array'
          : 'the route'
      : 'the box';

    // her lines keep clear of works under way: one with works off its end is run up to them, one with works across it
    // waits for them (the others first); with none to run now she waits clear of them
    const lines = left.flatMap((l): [P2, P2][] => {
        const run = clearRun(ctx, works, l);

        return run ? [run] : [];
      }),
      held = [...new Set(left.flatMap((l) => worksOn(ctx, works, l)?.name ?? []))];

    if (!lines.length) {
      // (where she is: then she plans her lines afresh)
      const [[p, q]] = left;

      return [
        sailStep(ctx, crew, { x: a.pos.x, z: a.pos.z }, `To survey ${what}, clear of the works at ${held.join(', ')}`, {
          short: 'keeps clear',
          need: [{ fn: 'clearOfWorks', x0: p.x, z0: p.z, x1: q.x, z1: q.z }],
        }),
      ];
    }

    if (target)
      note(
        ctx,
        `surveying ${target.name}: ${lines.length} line${lines.length > 1 ? 's' : ''}${held.length ? `, clear of the works at ${held.join(', ')}` : ''}`,
        'info',
        crew.id,
      );

    const steps: StepSpec[] = [];

    const speed = found(ctx.cls(a).surveySpeed, `${a.id}'s survey speed`);
    let at = a.pos;
    lines.forEach(([p, q], k) => {
      // to the line's start, unless she is there already (the lawnmower's turn onto the next line)
      if (dist(at, p) > 120)
        steps.push(
          sailStep(ctx, crew, p, `To survey line ${k + 1} of ${lines.length} (${what})`, { short: 'transit' }),
        );
      steps.push(
        sailStep(ctx, crew, q, `Survey line ${k + 1} of ${lines.length} (${what})`, {
          id: 'line',
          short: target
            ? `survey ${target.kind === 'site' ? target.name : target.kind === 'block' ? 'array' : 'route'}`
            : 'survey',
          act: 'survey',
          limit: 'survey',
          past: 'abort',
          survey: true,
          hours: sailHours(ctx, speed, p, q),
          line: [p, q],
        }),
      );
      at = q;
    });

    // (done with her last line, unless some wait for the works: she comes back to them; a line run up to them is done)
    if (target && lines.length === left.length)
      steps[steps.length - 1].onDone = [
        { fn: 'surveyDone', key: target.key, kind: target.kind, obj: target.obj, name: target.name },
      ];

    return steps;
  },
};

/** A survey of a box on the sea, for Sounder (the survey lens). */
export function orderSurvey(
  ctx: SimContext,
  rect: { x0: number; z0: number; x1: number; z1: number },
): ResultOf<SimCommandResults, 'orderSurvey'> {
  const crew = crewByRole(ctx, 'survey');

  if (!crew) return { ok: false, why: 'no survey vessel' };
  const lines = ctx.survey.planLines(rect);

  if (!lines.length) return { ok: false, why: 'the area is too small' };
  (crew.orders ??= []).push({ rect, lines });

  if (crew.state === 'idle' || crew.state === 'blocked' || !crew.plan.length) {
    vesselOf(ctx, crew).hold = 0;
    planNext(ctx, crew);
  }

  note(ctx, `survey ordered: ${lines.length} lines`, 'info', crew.id);

  return { ok: true, lines: lines.length };
}
