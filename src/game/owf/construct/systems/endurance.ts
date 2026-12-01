// Endurance: nothing at sea lasts for ever. Fuel and stores run down by what a vessel is doing; a port call
// tops them up and changes the crew; crews work a 14-day rotation, and the Ops desk sends a crew boat out to change
// them (and top up the stores) when it falls due at sea; at the fuel reserve she bunkers when her job is done
// (alongside her berth, or from a tanker that comes out to her); a crew kept on past its rotation works slower.
import type { SimContext } from '../../../../libs/maritime/context';
import type { Crew } from '../../../../libs/maritime/components';
import type { StepSpec } from '../../../../libs/maritime/jobs/spec';
import { crews, dockStep, planNext, release, vesselOf, workStep } from '../../../../libs/maritime/jobs/engine';
import { note } from '../../../../libs/maritime/journal';
import { books } from '../helpers';
import { TRANSFERS } from '../state';
import { jackStep } from '../roles/turbines';

export const crewDays = (ctx: SimContext, crew: Crew): number => (ctx.t - crew.crewT) / 24;

export const crewOverdue = (ctx: SimContext, crew: Crew): boolean =>
  !crew.onshore &&
  vesselOf(ctx, crew).kind !== 'ctv' &&
  crewDays(ctx, crew) > ctx.content.rules.endurance.crew_rotation_d + 1;

/** A port call drops what crew changes she was owed (unless a boat is already on it). */
function dropTransfers(ctx: SimContext, crew: Crew): void {
  ctx.store.setResource(
    TRANSFERS,
    ctx.store.resource(TRANSFERS).filter((x) => x.crew !== crew.id || x.by),
  );
}

/** Fuel, stores and the crew, each substep. */
export function endurance(ctx: SimContext, crew: Crew, h: number): void {
  if (!crew.onHire || crew.onshore || crew.state === 'done') return;

  const E = ctx.content.rules.endurance,
    mode = crew.mode,
    kind = vesselOf(ctx, crew).kind;

  if (mode === 'away') {
    // at her own yard, the quarry, the fabricator
    crew.fuel = 1;
    crew.stores = 1;
    crew.crewT = ctx.t;

    return;
  }

  if (mode === 'alongside') {
    // a port call: bunkers, stores, a crew change
    crew.alongsideH += h;
    crew.fuel = Math.min(1, crew.fuel + h / E.bunker_h);

    if (crew.alongsideH >= E.port_call_h) {
      crew.stores = 1;

      if (crewDays(ctx, crew) >= E.crew_rotation_d / 2) {
        crew.crewT = ctx.t;

        if (kind !== 'ctv') note(ctx, 'crew change in port', 'info', crew.id);
      }

      dropTransfers(ctx, crew);
    }

    return;
  }

  crew.alongsideH = 0;
  crew.fuel = Math.max(0, crew.fuel - (h * (E.fuel_burn[mode] ?? 1)) / ((E.fuel_d[kind] ?? 30) * 24));

  if (kind !== 'ctv') crew.stores = Math.max(0, crew.stores - h / (E.stores_d * 24));

  // (the crew boats fill up at the quay each trip: no warning for them)
  if (crew.fuel <= E.fuel_reserve && !crew.fuelWarned && kind !== 'ctv') {
    crew.fuelWarned = true;
    note(ctx, `fuel at ${Math.round(crew.fuel * 100)}%: she bunkers when this job is done`, 'warn', crew.id);
  }

  if (crew.fuel > E.fuel_reserve + 0.1) crew.fuelWarned = false;
}

/** The crew changes and stores wanted at sea (checked each hour): due within call_ahead_d, unless she has a port call
 *  in her plan before then. */
