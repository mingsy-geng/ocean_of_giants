// The boats' runs (the desk plans them). A
// run is a pick-up-and-delivery route as data steps: drop each team at its turbine in turn (a crew boat's push-on
// transfer, or Beacon's gangway from her station on DP), then go back for them in the same order, standing by while
// each finishes, and (a crew boat) home. The teams' work is the desk's (desk.ts); the boat only waits for it. One GO
// commits the run, so the forecast is read for every transfer in it before she sets off. Called back (the sea
// rising), a run is rebuilt as its pick-ups alone.
import type { EffectFn, RoleDef, SimContext, StepType } from '../../../libs/maritime/context';
import type { Crew, P2, Site } from '../../../libs/maritime/components';
import type { StepSpec } from '../../../libs/maritime/jobs/spec';
import { str } from '../../../libs/maritime/jobs/spec';
import { dockStep, sailStep, vesselOf, workStep } from '../../../libs/maritime/jobs/engine';
import { positionStep } from '../construct/roles/turbines';
import { pushOn, transferPlan, W2W_TURBINE, w2wStation } from '../construct/roles/service';
import { siteReq } from '../construct/helpers';
import { note } from '../../../libs/maritime/journal';
import { operating } from '../session/phase';
import { desk, orderOf } from './faults';
import { bookDrop } from './books';
import { crisesOf } from './crises';
import { rawTransferHs } from './desk';
import { leaving } from './fleet';
import { onDrop, onPick } from './safety';
import type { Visit } from './state';

/** A crew boat pushes on this far off the turbine. */
const CTV_OFF = 33;

/** Hours to put a team on a turbine or take it off: a crew boat's push-on, Beacon's gangway; and her DP set-up. */
export const TRANSFER_H = { ctv: 0.25, sov: 0.3 },
  DP_H = 0.4;

/** Where a vessel works a turbine from: a crew boat off it on her way in, Beacon at her gangway station. */
export function stationAt(s: Site, from: P2, sov: boolean): P2 & { heading?: number } {
  if (sov) return w2wStation(s, W2W_TURBINE.dx, W2W_TURBINE.dz);

  const dx = from.x - s.x,
    dz = from.z - s.z,
    d = Math.hypot(dx, dz) || 1;

  return { x: s.x + (dx / d) * CTV_OFF, z: s.z + (dz / d) * CTV_OFF };
}

export const visitsOf = (ctx: SimContext, crew: Crew, state?: Visit['state']): Visit[] =>
  desk(ctx).visits.filter((v) => v.crew === crew.id && (!state || v.state === state));

export const visitOf = (ctx: SimContext, id: string): Visit | undefined => desk(ctx).visits.find((v) => v.id === id);

const isSov = (crew: Crew) => crew.role === 'sov';

