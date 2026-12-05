// The maritime content's schemas: weather limits and climates, the fleet's classes and roster, the
// species, the map (the coast, the harbour, the banks, the bathymetry) and the calendar. The schemas are the source
// and the types derive from them; the descriptions are for the inspector and the reference.

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../kernel/schema';

export const CalendarDef = Type.Object(
  {
    month: Type.Number(),
    day: Type.Number(),
    weekday: Type.Number(),
    lat: doc(Type.Number(), "The farm's latitude and longitude (deg), for the sun."),
    lon: Type.Number(),
  },
  {
    description:
      "A scenario's calendar: game time 0 is this date at the start hour (UTC). weekday: 0 Monday .. 6 Sunday.",
  },
);

export type CalendarDef = Static<typeof CalendarDef>;

export const AirClimate = Type.Object(
  {
    _ref: Type.Optional(Type.String()),
    t_mean: Type.Array(Type.Number()),
    t_anom_sd: Type.Array(Type.Number()),
    t_tau_h: Type.Number(),
    t_swing: Type.Array(Type.Number()),
    wet: Type.Array(Type.Number()),
    stay_wet: Type.Array(Type.Number()),
    windy_wet: Type.Array(Type.Number()),
    heavy: Type.Array(Type.Number()),
  },
  {
    description:
      "The air off the site by month (January first), fitted to ERA5: the 2 m temperature's mean, its anomaly's spread and persistence (h), the day's swing (14 against 05 UTC); the share of wet hours (0.1 mm or more), how often a wet hour stays wet, how much wetter the windiest third of hours are, and the share of heavy hours (1 mm or more) of all.",
  },
);

export type AirClimate = Static<typeof AirClimate>;

export const DirClimate = Type.Object(
  {
    _ref: Type.Optional(Type.String()),
    sector_deg: Type.Number(),
    step_deg: Type.Number(),
    chain: Type.Array(Type.Array(Type.Array(Type.Number()))),
    tilt: Type.Array(Type.Array(Type.Array(Type.Number()))),
  },
  {
    description:
      "The wind's direction, fitted to ERA5: a chain over sectors (`sector_deg` wide, from north) hour by hour, one for each season ([winter October-March, summer]; rows the sector now, columns the next hour's), tilted by the hour's third by speed in its month ([season][third][sector]: a weight on each step towards it). Within a sector the direction sits on a `step_deg` grid (the kept wakes' key).",
  },
);

export type DirClimate = Static<typeof DirClimate>;

export const YearClimate = Type.Object(
  {
    _ref: Type.Optional(Type.String()),
    process: doc(
      Type.Object({
        tf: Type.Number(),
        sf: Type.Number(),
        ts: Type.Number(),
        ws: Type.Number(),
        tb: Type.Number(),
        tsw: Type.Number(),
        a: Type.Number(),
        skew: Type.Number(),
      }),
      "The latent process: time constants (h), the slow spells' weight, the wind sea's weight in Hs, ln Hs's skew.",
    ),
    hs_ln_mu: doc(
      Type.Array(Type.Number()),
      "Monthly nodes (January first) of ln Hs's mean and spread, and the 100 m wind's Weibull scale and k.",
    ),
    hs_ln_sd: Type.Array(Type.Number()),
    w100_scale: Type.Array(Type.Number()),
    w100_k: Type.Array(Type.Number()),
    w100_over_u10: doc(Type.Number(), 'The 100 m wind over the 10 m wind (the power law, alpha 0.1).'),
    spinup_h: Type.Number(),
    air: doc(AirClimate, 'The air: its temperature and rain (sim/operate/air.ts).'),
    dir: doc(DirClimate, "The wind's direction (sim/operate/air.ts)."),
  },
  { description: "The year's climate at the farm (the generator in libs/maritime/env/climate.ts)." },
);

export type YearClimate = Static<typeof YearClimate>;

export const GroundKind = doc(
  Type.Union([
    Type.Literal('sand'),
    Type.Literal('clay'),
    Type.Literal('dense'),
    Type.Literal('boulders'),
    Type.Literal('rock'),
  ]),
  'The kinds of ground under a turbine, from the kindest to the hardest.',
);

export type GroundKind = Static<typeof GroundKind>;

