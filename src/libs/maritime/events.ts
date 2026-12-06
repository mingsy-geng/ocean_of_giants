// What the simulation tells the rest of the game. Payloads carry ids
// and plain data, never live state objects, so listeners in any adapter (audio, UI, a future engine) can use them.

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../kernel/schema';

export const LogEntry = Type.Object({
  t: Type.Number(),
  text: Type.String(),
  kind: Type.Union([
    Type.Literal('info'),
    Type.Literal('good'),
    Type.Literal('warn'),
    Type.Literal('bad'),
    Type.Literal('auto'),
  ]),
  crew: doc(Type.Union([Type.String(), Type.Null()]), "The crew it concerns, and her vessel's name."),
  who: Type.Union([Type.String(), Type.Null()]),
});

export type LogEntry = Static<typeof LogEntry>;

export const NoticeAction = Type.Object({
  id: Type.String(),
  label: Type.String(),
});

export type NoticeAction = Static<typeof NoticeAction>;

/** A non-blocking call: shown until answered or gone. */
export const Notice = Type.Object(
  {
    key: Type.String(),
    kind: Type.String(),
    text: Type.String(),
    t: Type.Number(),
    advisor: Type.Optional(Type.String()),
    crew: Type.Optional(Type.String()),
    cable: Type.Optional(Type.String()),
    actions: Type.Optional(Type.Array(NoticeAction)),
  },
  { description: 'A non-blocking call: shown until answered or gone.' },
);

export type Notice = Static<typeof Notice>;

export const StormCall = Type.Object({
  start: Type.Number(),
  end: Type.Number(),
  peak: Type.Number(),
  choices: doc(
    Type.Record(Type.String(), Type.Union([Type.Literal('in'), Type.Literal('ride')])),
    "Per crew: 'in' (to port) or 'ride' (ride it out).",
  ),
  revised: Type.Optional(
    doc(Type.Boolean(), 'A revised call: the storm grew past the limit of vessels riding it out.'),
  ),
});

export type StormCall = Static<typeof StormCall>;

/** Who gave a GO: you, the contractor's auto-go, or your standing order. */
export const GoSource = doc(
  Type.Union([Type.Literal('player'), Type.Literal('auto'), Type.Literal('order')]),
  "Who gave a GO: you, the contractor's auto-go, or your standing order.",
);

export type GoSource = Static<typeof GoSource>;

export const StepEvent = Type.Object({
  crew: Type.String(),
  step: Type.String(),
  i: doc(Type.Number(), "The step's index in the plan."),
});

export type StepEvent = Static<typeof StepEvent>;

export const SimEvents = Type.Object({
  log: LogEntry,
  notice: Notice,
  decision: Type.Object({
    crew: Type.String(),
  }),
  go: Type.Object({
    crew: Type.String(),
    source: GoSource,
  }),
  'step.start': StepEvent,
  'step.done': StepEvent,
  'step.abort': Type.Intersect([
    StepEvent,
    Type.Object({
      lost: Type.Number(),
    }),
  ]),
  'step.hold': StepEvent,
  'step.resume': StepEvent,
  damage: Type.Object({
    crew: Type.Optional(Type.String()),
    cable: Type.Optional(Type.String()),
  }),
  breach: Type.Object({
    why: Type.String(),
  }),
  storm: doc(
    StormCall,
    "Construction's storm call: a storm past the limit (Hs) inside the forecast's lookahead. Its `choices` are the crews on it, each at its default; setStormChoice changes one, answerStorm sends it (a page holds its clock for it; a call not sent by the storm's start is sent then, as it stands). Operations call no storm: the desk rides them by its rules, a notice (key storm:<t>) saying so.",
  ),
  mobilise: Type.Object({
    crew: Type.String(),
  }),
  callup: Type.Object({
    crew: Type.String(),
    joinAt: Type.Number(),
  }),
  delivery: Type.Object({
    t: Type.Number(),
    sets: Type.Number(),
  }),
  tow: doc(
    Type.Union([Type.Literal('go'), Type.Literal('stop')]),
    "Atlas's barge: it sails ('go') or runs from a storm ('stop').",
  ),
  topside: Type.Object({
    site: Type.String(),
  }),
  shoreEnd: Type.Object({
    cable: Type.String(),
  }),
  exportLive: Type.Void(),
  firstPower: Type.Object({
    site: Type.String(),
  }),
  'turbine.done': Type.Object({
    site: Type.String(),
  }),
  'turbine.live': Type.Object({
    site: Type.String(),
  }),
  'pile.done': Type.Object({
    site: Type.String(),
  }),
  'cable.laid': Type.Object({
    cable: Type.String(),
  }),
  surveyed: Type.Object({
    id: Type.String(),
  }),
  away: Type.Object({
    crew: Type.String(),
  }),
  back: Type.Object({
    crew: Type.String(),
  }),
  demob: Type.Object({
    crew: Type.String(),
  }),
  piles: Type.Object({
    n: Type.Number(),
  }),
  'phase.complete': Type.Object({
    phase: Type.String(),
  }),
  'marine.surface': doc(
    Type.Object({ group: Type.String(), type: Type.String() }),
    'A moment at the surface (a blow, a breach) for the view to play.',
  ),
});

export type SimEvents = Static<typeof SimEvents>;
