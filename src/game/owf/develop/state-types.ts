// The development game's state as schemas (split from state.ts, whose schemas outgrew it): the
// lease, the consent, the auctions, the packages, the board's agenda and the dossier. state.ts keeps the game's
// making and its helpers, and re-exports these.

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';
import { ConcernId, PackageId, Stakes } from './ledger-types';
import { Known } from './know';
import { Design } from './design';
import { ChartPoint, IndexId } from '../content';

export const Stage = Type.Union([
  Type.Literal('lease'),
  Type.Literal('develop'),
  Type.Literal('fid'),
  Type.Literal('built'),
  Type.Literal('walked'),
  Type.Literal('lost'),
]);

export type Stage = Static<typeof Stage>;

export const SurveyKind = Type.Union([
  Type.Literal('geo'),
  Type.Literal('rov'),
  Type.Literal('cpt'),
  Type.Literal('lidar'),
  Type.Literal('birds'),
]);

export type SurveyKind = Static<typeof SurveyKind>;

export const Campaign = Type.Object({
  id: Type.String(),
  kind: SurveyKind,
  started: Type.Number(),
  months: doc(Type.Number(), 'Months it needs (working months: a summer campaign waits out the winter).'),
  done: Type.Number(),
  cluster: doc(Type.Union([Type.Number(), Type.Null()]), "A contact cluster (rov); the CPTs' places (cpt)."),
  pts: Type.Array(ChartPoint),
  cost: Type.Number(),
});

export type Campaign = Static<typeof Campaign>;

export const ConsentStage = Type.Union([
  Type.Literal('none'),
  Type.Literal('applied'),
  Type.Literal('examining'),
  Type.Literal('recommending'),
  Type.Literal('deciding'),
  Type.Literal('consented'),
  Type.Literal('refused'),
]);

export type ConsentStage = Static<typeof ConsentStage>;

export const ConcernCard = Type.Object({
  id: ConcernId,
  raised: Type.Boolean(),
  answered: doc(Type.Array(Type.String()), "Mitigations promised (ids in the concern's content)."),
  contested: Type.Boolean(),
  outcome: doc(
    Type.Union([Type.Literal('condition'), Type.Literal('dismissed'), Type.Null()]),
    'At the decision: a condition kept, or the examiner sided with you.',
  ),
});

export type ConcernCard = Static<typeof ConcernCard>;

export const Envelope = Type.Object({
  maxTurbines: Type.Number(),
  maxTip: Type.Number(),
  models: Type.Array(Type.String()),
});

export type Envelope = Static<typeof Envelope>;

export const ConsentState = Type.Object({
  stage: ConsentStage,
  envelope: Type.Union([Envelope, Type.Null()]),
  applied: Type.Union([Type.Number(), Type.Null()]),
  accept: doc(Type.Number(), 'The months each step ends (absolute).'),
  examEnd: Type.Number(),
  rec: Type.Number(),
  decision: Type.Number(),
  slipped: Type.Number(),
  concerns: Type.Record(ConcernId, ConcernCard),
  conditions: Type.Array(Type.String()),
  variation: doc(
    Type.Union([Type.Number(), Type.Null()]),
    'A design changed outside the envelope after consent: a variation, ending in this month.',
  ),
  variationFrom: Type.Optional(
    doc(
      Type.Number(),
      "The variation's start, and what it asks for (the design moving again asks again). Absent in older saves.",
    ),
  ),
  variationFor: Type.Optional(Type.String()),
});

export type ConsentState = Static<typeof ConsentState>;

export const GridState = Type.Object({
  applied: Type.Union([Type.Number(), Type.Null()]),
  offered: Type.Union([Type.Number(), Type.Null()]),
  year: doc(Type.Union([Type.Number(), Type.Null()]), "The connection's year (game year), and how often it slipped."),
  slips: Type.Number(),
});

export type GridState = Static<typeof GridState>;

export const CfdBidLine = Type.Object({
  name: Type.String(),
  mw: Type.Number(),
  bid: Type.Number(),
  won: Type.Boolean(),
  yours: Type.Boolean(),
});

export type CfdBidLine = Static<typeof CfdBidLine>;

export const CfdRound = Type.Object({
  month: Type.Number(),
  budgetMw: Type.Number(),
  raised: Type.Boolean(),
  clearing: Type.Union([Type.Number(), Type.Null()]),
  lines: Type.Array(CfdBidLine),
});

export type CfdRound = Static<typeof CfdRound>;

export const CfdState = Type.Object({
  won: Type.Union([
    Type.Object({
      strike: Type.Number(),
      delivery: Type.Number(),
    }),
    Type.Null(),
  ]),
  ppa: Type.Boolean(),
  rounds: Type.Array(CfdRound),
  open: doc(Type.Union([Type.Number(), Type.Null()]), 'The round open now (its month), waiting for your envelope.'),
});

