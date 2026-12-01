// The operating game's warnings and crises as schemas (split from state.ts):
// a part's warning, the cables and their repair chain, the export and the grid, lightning strikes, the serial defect.
// state.ts re-exports these.

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';

/** A warning: what the monitoring (or SCADA) says, and what became of it. Its forecast is in months from `t`. */
export const Warning = Type.Object(
  {
    id: Type.String(),
    site: Type.String(),
    part: Type.String(),
    t: Type.Number(),
    source: Type.Union([Type.Literal('cms'), Type.Literal('scada'), Type.Literal('service')]),
    real: doc(Type.Boolean(), "Whether the part is really failing (a false alarm isn't)."),
    at: doc(
      Type.Number(),
      'Its forecast (months to failure, and the band), as made at `at` (the warning, or an inspection since).',
    ),
    months: Type.Number(),
    lo: Type.Number(),
    hi: Type.Number(),
    state: doc(
      Type.Union([Type.Literal('open'), Type.Literal('inspecting'), Type.Literal('planned'), Type.Literal('closed')]),
      'Open (nothing in hand); an inspection on its way; the exchange planned; closed (its outcome).',
    ),
    confirmed: doc(
      Type.Boolean(),
      'An inspection found it real (its forecast now the truer one); the turbine derated to spare it; you said run it and watch.',
    ),
    derated: Type.Boolean(),
    watch: Type.Boolean(),
    order: doc(Type.Union([Type.String(), Type.Null()]), 'The inspection or the exchange in hand.'),
    outcome: Type.Union([Type.Literal('right'), Type.Literal('false'), Type.Null()]),
    end: doc(Type.String(), 'How it ended, in words.'),
  },
  {
    description:
      'A warning: what the monitoring (or SCADA) says, and what became of it. Its forecast is in months from `t`.',
  },
);

export type Warning = Static<typeof Warning>;

/** A cable's record, inherited from its build, and its cover now: the days it lay exposed before burial, the sea at its lay, a repair in the build; its burial (m, hidden but to a survey) and how mobile its seabed is; what a survey last saw, rock placed over it. */
export const CableRecord = Type.Object(
  {
    exposedDays: Type.Number(),
    layHs: Type.Number(),
    repaired: Type.Boolean(),
    cover: Type.Number(),
    mobility: Type.Number(),
    seen: Type.Union([Type.Number(), Type.Null()]),
    seenT: Type.Union([Type.Number(), Type.Null()]),
    rocked: Type.Boolean(),
  },
  {
    description:
      "A cable's record, inherited from its build, and its cover now: the days it lay exposed before burial, the sea at its lay, a repair in the build; its burial (m, hidden but to a survey) and how mobile its seabed is; what a survey last saw, rock placed over it.",
  },
);

export type CableRecord = Static<typeof CableRecord>;

/** A cable repair: the cable, the turbines it took off, the chain's stage (locating the fault, the spread on its way, her work at sea), the spread (our own, or the insurer's), when the stage ends (locate, the spread), what it cost. */
export const CableRepair = Type.Object(
  {
    id: Type.String(),
    cable: Type.String(),
    t: Type.Number(),
    sites: Type.Array(Type.String()),
    stage: Type.Union([Type.Literal('locate'), Type.Literal('spread'), Type.Literal('sea')]),
    mode: Type.Union([Type.Literal('own'), Type.Literal('insurance')]),
    at: Type.Number(),
    left: Type.Number(),
    cost: Type.Number(),
    joints: Type.Number(),
  },
  {
    description:
      "A cable repair: the cable, the turbines it took off, the chain's stage (locating the fault, the spread on its way, her work at sea), the spread (our own, or the insurer's), when the stage ends (locate, the spread), what it cost.",
  },
);

export type CableRepair = Static<typeof CableRepair>;