/** A run's steps: the drops in turn, then the pick-ups in turn (standing by for each), then home for a crew boat. */
export function runSteps(ctx: SimContext, crew: Crew, drops: Visit[], picks: Visit[]): StepSpec[] {
  const sov = isSov(crew),
    a = vesselOf(ctx, crew),
    limit = sov ? 'w2w' : { fn: 'opsTransfer' },
    act = sov ? 'w2w' : 'ctv',
    xfer = sov ? TRANSFER_H.sov : TRANSFER_H.ctv,
    steps: StepSpec[] = [];

  // (fetching her teams, she may already be standing by at the first: no sail, no new DP set-up)
  const near = (s: Site) => !drops.length && Math.hypot(a.pos.x - s.x, a.pos.z - s.z) < (sov ? 90 : 80);

  let at: string | null = null,
    from: P2 = { x: a.pos.x, z: a.pos.z };

  // to a turbine (unless she is there): the first sail of a run is critical, so one GO commits it all
  const reach = (v: Visit) => {
    const s = siteReq(ctx, v.site);

    if (at === v.site) return s;

    if (!steps.length && near(s)) {
      at = v.site;

      return s;
    }

    const st = stationAt(s, from, sov),
      first = !steps.length;

    const sail = sailStep(ctx, crew, sov ? { x: st.x - 60, z: st.z + 80 } : st, `To ${s.name}`, {
      short: `to ${s.name}`,
      from,
      site: s.id,
      critical: first,
    });

    if (first) sail.onStart = [{ fn: 'opsDepart' }];
    steps.push(sail);

    if (sov)
      steps.push(
        positionStep(
          `On DP at ${s.name}`,
          DP_H,
          'w2w',
          { ...st, heading: st.heading ?? 0 },
          { act: 'w2w', site: s.id },
        ),
      );
    at = v.site;
    from = { x: s.x, z: s.z };

    return s;
  };

  for (const v of drops) {
    const s = reach(v),
      drop = workStep('transfer', `Put the team on ${s.name}`, xfer, act, limit, {
        type: 'ops.drop',
        short: 'team on',
        site: s.id,
        critical: true,
        p: { visit: v.id },
      });

    if (sov) drop.gangway = s.id;
    steps.push(drop);
  }

  for (const v of picks) {
    const s = reach(v);
    steps.push({
      id: 'standby',
      type: 'ops.wait',
      kind: 'serve',
      label: `Stand by at ${s.name} while the team works`,
      short: 'stand by',
      act,
      limit: null,
      hours: Math.max(0.1, v.wait),
      critical: false,
      past: 'continue',
      site: s.id,
      p: { visit: v.id },
    });

    const pick = workStep('pickup', `Pick the team up at ${s.name}`, xfer, act, limit, {
      type: 'ops.pickup',
      short: 'pick up',
      site: s.id,
      critical: true,
      p: { visit: v.id },
    });

    if (sov) pick.gangway = s.id;
    steps.push(pick);
  }

  if (!sov && steps.length) steps.push(dockStep(ctx, crew, 'Back to port', { short: 'to port' }));

  // (fetching teams only, as the sea rises: every step goes while its limit holds, the forecast however grim; and
  // her run counts as under way from its first step)
  if (!drops.length) for (const st of steps) st.seize = true;

  if (steps.length && !steps[0].onStart) steps[0].onStart = [{ fn: 'opsDepart' }];

  return steps;
}

/** A run called back: the pick-ups of the teams out, or (none out) home. */
export function recallSteps(ctx: SimContext, crew: Crew, up: Visit[]): StepSpec[] {
  const steps = runSteps(ctx, crew, [], up);

  return steps.length || isSov(crew) ? steps : [dockStep(ctx, crew, 'Back to port', { short: 'to port' })];
}

/** A team put on a turbine, for the day's handover. */
function logVisit(ctx: SimContext, crew: string, site: string): void {
  (desk(ctx).log.visited[crew] ??= []).push(site);
}

/** A team on its turbine: it stops (if it was running) while they work. */
function teamUp(ctx: SimContext, crew: Crew, id: string): void {
  const v = visitOf(ctx, id);

  if (v?.crew !== crew.id) return;

  const s = siteReq(ctx, v.site),
    S = desk(ctx).stats;

  v.state = 'up';
  v.upT = ctx.t;
  onDrop(ctx, crew, v, rawTransferHs(ctx, crew), rawTransferHs(ctx, null));

  if (!s.fault && !s.stopped) s.stopped = 'work';
  S.drops++;
  S.bundled += Math.max(0, v.orders.length - 1);
  bookDrop(ctx);
  logVisit(ctx, crew.id, s.id);
  const what = v.orders.map((o) => orderOf(ctx, o)?.kind ?? '').filter(Boolean);
  note(
    ctx,
    `${v.techs} technicians on ${s.name}: ${what[0] ?? 'the work'}${what.length > 1 ? ` and ${what.length - 1} more` : ''}`,
    'auto',
    crew.id,
  );
}

/** A team back aboard: its turbine starts again (if it was running); what's left waits for another run. */
function teamDown(ctx: SimContext, crew: Crew, id: string): void {
  const D = desk(ctx),
    v = visitOf(ctx, id);

  if (v?.crew !== crew.id) return;
  const s = siteReq(ctx, v.site);
  onPick(ctx, crew, v, rawTransferHs(ctx, crew));
  v.state = 'down';

  if (s.stopped === 'work') s.stopped = null;
  let left = 0;

  for (const o of v.orders) {
    const f = orderOf(ctx, o);

    if (!f) continue;
    f.by = null;
    left += f.left ?? 0;
  }

  D.visits = D.visits.filter((x) => x !== v);

  if (left > 0)
    note(ctx, `the team off ${s.name}, ~${left.toFixed(1)} h of work left for another run`, 'auto', crew.id);
}

