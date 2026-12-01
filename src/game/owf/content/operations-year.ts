// The rest of the operating year's content, split from operations.ts (its schemas
// outgrew one file): the summer's campaigns, the crises and the warranty, the birds, the technicians, the spares,
// the charters and safety.

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';

export const CrisesDef = Type.Object(
  {
    _ref: Type.Optional(Type.String()),
    cables: doc(
      Type.Object({
        rate_km_year: Type.Number(),
        record: Type.Object({
          exposed_days_mean: Type.Number(),
          lay_hs: Type.Tuple([Type.Number(), Type.Number()]),
          repaired_share: Type.Number(),
          cover_m: Type.Tuple([Type.Number(), Type.Number()]),
        }),
        risk: Type.Object({
          per_exposed_day: Type.Number(),
          lay_hs_over: Type.Number(),
          per_lay_hs: Type.Number(),
          repaired: Type.Number(),
          exposed: Type.Number(),
          exposed_m: Type.Number(),
        }),
        scour_m_per_storm_h: Type.Number(),
        storm_hs: Type.Number(),
        locate: Type.Object({
          days: Type.Number(),
          hours: Type.Number(),
          hs: Type.Number(),
        }),
        own: Type.Object({
          days: Type.Number(),
          mobilisation_eur: Type.Number(),
        }),
        insurance: Type.Object({
          days: Type.Number(),
          deductible_eur: Type.Number(),
        }),
        joint: doc(
          Type.Object({
            hours: Type.Number(),
            limit: Type.String(),
            mid: Type.String(),
          }),
          "The joint (a window: past its mid-limit it is lost) and the burial, by the rules' limits.",
        ),
        bury: Type.Object({
          hours: Type.Number(),
          limit: Type.String(),
        }),
        survey: Type.Object({
          per_cable_h: Type.Number(),
          hs: Type.Number(),
          day_rate_eur: Type.Number(),
          rock_eur: Type.Number(),
          rock_k: Type.Number(),
        }),
      }),
      "Array cables: the failure rate (a km a year) and how a cable's record and cover raise it; the record a farm inherits (days exposed, the sea at its lay, repairs, its cover); the cover storms take; the repair chain; the subsea survey and its remedy (rock).",
    ),
    export: doc(
      Type.Object({
        rate_km_year: Type.Number(),
        circuits: Type.Number(),
        share: Type.Number(),
        days: Type.Number(),
        joint_h: Type.Number(),
        joint_hs: Type.Number(),
      }),
      "The export system (the OFTO's): a fault on one of its two cables halves the farm's export until its repair (its spread's days, then a joint in a window); and the offshore substation's two transformers.",
    ),
    transformer: doc(
      Type.Object({
        per_year: Type.Number(),
        warn_months: Type.Tuple([Type.Number(), Type.Number()]),
        share: Type.Number(),
        spare_days: Type.Number(),
        lift_h: Type.Number(),
        lift_hs: Type.Number(),
      }),
      "A transformer (each of two) fails at this rate, warned this far ahead (the substation's monitoring); with a spare on the shelf (spares.large's 'substation transformer') it is in after spare_days and a lift; without, its lead time.",
    ),
    lightning: doc(
      Type.Object({
        per_turbine_year: Type.Number(),
        damage: Type.Number(),
        worse: Type.Number(),
        inspect_h: Type.Number(),
        repair_h: Type.Number(),
        worse_days: Type.Tuple([Type.Number(), Type.Number()]),
      }),
      "Lightning: strikes a turbine-year (in heavy rain), the share that damage a blade, a blind restart's chance of making it worse (a blade exchange), the repair (h), when hidden damage shows (days).",
    ),
    storm: doc(
      Type.Object({
        hs: Type.Number(),
        ride_hs: Type.Number(),
        call_h: Type.Number(),
        tired: Type.Number(),
        tired_h: Type.Number(),
      }),
      "Storms: Beacon's limit (she goes in), riding it out to this, called this far ahead; a rough night's toll.",
    ),
    serial: doc(
      Type.Object({
        per_year: Type.Number(),
        bulletin_days: Type.Number(),
        inspect_h: Type.Number(),
        techs: Type.Number(),
        derate: Type.Number(),
        defective: Type.Number(),
        exchange: Type.Number(),
        fix_h: Type.Number(),
        oem_days: doc(
          Type.Number(),
          "An exchange the bulletin finds is the OEM's: done with its own jack-up this many days on.",
        ),
      }),
      "A serial defect (once in a warranty): a blade fails; the OEM's bulletin some days later; each turbine's blades inspected (h, technicians), derated until then; the share defective (strengthened, h) and the share exchanged.",
    ),
  },
  { description: 'The crises (rare, warned, survivable).' },
);

