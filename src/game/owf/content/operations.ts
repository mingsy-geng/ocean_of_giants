// The operating content's types (operations.json, a scenario's calendar): the climate and the market, the
// faults and the desk, wear and the spares, the summer's campaigns, the crises and the
// warranty. Split from types.ts (its 600 lines); the content's index exports both.

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';
import { YearClimate } from '../../../libs/maritime/schemas';
import {
  BirdsDef,
  CampaignsDef,
  ChartersDef,
  CrisesDef,
  SafetyDef,
  SparesDef,
  TechsDef,
  WarrantyDef,
} from './operations-year';

export const MarketDef = Type.Object(
  {
    _ref: Type.Optional(Type.String()),
    gbp_to_eur: Type.Number(),
    base_gbp: doc(Type.Array(Type.Number()), 'Monthly mean price (£/MWh, January first).'),
    by_hour_weekday_gbp: doc(
      Type.Array(Type.Number()),
      'Mean price by hour (UTC, every 2 h from 00) on weekdays and at weekends (£/MWh).',
    ),
    by_hour_weekend_gbp: Type.Array(Type.Number()),
    gb_wind_gw: doc(
      Type.Array(Type.Number()),
      'GB wind output: monthly mean (GW), its spread (a fraction of the mean, at least the minimum), its persistence.',
    ),
    gb_wind_sd_frac: Type.Number(),
    gb_wind_sd_min_gw: Type.Number(),
    gb_wind_tau_h: Type.Number(),
    per_gw_gbp: doc(Type.Number(), 'The price falls this much per GW of GB wind (£/MWh).'),
    site_r: doc(Type.Number(), "How closely GB's wind follows ours."),
    noise_sd_gbp: doc(
      Type.Array(Type.Number()),
      "The rest of the price's spread, by month (£/MWh), and its hour-to-hour correlation.",
    ),
    noise_rho_h: Type.Number(),
    day_ahead_h: doc(Type.Number(), "The hour (UTC) the day-ahead auction publishes tomorrow's prices."),
  },
  {
    description: 'The GB market (the generator in sim/operate/market.ts): prices in £, shown in €.',
  },
);

export type MarketDef = Static<typeof MarketDef>;

export const ContractDef = Type.Object(
  {
    name: Type.String(),
    strike_eur: Type.Number(),
    years: Type.Number(),
  },
  { description: 'The contract for difference: the strike, and nothing paid while the price is below zero.' },
);

export type ContractDef = Static<typeof ContractDef>;

export const FaultClass = doc(
  Type.Union([
    Type.Literal('reset'),
    Type.Literal('inside'),
    Type.Literal('outside'),
    Type.Literal('small'),
    Type.Literal('large'),
    Type.Literal('service'),
    Type.Literal('drone'),
    Type.Literal('blade'),
  ]),
  "The five classes of fault (the ECN's): a trip reset from shore, then the work orders by size; and the scheduled work: the annual service, the blades' drone inspection and their repair.",
);

export type FaultClass = Static<typeof FaultClass>;

export const FaultClassDef = Type.Object(
  {
    label: Type.String(),
    per_turbine_year: Type.Number(),
    hours: doc(
      Type.Tuple([Type.Number(), Type.Number()]),
      "Hours of work on the turbine (a range), the technicians, and the task's wind limit at the hub (m/s).",
    ),
    techs: Type.Number(),
    wind: Type.Number(),
    day: Type.Optional(
      doc(Type.Boolean(), "By daylight only (rope access, the boat landing); and warm and dry (a resin's cure)."),
    ),
    warm: Type.Optional(Type.Boolean()),
    stop_share: doc(
      Type.Number(),
      'The share that stops the turbine; the rest run on until a team comes (minors, to bundle).',
    ),
    jackup: Type.Optional(doc(Type.Boolean(), "A jack-up's job.")),
    parts: doc(Type.Array(Type.String()), 'What fails, by name (each equally likely).'),
  },
  { description: 'A class of fault: how often, the work it takes, its limits, and what fails.' },
);

export type FaultClassDef = Static<typeof FaultClassDef>;

export const FaultsDef = Type.Object({
  classes: Type.Record(FaultClass, FaultClassDef),
  year1_factor: doc(Type.Number(), "Year 1's infant mortality: these classes' rates × this."),
  year1_classes: Type.Array(FaultClass),
  reset: doc(
    Type.Object({
      delay_h: Type.Tuple([Type.Number(), Type.Number()]),
      success: Type.Number(),
      repeat_n: Type.Number(),
      repeat_h: Type.Number(),
      blind_damage: Type.Number(),
    }),
    "A trip: the desk's reset after delay_h (a range), which works with p success; the same turbine tripping repeat_n times in repeat_h is a repeat trip, and a blind reset of one does damage (a small replacement) with p blind_damage.",
  ),
  minor_stop_per_day: doc(Type.Number(), 'A minor that runs on: its chance a day of stopping the turbine after all.'),
});

