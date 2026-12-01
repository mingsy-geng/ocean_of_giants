// A step of a crew's plan, as data. Rather than holding
// closures, a step names its behaviour (`type`, a key into the step-type registry) and carries only data: its
// parameters, the conditions it waits on (`need`, keys into the condition registry), where it goes when it starts
// (`resolve`), its limit (a key into the rules' limits, or a limit function), and its runtime state (`rt`). So a plan
// can be saved, inspected, shown and, later, edited.

import { Type, type Static } from '@sinclair/typebox';
import { doc, TP2, TJson, TPose } from '../../../kernel/schema';
import { found, isJsonObject, isNumber, isString, type P2 } from '../../../kernel';

/** Named plain data: a ref's arguments, a step's parameters or its runtime state. */
export const Args = doc(
  Type.Record(Type.String(), Type.Union([TJson, Type.Undefined()])),
  "Named plain data: a ref's arguments, a step's parameters or its runtime state.",
);

export type Args = Static<typeof Args>;

/** A named function with its arguments: a condition, a resolver or a limit function. */
export const Ref = Type.Intersect(
  [
    Type.Object({
      fn: Type.String(),
    }),
    Type.Record(Type.String(), Type.Union([TJson, Type.Undefined()])),
  ],
  { description: 'A named function with its arguments: a condition, a resolver or a limit function.' },
);

export type Ref = Static<typeof Ref>;

/** A step's weather limit: a key into the rules' limits, a named limit function, or none. */
export const LimitRef = doc(
  Type.Union([Type.String(), Ref, Type.Null()]),
  "A step's weather limit: a key into the rules' limits, a named limit function, or none.",
);

export type LimitRef = Static<typeof LimitRef>;

export const StepKind = Type.Union([
  Type.Literal('sail'),
  Type.Literal('work'),
  Type.Literal('serve'),
  Type.Literal('away'),
]);

export type StepKind = Static<typeof StepKind>;

/** Past its limit mid-step: lose the step's hours, pause (a little lost, then resume), or carry on. */
export const PastLimit = doc(
  Type.Union([Type.Literal('abort'), Type.Literal('pause'), Type.Literal('continue')]),
  "Past its limit mid-step: lose the step's hours, pause (a little lost, then resume), or carry on.",
);

export type PastLimit = Static<typeof PastLimit>;

export const StepSpec = Type.Object({
  id: doc(
    Type.String(),
    "What the step is (its id: 'sail', 'lift', 'drive', 'pull1'...), for the views and the board.",
  ),
  type: doc(Type.String(), "Its behaviour: a step type's key."),
  kind: StepKind,
  label: Type.String(),
  short: Type.String(),
  act: doc(Type.String(), "The activity, for efficiency (the rules' efficiency table)."),
  limit: LimitRef,
  limitMid: Type.Optional(doc(LimitRef, 'A different limit mid-step (rock: starts at Hs 2.5, pauses past 3).')),
  hours: Type.Number(),
  critical: Type.Boolean(),
  past: PastLimit,
  holdLoss: Type.Optional(doc(Type.Number(), "Hours lost on a pause (default: the ballpark's hold loss).")),
  site: Type.Optional(
    doc(
      Type.String(),
      'What it works on: a site, a cable, a part on the hook, the item count, a cable end, a pin pile leg.',
    ),
  ),
  cable: Type.Optional(Type.String()),
  part: Type.Optional(Type.String()),
  n: Type.Optional(Type.Number()),
  end: Type.Optional(Type.Union([Type.Literal('a'), Type.Literal('b')])),
  leg: Type.Optional(Type.Number()),
  gangway: Type.Optional(doc(Type.String(), 'Walk-to-work: the site the gangway lands on.')),
  stopsNeighbour: Type.Optional(doc(Type.Boolean(), 'A lift stops the nearest operating neighbour while it lasts.')),
  seize: Type.Optional(
    doc(
      Type.Boolean(),
      'Committed, it starts whenever its limit holds now, the forecast however grim (a team fetched off a turbine as the sea rises: better now than not at all).',
    ),
  ),
  track: Type.Optional(
    doc(
      Type.Object({
        from: TPose,
        to: TPose,
      }),
      'Laying or trenching: the vessel moves along this track as the step progresses.',
    ),
  ),
  to: Type.Optional(
    doc(
      Type.Union([TP2, Type.Null()]),
      'Sailing: where to (null until resolved), to her berth, to a harbour mooring; a survey line.',
    ),
  ),
  berth: Type.Optional(Type.Boolean()),
  mooring: Type.Optional(Type.Boolean()),
  survey: Type.Optional(Type.Boolean()),
  line: Type.Optional(Type.Tuple([TP2, TP2])),
  resolve: Type.Optional(doc(Ref, 'Where it goes when it starts.')),
  need: Type.Optional(
    doc(Type.Array(Ref), 'Conditions it waits on, in order; the first that gives a reason holds it.'),
  ),
  onStart: Type.Optional(
    doc(
      Type.Array(Ref),
      "Effects run as it starts (after its type's own start) and when it is done (after its type's own done).",
    ),
  ),
  onDone: Type.Optional(Type.Array(Ref)),
  p: Type.Optional(doc(Args, "The type's parameters.")),
  rt: Type.Optional(doc(Args, 'Runtime state (items picked and landed, the station resolved, routing failures...).')),
});

