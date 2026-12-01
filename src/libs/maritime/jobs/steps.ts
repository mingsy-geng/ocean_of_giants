// Step builders (sail, dockStep, work): plans are made of these data steps.
import type { SimContext } from '../context';
import { VESSEL, type Crew, type Vessel } from '../components';
import type { StepSpec } from './spec';
import { dist } from '../../../kernel';

const vesselOf = (ctx: SimContext, crew: Crew): Vessel => ctx.store.req(crew.id, VESSEL);

/** Hours to sail from a to b at her service speed (distances on screen are compressed: x K). */
export function sailHours(
  ctx: SimContext,
  speedKn: number,
  from: { x: number; z: number },
  to: { x: number; z: number },
): number {
  return Math.max(0.2, (((dist(from, to) * 1.12) / 1000) * ctx.K) / (speedKn * 1.852));
}

/** The limit she can sail in: crew boats, the heavy jack-ups and monopile vessel, or the rest. */
export function transitLimit(ctx: SimContext, crew: Crew): string {
  const kind = vesselOf(ctx, crew).kind;

  return kind === 'ctv' ? 'transit_ctv' : ['wtiv', 'fiv', 'tpj'].includes(kind) ? 'transit_heavy' : 'transit';
}

type StepOpts = Partial<StepSpec> & { from?: { x: number; z: number } };

/** A sail step to a point (null: resolved as it starts). */
export function sailStep(
  ctx: SimContext,
  crew: Crew,
  to: { x: number; z: number } | null,
  label: string,
  o: StepOpts = {},
): StepSpec {
  const a = vesselOf(ctx, crew);
  const { from, ...rest } = o;

  return {
    id: 'sail',
    type: 'sail',
    kind: 'sail',
    label,
    short: '',
    act: a.kind === 'ctv' ? 'transit_ctv' : 'transit',
    limit: o.limit !== undefined ? o.limit : transitLimit(ctx, crew),
    to: to ? { x: to.x, z: to.z } : null,
    hours: to ? sailHours(ctx, ctx.cls(a).speed, from ?? a.pos, to) : 0.3,
    berth: !!o.berth,
    critical: false,
    past: 'continue',
    ...rest,
  };
}

/** To her berth (or the anchorage off the port, if she has none). */
export function dockStep(ctx: SimContext, crew: Crew, label = 'To port', o: StepOpts = {}): StepSpec {
  const b = ctx.homeBerth(crew.id),
    B = b ? ctx.map.berths[b] : null;

  const to = B ? { x: B.x, z: B.z } : ctx.map.anchorage(vesselOf(ctx, crew).kind);

  return sailStep(ctx, crew, to, label, { berth: true, short: o.short ?? 'to port', ...o });
}

/** A work step: the generic 'work' type unless given another. */
export function workStep(
  id: string,
  label: string,
  hours: number,
  act: string,
  limit: StepSpec['limit'],
  o: Partial<StepSpec> = {},
): StepSpec {
  return {
    id,
    type: 'work',
    kind: 'work',
    label,
    short: o.short ?? '',
    hours,
    act,
    limit,
    critical: false,
    past: 'abort',
    ...o,
  };
}