export type CfdState = Static<typeof CfdState>;

export const PackageState = Type.Object({
  id: PackageId,
  state: Type.Union([Type.Literal('open'), Type.Literal('reserved'), Type.Literal('fixed')]),
  locked: doc(Type.Number(), "The fixed price's factor (the index at fixing, with its premium)."),
  deposit: Type.Number(),
  renegotiated: Type.Optional(
    doc(Type.Boolean(), 'Asked to re-price at the FID board (once a package). Absent in older saves.'),
  ),
});

export type PackageState = Static<typeof PackageState>;

export const Slot = Type.Object({
  year: Type.Number(),
  holder: Type.Union([Type.String(), Type.Null()]),
  lapsed: Type.Optional(
    doc(
      Type.Boolean(),
      'Ours, and its summer passed unused: the deposit is lost (moved to the forfeited). Absent in older saves.',
    ),
  ),
});

export type Slot = Static<typeof Slot>;

export const IndexState = Type.Object({
  value: Type.Record(IndexId, Type.Number()),
  trouble: doc(
    Type.Array(
      Type.Object({
        index: IndexId,
        push: Type.Number(),
        left: Type.Number(),
        warned: Type.Number(),
      }),
    ),
    'A season of trouble running: the index, its monthly push and months left.',
  ),
  history: Type.Array(Type.Record(IndexId, Type.Number())),
});

export type IndexState = Static<typeof IndexState>;

export const Trigger = Type.Object({
  index: IndexId,
  pct: Type.Number(),
  base: Type.Number(),
});

export type Trigger = Static<typeof Trigger>;

/** A command: everything the player does in the Chart Room (commands.ts applies them). */
export const DevCommand = doc(
  Type.Union([
    Type.Object({
      type: Type.Literal('design'),
      design: Design,
    }),
    Type.Object({
      type: Type.Literal('blueprint'),
      op: Type.Union([Type.Literal('save'), Type.Literal('load'), Type.Literal('delete')]),
      name: Type.String(),
      i: Type.Number(),
    }),
    Type.Object({
      type: Type.Literal('desk'),
    }),
    Type.Object({
      type: Type.Literal('leaseBid'),
      fee: Type.Number(),
    }),
    Type.Object({
      type: Type.Literal('survey'),
      kind: SurveyKind,
      months: Type.Number(),
      cluster: Type.Number(),
      both: Type.Optional(doc(Type.Boolean(), '(lidar) the bird counts with it')),
    }),
    Type.Object({
      type: Type.Literal('envelope'),
      envelope: Envelope,
    }),
    Type.Object({
      type: Type.Literal('apply'),
    }),
    Type.Object({
      type: Type.Literal('mitigate'),
      concern: ConcernId,
      mitigation: Type.String(),
      on: Type.Boolean(),
    }),
    Type.Object({
      type: Type.Literal('contest'),
      concern: ConcernId,
      on: Type.Boolean(),
    }),
    Type.Object({
      type: Type.Literal('grid'),
    }),
    Type.Object({
      type: Type.Literal('cfdBid'),
      strike: Type.Union([Type.Number(), Type.Null()]),
    }),
    Type.Object({
      type: Type.Literal('ppa'),
    }),
    Type.Object({
      type: Type.Literal('partner'),
    }),
    Type.Object({
      type: Type.Literal('package'),
      id: PackageId,
      action: Type.Union([Type.Literal('reserve'), Type.Literal('fix'), Type.Literal('release')]),
    }),
    Type.Object({
      type: Type.Literal('slot'),
      year: Type.Number(),
      on: Type.Boolean(),
    }),
    Type.Object({
      type: Type.Literal('contract'),
      epci: Type.Boolean(),
    }),
    Type.Object({
      type: Type.Literal('trigger'),
      index: IndexId,
      pct: Type.Number(),
    }),
    Type.Object({
      type: Type.Literal('uxo'),
      loud: Type.Boolean(),
    }),
    Type.Object({
      type: Type.Literal('dismiss'),
      item: Type.String(),
    }),
    Type.Object({
      type: Type.Literal('next'),
    }),
    Type.Object({
      type: Type.Literal('fid'),
      choice: Type.Union([
        Type.Literal('open'),
        Type.Literal('go'),
        Type.Literal('delay'),
        Type.Literal('renegotiate'),
        Type.Literal('walk'),
      ]),
      pkg: Type.Union([PackageId, Type.Null()]),
    }),
  ]),
  'A command: everything the player does in the Chart Room (commands.ts applies them).',
);

export type DevCommand = Static<typeof DevCommand>;

export const Choice = Type.Object({
  id: Type.String(),
  label: Type.String(),
  cost: doc(Type.String(), 'Its price now, and what it is worth at FID (words).'),
  worth: Type.String(),
  cmd: DevCommand,
});

export type Choice = Static<typeof Choice>;

