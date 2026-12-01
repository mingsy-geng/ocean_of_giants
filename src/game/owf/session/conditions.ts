// A condition on the game, as data (an experience's beat, a study's end): a crew at a step (and hours into
// it), a named query's value passing a test, an event since it began, or hours gone by. The director cuts until one
// holds; the batch runner runs until one does.
import { isJsonObject, isNumber, toJSON, valueAt } from '../../../kernel';
import type { BeatCondition } from '../../../platform/content';
import { crewOf } from '../queries';
import type { Game } from './game';

/** When a crew condition's step began (kept between checks; null until it has). */
export interface StepClock {
  t: number | null;
}

/** Does the game meet `c` now? `since`: the game time the wait began; `seen`: the events since; `at.t`: when a crew
 *  condition's step began (kept between calls). */
export function conditionMet(
  g: Game,
  c: BeatCondition,
  since: number,
  seen: ReadonlySet<string>,
  at: StepClock,
): boolean {
  if ('hours' in c) return g.t - since >= c.hours;

  if ('event' in c) return seen.has(c.event);

  if ('crew' in c) {
    const crew = crewOf(g, c.crew),
      on = crew?.plan[crew.i]?.id === c.step && crew.state === 'working';

    if (on && at.t === null) at.t = g.t;

    if (!on) at.t = null;

    return on && g.t - (at.t ?? g.t) >= (c.into ?? 0);
  }

  const v = valueAt(g.query(c.query, c.args ?? {}), c.pointer ?? ''),
    t = isJsonObject(c.test) ? c.test : {};

  if ('eq' in t && toJSON(v ?? null) !== toJSON(t.eq ?? null)) return false;

  const n = v !== undefined && isNumber(v) ? v : null;

  for (const [k, ok] of [
    ['gt', (a: number, b: number) => a > b],
    ['gte', (a: number, b: number) => a >= b],
    ['lt', (a: number, b: number) => a < b],
    ['lte', (a: number, b: number) => a <= b],
  ] as const) {
    const b = t[k];

    if (b !== undefined && isNumber(b) && (n === null || !ok(n, b))) return false;
  }

  return t.truthy === undefined || Boolean(v) === t.truthy;
}
