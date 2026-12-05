// The early phases' content (develop.json): the zone off Cornwall and what is hidden in it, the turbine
// catalogue, the costs, the bank, the surveys, the two auctions and their rivals, the consent's concerns, the grid, the
// packages and the market's indices. Numbers marked _tbc in the file are ballparks to tune.

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';
import { GroundKind } from '../../../libs/maritime/schemas';

export const ChartPoint = Type.Object(
  {
    x: Type.Number(),
    z: Type.Number(),
  },
  { description: "A point on the development chart: metres east (x) and south (z) of the zone's centre." },
);

export type ChartPoint = Static<typeof ChartPoint>;

export const ChartPlace = Type.Composite(
  [
    ChartPoint,
    Type.Object({
      id: Type.String(),
      name: Type.String(),
    }),
  ],
  { description: 'A place on the chart with a name (a town, the landfall, the air base).' },
);

export type ChartPlace = Static<typeof ChartPlace>;

export const Blob = Type.Composite(
  [
    ChartPoint,
    Type.Object({
      sd: Type.Number(),
      w: Type.Number(),
    }),
  ],
  { description: 'A soft blob in a field: a centre, a spread (m) and a strength.' },
);

export type Blob = Static<typeof Blob>;

export const GroundTerms = Type.Object(
  {
    label: Type.String(),
    prior: doc(Type.Number(), 'Before any survey, the share of the zone thought to be this.'),
    extra_eur: Type.Number(),
    surface: doc(Type.Boolean(), 'Visible from the surface (geophysics shows it), or only to a CPT.'),
    risk: doc(Type.Number(), "Construct's risk if it is built on unsurveyed (a refusal, a soft layer): the chance."),
    drive_x: doc(Type.Number(), 'How much longer the hammer works in it.'),
  },
  {
    description:
      "What the ground does to a foundation: its extra cost (EUR), its spread before a CPT, and construction's risk.",
  },
);

export type GroundTerms = Static<typeof GroundTerms>;

export const ZoneDef = Type.Object(
  {
    _ref: Type.Optional(Type.String()),
    name: Type.String(),
    half_w: doc(Type.Number(), 'Half its width (east-west) and height (north-south), m.'),
    half_h: Type.Number(),
    cell: doc(Type.Number(), "The chart's cells (m): the fog, the ground, the fields."),
    capacity_mw: doc(Type.Number(), "The lease's and the grid's capacity (MW)."),
    depth: Type.Object({
      base: Type.Number(),
      north_slope: Type.Number(),
      banks: Type.Array(Blob),
      noise: Type.Number(),
      monopile_max: Type.Number(),
    }),
    ground: Type.Intersect([
      Type.Record(GroundKind, GroundTerms),
      Type.Object({
        fields: Type.Number(),
        refusal_h: Type.Number(),
      }),
    ]),
    sandwaves: Type.Object({
      fields: Type.Number(),
      sd: Type.Number(),
      burial_eur_km: Type.Number(),
    }),
    contacts: Type.Object({
      clusters: Type.Number(),
      per_cluster: Type.Tuple([Type.Number(), Type.Number()]),
      uxo_share: Type.Number(),
      spread: Type.Number(),
    }),
    birds: doc(
      Type.Object({
        desk: Type.Number(),
        hot: Type.Array(Blob),
        truth_sd: Type.Number(),
        gannet: Type.Number(),
      }),
      "Kittiwake density (birds a km2 at sea, summer): the desk's guess and the truth's hotspots.",
    ),
    fishing: Type.Object({
      trawl: Type.Array(Blob),
      pots: Type.Array(Blob),
    }),
    reef: Type.Intersect([
      Blob,
      Type.Object({
        name: Type.String(),
      }),
    ]),
    wreck: ChartPlace,
    lane: Type.Object({
      a: ChartPoint,
      b: ChartPoint,
      half_w: Type.Number(),
      name: Type.String(),
    }),
    radar: Type.Object({
      a: ChartPoint,
      b: ChartPoint,
      half_w: Type.Number(),
      name: Type.String(),
      fee_eur: Type.Number(),
    }),
    views: Type.Array(ChartPlace),
    landfall: ChartPlace,
    rings_km: doc(
      Type.Tuple([Type.Number(), Type.Number(), Type.Number()]),
      'The view rings (km): strong attention, noticed, the limit of acuity (White Consultants 2020).',
    ),
    port_km: Type.Number(),
    coast: doc(
      Type.Array(ChartPoint),
      'The coast as the chart draws it (land to the south of the line), and where the port lies off the chart.',
    ),
    port: ChartPlace,
  },
  { description: 'The zone and what lies in it (true values are drawn by seed around these).' },
);

