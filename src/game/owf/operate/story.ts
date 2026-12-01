// The storyteller, after RimWorld's: the
// failure rates set the year's averages, the storyteller decides when. A personality (operations.json story):
//   - gentle   fewer faults, the replacements a week apart, and nothing new stops a turbine while three are down
//   - steady   the real rates, the replacements two days apart, a breather at six down
//   - hard     an unlucky farm: a quarter more of everything, whenever it comes
// What it holds back comes later (it is held, not lost), so the year's counts stand. On a quiet week it points out a
// calm day ahead for the minors waiting.
import type { SimContext } from '../../../libs/maritime/context';
import type { FaultClass, StoryDef, StoryName } from '../content';
import { notice } from '../../../libs/maritime/journal';
import { turbineSites } from '../construct/helpers';
import { desk, workOrders } from './faults';
import type { Story } from './state';

export const STORIES: readonly StoryName[] = ['gentle', 'steady', 'hard'];

export const storyOf = (ctx: SimContext): Story => desk(ctx).story;

/** The storyteller's personality. */
export const storyDef = (ctx: SimContext): StoryDef => ctx.content.operations.story.personalities[storyOf(ctx).name];

export const newStory = (name: StoryName): Story => ({ name, held: [], lastBig: -Infinity, lastStop: 0, lastQuiet: 0 });

/** The replacements: the costly faults it keeps apart. */
const big = (cls: FaultClass) => cls === 'small' || cls === 'large';

/** Turbines down waiting for a team (not a trip being reset, not the jack-up's). */
export function downWaiting(ctx: SimContext): number {
  const D = desk(ctx);

  return turbineSites(ctx).filter((s) => {
    const f = s.fault ? workOrders(ctx).find((x) => x.id === s.fault) : undefined;

    return !!f && f.cls !== 'reset' && f.cls !== 'large' && !D.visits.some((v) => v.site === s.id && v.state === 'up');
  }).length;
}

/** When a fault that would stop a turbine may come: now, or later (the time to look again). */
function when(ctx: SimContext, cls: FaultClass): number {
  const S = storyOf(ctx),
    P = storyDef(ctx);

  if (big(cls) && ctx.t < S.lastBig + P.gap_days * 24) return S.lastBig + P.gap_days * 24;

  if (P.pressure > 0 && downWaiting(ctx) >= P.pressure) return ctx.t + 6;

  return ctx.t;
}

/** Whether a fault that would stop a turbine is held back for later (true: it is, and will come). */
export function holdBack(ctx: SimContext, cls: FaultClass): boolean {
  const at = when(ctx, cls);

  if (at <= ctx.t) return false;
  storyOf(ctx).held.push({ cls, at });

  return true;
}

/** A fault that stopped a turbine came (the gap for the replacements runs from it). */
export function came(ctx: SimContext, cls: FaultClass): void {
  const S = storyOf(ctx);
  S.lastStop = ctx.t;

  if (big(cls)) S.lastBig = ctx.t;
}

/** The faults held back whose time has come (and may come now), to fire; the rest wait on. */
export function due(ctx: SimContext): FaultClass[] {
  const S = storyOf(ctx),
    out: FaultClass[] = [];

  S.held = S.held.filter((x) => {
    if (x.at > ctx.t) return true;
    const at = when(ctx, x.cls);

    if (at > ctx.t) {
      x.at = at;

      return true;
    }

    out.push(x.cls);
    came(ctx, x.cls); // (the next one held behind it waits its gap)

    return false;
  });

  return out;
}

/** On a quiet week (nothing stopped for five days), a calm day ahead and minors waiting: the advisor says so. */
export function quietWeek(ctx: SimContext): void {
  const S = storyOf(ctx);

  if (ctx.t - S.lastStop < 5 * 24 || ctx.t - S.lastQuiet < 5 * 24) return;
  const minors = workOrders(ctx).filter((f) => f.cls && f.cls !== 'reset' && !f.stops && !f.by).length;

  if (minors < 3) return;
  const L = ctx.content.rules.limits.ctv_transfer;

  if (ctx.weather.windowConfidence(ctx.t + 26, 8, ctx.t, L) < 0.7) return;
  S.lastQuiet = ctx.t;
  notice(ctx, {
    key: `quiet:${Math.floor(ctx.t / 24)}`,
    kind: 'info',
    advisor: 'ops',
    text: `A quiet week, and tomorrow looks calm for the crew boats. ${minors} minors are waiting to be bundled: a good day to clear them (send each at once, or put them on a boat in the morning plan).`,
  });
}