export type FaultsDef = Static<typeof FaultsDef>;

export const JackupDef = Type.Object(
  {
    name: Type.String(),
    notice_days: Type.Number(),
    day_rate_eur: Type.Number(),
    mobilisation_eur: Type.Number(),
    jack_hs: doc(Type.Number(), 'She jacks up in Hs this or less; the work goes on in a hub wind this or less.'),
    work_wind: Type.Number(),
    move_h: doc(Type.Number(), 'Hours to move to a turbine and jack up there.'),
  },
  {
    description: 'The O&M jack-up, chartered for the large replacements (a vessel on the map).',
  },
);

export type JackupDef = Static<typeof JackupDef>;

export const DeskOrders = Type.Object(
  {
    resets: doc(Type.Number(), 'Remote resets of a trip before a team is sent.'),
    blind: doc(Type.Boolean(), 'Reset a repeat trip blind, rather than send a team.'),
    bundleCount: doc(
      Type.Number(),
      'A minor waits until its turbine has this many, or the oldest this many days (1: send at once).',
    ),
    bundleDays: Type.Number(),
    curtail: doc(Type.Boolean(), 'Stop the farm while the price is below zero.'),
    jackupBatch: doc(
      Type.Number(),
      'Book the jack-up when this many large replacements wait, or the oldest has this many days.',
    ),
    jackupDays: Type.Number(),
    strikeInspect: doc(
      Type.Boolean(),
      'After a lightning strike, inspect first (a drone) or restart blind; Beacon rides a storm out (or goes in at her limit); a cable repaired by our own spread (or under the insurance).',
    ),
    stormRide: Type.Boolean(),
    cableOwn: Type.Boolean(),
    margin: doc(
      Type.Boolean(),
      "Transfers only to 90% of the boat's limit (a margin); a team cleans a turbine's ladder of its marine growth when it goes up a fouled one.",
    ),
    ladders: Type.Boolean(),
  },
  { description: "The Ops desk's standing orders." },
);

export type DeskOrders = Static<typeof DeskOrders>;

export const DeskDef = Type.Object(
  {
    orders: doc(DeskOrders, 'The standing orders at the start.'),
    ctv_techs: doc(Type.Number(), "Technicians aboard a crew boat, and Beacon's."),
    sov_techs: Type.Number(),
    shift_h: doc(Type.Number(), "A run's length (h), and the most teams dropped on one."),
    max_drops: Type.Number(),
    depart_before_sunrise_h: doc(
      Type.Number(),
      'A crew boat leaves this long before sunrise at the earliest, and this long before sunset at the latest.',
    ),
    last_depart_before_sunset_h: Type.Number(),
    recall_at: doc(
      Type.Number(),
      "The teams are called back when the sea reaches this share of the boat's transfer limit.",
    ),
    plan_hour: doc(
      Type.Number(),
      "The morning plan's hour (UTC): a crew boat leaves no earlier, and the day runs from it to the next.",
    ),
    floors: doc(
      Type.Array(Type.Number()),
      "The floors the plan offers (shares of the boat's limit at which she calls her teams back).",
    ),
  },
  { description: 'How the Ops desk plans the boats.' },
);

export type DeskDef = Static<typeof DeskDef>;

export const StoryName = doc(
  Type.Union([Type.Literal('gentle'), Type.Literal('steady'), Type.Literal('hard')]),
  "The storyteller's personalities: the rates' factor, and how it spaces the costly faults.",
);

export type StoryName = Static<typeof StoryName>;

export const StoryDef = Type.Object({
  rate: doc(Type.Number(), "Every class's rate × this."),
  gap_days: doc(Type.Number(), 'Days kept between two replacements (small or large): one due sooner waits.'),
  pressure: doc(
    Type.Number(),
    'A fault that would stop a turbine waits while this many are down waiting for a team (0: never).',
  ),
});

export type StoryDef = Static<typeof StoryDef>;