/** The team is done, gone, or called back (or the run's time with them is an hour past): she picks them up. */
function teamReady(ctx: SimContext, crew: Crew, id: string): boolean {
  const v = visitOf(ctx, id);

  if (v?.crew !== crew.id || v.state !== 'up' || !v.orders.length || v.recall) return true;

  if (ctx.t < v.due + 1) return false;
  v.recall = true;

  return true;
}

export const routeTypes = {
  // (a crew boat pushed on at the turbine's boat landing while the team crosses)
  'ops.drop': {
    tick: (ctx, crew, st, _f, h) => pushOn(ctx, crew, st, h),
    done: (ctx, crew, st) => teamUp(ctx, crew, str(st.p, 'visit')),
  },
  'ops.pickup': {
    tick: (ctx, crew, st, _f, h) => pushOn(ctx, crew, st, h),
    done: (ctx, crew, st) => teamDown(ctx, crew, str(st.p, 'visit')),
  },
  'ops.wait': { until: (ctx, crew, st) => teamReady(ctx, crew, str(st.p, 'visit')) },
} satisfies Record<string, StepType>;

export const routeEffects = {
  /** She sets off: the run's times from now. */
  opsDepart(ctx, crew) {
    const run = desk(ctx).runs[crew.id];

    if (!run || run.depart != null) return;
    const shift = ctx.t - run.planned;
    run.depart = ctx.t;
    run.end += shift;
    desk(ctx).stats.runs++;
    desk(ctx).lastRun = ctx.t;

    for (const v of visitsOf(ctx, crew, 'planned')) v.due += shift;
  },
} satisfies Record<string, EffectFn>;

/** The run the desk planned for her, if any. */
function plannedRun(ctx: SimContext, crew: Crew): StepSpec[] | null {
  const vs = visitsOf(ctx, crew, 'planned');

  return vs.length ? runSteps(ctx, crew, vs, vs) : null;
}

/** The crew boats and Beacon, operating: the desk's runs (between them a crew boat does the build's crew changes). */
export function opsRoles(base: { ctv: RoleDef; sov: RoleDef }): RoleDef[] {
  return [
    {
      ...base.ctv,
      plan: (ctx, crew) =>
        operating(ctx) ? (plannedRun(ctx, crew) ?? transferPlan(ctx, crew)) : base.ctv.plan(ctx, crew),
    },
    {
      ...base.sov,
      plan(ctx, crew) {
        if (!operating(ctx)) return base.sov.plan(ctx, crew);

        // off charter: her run done, in to port (fleet.ts lets her go there)
        if (leaving(ctx, crew.id) && !desk(ctx).runs[crew.id]) {
          if (vesselOf(ctx, crew).alongside) {
            crew.why = 'off charter';

            return [];
          }

          return [dockStep(ctx, crew, 'In to port: her charter ends', { short: 'off charter: to port' })];
        }

        // a storm past her limit: in to port, and there until it has passed
        if (crisesOf(ctx).storm.shelter) {
          if (vesselOf(ctx, crew).alongside) {
            crew.why = 'sheltering from the storm';

            return [];
          }

          return [dockStep(ctx, crew, 'In from the storm', { short: 'storm: to port' })];
        }

        const run = plannedRun(ctx, crew);

        if (run) return run;

        // her place is in the field: out to her station by the substation
        if (vesselOf(ctx, crew).alongside) {
          const oss = siteReq(ctx, 'oss');

          return [
            sailStep(ctx, crew, { x: oss.x - 320, z: oss.z + 260 }, 'Out to the field', { short: 'to the field' }),
          ];
        }

        crew.why = 'on station, her teams aboard';

        return [];
      },
    },
  ];
}
