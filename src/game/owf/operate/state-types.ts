// The operating game's state as schemas (split from state.ts, whose schemas outgrew it): the desk and
// its plan, wear and the monitoring, the books, the summer's season and the crises. state.ts keeps the keys and the
// helpers, and re-exports these.

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';
import { Warning } from './crises-types';
import { DeskOrders, FaultClass, StoryName } from '../content';

/** Energy (MWh) from the wind's potential to what was sold, and what each loss was worth (€, at the strike). */
export const EnergyBooks = Type.Object(
  {
    gross: doc(Type.Number(), 'Every turbine at the free-stream wind, on its power curve.'),
    wake: doc(Type.Number(), "What the farm's own wakes took."),
    faults: doc(Type.Number(), 'Turbines stopped by a fault (a trip, a work order).'),
    stops: doc(Type.Number(), 'Stopped for work on a minor (a team on a turbine that was running).'),
    price: doc(Type.Number(), 'Stopped while the price was below zero (the CfD pays nothing then).'),
    derate: doc(Type.Number(), 'Derated to spare a warned part, or slowed in heavy rain to spare the blades.'),
    erosion: doc(Type.Number(), "Lost to the blades' eroded leading edges."),
    birds: doc(Type.Number(), "Idled for a migration night (the consent's: unpaid)."),
    grid: doc(Type.Number(), "Turned down for want of export (a circuit or a transformer out: the OFTO's)."),
    electrical: doc(Type.Number(), 'Lost from the turbines to the grid.'),
    exported: doc(Type.Number(), 'Sold.'),
    potential: doc(
      Type.Number(),
      "The farm's output after wakes had every turbine run (the availabilities' potential).",
    ),
  },
  {
    description:
      "Energy (MWh) from the wind's potential to what was sold, and what each loss was worth (€, at the strike).",
  },
);

export type EnergyBooks = Static<typeof EnergyBooks>;

/** What a loss was worth (€): MWh × the strike, in the hours the price was not below zero. */
export const ValueBooks = Type.Object(
  {
    faults: Type.Number(),
    stops: Type.Number(),
    derate: Type.Number(),
    erosion: Type.Number(),
    birds: Type.Number(),
    grid: Type.Number(),
    potential: doc(
      Type.Number(),
      "The potential's worth: what the farm would have earned with every turbine running (after wakes and losses).",
    ),
  },
  { description: 'What a loss was worth (€): MWh × the strike, in the hours the price was not below zero.' },
);

export type ValueBooks = Static<typeof ValueBooks>;

/** Money (€): revenue, and the costs by line. */
export const MoneyBooks = Type.Object(
  {
    revenue: Type.Number(),
    costs: doc(
      Type.Record(Type.String(), Type.Number()),
      'Fixed lines and the seabed rent (operations.json costs), by key.',
    ),
    vesselsAt0: doc(
      Type.Number(),
      "The vessels' day rates, fuel and port dues (the crews' own books), as the ledger stood at the start.",
    ),
  },
  { description: 'Money (€): revenue, and the costs by line.' },
);

export type MoneyBooks = Static<typeof MoneyBooks>;

/** Turbine-hours: all of them, and those a turbine was available (not faulted or stopped for work). */
export const HourBooks = Type.Object(
  {
    turbine: Type.Number(),
    available: Type.Number(),
    negative: doc(Type.Number(), 'Hours the price was below zero, and the runs of them.'),
    negativeRuns: Type.Number(),
    cutout: doc(Type.Number(), 'Hours above cut-out (the farm parked in a gale).'),
  },
  { description: 'Turbine-hours: all of them, and those a turbine was available (not faulted or stopped for work).' },
);

export type HourBooks = Static<typeof HourBooks>;

/** One month's books. */
export const MonthBooks = Type.Object(
  {
    key: doc(Type.String(), '"Y1-10": the year and the month.'),
    year: Type.Number(),
    month: Type.Number(),
    hours: Type.Number(),
    energy: EnergyBooks,
    value: ValueBooks,
    revenue: Type.Number(),
    costs: doc(Type.Number(), 'Every cost in the month: the fixed lines, the rent and the vessels.'),
    turbineH: Type.Number(),
    availableH: Type.Number(),
    negativeH: Type.Number(),
    ctvH: doc(Type.Number(), "Hours a crew boat could transfer by day (Hs 1.2 at night), and Beacon's gangway (Hs 3)."),
    sovH: Type.Number(),
    drops: doc(Type.Number(), "Teams put on turbines (SPARTA's transfers)."),
    hsSum: doc(Type.Number(), "Hs and the hub wind, summed by the hour (the month's means: over `hours`)."),
    windSum: Type.Number(),
  },
  { description: "One month's books." },
);