export const Limit = Type.Object(
  {
    hs: Type.Optional(Type.Number({ minimum: 0 })),
    wind: Type.Optional(Type.Number({ minimum: 0 })),
    wind10: Type.Optional(Type.Number({ minimum: 0 })),
    vis_km: Type.Optional(Type.Number({ minimum: 0 })),
  },
  {
    description:
      'A weather limit: significant wave height (m), wind at hook height (m/s), wind at 10 m (m/s), visibility (km); none below 0.',
  },
);

export type Limit = Static<typeof Limit>;

export const Climate = Type.Object({
  u10_mean_ms: Type.Number(),
  u10_std_synoptic_ms: Type.Number(),
  synoptic_time_h: Type.Number(),
  front_interval_days: Type.Number(),
  front_peak_extra_ms: Type.Tuple([Type.Number(), Type.Number()]),
  front_rise_h: Type.Number(),
  front_fall_h: Type.Number(),
  diurnal_amp_ms: Type.Number(),
  shear_hook_over_10m: Type.Number(),
  hs_windsea_coeff: Type.Number(),
  hs_build_time_h: Type.Number(),
  hs_decay_time_h: Type.Number(),
  swell_mean_m: Type.Number(),
  swell_std_m: Type.Number(),
});

export type Climate = Static<typeof Climate>;

export const ForecastSkill = Type.Object({
  issue_every_h: Type.Number(),
  horizon_days: Type.Number(),
  u10_error_std_ms: Type.Object({
    at_0d: Type.Number(),
    per_day: Type.Number(),
  }),
  hs_log_error_std: Type.Object({
    at_0d: Type.Number(),
    per_day: Type.Number(),
  }),
  confidence_by_day_pct: Type.Array(Type.Number()),
});

export type ForecastSkill = Static<typeof ForecastSkill>;

export const Standby = doc(
  Type.Union([Type.Literal('alongside'), Type.Literal('anchor'), Type.Literal('dp'), Type.Literal('onshore')]),
  'Where a vessel waits when idle: alongside her berth, at anchor, holding on DP, or ashore (the cable rig).',
);

export type Standby = Static<typeof Standby>;

export const VesselStart = doc(
  Type.Union([
    Type.Literal('hire'),
    Type.Literal('off'),
    Type.Literal('call'),
    Type.Literal('on_call'),
    Type.Literal('at'),
  ]),
  'How a vessel joins: on hire at the start, yours (off until mobilised), called up, on call, or at a time.',
);

export type VesselStart = Static<typeof VesselStart>;

export const CurtainKind = doc(
  Type.Union([Type.Literal('none'), Type.Literal('bbc'), Type.Literal('dbbc')]),
  'A bubble curtain round a pile: none, single or double.',
);

export type CurtainKind = Static<typeof CurtainKind>;

export const Package = Type.Object(
  {
    curtain: CurtainKind,
    add: Type.Boolean(),
    soft: Type.Boolean(),
    pam: Type.Boolean(),
  },
  {
    description:
      "A piling vessel's mitigation package: the curtain, the acoustic deterrent, the soft start, passive monitoring.",
  },
);

export type Package = Static<typeof Package>;

export const VesselTerms = Type.Object(
  {
    group: Type.Union([Type.Literal('yours'), Type.Literal('contractors'), Type.Literal('ops')]),
    day_rate: Type.Number(),
    tow_day_rate: Type.Optional(Type.Number()),
    start: VesselStart,
    mobilise_h: Type.Optional(Type.Number()),
    standby: Standby,
    onshore: Type.Optional(Type.Boolean()),
    start_cargo: Type.Optional(
      doc(Type.Number(), "What she carries at the start (Lodestar's export lengths, Heron's TPs)."),
    ),
    default_package: Type.Optional(doc(Package, 'The mitigation package a piling vessel starts with.')),
    capacity: Type.Optional(
      doc(Type.Number(), 'Cargo and loading, for the vessels that load: what a load holds and how long it takes (h).'),
    ),
    piles: Type.Optional(Type.Number()),
    sets: Type.Optional(Type.Number()),
    tps: Type.Optional(Type.Number()),
    cables: Type.Optional(Type.Number()),
    load_h: Type.Optional(Type.Number()),
    load_h_per_pile: Type.Optional(Type.Number()),
    load_h_per_set: Type.Optional(Type.Number()),
    load_h_per_tp: Type.Optional(Type.Number()),
    unload_h: Type.Optional(Type.Number()),
    rock_t: Type.Optional(doc(Type.Number(), 'Rock aboard at the start (t).')),
    commission_h: Type.Optional(doc(Type.Number(), "Commissioning a turbine (h): the service vessel's technicians.")),
  },
  { description: "A vessel's terms and cargo (east-front.json vessels, by vessel id)." },
);