export type CrisesDef = Static<typeof CrisesDef>;

export const WarrantyDef = Type.Object(
  {
    _ref: Type.Optional(Type.String()),
    tba: doc(
      Type.Number(),
      "The warranted time-based availability; a fault waiting while the sea is over this is the owner's (relief).",
    ),
    relief_hs: Type.Number(),
    ld_cap_share: doc(
      Type.Number(),
      'LDs: the shortfall × the potential revenue, capped at a share of the annual fee (the fee: these cost lines).',
    ),
    fee_lines: Type.Array(Type.String()),
    renewal_fee_k: doc(
      Type.Number(),
      "The choices at its end: the OEM renewed (fee × k, the same guarantee), an independent provider (fee × k, an energy-based guarantee), in-house (each technician's cost a year, the parts at cost: the fee's parts × k).",
    ),
    isp_fee_k: Type.Number(),
    isp_pba: Type.Number(),
    inhouse_tech_eur_year: Type.Number(),
    inhouse_parts_k: Type.Number(),
  },
  {
    description: "The OEM's service and availability agreement, and the end-of-warranty choice's terms.",
  },
);

export type WarrantyDef = Static<typeof WarrantyDef>;

export const BirdsDef = Type.Object(
  {
    _ref: Type.Optional(Type.String()),
    seasons: doc(
      Type.Array(Type.Tuple([Type.Number(), Type.Number(), Type.Number(), Type.Number()])),
      'The seasons (from month, day, to month, day), and the nights called in each.',
    ),
    nights: Type.Number(),
    calm_ms: doc(
      Type.Number(),
      'A night is a candidate when the 100 m wind over it is this or less (birds fly in fair weather).',
    ),
    from_h: doc(Type.Number(), 'The idle: from this hour (UTC), so many hours; called this far ahead (h).'),
    hours: Type.Number(),
    notice_h: Type.Number(),
  },
  {
    description: 'A migration night: the bird forecast calls it two days ahead, the farm idles some hours.',
  },
);

export type BirdsDef = Static<typeof BirdsDef>;

export const CampaignsDef = Type.Object(
  {
    service: doc(
      Type.Object({
        start: Type.Tuple([Type.Number(), Type.Number()]),
        deadline: Type.Tuple([Type.Number(), Type.Number()]),
        missed_eur: Type.Number(),
        fault_factor: Type.Number(),
      }),
      "The annual service (the warranty's): when it starts by default and must be done by (month, day); a turbine missing it costs this; a turbine serviced fails less for the rest of the year (its trips and repairs × this).",
    ),
    blades: doc(
      Type.Object({
        rate: Type.Number(),
        heavy_k: Type.Number(),
        factor: Type.Tuple([Type.Number(), Type.Number()]),
        start_cat: Type.Tuple([Type.Number(), Type.Number()]),
        loss: Type.Array(Type.Number()),
        drones: Type.Tuple([Type.Number(), Type.Number()]),
        repair_at: Type.Number(),
        repair_h_per_cat: Type.Number(),
        repaired_cat: Type.Number(),
        warm_c: doc(Type.Number(), 'A resin repair cures at this or warmer (°C), in the dry.'),
        safe_cap: Type.Number(),
        safe_wear: Type.Number(),
      }),
      "The blades: erosion (categories 0-5) per weighted wet hour at full tip speed (a heavy hour × heavy_k), each turbine's own factor (a range), where a new farm starts (a range); the energy lost by category (0..5); the drone inspections' start (month, day); a repair's hours per category above 1, and where it leaves the edge; erosion-safe mode (in heavy rain: the power capped at safe_cap, the erosion × safe_wear).",
    ),
  },
  { description: 'The summer campaigns.' },
);

export type CampaignsDef = Static<typeof CampaignsDef>;