export type ZoneDef = Static<typeof ZoneDef>;

export const TurbineDef = Type.Object(
  {
    id: Type.String(),
    name: Type.String(),
    rated: Type.Number(),
    D: Type.Number(),
    hub: doc(Type.Number(), 'Its hub height (m) as sold, and how far it can be raised.'),
    hub_max: Type.Number(),
    price_eur: Type.Number(),
    proven: doc(
      Type.Boolean(),
      "An unproven model widens the cost and availability bands; its factory's first slot is later.",
    ),
    first_year: Type.Number(),
    per_string: doc(Type.Number(), 'Per string at 66 kV.'),
  },
  { description: "A turbine in the era's catalogue." },
);

export type TurbineDef = Static<typeof TurbineDef>;

export const CostsDef = Type.Object({
  _ref: Type.Optional(Type.String()),
  hub_eur_per_m: Type.Number(),
  monopile_eur: Type.Number(),
  monopile_depth_ref: Type.Number(),
  monopile_eur_per_m: Type.Number(),
  jacket_eur: Type.Number(),
  jacket_eur_per_m: Type.Number(),
  found_per_mw: doc(Type.Number(), "Foundations scale with the turbine's rating (a bigger turbine, a bigger pile)."),
  array_eur_km: Type.Number(),
  ring_switchgear_eur: Type.Number(),
  oss_eur: Type.Number(),
  export_eur_km: Type.Number(),
  landfall_eur: Type.Number(),
  onshore_eur: Type.Number(),
  uxo_item_eur: Type.Number(),
  opex_per_mw: Type.Number(),
  opex_per_turbine: Type.Number(),
  availability: Type.Number(),
  elec_loss_base: Type.Number(),
  elec_loss_per_km: Type.Number(),
  cable_fault_per_km_year: Type.Number(),
  cable_repair_days: Type.Number(),
  contact_m: doc(
    Type.Number(),
    'A contact inside this distance (m) of a turbine or a cable is a risk until investigated.',
  ),
  cpt_m: doc(Type.Number(), 'A CPT fixes the ground within this distance (m).'),
  unsurveyed_sd: Type.Number(),
  unproven_sd: Type.Number(),
  unproven_avail: Type.Number(),
});

export type CostsDef = Static<typeof CostsDef>;

export const LenderDef = Type.Object({
  _ref: Type.Optional(Type.String()),
  hurdle: Type.Number(),
  dscr: Type.Number(),
  gearing_cap: Type.Number(),
  tenor: Type.Number(),
  margin: Type.Number(),
  life: Type.Number(),
  cfd_years: Type.Number(),
  cpi: Type.Number(),
  merchant_eur: Type.Number(),
  epci_gearing: Type.Number(),
  ppa_gearing: Type.Number(),
  ppa_price_eur: Type.Number(),
  wacc: Type.Number(),
});

export type LenderDef = Static<typeof LenderDef>;

