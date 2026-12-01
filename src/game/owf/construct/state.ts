// The construction phase's state (the campaign's books), as store resources: the quay's stock and the maker's
// deliveries, the cost ledger, energy, the consent, wildlife, the statistics the report reads, the storm call, the
// piling in hand and the curtain hoses, the turbines' faults, the crew changes wanted at sea, and the scan clocks.

import { Type, type Static } from '@sinclair/typebox';
import { doc, TP2 } from '../../../kernel/schema';
import { StormCall } from '../../../libs/maritime/events';
import { CurtainKind } from '../../../libs/maritime/components';
import { FaultClass } from '../content';
import { resource } from '../../../kernel';

export const Delivery = Type.Object({
  t: Type.Number(),
  sets: Type.Number(),
  done: Type.Optional(Type.Boolean()),
});

export type Delivery = Static<typeof Delivery>;

export const Ledger = Type.Intersect([
  Type.Object({
    dayRates: Type.Number(),
    fuel: Type.Number(),
    dues: Type.Number(),
    mitigation: Type.Number(),
    rock: Type.Number(),
    guard: Type.Number(),
    damage: Type.Number(),
    checks: Type.Number(),
  }),
  Type.Record(Type.String(), Type.Number()),
]);

export type Ledger = Static<typeof Ledger>;

export const Energy = Type.Object({
  old: Type.Number(),
  new: Type.Number(),
  lostFaults: Type.Number(),
  lostStops: Type.Number(),
  lostNewWakes: Type.Number(),
  oldHours: Type.Number(),
  oldRunHours: Type.Number(),
  liveHours: Type.Number(),
  runHours: Type.Number(),
});

export type Energy = Static<typeof Energy>;

/** A storm as forecast at a later issue; start and end null: no longer over Hs 3. */
export const StormRevision = Type.Object(
  {
    t: Type.Number(),
    start: Type.Union([Type.Number(), Type.Null()]),
    end: Type.Union([Type.Number(), Type.Null()]),
    peak: Type.Number(),
  },
  {
    description: 'A storm as forecast at a later issue ; start and end null: no longer over Hs 3.',
  },
);

export type StormRevision = Static<typeof StormRevision>;

/** A storm called: its window and peak as called, and what was answered and how the forecast moved after. */
export const StormRecord = Type.Object(
  {
    start: Type.Number(),
    end: Type.Number(),
    peak: Type.Number(),
    t: Type.Optional(doc(Type.Number(), 'When it was called.')),
    choices: Type.Optional(
      doc(
        Type.Record(Type.String(), Type.Union([Type.Literal('in'), Type.Literal('ride')])),
        'Who went in and who rode it out, as answered; when.',
      ),
    ),
    answeredAt: Type.Optional(Type.Number()),
    revisions: Type.Optional(
      doc(Type.Array(StormRevision), "The storm watch: each later issue's view of it, and the issue last read."),
    ),
    seenIssue: Type.Optional(Type.Number()),
  },
  {
    description:
      'A storm called: its window and peak as called, and what was answered and how the forecast moved after.',
  },
);

export type StormRecord = Static<typeof StormRecord>;

export const Books = Type.Object({
  stock: doc(
    Type.Number(),
    "Monopiles on the quay (Carrier brings them); turbine sets on the quay (the maker's deliveries).",
  ),
  sets: Type.Number(),
  need: Type.Object({
    piles: Type.Number(),
    sets: Type.Number(),
  }),
  supplied: Type.Object({
    piles: Type.Number(),
    sets: Type.Number(),
  }),
  deliveries: Type.Array(Delivery),
  exportLiveT: Type.Union([Type.Number(), Type.Null()]),
  ledger: Ledger,
  energy: Energy,
  consent: Type.Object({
    breaches: Type.Array(
      Type.Object({
        t: Type.Number(),
        site: Type.Union([Type.String(), Type.Null()]),
        why: Type.String(),
      }),
    ),
    stopUntil: Type.Number(),
  }),
  wildlife: Type.Object({
    displacedAnimalH: Type.Number(),
  }),
  stats: Type.Object({
    firstPowerT: Type.Union([Type.Number(), Type.Null()]),
    damages: Type.Number(),
    cablesDamaged: Type.Number(),
    drags: Type.Number(),
    faults: Type.Number(),
    faultsFixed: Type.Number(),
    checks: Type.Number(),
  }),
  storms: doc(Type.Array(StormRecord), 'Storm calls made, and the one waiting for an answer.'),
  stormCall: Type.Union([StormCall, Type.Null()]),
  stormWatch: Type.Optional(
    doc(Type.Boolean(), 'Keep reading the forecast after a storm call: revise it, and call again if it grows.'),
  ),
  done: Type.Boolean(),
  doneT: Type.Union([Type.Number(), Type.Null()]),
  target: Type.Number(),
  guardPolicy: doc(
    Type.Union([Type.Literal('always'), Type.Literal('never'), Type.Null()]),
    'The standing order for guard vessels over exposed cables.',
  ),
  mooringBy: doc(
    Type.Array(Type.Union([Type.String(), Type.Null()])),
    "Harbour storm moorings: who holds each (by the map's mooring index).",
  ),
  blockDone: doc(Type.Record(Type.String(), Type.Boolean()), 'Survey programme blocks run.'),
  lastTransferScan: Type.Union([Type.Number(), Type.Null()]),
  lastMobScan: Type.Union([Type.Number(), Type.Null()]),
  lastStormScan: Type.Union([Type.Number(), Type.Null()]),
  ptsSeen: Type.Number(),
  transferSeq: Type.Optional(doc(Type.Number(), 'Ids handed out to crew changes wanted.')),
});