export const TechsDef = Type.Object(
  {
    base: Type.Number(),
    rates: doc(
      Type.Array(
        Type.Object({
          days: Type.Number(),
          eur: Type.Number(),
        }),
      ),
      "A contractor's day rate (€) by how many days ahead the hire is booked (at least `days`), the nearest first.",
    ),
    short_days: doc(Type.Number(), 'Booked this close to the start, only this share come.'),
    short_share: Type.Number(),
    offers: doc(Type.Array(Type.Number()), 'The hires on offer.'),
    boat: doc(
      Type.Object({
        id: Type.String(),
        name: Type.String(),
        class: Type.String(),
        berth: Type.String(),
        techs: Type.Number(),
      }),
      'A crew boat to charter with a team of contractors: she lies at a berth free in operations.',
    ),
  },
  {
    description: "The technicians on shift (a pool all the boats draw on) and the summer's contractors.",
  },
);

export type TechsDef = Static<typeof TechsDef>;

export const SparesDef = Type.Object(
  {
    large: doc(
      Type.Record(
        Type.String(),
        Type.Object({
          lead_days: Type.Number(),
          hold_eur_year: Type.Number(),
        }),
      ),
      'A large part: the weeks to get one with none on the shelf, and holding one (€ a year).',
    ),
    small_stock: doc(
      Type.Number(),
      'Small replacements: kits in stock at the start, days to restock one, and holding one (€ a year).',
    ),
    small_lead_days: Type.Number(),
    small_hold_eur_year: Type.Number(),
    start: doc(Type.Record(Type.String(), Type.Number()), 'Large spares at the start, by part.'),
  },
  { description: 'Spares: the large parts on the shelf, and the small kits.' },
);

export type SparesDef = Static<typeof SparesDef>;

export const ChartersDef = Type.Object(
  {
    _ref: Type.Optional(Type.String()),
    winter: Type.Tuple([Type.Number(), Type.Number()]),
    vessels: doc(
      Type.Record(
        Type.String(),
        Type.Object({
          notice_days: Type.Number(),
          plan: Type.Object({
            winter: Type.Boolean(),
            summer: Type.Boolean(),
          }),
        }),
      ),
      'The charters to choose, by roster id: their notice (days) and the plan a year starts with.',
    ),
    swath: doc(
      Type.Object({
        id: Type.String(),
        name: Type.String(),
        class: Type.String(),
        berth: Type.String(),
        hs: Type.Number(),
        hs_night: Type.Number(),
      }),
      'The SWATH crew boat: at a berth free in operations, her transfer limits by day and by night (Hs, m).',
    ),
  },
  {
    description:
      "The fleet as the year's choice: Beacon and a SWATH crew boat chartered by the season (winter the months from `winter[0]` round to `winter[1]`), a change taking effect after the charter's notice.",
  },
);

export type ChartersDef = Static<typeof ChartersDef>;

export const NearKind = doc(
  Type.Union([Type.Literal('transfer'), Type.Literal('late'), Type.Literal('rough'), Type.Literal('ladder')]),
  'The kinds of near miss.',
);

export type NearKind = Static<typeof NearKind>;

export const SafetyDef = Type.Object(
  {
    _ref: Type.Optional(Type.String()),
    margin: doc(
      Type.Number(),
      "A transfer this close to the boat's limit (a share of it) is a risky one; the margin order transfers only to it.",
    ),
    near: doc(Type.Record(NearKind, Type.Number()), 'The chance a risky moment is a near miss, by kind.'),
    rough_hs: doc(
      Type.Number(),
      "A crew boat's crossing this rough (Hs, m) leaves her teams seasick: they work at `rough_eta`.",
    ),
    rough_eta: Type.Number(),
    growth_day: doc(
      Type.Array(Type.Number()),
      "Marine growth on the ladders: a day's growth by month (January first; a share of fouled), a ladder this fouled is risky, and a clean takes the team this long (h).",
    ),
    fouled: Type.Number(),
    clean_h: Type.Number(),
    incident: doc(
      Type.Object({
        per_near: Type.Number(),
        run: Type.Number(),
        window_days: Type.Number(),
        stand_down_h: Type.Number(),
        cost_eur: Type.Number(),
      }),
      "An incident: each near miss's chance, raised by the run of them in the window (days): per_near × (1 + those in the window / run). The boat stood down, the investigation's cost.",
    ),
    remark_h: doc(Type.Number(), 'The crew chief speaks up at most this often (h).'),
  },
  {
    description:
      "Safety: near misses in G+'s categories, each a chance on a risky moment; a run of them brings an incident.",
  },
);

export type SafetyDef = Static<typeof SafetyDef>;