export type MonthBooks = Static<typeof MonthBooks>;

/** A vessel's year: hours working, under way to work, waiting with work to do, and idle. */
export const FleetDays = Type.Object(
  {
    work: Type.Number(),
    transit: Type.Number(),
    waiting: Type.Number(),
    idle: Type.Number(),
  },
  { description: "A vessel's year: hours working, under way to work, waiting with work to do, and idle." },
);

export type FleetDays = Static<typeof FleetDays>;

/** What the faults took (MWh) and what that was worth (€, at the strike), by a key. */
export const LossBooks = Type.Object(
  {
    mwh: Type.Record(Type.String(), Type.Number()),
    eur: Type.Record(Type.String(), Type.Number()),
  },
  { description: 'What the faults took (MWh) and what that was worth (€, at the strike), by a key.' },
);

export type LossBooks = Static<typeof LossBooks>;

export const OpsBooks = Type.Object({
  t0: doc(Type.Number(), 'When operations began (game hours).'),
  energy: EnergyBooks,
  value: ValueBooks,
  money: MoneyBooks,
  hours: HourBooks,
  months: Type.Array(MonthBooks),
  fleet: Type.Record(Type.String(), FleetDays),
  byClass: doc(
    LossBooks,
    "The faults' losses by class, and by where the work stood (resetting, waiting, planned, at work, the jack-up).",
  ),
  byStage: LossBooks,
  contract: doc(
    Type.Object({
      hours: Type.Number(),
      down: Type.Number(),
      relief: Type.Number(),
      excluded: Type.Number(),
    }),
    "The OEM's count of turbine-hours: all, those down to its own faults, those excused (a fault waiting while the sea was past the contract's: relief), and those excluded (a serial defect, lightning).",
  ),
  curtailed: doc(
    Type.Boolean(),
    "The farm stopped for a negative price now, and the vessels' ledger and the jack-up's as last read.",
  ),
  negative: Type.Optional(
    doc(Type.Boolean(), 'The price below zero now (whether or not the farm stops for it); absent in older saves.'),
  ),
  vesselsLast: Type.Number(),
  jackupLast: Type.Number(),
  done: doc(Type.Boolean(), 'The year is over (the report card is due).'),
});

export type OpsBooks = Static<typeof OpsBooks>;

/** A team's visit to a turbine: every open order there it can work (one trip, one stop). */
export const Visit = Type.Object(
  {
    id: Type.String(),
    crew: doc(Type.String(), 'The vessel that takes them out and brings them back.'),
    site: Type.String(),
    orders: Type.Array(Type.String()),
    techs: Type.Number(),
    hours: doc(Type.Number(), 'Hours of work planned on this run, and worked.'),
    worked: Type.Number(),
    wind: doc(Type.Number(), 'The strictest wind limit of its orders (m/s at the hub), and daylight if any needs it.'),
    day: Type.Boolean(),
    state: Type.Union([Type.Literal('planned'), Type.Literal('up'), Type.Literal('down')]),
    upT: Type.Union([Type.Number(), Type.Null()]),
    recall: doc(
      Type.Boolean(),
      "Called back (the sea rising, the run's end): the team stops work and waits for the boat.",
    ),
    due: doc(Type.Number(), 'When the boat means to pick them up, and how long she means to stand by for them first.'),
    wait: Type.Number(),
    stuckT: Type.Optional(
      doc(
        Type.Union([Type.Number(), Type.Null()]),
        'Since when the boat has been unable to fetch them (the sea past her limit).',
      ),
    ),
    rough: Type.Optional(
      doc(Type.Boolean(), 'Seasick after a rough crossing; hours left cleaning the ladder before the work.'),
    ),
    clean: Type.Optional(Type.Number()),
  },
  { description: "A team's visit to a turbine: every open order there it can work (one trip, one stop)." },
);

export type Visit = Static<typeof Visit>;

/** A vessel's run: planned, set off (null: not yet), when she means to be done, and whether it was called back. */
export const Run = Type.Object(
  {
    planned: Type.Number(),
    depart: Type.Union([Type.Number(), Type.Null()]),
    end: Type.Number(),
    recalled: Type.Boolean(),
  },
  {
    description:
      "A vessel's run: planned, set off (null: not yet), when she means to be done, and whether it was called back.",
  },
);

export type Run = Static<typeof Run>;