export function transfersTick(ctx: SimContext): void {
  const E = ctx.content.rules.endurance,
    R = ctx.store.resource(TRANSFERS),
    B = books(ctx);

  for (const crew of crews(ctx)) {
    const a = vesselOf(ctx, crew);

    if (
      !crew.onHire ||
      crew.onshore ||
      a.kind === 'ctv' ||
      crew.state === 'done' ||
      a.hidden ||
      crew.away ||
      a.alongside
    )
      continue;

    if (R.some((x) => x.crew === crew.id)) continue;

    const crewDue = crewDays(ctx, crew) >= E.crew_rotation_d - E.call_ahead_d,
      storesLow = crew.stores * E.stores_d <= E.call_ahead_d + 1;

    if (!crewDue && !storesLow) continue;

    // a port call coming soon does it anyway
    let hrs = 0,
      port = false;

    for (let k = crew.i; k < crew.plan.length && hrs < 36; k++) {
      const st = crew.plan[k];

      if (st.berth || st.kind === 'away' || st.id === 'bunker') {
        port = true;
        break;
      }

      hrs += k === crew.i ? Math.max(0, st.hours - crew.progress) : st.hours;
    }

    if (port) continue;

    const r = {
      id: `transfer${(B.transferSeq = (B.transferSeq ?? 0) + 1)}`,
      crew: crew.id,
      t: ctx.t,
      kind: crewDue ? ('crew' as const) : ('stores' as const),
      by: null,
    };

    R.push(r);
    note(
      ctx,
      `${r.kind === 'crew' ? 'crew change' : 'stores'} due (${Math.round(crewDays(ctx, crew))} days aboard): the Ops desk sends a crew boat`,
      'info',
      crew.id,
    );

    const ctv = crews(ctx).find(
      (c) => c.role === 'ctv' && c.onHire && !c.task && (c.state === 'idle' || !c.plan.length),
    );

    if (ctv) {
      vesselOf(ctx, ctv).hold = 0;
      planNext(ctx, ctv);
    }
  }
}

export function needsBunker(ctx: SimContext, crew: Crew): boolean {
  const a = vesselOf(ctx, crew);

  if (!crew.onHire || crew.onshore || a.kind === 'ctv' || a.hidden || crew.away || a.alongside) return false;
  const E = ctx.content.rules.endurance;

  return crew.fuel <= E.fuel_reserve || crew.stores <= 0.04;
}

export function bunkerSteps(ctx: SimContext, crew: Crew): StepSpec[] {
  const E = ctx.content.rules.endurance,
    a = vesselOf(ctx, crew),
    berth = ctx.homeBerth(crew.id);

  const why = crew.fuel <= E.fuel_reserve ? `fuel at ${Math.round(crew.fuel * 100)}%` : 'her stores are out';
  note(ctx, `${why}: ${berth ? 'to port to bunker' : 'a bunker tanker comes out to her'}`, 'warn', crew.id);
  crew.task = null;

  return [
    ...((a.jack ?? 0) > 0 ? [jackStep('down', null)] : []),
    ...(berth ? [dockStep(ctx, crew, 'To port to bunker', { short: 'to port · bunker' })] : []), // (without a berth: a bunker tanker comes out to her)
    workStep(
      'bunker',
      berth
        ? 'Bunker and store alongside; crew change'
        : 'Bunker from a tanker alongside (ship to ship); stores and a fresh crew with her',
      E.bunker_h,
      'load',
      berth ? null : 'bunker_sts',
      { short: 'bunker', past: 'pause', onDone: [{ fn: 'bunkered' }] },
    ),
  ];
}

export function bunkered(ctx: SimContext, crew: Crew): void {
  crew.fuel = 1;
  crew.stores = 1;
  crew.crewT = ctx.t;
  dropTransfers(ctx, crew);
  note(ctx, 'bunkered and stored: fuel and stores full, a fresh crew', 'good', crew.id);
}

/** The job hooks endurance adds: bunkering first when low; an overdue crew works slower. */
export function registerEnduranceHooks(ctx: SimContext): void {
  ctx.reg.hooks.planChecks.push((c, crew) => {
    if (!needsBunker(c, crew)) return false;
    // fuel or stores low: that first, then the job she'd have taken (not on your list)
    const tgt = crew.task?.site ?? crew.task?.cable;
    release(c, crew);
    crew.after = tgt ?? null;
    crew.plan = bunkerSteps(c, crew);
    crew.state = 'ready';

    return true;
  });
  ctx.reg.hooks.eta.push((c, crew, e) =>
    crewOverdue(c, crew)
      ? {
          ...e,
          eta: e.eta * c.content.rules.endurance.crew_overdue_eff,
          why: `${e.why ? `${e.why}; ` : ''}crew overdue for change`,
        }
      : e,
  );
}
