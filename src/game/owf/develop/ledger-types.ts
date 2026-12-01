// The ledger's shapes as schemas (split from ledger.ts, whose schemas outgrew it): what it reads
// (its terms), what it reports (the turbines, the causes behind each number) and the ledger itself.

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';
import { TermSheet } from './finance';
import { DesignIssue } from './design';
import { GroundKind, TurbineDef } from '../content';

export const PackageId = Type.Union([
  Type.Literal('turbines'),
  Type.Literal('foundations'),
  Type.Literal('cables'),
  Type.Literal('substation'),
  Type.Literal('vessels'),
]);

export type PackageId = Static<typeof PackageId>;

export const ConcernId = Type.Union([
  Type.Literal('fishing'),
  Type.Literal('view'),
  Type.Literal('kittiwake'),
  Type.Literal('porpoise'),
  Type.Literal('shipping'),
  Type.Literal('radar'),
]);

export type ConcernId = Static<typeof ConcernId>;

/** What the market and the deals add to the design's own cost. */
/** How much the sea's other users ask of a farm (fishing, sealife and shipping take up much
 *  of the lease, which may be too much for a casual player): relaxed asks less of a layout before an
 *  advisor minds, demanding more. Standard is the reference. */
export const Stakes = Type.Union([Type.Literal('relaxed'), Type.Literal('standard'), Type.Literal('demanding')]);

export type Stakes = Static<typeof Stakes>;

export const STAKES: readonly Stakes[] = ['relaxed', 'standard', 'demanding'];

/** Where each concern starts, rises and peaks, by how much the sea's other users ask (`Stakes`): a measure
 *  below the first is no concern, below the second one point, below the third two, else three. Standard's
 *  counts: one turbine seen strongly is a concern, 7 two, 17 three. Relaxed lets the Chief Engineer's sensible
 *  drafts pass most advisors (the cheapest takes 22% of the fishers' grounds, the kindest 38%); demanding asks more. */
export const CONCERN_STEPS: Record<
  Stakes,
  Record<Exclude<ConcernId, 'porpoise'>, readonly [number, number, number]>
> = {
  relaxed: {
    fishing: [0.3, 0.5, 0.75],
    view: [7, 15, 25],
    kittiwake: [100, 140, 190],
    shipping: [3, 7, 13],
    radar: [5, 11, 19],
  },
  standard: {
    fishing: [0.12, 0.25, 0.42],
    view: [1, 7, 17],
    kittiwake: [70, 100, 135],
    shipping: [1, 3, 7],
    radar: [1, 5, 11],
  },
  demanding: {
    fishing: [0.08, 0.18, 0.32],
    view: [1, 5, 11],
    kittiwake: [55, 80, 110],
    shipping: [1, 2, 5],
    radar: [1, 3, 8],
  },
};

export const LedgerTerms = Type.Object(
  {
    prices: doc(
      Type.Record(
        PackageId,
        Type.Object({
          factor: Type.Number(),
          fixed: Type.Boolean(),
        }),
      ),
      "Each package's price factor (the index now, or the fixed price's), and whether it is fixed.",
    ),
    rate: Type.Number(),
    sunk: Type.Number(),
    mitigation: doc(
      Type.Object({
        capex: Type.Number(),
        opex: Type.Number(),
        yield: Type.Number(),
        harmony: Type.Number(),
        answered: Type.Record(ConcernId, Type.Number()),
        radarFee: Type.Optional(
          doc(
            Type.Boolean(),
            "The radar's mitigation scheme chosen (its fee per turbine in view); a contest won pays nothing.",
          ),
        ),
      }),
      "The consent's mitigations taken: their capex, opex, yield, Harmony and the concern points they answer.",
    ),
    epci: Type.Optional(
      doc(Type.Boolean(), "An EPCI wrap: its premium on the installation's day rates (as Construct charges it)."),
    ),
    cfdYears: Type.Number(),
    gearingAdj: Type.Number(),
    uxoLoud: doc(Type.Boolean(), 'Clear confirmed munitions quietly (low order) or fast and loud.'),
    stakes: Type.Optional(doc(Stakes, "How much the sea's other users ask (none: standard).")),
  },
  { description: "What the market and the deals add to the design's own cost." },
);

