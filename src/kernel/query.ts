// Queries by name (docs/architecture.md section 5): a reading of the game, registered with the schema of
// its arguments, so the console, the tests, the batch runner and agents can call it by name. Its result is plain
// data (a copy, never live objects).
import type { Static, TSchema } from '@sinclair/typebox';
import { fromJSON, toJSON } from './codec';
import { expectSchema } from './schema';
import type { Json } from './json';

export interface QueryDef<C> {
  /** What it takes. */
  readonly args: TSchema;
  /** What it answers, for the reference. */
  readonly doc: string;
  /** What its result is (its main fields: more may come), for the reference and a strict game's check. */
  readonly result?: TSchema;
  /** Run it: the arguments are checked against `args` first. */
  run(ctx: C, args: Json): Json;
}

/** A query from a typed reading: its arguments checked, its result copied to plain data. */
export function defineQuery<C, S extends TSchema, R>(
  name: string,
  args: S,
  doc: string,
  read: (ctx: C, a: Static<S>) => R,
  result?: TSchema,
): QueryDef<C> {
  const run = (ctx: C, a: Json): Json => fromJSON(toJSON(read(ctx, expectSchema(args, a, `query '${name}'`))));

  return result ? { args, doc, run, result } : { args, doc, run };
}