export type VesselTerms = Static<typeof VesselTerms>;

export const VesselClass = Type.Object(
  {
    model: Type.Union([Type.String(), Type.Null()]),
    // (none below nothing: an onshore crew's class, the landfall's, is all noughts)
    draft: Type.Number({ minimum: 0 }),
    hull: Type.Number({ minimum: 0 }),
    radius: Type.Number({ minimum: 0 }),
    clearance: Type.Number({ minimum: 0 }),
    speed: Type.Number({ minimum: 0 }),
    surveySpeed: Type.Optional(Type.Number({ minimum: 0 })),
    rot: Type.Number({ minimum: 0 }),
    accel: Type.Number({ minimum: 0 }),
    label: Type.String(),
    crane: Type.Optional(
      doc(
        Type.Object({
          boomL: Type.Number(),
          rest: Type.Object({
            yaw: Type.Number(),
            luff: Type.Number(),
          }),
        }),
        "Presentation: her crane (boom length, m; the boom's rest pose, rad), if her model has one.",
      ),
    ),
    roll: Type.Optional(
      doc(Type.Number(), 'Presentation: how much she rolls and pitches in a sea (1: a typical hull).'),
    ),
  },
  { description: 'A vessel class: hull and handling (drawn metres, knots, degrees per second, knots per minute).' },
);

export type VesselClass = Static<typeof VesselClass>;

/** A step of a plan given as data (a role's `plan`): she sails somewhere, or works where she is. */
export const PlanStep = Type.Union([
  Type.Object({
    sail: doc(
      Type.Union([Type.Object({ x: Type.Number(), z: Type.Number() }), Type.Literal('quay')]),
      "Where she sails: a point (the map's metres), or back to the quay.",
    ),
    label: Type.String(),
  }),
  Type.Object({
    work: doc(Type.String(), "The step's id, for the views and the board ('standby', 'survey')."),
    type: Type.Optional(doc(Type.String(), "Its step type, a registered one ('work' by default).")),
    label: Type.String(),
    hours: Type.Number({ minimum: 0 }),
    act: doc(Type.String(), "The activity, for the rules' efficiency table ('standby', 'survey')."),
    limit: Type.Optional(doc(Type.String(), "Its weather limit: a key into the rules' limits (none: no limit).")),
  }),
]);

export type PlanStep = Static<typeof PlanStep>;

export const RoleMeta = Type.Object({
  label: Type.String(),
  plan: Type.Optional(
    doc(
      Type.Array(PlanStep),
      "Her plan as data, when no code gives the role one: these steps in turn, then again (the plans editor's).",
    ),
  ),
  orders: Type.Optional(
    doc(
      Type.String(),
      "What she is ordered to do at a site, for the job menu ('pile', 'turbine'...); absent: she takes no orders.",
    ),
  ),
  target: Type.Optional(
    doc(Type.Union([Type.Literal('site'), Type.Literal('cable')]), "Orders name a site or the site's cable."),
  ),
  noOrders: Type.Optional(doc(Type.String(), 'Why she takes no orders.')),
});

export type RoleMeta = Static<typeof RoleMeta>;

export const RosterStart = Type.Object({
  berth: Type.Optional(Type.String()),
  offMap: Type.Optional(Type.String()),
  z: Type.Optional(Type.Number()),
  place: Type.Optional(Type.Union([Type.Literal('factory'), Type.Literal('landfall')])),
  port: Type.Optional(Type.Tuple([Type.Number(), Type.Number()])),
  hidden: Type.Optional(Type.Boolean()),
  onshore: Type.Optional(Type.Boolean()),
  yawFromQuay: Type.Optional(Type.Number()),
});

