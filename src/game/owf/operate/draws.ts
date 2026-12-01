// The operate sim's draws: each system takes its numbers from its own random stream (ctx.rng(name)), so
// one system's draws never shift another's.
import type { SimContext } from '../../../libs/maritime/context';

/** A stream's draws: `rand` in [0, 1), `between` uniform over [a, b). */
export interface Draws {
  readonly rand: (ctx: SimContext) => number;
  readonly between: (ctx: SimContext, range: readonly [number, number]) => number;
}

export function stream(name: string): Draws {
  const rand = (ctx: SimContext) => ctx.rng(name).next();

  return { rand, between: (ctx, [a, b]) => a + rand(ctx) * (b - a) };
}