export type LedgerTerms = Static<typeof LedgerTerms>;

export const Cause = Type.Object({
  label: Type.String(),
  value: Type.Number(),
});

export type Cause = Static<typeof Cause>;

export const ContactHit = Type.Object({
  kind: Type.Union([Type.Literal('risk'), Type.Literal('uxo')]),
  cluster: Type.Number(),
  item: Type.Number(),
});

export type ContactHit = Static<typeof ContactHit>;

export const TurbineReport = Type.Object({
  id: Type.String(),
  x: Type.Number(),
  z: Type.Number(),
  depth: Type.Number(),
  ground: Type.Union([GroundKind, Type.Null()]),
  jacket: Type.Boolean(),
  cost: Type.Number(),
  wake: Type.Number(),
  known: Type.Boolean(),
  contact: doc(
    Type.Union([Type.Literal('risk'), Type.Literal('uxo'), Type.Null()]),
    'Near a contact not yet investigated, or a confirmed munition.',
  ),
  birds: Type.Number(),
  inLane: Type.Boolean(),
  inRadar: Type.Boolean(),
});

export type TurbineReport = Static<typeof TurbineReport>;

export const CapexLine = Type.Union([
  Type.Literal('turbines'),
  Type.Literal('foundations'),
  Type.Literal('installation'),
  Type.Literal('array'),
  Type.Literal('substation'),
  Type.Literal('export'),
  Type.Literal('mitigation'),
]);

export type CapexLine = Static<typeof CapexLine>;

export const WhyKey = Type.Union([
  Type.Literal('p50'),
  Type.Literal('p90'),
  Type.Literal('capex'),
  Type.Literal('floor'),
  Type.Literal('lcoe'),
  Type.Literal('harmony'),
  Type.Literal('collisions'),
  Type.Literal('fishing'),
]);

export type WhyKey = Static<typeof WhyKey>;

export const Ledger = Type.Object({
  n: Type.Number(),
  mw: Type.Number(),
  model: TurbineDef,
  hub: Type.Number(),
  tip: Type.Number(),
  spacingD: Type.Number(),
  arrayKm: Type.Number(),
  exportKm: Type.Number(),
  rings: Type.Number(),
  energy: Type.Object({
    free: Type.Number(),
    wake: Type.Number(),
    elec: Type.Number(),
    avail: Type.Number(),
    p50: Type.Number(),
    p90: Type.Number(),
    sd: Type.Number(),
    cf: Type.Number(),
  }),
  capex: Type.Object({
    lines: Type.Record(CapexLine, Type.Number()),
    total: Type.Number(),
    contingency: Type.Number(),
  }),
  opex: Type.Number(),
  lcoe: Type.Number(),
  floor: Type.Number(),
  sheet: doc(TermSheet, "The bank's sheet at the floor (its gearing and debt)."),
  env: Type.Object({
    collisions: Type.Number(),
    habitat: Type.Number(),
    fishing: Type.Number(),
    seen: Type.Record(
      Type.String(),
      Type.Object({
        strong: Type.Number(),
        seen: Type.Number(),
        nearestKm: Type.Number(),
      }),
    ),
    lane: Type.Number(),
    radar: Type.Number(),
    uxo: Type.Number(),
    contacts: Type.Number(),
  }),
  concerns: Type.Record(ConcernId, Type.Number()),
  harmony: Type.Number(),
  compass: Type.Object({
    yield: Type.Number(),
    value: Type.Number(),
    resilience: Type.Number(),
    harmony: Type.Number(),
  }),
  why: Type.Record(WhyKey, Type.Array(Cause)),
  turbines: Type.Array(TurbineReport),
  issues: Type.Array(DesignIssue),
});

export type Ledger = Static<typeof Ledger>;