export type RosterStart = Static<typeof RosterStart>;

export const RosterEntry = Type.Object(
  {
    id: Type.String(),
    name: Type.String(),
    class: Type.String(),
    role: Type.String(),
    start: RosterStart,
    heading: Type.Optional(Type.Number()),
    jack: Type.Optional(Type.Number()),
    standbySpot: Type.Optional(
      Type.Object({
        x: Type.Number(),
        z: Type.Number(),
      }),
    ),
    attachedTo: Type.Optional(Type.String()),
  },
  { description: 'One vessel in the campaign.' },
);

export type RosterEntry = Static<typeof RosterEntry>;

export const FleetDef = Type.Object({
  classes: Type.Record(Type.String(), VesselClass),
  roles: Type.Record(Type.String(), RoleMeta),
  roster: Type.Array(RosterEntry),
});

export type FleetDef = Static<typeof FleetDef>;

export const SpeciesDef = Type.Object({
  label: Type.String(),
  kind: Type.Union([
    Type.Literal('whale'),
    Type.Literal('pod'),
    Type.Literal('solo'),
    Type.Literal('school'),
    Type.Literal('shoal'),
    Type.Literal('reef'),
    Type.Literal('bloom'),
  ]),
  len: Type.Number(),
  hearing: Type.Union([Type.String(), Type.Null()]),
  cruise: Type.Number(),
  flee: Type.Number(),
  n: Type.Tuple([Type.Number(), Type.Number()]),
  groups: Type.Optional(Type.Number()),
  minDepth: Type.Number(),
  depth: Type.Tuple([Type.Number(), Type.Number()]),
  dive: Type.Optional(Type.Tuple([Type.Number(), Type.Number()])),
  breaths: Type.Optional(Type.Tuple([Type.Number(), Type.Number()])),
  breathGap: Type.Optional(Type.Number()),
  blow: Type.Optional(Type.String()),
  breach: Type.Optional(Type.Number()),
  leap: Type.Optional(Type.Number()),
  transit: Type.Optional(Type.Boolean()),
  turn: Type.Number(),
  returnH: Type.Number(),
  mammal: Type.Optional(Type.Boolean()),
  hunts: Type.Optional(Type.Array(Type.String())),
  bowride: Type.Optional(Type.Boolean()),
  vesselAvoid: Type.Optional(Type.Number()),
  reef: Type.Optional(Type.Number()),
  home: Type.Optional(Type.Literal('island')),
  surfaceFeeder: Type.Optional(Type.Boolean()),
  glide: Type.Optional(Type.Boolean()),
});

export type SpeciesDef = Static<typeof SpeciesDef>;

export const Rect = Type.Object({
  x0: Type.Number(),
  x1: Type.Number(),
  z0: Type.Number(),
  z1: Type.Number(),
});

export type Rect = Static<typeof Rect>;

export const BankDef = Type.Object({
  name: Type.String(),
  x: Type.Number(),
  z: Type.Number(),
  axis: Type.Tuple([Type.Number(), Type.Number()]),
  half: Type.Number(),
  lee: Type.Number(),
  stoss: Type.Number(),
  crest: Type.Number(),
  gap: Type.Optional(
    Type.Object({
      at: Type.Number(),
      w: Type.Number(),
      crest: Type.Number(),
    }),
  ),
});

export type BankDef = Static<typeof BankDef>;

export const BathymetryDef = Type.Object({
  cell: doc(Type.Number({ exclusiveMinimum: 0, default: 50 }), "The seabed grid's cell (drawn m)."),
  shelf: Type.Object({
    landRise: Type.Number(),
    landMax: Type.Number(),
    base: Type.Number(),
    depth: Type.Number(),
    scale: Type.Number(),
  }),
  shoal: Type.Object({
    rFactor: Type.Number(),
    landRise: Type.Number(),
    landMax: Type.Number(),
    base: Type.Number(),
    depth: Type.Number(),
    scale: Type.Number(),
  }),
  blend: Type.Number(),
  roughness: Type.Array(
    Type.Object({
      scale: Type.Number(),
      seed: Type.Number(),
      amp: Type.Number(),
    }),
  ),
  sandWaves: Type.Object({
    dir: Type.Tuple([Type.Number(), Type.Number()]),
    wavelength: Type.Number(),
    amp: Type.Number(),
    patch: Type.Object({
      scale: Type.Number(),
      seed: Type.Number(),
      from: Type.Number(),
      to: Type.Number(),
    }),
    depth: Type.Tuple([Type.Number(), Type.Number()]),
    phase: Type.Object({
      scale: Type.Number(),
      seed: Type.Number(),
      amp: Type.Number(),
    }),
  }),
  banks: Type.Array(BankDef),
});