export const SurveyDef = Type.Object(
  {
    id: Type.String(),
    name: Type.String(),
    crew: Type.String(),
    months: doc(Type.Number(), 'Months it runs; summer only if `summer`.'),
    summer: Type.Boolean(),
    cost_eur: Type.Number(),
    monthly_eur: doc(Type.Number(), 'Per month it runs, if it is paid by the month.'),
    text: Type.String(),
  },
  { description: 'A survey campaign.' },
);

export type SurveyDef = Static<typeof SurveyDef>;

export const WindDef = Type.Object({
  _ref: Type.Optional(Type.String()),
  desk_err: doc(
    Type.Number(),
    "The desk's error on the mean wind (sd, share), and what the lidar's months leave of it.",
  ),
  lidar_err: Type.Tuple([Type.Number(), Type.Number()]),
  band_sd: doc(
    Type.Tuple([Type.Number(), Type.Number(), Type.Number()]),
    "The P50's spread (sd, share) by what is known: desk, 12 months of lidar, 24.",
  ),
  tight_sd: doc(Type.Number(), 'Extra spread for each rotor diameter tighter than 7 D.'),
  bins: doc(Type.Number(), 'Speed bins (m/s at 100 m) the year is solved at.'),
  shear: Type.Number(),
});

export type WindDef = Static<typeof WindDef>;

export const RivalDef = Type.Object({
  id: Type.String(),
  name: Type.String(),
  style: Type.String(),
  lease_bias: doc(Type.Number(), 'Their valuation over the true one, and its spread.'),
  lease_sd: Type.Number(),
  cfd_shade: Type.Number(),
  text: Type.String(),
});

export type RivalDef = Static<typeof RivalDef>;

export const LeaseDef = Type.Object({
  _ref: Type.Optional(Type.String()),
  value_eur_mw: doc(Type.Number(), "The fee the zone can bear (EUR a MW a year) at the desk's wind."),
  value_sd: Type.Number(),
  desk_cost_eur: Type.Number(),
  estimate_sd: doc(
    Type.Tuple([Type.Number(), Type.Number()]),
    'A desk study narrows your estimate of the value (sd, share): without, with.',
  ),
  min_bid: Type.Number(),
  option_years: doc(
    Type.Integer({ minimum: 1 }),
    'The option on the seabed (the agreement for lease): years from the award to sign the lease, at FID. Past them it lapses, and the seabed goes back.',
  ),
});

export type LeaseDef = Static<typeof LeaseDef>;

export const CfdDef = Type.Object({
  _ref: Type.Optional(Type.String()),
  ceiling_eur: Type.Number(),
  month: doc(Type.Number(), 'The round opens in this month each year.'),
  others: doc(
    Type.Array(
      Type.Object({
        name: Type.String(),
        mw: Type.Number(),
        floor: Type.Number(),
        sd: Type.Number(),
      }),
    ),
    'Other projects in the pot: their capacity (MW), their cost floor (EUR/MWh) and its spread.',
  ),
  budget_mw: doc(
    Type.Tuple([Type.Number(), Type.Number()]),
    "The pot's budget in MW, and the chance the minister raises it after seeing the bids.",
  ),
  raise_chance: Type.Number(),
});

export type CfdDef = Static<typeof CfdDef>;

export const MitigationDef = Type.Object(
  {
    id: Type.String(),
    label: Type.String(),
    capex_eur: Type.Number(),
    opex_eur: Type.Number(),
    yield: Type.Number(),
    months: Type.Number(),
    harmony: Type.Number(),
    answers: doc(Type.Number(), 'How much of the concern it answers (severity points).'),
    condition: Type.String(),
  },
  { description: 'A mitigation for a concern: its price in money, yield, months and Harmony.' },
);

export type MitigationDef = Static<typeof MitigationDef>;

export const ConcernDef = Type.Object({
  id: Type.String(),
  title: Type.String(),
  from: Type.String(),
  face: Type.String(),
  text: Type.String(),
  mitigations: Type.Array(MitigationDef),
});

export type ConcernDef = Static<typeof ConcernDef>;