/** The O&M jack-up: booked (on her way, after the notice), in the field working through her queue, or going home. */
export const Jackup = Type.Object(
  {
    state: Type.Union([Type.Literal('booked'), Type.Literal('site'), Type.Literal('home')]),
    bookedT: Type.Number(),
    arriveT: Type.Number(),
    queue: Type.Array(Type.String()),
    current: doc(Type.Union([Type.String(), Type.Null()]), 'The replacement in hand.'),
  },
  {
    description:
      'The O&M jack-up: booked (on her way, after the notice), in the field working through her queue, or going home.',
  },
);

export type Jackup = Static<typeof Jackup>;

/** A boat's part of the day's plan: the turbines she takes (in turn, over her runs), or held in port; and her floor (the share of her limit at which she calls her teams back). */
export const BoatPlan = Type.Object(
  {
    sites: Type.Array(Type.String()),
    hold: Type.Boolean(),
    floor: Type.Number(),
  },
  {
    description:
      "A boat's part of the day's plan: the turbines she takes (in turn, over her runs), or held in port; and her floor (the share of her limit at which she calls her teams back).",
  },
);

export type BoatPlan = Static<typeof BoatPlan>;

/** The day's plan, signed at the morning plan: by you, or by the desk (a quiet morning). Turbines you took off the desk's plan wait for tomorrow's. */
export const DayPlan = Type.Object(
  {
    t: Type.Number(),
    by: Type.Union([Type.Literal('desk'), Type.Literal('you')]),
    boats: Type.Record(Type.String(), BoatPlan),
    skip: Type.Array(Type.String()),
  },
  {
    description:
      "The day's plan, signed at the morning plan: by you, or by the desk (a quiet morning). Turbines you took off the desk's plan wait for tomorrow's.",
  },
);

export type DayPlan = Static<typeof DayPlan>;

/** What a day did, against its plan (the handover). */
export const DayReport = Type.Object(
  {
    t0: Type.Number(),
    t1: Type.Number(),
    by: Type.Union([Type.Literal('desk'), Type.Literal('you'), Type.Null()]),
    planned: doc(
      Type.Record(Type.String(), Type.Array(Type.String())),
      'The turbines each boat was to take, and those she put a team on; the boats held in port.',
    ),
    visited: Type.Record(Type.String(), Type.Array(Type.String())),
    held: Type.Array(Type.String()),
    done: doc(Type.Record(Type.String(), Type.Number()), 'Work orders done, by class.'),
    lostMWh: doc(
      Type.Number(),
      'What faults and stops for work cost the day (MWh, € at the strike), and what the day spent (€).',
    ),
    lostEur: Type.Number(),
    cost: Type.Number(),
    backlog: doc(Type.Number(), 'The backlog carried forward, and the turbines down in it.'),
    down: Type.Number(),
  },
  { description: 'What a day did, against its plan (the handover).' },
);

export type DayReport = Static<typeof DayReport>;

/** The day so far: its report's start, and the books as they stood. */
export const DayLog = Type.Object(
  {
    t0: Type.Number(),
    by: Type.Union([Type.Literal('desk'), Type.Literal('you'), Type.Null()]),
    planned: Type.Record(Type.String(), Type.Array(Type.String())),
    held: Type.Array(Type.String()),
    visited: Type.Record(Type.String(), Type.Array(Type.String())),
    at: Type.Object({
      done: Type.Record(Type.String(), Type.Number()),
      lostMWh: Type.Number(),
      lostEur: Type.Number(),
      cost: Type.Number(),
    }),
  },
  { description: "The day so far: its report's start, and the books as they stood." },
);

export type DayLog = Static<typeof DayLog>;

/** The storyteller: its personality, the faults it holds back (with when each may come), when the last replacement came and when it last pointed out a quiet day. */
export const Story = Type.Object(
  {
    name: StoryName,
    held: Type.Array(
      Type.Object({
        cls: FaultClass,
        at: Type.Number(),
      }),
    ),
    lastBig: Type.Number(),
    lastStop: Type.Number(),
    lastQuiet: Type.Number(),
  },
  {
    description:
      'The storyteller: its personality, the faults it holds back (with when each may come), when the last replacement came and when it last pointed out a quiet day.',
  },
);

export type Story = Static<typeof Story>;