export type StepSpec = Static<typeof StepSpec>;

export type { Json, P2, Pose } from '../../../kernel';

// ---- reading arguments ----
// A step type, a condition or an effect reads what its plan gave it with these: a plan that left out an argument, or
// gave the wrong kind, is a bug in whoever built it, so they throw and name the argument.

const wrong = (key: string, what: string) => new Error(`step argument '${key}' should be ${what}`);

/** A number argument. */
export function num(a: Args | undefined, key: string): number {
  const v = a?.[key];

  if (!isNumber(v)) throw wrong(key, 'a number');

  return v;
}

/** A string argument (an id, a name). */
export function str(a: Args | undefined, key: string): string {
  const v = a?.[key];

  if (!isString(v)) throw wrong(key, 'a string');

  return v;
}

/** A number argument that may be left out (null counts as left out). */
export function optNum(a: Args | undefined, key: string): number | undefined {
  const v = a?.[key];

  if (v == null) return undefined;

  if (!isNumber(v)) throw wrong(key, 'a number');

  return v;
}

/** A string argument that may be left out (null counts as left out). */
export function optStr(a: Args | undefined, key: string): string | undefined {
  const v = a?.[key];

  if (v == null) return undefined;

  if (!isString(v)) throw wrong(key, 'a string');

  return v;
}

/** One of a fixed set of words. */
export function oneOf<T extends string>(a: Args | undefined, key: string, words: readonly T[]): T {
  const v = a?.[key],
    w = words.find((x) => x === v);

  if (w === undefined) throw wrong(key, words.join(' or '));

  return w;
}

/** A place argument ({ x, z } and perhaps a heading), which may be left out. */
export function optPlace(a: Args | undefined, key: string): (P2 & { heading?: number }) | undefined {
  const v = a?.[key];

  if (v == null) return undefined;

  if (!isJsonObject(v) || !isNumber(v.x) || !isNumber(v.z)) throw wrong(key, 'a place { x, z }');

  return isNumber(v.heading) ? { x: v.x, z: v.z, heading: v.heading } : { x: v.x, z: v.z };
}

/** What a step works on (a site, a cable end, a leg…), which its type needs. */
export const stepSite = (st: StepSpec): string => found(st.site, `what step '${st.id}' works on`);

/** A step's parameters, which its type needs. */
export const stepArgs = (st: StepSpec): Args => found(st.p, `the parameters of step '${st.id}'`);

/** A step's count (its item, its blade), which its type needs. */
export const stepN = (st: StepSpec): number => found(st.n, `the count of step '${st.id}'`);