/** An outage of the export system (the OFTO's cable, or a substation transformer): the share of the export lost; the wait (the spread, the part) then the work (a joint, a lift) in its window. */
export const GridOutage = Type.Object(
  {
    id: Type.String(),
    kind: Type.Union([Type.Literal('export'), Type.Literal('transformer')]),
    t: Type.Number(),
    share: Type.Number(),
    stage: Type.Union([Type.Literal('wait'), Type.Literal('work')]),
    at: Type.Number(),
    left: Type.Number(),
    hs: Type.Number(),
    spare: Type.Boolean(),
  },
  {
    description:
      "An outage of the export system (the OFTO's cable, or a substation transformer): the share of the export lost; the wait (the spread, the part) then the work (a joint, a lift) in its window.",
  },
);

export type GridOutage = Static<typeof GridOutage>;

/** A lightning strike: where, whether it did damage, the inspection's order (inspected first), or when hidden damage shows (restarted blind). */
export const Strike = Type.Object(
  {
    site: Type.String(),
    t: Type.Number(),
    damaged: Type.Boolean(),
    order: Type.Union([Type.String(), Type.Null()]),
    shows: Type.Union([Type.Number(), Type.Null()]),
  },
  {
    description:
      "A lightning strike: where, whether it did damage, the inspection's order (inspected first), or when hidden damage shows (restarted blind).",
  },
);

export type Strike = Static<typeof Strike>;

/** A serial defect: the first failure, the OEM's bulletin (when, issued), each turbine's state and its order. */
export const Serial = Type.Object(
  {
    t: Type.Number(),
    site: Type.String(),
    bulletinT: Type.Number(),
    issued: Type.Boolean(),
    sites: Type.Record(
      Type.String(),
      Type.Object({
        state: Type.Union([Type.Literal('inspect'), Type.Literal('fix'), Type.Literal('exchange'), Type.Literal('ok')]),
        order: Type.Union([Type.String(), Type.Null()]),
        due: Type.Optional(Type.Number()),
      }),
    ),
  },
  {
    description:
      "A serial defect: the first failure, the OEM's bulletin (when, issued), each turbine's state and its order.",
  },
);

export type Serial = Static<typeof Serial>;

export const CrisesStats = Type.Object({
  cableFaults: Type.Number(),
  exportFaults: Type.Number(),
  transformerFaults: Type.Number(),
  jointsLost: Type.Number(),
  repairCost: Type.Number(),
  strikes: Type.Number(),
  strikeDamage: Type.Number(),
  worse: Type.Number(),
  storms: Type.Number(),
  shelterH: Type.Number(),
  roughH: Type.Number(),
  serialDefective: Type.Number(),
  serialExchanged: Type.Number(),
  surveyed: Type.Number(),
  surveyCost: Type.Number(),
  rocked: Type.Number(),
  rockCost: Type.Number(),
});

export type CrisesStats = Static<typeof CrisesStats>;

export const Crises = Type.Object({
  cables: Type.Record(Type.String(), CableRecord),
  repairs: Type.Array(CableRepair),
  grid: Type.Array(GridOutage),
  transformers: doc(
    Type.Array(
      Type.Object({
        failAt: Type.Number(),
        warned: Type.Boolean(),
        failed: Type.Boolean(),
      }),
    ),
    "The substation's two transformers: when each would fail (game hours), warned of, failed.",
  ),
  strikes: Type.Array(Strike),
  serial: Type.Union([Serial, Type.Null()]),
  storm: doc(
    Type.Object({
      shelter: Type.Boolean(),
      called: Type.Number(),
      tiredUntil: Type.Number(),
    }),
    "The storm Beacon shelters from (until when the forecast clears), the last called (its peak's time); crews tired until.",
  ),
  survey: doc(
    Type.Object({
      on: Type.Boolean(),
      rock: Type.Boolean(),
      cable: Type.Union([Type.String(), Type.Null()]),
      left: Type.Number(),
    }),
    'The subsea survey: on, and the hours on the cable in hand.',
  ),
  script: doc(
    Type.Object({
      export: Type.Union([Type.Number(), Type.Null()]),
      serial: Type.Union([Type.Number(), Type.Null()]),
    }),
    "The scenario's scripted crises: when (game hours; null once fired, or none).",
  ),
  norm: doc(
    Type.Number(),
    "The cables' mean weight at the start: the farm's rate is the research's, the record says which cable.",
  ),
  next: Type.Number(),
  stats: CrisesStats,
});

export type Crises = Static<typeof Crises>;
