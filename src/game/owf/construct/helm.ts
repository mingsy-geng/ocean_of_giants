// Your direct orders, as in a real-time strategy game: a vessel holds a position you click on
// the sea, or goes in to port, until you release her back to her work. She breaks off what she is doing as she would
// for the storm call (the same hooks settle what she held), except mid-lift: a GO in hand is finished first, so a
// direct order never cuts a load off the hook. The storm's shelter still comes first (its plan guard runs before).
import type { CommandResult } from '../../../kernel';
import type { SimContext } from '../../../libs/maritime/context';
import type { Crew, Helm } from '../../../libs/maritime/components';
import { canAnchor, letGo } from '../../../libs/maritime/fleet/anchoring';
import { dockStep, inPlay, interrupt, planNext, sailStep, vesselOf } from '../../../libs/maritime/jobs/engine';
import { note } from '../../../libs/maritime/journal';
import { dist, site } from './helpers';
import { jackStep } from './roles/turbines';

/** Anvil's steps with a pile in the gripper: she finishes the pile first (as for the storm call). */
const PILE_IN_HAND = ['upend', 'watch', 'soft', 'drive', 'finish'];

/** Why she can't take a direct order now, or null. */
export function helmRefusal(ctx: SimContext, crew: Crew): string | null {
  const a = vesselOf(ctx, crew),
    st = crew.plan[crew.i];

  if (!crew.onHire) return 'not on hire';

  if (!inPlay(ctx, crew)) return 'off the map';

  if (crew.onshore || crew.role === 'crew') return 'works ashore';

  if (crew.shelter && ctx.t < crew.shelter.until) return 'sheltering from the storm';

  if (crew.role === 'fiv' && PILE_IN_HAND.includes(st?.id ?? '') && crew.state === 'working')
    return 'a pile in the gripper: she finishes it first';

  if (crew.state === 'working' && st?.critical && st.kind === 'work' && !a.stationary)
    return `mid-${st.short || st.label.toLowerCase()}: she finishes the step first`;

  return null;
}

/** Give her your order (or release her: null). */
export function setHelm(ctx: SimContext, crew: Crew, helm: Helm | null): CommandResult {
  if (!helm) {
    if (!crew.helm) return { ok: true };
    crew.helm = null;
    note(ctx, 'released: back to her work', 'info', crew.id);

    if (crew.state === 'idle') planNext(ctx, crew);

    return { ok: true };
  }

  const why = helmRefusal(ctx, crew);

  if (why) return { ok: false, why };
  const a = vesselOf(ctx, crew);
  crew.helm = helm;

  if (a.stationary) {
    // jacked up: the load on her hook goes on first (a working step is finished), then she jacks down
    const st = crew.plan[crew.i],
      mid = crew.state === 'working' && st?.kind === 'work' && st.act === 'lift';

    crew.plan = [...(mid ? [st] : []), jackStep('down', site(ctx, crew.task?.site) ?? null)];
    crew.i = 0;
    crew.state = mid ? 'working' : 'ready';
    crew.committed = true;
    note(ctx, `${mid ? 'the lift in hand first, then ' : ''}down off her legs for your order`, 'info', crew.id);

    return { ok: true };
  }

  interrupt(ctx, crew); // (her planner's guard below takes the order up)

  return { ok: true };
}

/** A plan guard: while she has your order, that is her plan. */
export function helmGuard(ctx: SimContext, crew: Crew): boolean {
  const h = crew.helm;

  if (!h) return false;
  const a = vesselOf(ctx, crew);

  if (h.kind === 'hold') {
    if (dist(a.pos, h) > 150) {
      crew.plan = [sailStep(ctx, crew, h, 'To your mark', { short: 'your order' })];
      crew.state = 'ready';

      return true;
    }

    crew.why = 'holding position: your order';
    crew.state = 'idle';
    a.path = null;
    a.hold = 1e9;

    if (crew.standby === 'anchor' && !a.anchor && canAnchor(ctx, a)) letGo(ctx, a);

    return true;
  }

  // in to port: alongside her berth, else at the anchorage off the harbour
  const berth = ctx.homeBerth(crew.id);

  if (berth && a.alongside) {
    crew.why = 'alongside: your order';
    crew.state = 'idle';

    return true;
  }

  if (berth) {
    crew.plan = [dockStep(ctx, crew, 'In to port: your order', { short: 'to port · your order' })];
    crew.state = 'ready';

    return true;
  }

  const off = ctx.map.anchorage(a.kind);

  if (dist(a.pos, off) < 300) {
    crew.why = 'at the anchorage: your order';
    crew.state = 'idle';
    a.hold = 1e9;

    if (!a.anchor && canAnchor(ctx, a)) letGo(ctx, a);

    return true;
  }

  crew.plan = [sailStep(ctx, crew, off, 'To the anchorage: your order', { short: 'your order' })];
  crew.state = 'ready';

  return true;
}

export function registerHelmHooks(ctx: SimContext): void {
  ctx.reg.hooks.planGuards.push(helmGuard);
}