export const AgendaItem = Type.Object({
  id: Type.String(),
  kind: Type.Union([
    Type.Literal('reveal'),
    Type.Literal('band'),
    Type.Literal('concern'),
    Type.Literal('deadline'),
    Type.Literal('auction'),
    Type.Literal('slot'),
    Type.Literal('trigger'),
    Type.Literal('rival'),
    Type.Literal('news'),
    Type.Literal('decision'),
    Type.Literal('fid'),
  ]),
  who: Type.String(),
  title: Type.String(),
  text: Type.String(),
  choices: Type.Array(Choice),
});

export type AgendaItem = Static<typeof AgendaItem>;

export const LogLine = Type.Object({
  month: Type.Number(),
  who: Type.String(),
  text: Type.String(),
});

export type LogLine = Static<typeof LogLine>;

export const Spent = Type.Object({
  fee: Type.Number(),
  surveys: Type.Number(),
  consent: Type.Number(),
  team: Type.Number(),
  deposits: doc(Type.Number(), 'Deposits holding a package or a summer: part of the price paid at FID.'),
  forfeited: Type.Optional(
    doc(
      Type.Number(),
      'Deposits lost (a reservation released, a summer given up): spent for nothing. Absent in older saves.',
    ),
  ),
  partner: Type.Optional(
    doc(
      Type.Number(),
      "A partner's price for coming in when the budget ran out (sunk before FID). Absent in older saves.",
    ),
  ),
});

export type Spent = Static<typeof Spent>;

export const LeaseState = Type.Object({
  estimate: doc(Type.Number(), 'Your desk estimate of what the zone can bear (EUR a MW a year), and its spread.'),
  sd: Type.Number(),
  bids: Type.Array(
    Type.Object({
      name: Type.String(),
      bid: Type.Number(),
      yours: Type.Boolean(),
    }),
  ),
  fee: Type.Number(),
});

export type LeaseState = Static<typeof LeaseState>;

export const Dossier = Type.Object({
  irr: Type.Number(),
  hurdle: Type.Number(),
  strike: Type.Number(),
  months: Type.Number(),
  spent: Spent,
  harmony: Type.Number(),
  promises: Type.Array(Type.String()),
  p50: Type.Number(),
  p90: Type.Number(),
  hindP50: Type.Number(),
  worth: Type.Array(
    Type.Object({
      label: Type.String(),
      value: Type.String(),
    }),
  ),
  shadows: Type.Array(Type.String()),
  verdict: Type.String(),
});

export type Dossier = Static<typeof Dossier>;

export const DevState = Type.Object({
  v: Type.Literal(1),
  seed: Type.Number(),
  rng: Type.Number(),
  month: Type.Number(),
  stage: Stage,
  budget: Type.Number(),
  overBudget: Type.Optional(
    doc(
      Type.Number(),
      "How far over the budget the board has been told: 1 warned, 2 asked for a partner, 3 a partner brought in, 4 past the partner's money too.",
    ),
  ),
  spent: Spent,
  lease: LeaseState,
  known: Known,
  campaigns: Type.Array(Campaign),
  design: Design,
  blueprints: Type.Array(
    Type.Object({
      name: Type.String(),
      design: Design,
    }),
  ),
  consent: ConsentState,
  grid: GridState,
  cfd: CfdState,
  packages: Type.Array(PackageState),
  epci: Type.Boolean(),
  slots: Type.Array(Slot),
  indices: IndexState,
  triggers: Type.Array(Trigger),
  uxoLoud: Type.Boolean(),
  stakes: Type.Optional(
    doc(Stakes, "How much the sea's other users ask of the layout, chosen with the game (none: standard)."),
  ),
  agenda: doc(Type.Array(AgendaItem), "The month's meeting: what the board hears and decides (empty: a quiet month)."),
  log: Type.Array(LogLine),
  lastBand: doc(
    Type.Tuple([Type.Number(), Type.Number()]),
    "The ledger's P50 and P90 at the last meeting (a band that moves calls one).",
  ),
  next: Type.Number(),
  dossier: Type.Union([Dossier, Type.Null()]),
});

export type DevState = Static<typeof DevState>;

/** A month on the game's calendar: 1-12, and the game year from 1. */
export const GameDate = Type.Object(
  {
    month: Type.Number(),
    year: Type.Number(),
  },
  { description: "A month on the game's calendar: 1-12, and the game year from 1." },
);

export type GameDate = Static<typeof GameDate>;

/** The years of CfD the farm will see (fewer if first power misses the delivery year), and its gearing's shift. */
export const CfdTerms = Type.Object(
  {
    years: Type.Number(),
    gearingAdj: Type.Number(),
  },
  {
    description:
      "The years of CfD the farm will see (fewer if first power misses the delivery year), and its gearing's shift.",
  },
);

export type CfdTerms = Static<typeof CfdTerms>;