/** What the desk did, for the standing orders' counts and the report card. */
export const DeskStats = Type.Object(
  {
    trips: Type.Number(),
    resets: Type.Number(),
    resetsOk: Type.Number(),
    repeats: doc(
      Type.Number(),
      'Repeat trips (the third in a day), reset blind, and the blind resets that did damage.',
    ),
    blind: Type.Number(),
    blindDamage: Type.Number(),
    toTeam: doc(Type.Number(), 'Trips that needed a team after all.'),
    opened: doc(Type.Record(Type.String(), Type.Number()), 'Work orders opened and done, by class.'),
    done: Type.Record(Type.String(), Type.Number()),
    runs: doc(
      Type.Number(),
      'Runs out, teams put on turbines, orders done on a visit beyond the first, teams called back.',
    ),
    drops: Type.Number(),
    bundled: Type.Number(),
    recalls: Type.Number(),
    strandedH: doc(
      Type.Number(),
      "Team-hours on a turbine called back but past the boat's limit to fetch them; teams Beacon fetched instead; teams left on a turbine while the boats went in.",
    ),
    rescues: Type.Number(),
    overnight: Type.Number(),
    minorsStopped: doc(Type.Number(), 'Minors that stopped their turbine while they waited.'),
    jackups: doc(Type.Number(), 'The jack-up: bookings, days on charter, what she cost (€).'),
    jackupDays: Type.Number(),
    jackupCost: Type.Number(),
    daysYou: doc(Type.Number(), "Mornings planned by you, and by the desk (quiet, or you weren't planning)."),
    daysDesk: Type.Number(),
  },
  { description: "What the desk did, for the standing orders' counts and the report card." },
);

export type DeskStats = Static<typeof DeskStats>;

export const Desk = Type.Object({
  orders: DeskOrders,
  visits: Type.Array(Visit),
  runs: Type.Record(Type.String(), Run),
  jackup: Type.Union([Jackup, Type.Null()]),
  trips: doc(Type.Record(Type.String(), Type.Array(Type.Number())), "Each turbine's trips in the last week (times)."),
  tried: doc(Type.Record(Type.String(), Type.Number()), 'When the desk last tried to plan a run for each vessel.'),
  next: Type.Number(),
  stats: DeskStats,
  planning: doc(
    Type.Boolean(),
    "You plan the mornings (else the desk plans every day); a morning waiting for its plan (the boats hold); the day's plan; when the next morning comes; the day so far; the last fortnight's handovers.",
  ),
  awaiting: Type.Boolean(),
  plan: Type.Union([DayPlan, Type.Null()]),
  dayNext: Type.Number(),
  log: DayLog,
  days: Type.Array(DayReport),
  seen: doc(Type.Array(Type.String()), 'The work orders as the last plan saw them; when a boat last went out.'),
  lastRun: Type.Number(),
  story: Story,
});

export type Desk = Static<typeof Desk>;

/** A part's hidden health: its life left (0..1); how early the monitoring and SCADA would see it fail (years of life left at the mean load) and whether each will (a draw of its own, against the sensitivity); its warning; the order that is replacing it. */
export const PartHealth = Type.Object(
  {
    h: Type.Number(),
    cmsAt: Type.Number(),
    scadaAt: Type.Number(),
    uCms: Type.Number(),
    uScada: Type.Number(),
    warning: Type.Union([Type.String(), Type.Null()]),
    order: Type.Union([Type.String(), Type.Null()]),
  },
  {
    description:
      "A part's hidden health: its life left (0..1); how early the monitoring and SCADA would see it fail (years of life left at the mean load) and whether each will (a draw of its own, against the sensitivity); its warning; the order that is replacing it.",
  },
);

export type PartHealth = Static<typeof PartHealth>;

/** What the monitoring caught: failures warned of (right), warnings that came to nothing (false), failures with none (missed); and what was done about them. */
export const WearStats = Type.Object(
  {
    right: Type.Number(),
    false: Type.Number(),
    missed: Type.Number(),
    failures: Type.Number(),
    inspections: Type.Number(),
    exchanges: Type.Number(),
    secondary: Type.Number(),
    partWaitDays: doc(
      Type.Number(),
      'Large parts that waited for a part (days, summed), and small replacements that waited for a kit.',
    ),
    kitWaits: Type.Number(),
  },
  {
    description:
      'What the monitoring caught: failures warned of (right), warnings that came to nothing (false), failures with none (missed); and what was done about them.',
  },
);

export type WearStats = Static<typeof WearStats>;

export const Wear = Type.Object({
  parts: doc(
    Type.Record(Type.String(), Type.Record(Type.String(), PartHealth)),
    "Each turbine's parts, by site and part.",
  ),
  warnings: Type.Array(Warning),
  cms: Type.Boolean(),
  sensitivity: Type.Union([Type.Literal('sensitive'), Type.Literal('calibrated')]),
  stock: doc(
    Type.Record(Type.String(), Type.Number()),
    'The spares: large parts and small kits on the shelf, how many to keep, and those on order (with when).',
  ),
  target: Type.Record(Type.String(), Type.Number()),
  incoming: Type.Array(
    Type.Object({
      part: Type.String(),
      at: Type.Number(),
    }),
  ),
  next: Type.Number(),
  stats: WearStats,
});

