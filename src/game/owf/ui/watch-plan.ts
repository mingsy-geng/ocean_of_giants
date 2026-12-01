// A watch plan's pure parts, shared by the planning table (ui/panels/watch.ts) and the app's watch
// (app/modes/watch.ts): what a crew's orders for a watch compile to, the bars they give her, and the work they expect.
import type { Crew, StandingOrder } from '../../../libs/maritime/components';
import type { SimContext } from '../../../libs/maritime/context';
import { projectCrew, type Bar } from '../queries';
import type { WatchOrder, WatchSegment } from '../../../present/ui/context';

/** A watch is 12 hours; the game starts at 06:00 (t = 0), so watches turn at 06:00 and 18:00. */
export const WATCH_H = 12;

/** How far past the watch the plan table looks (hours). */
export const LOOK_AHEAD_H = 24;

/** A crew's orders until you change them: work, GO at 60%, from the watch's start. */
export const WATCH_DEFAULT: WatchOrder = { work: true, goAt: 0.6, from: 0 };

/** The standing order a crew's watch orders compile to: GO at her floor from her start, or wait the watch out. */
export function watchOrder(o: WatchOrder, start: number, end: number): StandingOrder {
  return o.work
    ? { goAt: o.goAt, waitBelow: o.goAt, notBefore: start + o.from, until: end }
    : { goAt: 1, waitBelow: 1, notBefore: end, until: end };
}

/**
 * When a crew's watch orders let her start: her start in the watch, or (stood down) the watch's end. A task she has
 * a GO for already goes on: the orders hold only her next one.
 */
export function heldUntil(g: SimContext, c: Crew, o: WatchOrder, start: number, end: number): number {
  return c.committed ? g.t : o.work ? start + o.from : end;
}

/** The bars a crew's watch orders give her, from now (held on standby until she may start). */
export function plannedBars(g: SimContext, c: Crew, o: WatchOrder, start: number, end: number): Bar[] {
  return projectCrew(g, c, end + LOOK_AHEAD_H, heldUntil(g, c, o, start, end));
}

const overlap = (x: { t0: number; t1: number }, a: number, b: number) =>
  Math.max(0, Math.min(b, x.t1) - Math.max(a, x.t0));

/**
 * The hours of work a plan expects within [a, b]: the bars she would start. A critical step at or over her GO floor
 * (stood down: none), any other work the forecast gives a fair chance (40%: go or marginal); and if she has a GO in
 * hand (`committed`), every step of her task now, as she goes on with it whatever the plan. The rest is waiting.
 */
export function plannedWorkHours(bars: readonly Bar[], o: WatchOrder, a: number, b: number, committed = false): number {
  const works = (x: Bar) => x.type === 'work' || x.type === 'marg' || x.type === 'nogo';

  return bars
    .filter((x) =>
      committed && x.step
        ? works(x)
        : x.step?.critical
          ? o.work && x.p >= o.goAt
          : x.type === 'work' || x.type === 'marg',
    )
    .reduce((s, x) => s + overlap(x, a, b), 0);
}

/** The hours she worked within [a, b], as recorded. */
export function workedHours(segs: readonly WatchSegment[], a: number, b: number): number {
  return segs.filter((x) => x.chip === 'work').reduce((s, x) => s + overlap(x, a, b), 0);
}