export const WearPartDef = Type.Object(
  {
    cls: doc(FaultClass, 'The class its failure is (a large or a small replacement).'),
    life_years: doc(
      Type.Number(),
      "Years from new to failure at the farm's mean load (with the rest of the farm's wear: wakes, derating).",
    ),
    cms_months: doc(
      Type.Tuple([Type.Number(), Type.Number()]),
      "Condition monitoring sees it this far ahead (months, a range: each part's own), and SCADA (days).",
    ),
    scada_days: Type.Tuple([Type.Number(), Type.Number()]),
    secondary: doc(Type.Number(), 'Run to failure, the chance the failure did secondary damage (the job × 1.5).'),
  },
  {
    description: 'A part that wears: its life, what its failure is, and how far ahead each reading sees it.',
  },
);

export type WearPartDef = Static<typeof WearPartDef>;

export const MonitorSetting = Type.Object(
  {
    detect: Type.Number(),
    false_per_turbine_year: Type.Number(),
    label: Type.String(),
  },
  {
    description: "The monitoring's sensitivity: the share of failures it sees, and its false alarms a turbine-year.",
  },
);

export type MonitorSetting = Static<typeof MonitorSetting>;

export const WearDef = Type.Object({
  parts: Type.Record(Type.String(), WearPartDef),
  start_health: doc(
    Type.Tuple([Type.Number(), Type.Number()]),
    "Each part's health at the start: uniform in this range (0..1 of its life left).",
  ),
  mean_load: doc(Type.Number(), "The farm's mean load (a share of rated): wear runs at load / this."),
  wake_k: doc(
    Type.Number(),
    "A waked turbine's extra wear for each tenth of the free wind its wake deficit takes (its turbulence).",
  ),
  derate: doc(Type.Number(), 'Derated: its power capped at this share of rated, and its parts wear × derate_wear.'),
  derate_wear: Type.Number(),
  monitoring: Type.Object({
    cms: doc(Type.Boolean(), 'Condition monitoring on the drivetrain at the start, and its cost (€ a turbine-year).'),
    cost_per_turbine_year: Type.Number(),
    sensitivity: Type.Union([Type.Literal('sensitive'), Type.Literal('calibrated')]),
    settings: Type.Record(Type.Union([Type.Literal('sensitive'), Type.Literal('calibrated')]), MonitorSetting),
    scada_detect: doc(Type.Number(), 'SCADA sees a failure coming (days ahead) this often.'),
    forecast_sd: doc(Type.Number(), "A warning's forecast: the true time left × e^(N(0, sd)), its band × these."),
    band: Type.Tuple([Type.Number(), Type.Number()]),
  }),
  inspect_hours: doc(Type.Number(), 'An inspection of a warned part: hours, technicians.'),
  inspect_techs: Type.Number(),
});

export type WearDef = Static<typeof WearDef>;

export const OperationsDef = Type.Object(
  {
    climate: YearClimate,
    market: MarketDef,
    contract: ContractDef,
    faults: FaultsDef,
    jackup: JackupDef,
    desk: DeskDef,
    story: doc(
      Type.Object({
        default: StoryName,
        personalities: Type.Record(StoryName, StoryDef),
      }),
      "The storyteller's personalities, and the one a year starts with.",
    ),
    wear: doc(WearDef, 'Wear and warning; the spares.'),
    spares: SparesDef,
    birds: doc(BirdsDef, 'Migration nights, the summer campaigns, the technicians.'),
    campaigns: CampaignsDef,
    techs: TechsDef,
    crises: doc(CrisesDef, "The crises, and the OEM's agreement."),
    warranty: WarrantyDef,
    charters: doc(ChartersDef, "The fleet's charters, and safety."),
    safety: SafetyDef,
    electrical_loss: doc(Type.Number(), 'Losses from the turbines to the grid (array, substation, export).'),
    fleet: doc(
      Type.Array(Type.String()),
      'The vessels the O&M fleet keeps (roster ids); the rest of the roster is gone.',
    ),
    costs: doc(
      Type.Object({
        per_mw_year: Type.Record(Type.String(), Type.Number()),
        seabed_rent_share: Type.Number(),
      }),
      'The fixed costs (€ per MW a year) and the seabed rent (a share of revenue).',
    ),
    marine_steps: doc(Type.Number(), "Marine life's steps per substep (the animals at a year's pace)."),
  },
  { description: 'Running the farm (operations.json).' },
);

export type OperationsDef = Static<typeof OperationsDef>;

export { AirClimate, CalendarDef, DirClimate, YearClimate } from '../../../libs/maritime/schemas';

export {
  BirdsDef,
  CampaignsDef,
  ChartersDef,
  CrisesDef,
  NearKind,
  SafetyDef,
  SparesDef,
  TechsDef,
  WarrantyDef,
} from './operations-year';