export type Wear = Static<typeof Wear>;

/** The order the annual service takes the turbines in: row by row (a service train: the least sailing), the cheapest to stop now first, or those with a warning first. */
export const ServiceOrder = doc(
  Type.Union([Type.Literal('rows'), Type.Literal('cheap'), Type.Literal('warned')]),
  'The order the annual service takes the turbines in: row by row (a service train: the least sailing), the cheapest to stop now first, or those with a warning first.',
);

export type ServiceOrder = Static<typeof ServiceOrder>;

/** The annual service campaign: when it starts and must be done by, its order, whether it waits for cheap hours (a low wind, a price below zero) while on schedule; the turbines done (when), and missed at the deadline; the hours of service work done each day since its start (for the season board's pace). */
export const ServiceCampaign = Type.Object(
  {
    start: Type.Number(),
    deadline: Type.Number(),
    order: ServiceOrder,
    cheap: Type.Boolean(),
    opened: Type.Boolean(),
    closed: Type.Boolean(),
    done: Type.Record(Type.String(), Type.Number()),
    missed: Type.Array(Type.String()),
    daily: Type.Array(Type.Number()),
    lateSaid: doc(Type.Number(), 'The turbines the pace said would miss the deadline, as a morning last said so.'),
  },
  {
    description:
      "The annual service campaign: when it starts and must be done by, its order, whether it waits for cheap hours (a low wind, a price below zero) while on schedule; the turbines done (when), and missed at the deadline; the hours of service work done each day since its start (for the season board's pace).",
  },
);

export type ServiceCampaign = Static<typeof ServiceCampaign>;

/** A turbine's blades: their erosion (category 0-5, hidden), its own rate, what the last drone saw (and when), when they were repaired. */
export const Blades = Type.Object(
  {
    e: Type.Number(),
    factor: Type.Number(),
    seen: Type.Union([Type.Number(), Type.Null()]),
    seenT: Type.Union([Type.Number(), Type.Null()]),
    repairedT: Type.Union([Type.Number(), Type.Null()]),
  },
  {
    description:
      "A turbine's blades: their erosion (category 0-5, hidden), its own rate, what the last drone saw (and when), when they were repaired.",
  },
);

export type Blades = Static<typeof Blades>;

/** The blade campaign: the drones' start (game hours) and whether to fly them, the category to repair at (0: none), erosion-safe mode (slow the rotors in heavy rain); each turbine's blades; the hours of blade work each day. */
export const BladeCampaign = Type.Object(
  {
    drones: Type.Number(),
    fly: Type.Boolean(),
    opened: Type.Boolean(),
    repairAt: Type.Number(),
    safe: Type.Boolean(),
    blades: Type.Record(Type.String(), Blades),
    daily: Type.Array(Type.Number()),
  },
  {
    description:
      "The blade campaign: the drones' start (game hours) and whether to fly them, the category to repair at (0: none), erosion-safe mode (slow the rotors in heavy rain); each turbine's blades; the hours of blade work each day.",
  },
);

export type BladeCampaign = Static<typeof BladeCampaign>;

/** The summer's contractors: how many were booked and came, with the chartered crew boat or not, from when to when, at what day rate, booked when. */
export const Hire = Type.Object(
  {
    n: Type.Number(),
    came: Type.Number(),
    boat: Type.Boolean(),
    from: Type.Number(),
    to: Type.Number(),
    rate: Type.Number(),
    bookedT: Type.Number(),
  },
  {
    description:
      "The summer's contractors: how many were booked and came, with the chartered crew boat or not, from when to when, at what day rate, booked when.",
  },
);

export type Hire = Static<typeof Hire>;

export const SeasonStats = Type.Object({
  contractorDays: doc(
    Type.Number(),
    "Contractor-days paid and what they cost (€); the service's penalties (€); migration nights idled, and their hours.",
  ),
  contractorCost: Type.Number(),
  penalties: Type.Number(),
  birdNights: Type.Number(),
  birdHours: Type.Number(),
  inspected: Type.Number(),
  repaired: Type.Number(),
  safeHours: doc(Type.Number(), 'Hours the rotors were slowed in heavy rain.'),
});

export type SeasonStats = Static<typeof SeasonStats>;

export const Season = Type.Object({
  service: ServiceCampaign,
  blades: BladeCampaign,
  hire: Type.Union([Hire, Type.Null()]),
  called: doc(Type.Array(Type.Number()), 'The migration nights the biologist has called (their start times).'),
  stats: SeasonStats,
});

export type Season = Static<typeof Season>;