export type Books = Static<typeof Books>;

export const CurtainRing = Type.Object({
  r: Type.Number(),
  laid: Type.Number(),
  a: Type.Number(),
  span: Type.Number(),
  a0: Type.Optional(Type.Number()),
});

export type CurtainRing = Static<typeof CurtainRing>;

/** A bubble curtain's hose round a pile site. */
export const Hose = Type.Composite(
  [
    TP2,
    Type.Object({
      id: Type.String(),
      site: Type.String(),
      rings: Type.Array(CurtainRing),
      air: Type.Number(),
      curtain: CurtainKind,
      done: Type.Optional(Type.Boolean()),
      recovering: Type.Optional(Type.Boolean()),
    }),
  ],
  { description: "A bubble curtain's hose round a pile site." },
);

export type Hose = Static<typeof Hose>;

/** The hammer at work: Anvil's monopile (job) or Atlas's pin pile (pin). */
export const PileJob = Type.Object(
  {
    site: Type.String(),
    phase: Type.String(),
    p: Type.Number(),
    energyDb: Type.Number(),
    rate: Type.Number(),
    pen: Type.Number(),
    leg: Type.Optional(Type.Number()),
    legPos: Type.Optional(TP2),
  },
  { description: "The hammer at work: Anvil's monopile (job) or Atlas's pin pile (pin)." },
);

export type PileJob = Static<typeof PileJob>;

export const Piling = Type.Object({
  job: Type.Union([PileJob, Type.Null()]),
  pin: Type.Union([PileJob, Type.Null()]),
  hoses: Type.Array(Hose),
  pileNo: Type.Number(),
  nextHose: Type.Number(),
});

export type Piling = Static<typeof Piling>;

/** A turbine's fault, and who the Ops desk sent. In operations, a work order: the fields below. */
export const Fault = Type.Object(
  {
    id: Type.String(),
    site: Type.String(),
    kind: Type.String(),
    hours: Type.Number(),
    t: Type.Number(),
    by: Type.Union([Type.String(), Type.Null()]),
    cls: Type.Optional(doc(FaultClass, 'Its class (sim/operate/faults.ts).')),
    stops: Type.Optional(
      doc(Type.Boolean(), 'It has stopped the turbine (false: a minor, running on until a team comes).'),
    ),
    left: Type.Optional(
      doc(
        Type.Number(),
        "Hours of work left, the technicians, the task's wind limit at the hub (m/s), by daylight only, and warm and dry.",
      ),
    ),
    techs: Type.Optional(Type.Number()),
    wind: Type.Optional(Type.Number()),
    day: Type.Optional(Type.Boolean()),
    warm: Type.Optional(Type.Boolean()),
    resets: Type.Optional(doc(Type.Number(), 'A trip: the remote resets tried, and when the desk tries the next.')),
    resetAt: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
    blind: Type.Optional(doc(Type.Boolean(), 'A repeat trip the desk is resetting blind.')),
    part: Type.Optional(
      doc(Type.String(), 'The part it needs (a large part, or a small kit), and when it comes (null: on the shelf).'),
    ),
    partAt: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
    warning: Type.Optional(
      doc(
        Type.Union([Type.String(), Type.Null()]),
        'The warning it answers: an inspection, or an exchange planned before the part fails.',
      ),
    ),
    inspect: Type.Optional(Type.Boolean()),
    bulletin: Type.Optional(
      doc(Type.Boolean(), "The OEM's bulletin's work (a serial defect): due at once, not bundled."),
    ),
    excluded: Type.Optional(
      doc(
        Type.Union([Type.Literal('serial'), Type.Literal('lightning')]),
        "An event the OEM's availability count excludes: a serial defect (outside the service agreement), lightning (force majeure).",
      ),
    ),
  },
  { description: "A turbine's fault, and who the Ops desk sent. In operations, a work order: the fields below." },
);

export type Fault = Static<typeof Fault>;

/** A crew change or stores wanted at sea, and the crew boat taking them. */
export const Transfer = Type.Object(
  {
    id: Type.String(),
    crew: doc(Type.String(), 'The crew it is for.'),
    t: Type.Number(),
    kind: Type.Union([Type.Literal('crew'), Type.Literal('stores')]),
    by: Type.Union([Type.String(), Type.Null()]),
  },
  { description: 'A crew change or stores wanted at sea, and the crew boat taking them.' },
);

export type Transfer = Static<typeof Transfer>;

export const BOOKS = resource('books', Books);

export const PILING = resource('piling', Piling, () => ({ job: null, pin: null, hoses: [], pileNo: 0, nextHose: 0 }));

export const FAULTS = resource('faults', Type.Array(Fault), () => []);

export const TRANSFERS = resource('transfers', Type.Array(Transfer), () => []);
