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
  // (the option on the seabed ran out before FID: the seabed went back)
  Type.Literal('lapsed'),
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
  cost: doc(
    Type.Number(),
    "Its price up front (EUR): the mooring, the vessel's mobilisation. A survey with a monthly rate (the lidar's, the bird counts') spends that each month on top, in `spent.surveys`.",
  ),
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
    Type.Object(
      {
        type: Type.Literal('design'),
        design: Design,
      },
      {
        description:
          "Your design, whole: the turbine model and its hub height (m), the turbines (ids and places on the chart, metres from the zone's centre), the substation, the strings (turbine ids from the substation outward; `ringTo` null, or the string whose far end this one closes onto), the export cable's bends, the corridors kept clear (`giveBack`) and the next id to hand out. The draft query gives one to start from. Frozen at the FID board; within the envelope once the consent is applied for.",
      },
    ),
    Type.Object(
      {
        type: Type.Literal('blueprint'),
        op: Type.Union([Type.Literal('save'), Type.Literal('load'), Type.Literal('delete')]),
        name: Type.Optional(Type.String({ description: "`save`'s name for it (none: 'Blueprint N')." })),
        i: Type.Optional(
          Type.Number({ description: "`load` and `delete`: which, its place in state's `blueprints` (0 the oldest)." }),
        ),
      },
      {
        description:
          'Keep designs to come back to (six at most: a seventh saved lets the oldest go): `save` the design as it is under `name`, `load` blueprint `i`, or `delete` it.',
      },
    ),
    Type.Object(
      {
        type: Type.Literal('desk'),
      },
      {
        description:
          "The desk study, before the lease bid (once, at its price): it narrows the CFO's estimate of the fee the zone can bear (the state's /lease/estimate).",
      },
    ),
    Type.Object(
      {
        type: Type.Literal('leaseBid'),
        fee: Type.Number(),
      },
      {
        description:
          "The sealed lease bid: an option fee (EUR a MW a year), at least the round's least bid. Once only: the envelopes open at once, and the highest fee wins the zone; lower, and it goes to another bidder (the game is lost). The fee is paid every year until FID, which must come before the option runs out (the time query's optionEnds).",
      },
    ),
    Type.Object(
      {
        type: Type.Literal('survey'),
        kind: SurveyKind,
        months: Type.Number(),
        cluster: Type.Number(),
        both: Type.Optional(doc(Type.Boolean(), '(lidar) the bird counts with it')),
      },
      {
        description:
          "Order a survey campaign (in development). `kind`: lidar (the wind, `months` 12 or 24: the record it ends with, so 24 after a first 12 is a second year; `both` starts the 24 months of bird counts with it), birds (24 months; the consent needs them), geo (the geophysics: maps the zone, a summer campaign; the consent needs it), cpt (the ground at each turbine of your design without one), or rov (a contact cluster the geophysics has mapped: `cluster`, the contacts query's i). `months` and `cluster` count only where they matter (send 0 and -1 otherwise).",
      },
    ),
    Type.Object(
      {
        type: Type.Literal('envelope'),
        envelope: Envelope,
      },
      {
        description:
          'Set the design envelope the consent will ask for (the envelope query proposes one round your design): before `apply`; fixed once applied for.',
      },
    ),
    Type.Object(
      {
        type: Type.Literal('apply'),
      },
      {
        description:
          "Apply for consent: it needs the bird counts' 24 months, the zone mapped by the geophysics, an envelope and a design. Accepted for examination some months on; the concerns it raises are answered with `mitigate` or `contest` until the decision.",
      },
    ),
    Type.Object(
      {
        type: Type.Literal('mitigate'),
        concern: ConcernId,
        mitigation: Type.String(),
        on: Type.Boolean(),
      },
      {
        description:
          "Answer a concern the consent raised with one of its mitigations (the content's develop /consent/concerns lists them and their prices), or take it back (`on` false). Once the concern is raised (after `apply`), until the decision.",
      },
    ),
    Type.Object(
      {
        type: Type.Literal('contest'),
        concern: ConcernId,
        on: Type.Boolean(),
      },
      {
        description:
          'Contest a concern the consent raised rather than answer it, or stop contesting (`on` false). Once raised, until the decision.',
      },
    ),
    Type.Object(
      {
        type: Type.Literal('grid'),
      },
      {
        description:
          'Apply for the grid connection (once, in development). The queue moves you up as the project readies, the consent application above all; FID needs the grid date.',
      },
    ),
    Type.Object(
      {
        type: Type.Literal('cfdBid'),
        strike: Type.Union([Type.Number(), Type.Null()]),
      },
      {
        description:
          'Bid in the CfD round while it is open (once a year, once the consent is accepted for examination; the agenda says when): a sealed strike (EUR/MWh) at or under the ceiling, pay-as-clear; null sits the round out. A round left open when the month turns is sat out.',
      },
    ),
    Type.Object(
      {
        type: Type.Literal('ppa'),
      },
      {
        description:
          'Sign a corporate PPA for the output instead of the CfD: a lower price, and the bank lends less against it. It settles the revenue.',
      },
    ),
    Type.Object(
      {
        type: Type.Literal('partner'),
      },
      {
        description:
          'Bring in a partner (when the board asks, over the development budget): more budget, for a price sunk before FID.',
      },
    ),
    Type.Object(
      {
        type: Type.Literal('package'),
        id: PackageId,
        action: Type.Union([Type.Literal('reserve'), Type.Literal('fix'), Type.Literal('release')]),
      },
      {
        description:
          'A construction package (turbines, foundations, cables, substation, vessels): `reserve` an open one (a deposit), `fix` its price, or `release` it. FID needs each one reserved or fixed; at the FID board, only `fix`.',
      },
    ),
    Type.Object(
      {
        type: Type.Literal('slot'),
        year: Type.Number(),
        on: Type.Boolean(),
      },
      {
        description:
          "Book the jack-up's summer of a year to come (`on` true, a deposit), or let it go (`on` false). FID needs one: it is used if FID has said Go before its year begins; otherwise, when its year comes, it lapses and the deposit is lost.",
      },
    ),
    Type.Object(
      {
        type: Type.Literal('contract'),
        epci: Type.Boolean(),
      },
      {
        description:
          'How the construction is contracted: `epci` true for one EPCI wrap (dearer, and the bank likes it), false for multi-contract (cheaper; the interfaces are yours).',
      },
    ),
    Type.Object(
      {
        type: Type.Literal('trigger'),
        index: IndexId,
        pct: Type.Number(),
      },
      {
        description:
          'A watch on a market index (steel, turbines, vessels, rate): when it moves `pct` (a share: 0.05 is 5%) from where it is now, the board hears of it; 0 takes the watch off.',
      },
    ),
    Type.Object(
      {
        type: Type.Literal('uxo'),
        loud: Type.Boolean(),
      },
      {
        description:
          'How the unexploded ordnance will be cleared: `loud` (detonated in place: cheaper, and the porpoise concern weighs more) or not (a quiet clearance).',
      },
    ),
    Type.Object(
      {
        type: Type.Literal('dismiss'),
        item: Type.String(),
      },
      { description: "Take an item off the board's agenda (its `id`)." },
    ),
    Type.Object(
      {
        type: Type.Literal('next'),
        months: Type.Optional(
          doc(
            Type.Integer({ minimum: 1, maximum: 18 }),
            'At most this many months (else until the board has something to hear, at most 18).',
          ),
        ),
      },
      {
        description:
          "The Chart Room's Next month: run the months until the board has something to hear (at most 18), or at most `months`. Each run clears the agenda, and a CfD round left open is sat out (time.advance runs this, and says what passed).",
      },
    ),
    Type.Object(
      {
        type: Type.Literal('fid'),
        choice: Type.Union([
          Type.Literal('open'),
          Type.Literal('go'),
          Type.Literal('delay'),
          Type.Literal('renegotiate'),
          Type.Literal('walk'),
        ]),
        pkg: Type.Union([PackageId, Type.Null()]),
      },
      {
        description:
          'The FID board. `open`: when the readiness query says ready, the board meets (the design and the packages freeze). Then `go` (the lease is signed: session.handover takes the farm to construction), `delay` (back to development, a month on), `renegotiate` one package (`pkg`, once each, a month at the board), or `walk` away. `pkg` is null but to renegotiate.',
      },
    ),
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
  fee: doc(Type.Number(), "The lease's option fee paid so far (EUR): not counted against the development budget."),
  surveys: doc(Type.Number(), "The survey campaigns and the lease desk's study (EUR): against the development budget."),
  consent: doc(Type.Number(), "The consent's application (EUR): against the budget."),
  team: doc(Type.Number(), "The development team's months (EUR): against the budget."),
  deposits: doc(
    Type.Number(),
    'Deposits holding a package or a summer: part of the price paid at FID, not counted against the budget.',
  ),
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
  budget: doc(
    Type.Number(),
    "The development budget (EUR): what the surveys, the consent, the team and deposits lost may spend before the board hears of it (`overBudget`). The lease fee, the deposits holding packages and summers, and a partner's price are not counted against it.",
  ),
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