export const ConsentDef = Type.Object({
  _ref: Type.Optional(Type.String()),
  accept_months: Type.Number(),
  exam_months: Type.Number(),
  deadlines: Type.Array(Type.Number()),
  rec_months: Type.Number(),
  decision_months: Type.Number(),
  slip_chance: Type.Number(),
  slip_months: Type.Tuple([Type.Number(), Type.Number()]),
  apply_eur: doc(Type.Number(), "The application's fee and the team's monthly cost while consenting."),
  variation_months: Type.Number(),
  concerns: Type.Array(ConcernDef),
});

export type ConsentDef = Static<typeof ConsentDef>;

export const GridDef = Type.Object({
  _ref: Type.Optional(Type.String()),
  offer_months: Type.Number(),
  years_after: doc(Type.Number(), "The connection's year after the offer, and the chance it slips a year."),
  slip_chance: Type.Number(),
  short_years_per_year: Type.Number(),
});

export type GridDef = Static<typeof GridDef>;

export const IndexId = Type.Union([
  Type.Literal('steel'),
  Type.Literal('turbines'),
  Type.Literal('vessels'),
  Type.Literal('rate'),
]);

export type IndexId = Static<typeof IndexId>;

export const PackageDef = Type.Object({
  id: Type.String(),
  name: Type.String(),
  index: IndexId,
  deposit: Type.Number(),
  premium: Type.Tuple([Type.Number(), Type.Number()]),
  text: Type.String(),
});

export type PackageDef = Static<typeof PackageDef>;

export const IndexDef = Type.Object({
  label: Type.String(),
  start: Type.Number(),
  drift: Type.Number(),
  vol: Type.Number(),
  trouble: doc(
    Type.Tuple([Type.Number(), Type.Number(), Type.Number()]),
    'A season of trouble: its chance a month, its monthly push and how long it lasts.',
  ),
});

export type IndexDef = Static<typeof IndexDef>;

export const FaceDef = Type.Object(
  {
    id: Type.String(),
    name: Type.String(),
    role: Type.String(),
  },
  { description: 'A voice at the table (a portrait in public/portraits/advisors).' },
);

export type FaceDef = Static<typeof FaceDef>;

export const ConstructTermsDef = Type.Object(
  {
    slot_days: Type.Number(),
    slot_overrun: Type.Number(),
    interface_h: Type.Number(),
    epci_premium: Type.Number(),
  },
  { description: "The build pack's terms in the construction campaign." },
);

export type ConstructTermsDef = Static<typeof ConstructTermsDef>;

export const DevelopDef = Type.Object({
  _about: Type.Optional(Type.String()),
  construct: ConstructTermsDef,
  start: Type.Object({
    month: Type.Number(),
    budget_eur: Type.Number(),
    team_eur_month: Type.Number(),
    construct_years: Type.Number(),
    partner: doc(
      Type.Object({
        budget_eur: Type.Number(),
        price_eur: Type.Number(),
      }),
      'A partner when the budget runs out: what it brings, and its price.',
    ),
  }),
  zone: ZoneDef,
  wind: WindDef,
  turbines: Type.Array(TurbineDef),
  costs: CostsDef,
  bank: LenderDef,
  surveys: Type.Array(SurveyDef),
  lease: LeaseDef,
  cfd: CfdDef,
  rivals: Type.Array(RivalDef),
  consent: ConsentDef,
  grid: GridDef,
  packages: Type.Array(PackageDef),
  indices: Type.Record(IndexId, IndexDef),
  faces: Type.Array(FaceDef),
});

export type DevelopDef = Static<typeof DevelopDef>;

export const GROUND_KINDS: readonly GroundKind[] = ['sand', 'clay', 'dense', 'boulders', 'rock'];

export const INDEX_IDS: readonly IndexId[] = ['steel', 'turbines', 'vessels', 'rate'];

export { GroundKind } from '../../../libs/maritime/schemas';