export type BathymetryDef = Static<typeof BathymetryDef>;

export const HarbourDef = Type.Object({
  quay: Type.Tuple([Type.Number(), Type.Number()]),
  apron: Type.Number(),
  depth: doc(Type.Number({ minimum: 0 }), 'The dredged depth inside the breakwaters (m).'),
  arms: Type.Array(Type.Array(Type.Tuple([Type.Number(), Type.Number()]))),
  armW: Type.Number(),
  basin: Type.Array(Type.Tuple([Type.Number(), Type.Number()])),
  channel: Type.Object({
    lx: Type.Number(),
    half: Type.Number(),
    from: Type.Number(),
    to: Type.Number(),
  }),
  inside: Type.Object({
    halfWidth: Type.Number(),
    z0: Type.Number(),
    z1: Type.Number(),
  }),
  pilotOutZ: Type.Number(),
});

export type HarbourDef = Static<typeof HarbourDef>;

export const MapDef = Type.Object({
  id: Type.String(),
  name: Type.String(),
  bounds: Rect,
  farmFrame: Rect,
  quay: Type.Object({
    x: Type.Number(),
    z: Type.Number(),
    yaw: Type.Optional(Type.Number()),
    face: Type.Optional(
      Type.Object({
        x: Type.Number(),
        z: Type.Number(),
      }),
    ),
  }),
  coastLocal: Type.Array(Type.Tuple([Type.Number(), Type.Number()])),
  coastClosure: doc(
    Type.Integer({ minimum: 0 }),
    "How many of the coast's last points close the land through the hinterland, off the map.",
  ),
  island: Type.Object({
    x: Type.Number(),
    z: Type.Number(),
    r: Type.Number({ minimum: 0 }),
  }),
  harbour: HarbourDef,
  berths: Type.Array(
    Type.Object({
      id: Type.String(),
      lx: Type.Number(),
      lz: Type.Number(),
      flip: Type.Optional(Type.Boolean()),
    }),
  ),
  moorings: Type.Array(Type.Tuple([Type.Number(), Type.Number(), Type.Number()])),
  anchorages: Type.Record(Type.String(), Type.Tuple([Type.Number(), Type.Number()])),
  landfall: Type.Object({
    lx: Type.Number(),
    back: Type.Number(),
    hddRun: Type.Number(),
  }),
  oss: Type.Object({
    x: Type.Number(),
    z: Type.Number(),
  }),
  rcs: Type.Object({
    alongExport: Type.Number(),
  }),
  offMap: Type.Object({
    factory: Type.Object({
      fromWest: Type.Number(),
      z: Type.Number(),
    }),
    quarry: Type.Object({
      x: Type.Number(),
      z: Type.Number(),
    }),
    yard: Type.Object({
      fromEast: Type.Number(),
      z: Type.Number(),
    }),
    east: Type.Object({
      fromEast: Type.Number(),
    }),
  }),
  surveyedAtStart: Type.Array(
    Type.Union([
      Type.Object({
        portPath: Type.Array(Type.Tuple([Type.Number(), Type.Number()])),
        w: Type.Number(),
      }),
      Type.Object({
        portDisc: Type.Tuple([Type.Number(), Type.Number()]),
        r: Type.Number(),
      }),
      Type.Object({
        hddRoute: Type.Literal(true),
        w: Type.Number(),
      }),
    ]),
  ),
  chartRoute: Type.Object({
    waypoints: Type.Array(Type.Tuple([Type.Number(), Type.Number()])),
    portWaypoints: Type.Array(Type.Tuple([Type.Number(), Type.Number()])),
    berthApproach: Type.Tuple([Type.Number(), Type.Number()]),
  }),
  bathymetry: BathymetryDef,
});

export type MapDef = Static<typeof MapDef>;
