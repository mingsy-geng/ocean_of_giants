// Content definitions: the shapes of a pack's data (public/data/<pack>/). Definitions are templates; the sim builds
// entities from them. Keys name behaviour registered by plugins (a vessel's `role` is a key into the role registry).

import { Type, type Static } from '@sinclair/typebox';
import { PackAssets } from '../../../platform/content';
import { doc, TJsonObject, TP2 } from '../../../kernel/schema';
import {
  CalendarDef,
  Climate,
  FleetDef,
  ForecastSkill,
  GroundKind,
  Limit,
  MapDef,
  SpeciesDef,
  VesselTerms,
} from '../../../libs/maritime/schemas';
import { FaultClass, OperationsDef, StoryName } from './operations';
import { DevelopDef } from './develop';

export const Ballpark = Type.Object(
  {
    farm: Type.Object({
      spacing_m_real: Type.Number(),
      spacing_m_visual: Type.Number(),
      port_distance_km: Type.Number(),
      port_distance_visual_km: Type.Number(),
    }),
    campaign: Type.Object({
      sim_km_per_visual_km: Type.Number(),
      contractor_auto_go_confidence: Type.Number(),
      deadline_days: Type.Number(),
    }),
    wtiv: Type.Object({
      durations_h: Type.Record(Type.String(), Type.Number()),
      name: Type.String(),
    }),
    spreads: Type.Object({
      tpj: Type.Object({
        durations_h: Type.Record(Type.String(), Type.Number()),
      }),
      clv: Type.Object({
        durations_h: Type.Record(Type.String(), Type.Number()),
        lay_km_h: Type.Number(),
      }),
    }),
    risk: Type.Object({
      blade_damage_on_abort: Type.Object({
        p_max: Type.Number(),
        gust_factor: Type.Tuple([Type.Number(), Type.Number()]),
        cost_eur: Type.Number(),
        repair_h: Type.Number(),
      }),
      hold_loss_h: Type.Object({
        value: Type.Number(),
      }),
    }),
    climate_summer_north_sea: Climate,
    forecast: ForecastSkill,
  },
  { description: 'The ballpark numbers (ballpark.json): only the parts the game reads are typed.' },
);

export type Ballpark = Static<typeof Ballpark>;

/** The numeric terms (a load's size, its hours...). */
export type VesselTerm = {
  [K in keyof VesselTerms]-?: Required<VesselTerms>[K] extends number ? K : never;
}[keyof VesselTerms];

export const Rules = Type.Object(
  {
    limits: Type.Record(Type.String(), Limit),
    jackets: Type.Object({
      tow_load_h: Type.Number(),
      lift_h: Type.Number(),
      watch_h: Type.Number(),
      soft_h: Type.Number(),
      drive_h: Type.Number(),
      reposition_h: Type.Number(),
      grout_h: Type.Number(),
      sel750: Type.Number(),
    }),
    efficiency: Type.Record(Type.String(), Type.Tuple([Type.Number(), Type.Number(), Type.Number()])),
    costs: Type.Object({
      fuel_day: Type.Record(Type.String(), Type.Number()),
      port_dues_day: Type.Number(),
      curtain: Type.Record(Type.String(), Type.Number()),
      add: Type.Number(),
      pam_day: Type.Number(),
      rock_t: Type.Number(),
      guard_day: Type.Number(),
      blade_damage: Type.Number(),
      cable_repair: Type.Number(),
      design_check: Type.Number(),
    }),
    clocks: Type.Object({
      scour_hole_days: Type.Number(),
      scour_storm_hs: Type.Number(),
      scour_storm_x: Type.Number(),
      late_hole: Type.Number(),
      late_rock_x: Type.Number(),
      late_extra_h: Type.Number(),
      design_check_h: Type.Number(),
      cable_damage_per_day: Type.Number(),
      cable_storm_hs: Type.Number(),
      cable_storm_x: Type.Number(),
      guard_cut: Type.Number(),
      cable_repair_wait_h: Type.Number(),
      exposure_call_h: Type.Number(),
    }),
    faults: Type.Object({
      per_turbine_day: Type.Number(),
      repair_h: Type.Tuple([Type.Number(), Type.Number()]),
    }),
    storm: Type.Object({
      hs: Type.Number(),
      lookahead_h: Type.Number(),
      clear_h: Type.Number(),
      survival_hs: Type.Record(Type.String(), Type.Number()),
      drag_per_h: Type.Number(),
      drag_hs: Type.Number(),
    }),
    consent: Type.Object({
      noise_cap_db: Type.Number(),
      breach_stop_h: Type.Number(),
      break_min: Type.Number(),
    }),
    vessels: Type.Record(Type.String(), VesselTerms),
    export: Type.Object({
      lay_km_h: Type.Number(),
      shore_pull_h: Type.Number(),
      pull_in_h: Type.Number(),
      shore_tide_m: Type.Number(),
      lengths: Type.Number(),
    }),
    landfall: Type.Object({
      hdd_h: Type.Number(),
      tjb_h: Type.Number(),
      joint_h: Type.Number(),
    }),
    stations: Type.Object({
      topside_lift_h: Type.Number(),
      topside_secure_h: Type.Number(),
      oss_hook_up_h: Type.Number(),
      rcs_hook_up_h: Type.Number(),
    }),
    supply: Type.Object({
      sets_first_h: Type.Number(),
      sets_every_h: Type.Number(),
      sets_per_delivery: Type.Number(),
      fab_load_h: Type.Number(),
    }),
    survey_programme: Type.Object({
      site_r: Type.Number(),
      covered: Type.Number(),
      export_corridor_m: Type.Number(),
      ties: Type.Number(),
      keep_clear_m: Type.Number(),
    }),
    endurance: Type.Object({
      fuel_d: Type.Record(Type.String(), Type.Number()),
      fuel_burn: Type.Record(Type.String(), Type.Number()),
      fuel_reserve: Type.Number(),
      bunker_h: Type.Number(),
      stores_d: Type.Number(),
      crew_rotation_d: Type.Number(),
      port_call_h: Type.Number(),
      call_ahead_d: Type.Number(),
      transfer_h: Type.Number(),
      crew_overdue_eff: Type.Number(),
    }),
  },
  { description: "The construction campaign's rules (east-front.json)." },
);

export type Rules = Static<typeof Rules>;

export const CaptainDef = Type.Object({
  name: Type.String(),
  vessel: Type.String(),
  portrait: Type.Optional(Type.String()),
  lines: Type.Record(Type.String(), Type.Array(Type.String())),
});

export type CaptainDef = Static<typeof CaptainDef>;

export const MusicDef = Type.Object(
  {
    tracks: Type.Optional(
      Type.Record(
        Type.String(),
        Type.Object({
          file: Type.Optional(Type.String()),
        }),
      ),
    ),
  },
  { description: "The music's tracks by mood (calm, busy, storm)." },
);

export type MusicDef = Static<typeof MusicDef>;

export const SoundDef = Type.Object({
  prompt: Type.Optional(Type.String()),
  gain_db: Type.Optional(Type.Number()),
  takes: Type.Optional(
    doc(
      Type.Array(
        Type.Object({
          take: Type.Optional(Type.String()),
          generation: Type.Optional(Type.String()),
        }),
      ),
      'The takes, played as <name>-1 to <name>-n.',
    ),
  ),
});

export type SoundDef = Static<typeof SoundDef>;

export const SoundPack = Type.Object(
  {
    layers: Type.Optional(Type.Record(Type.String(), SoundDef)),
    oneshots: Type.Optional(Type.Record(Type.String(), SoundDef)),
  },
  {
    description: 'A sound pack (audio.json, audio-v03.json): looping layers and one-shots, each sound with its takes.',
  },
);

export type SoundPack = Static<typeof SoundPack>;

export const CustomFarm = Type.Object(
  {
    sites: Type.Array(
      Type.Object({
        id: Type.String(),
        x: Type.Number(),
        z: Type.Number(),
        jacket: Type.Boolean(),
        ground: Type.Optional(GroundKind),
        surveyed: Type.Optional(Type.Boolean()),
      }),
    ),
    cables: Type.Array(
      Type.Object({
        child: Type.String(),
        parent: Type.String(),
      }),
    ),
    km_per_drawn_km: Type.Optional(
      doc(
        Type.Number(),
        "The real km a drawn km stands for in this farm: the Drawing Board's scale over the diorama's (1900 m drawn as 420), so its array cables are as long as the player drew them. Absent: the campaign's sim_km_per_visual_km.",
      ),
    ),
  },
  {
    description:
      "A farm the player drew (the build pack, in the map's drawn metres round the OSS): each turbine, whether it stands on a jacket, and each array cable as a child and its parent toward the OSS.",
  },
);

export type CustomFarm = Static<typeof CustomFarm>;

export const ScenarioTurbine = Type.Object(
  {
    id: Type.String(),
    name: Type.String(),
    rated: Type.Number(),
    D: Type.Number(),
    hub: Type.Number(),
    model: doc(Type.String(), 'The glTF in public/models (turbine-12mw...).'),
  },
  {
    description: "The turbine a scenario builds (the build pack's model and hub): its model file and its curves' size.",
  },
);

export type ScenarioTurbine = Static<typeof ScenarioTurbine>;

export const ScenarioConsent = Type.Object(
  {
    curtain: Type.Boolean(),
    cableBlock: Type.Union([Type.Tuple([Type.Number(), Type.Number()]), Type.Null()]),
    conditions: Type.Array(Type.String()),
    birdNights: Type.Optional(
      doc(
        Type.Boolean(),
        "The kittiwakes' condition: the farm idles on the migration nights the biologist calls (absent: it does, as the map's own farm's consent has it).",
      ),
    ),
  },
  {
    description:
      "The consent's conditions a scenario carries from FID: the curtain on every pile, the days no cable may be laid (the fishers' season), and every condition's words for the start card.",
  },
);

export type ScenarioConsent = Static<typeof ScenarioConsent>;

export const ScenarioContract = Type.Object(
  {
    epci: Type.Boolean(),
    slotEnd: Type.Number(),
    installYear: Type.Number(),
  },
  {
    description:
      "The pack's deal in the campaign: the jack-up's booked summer (its last day), the contract style, the year.",
  },
);

export type ScenarioContract = Static<typeof ScenarioContract>;

export const ScenarioExport = Type.Object(
  {
    via: Type.Array(TP2),
    km: Type.Number(),
  },
  { description: "The export route the player drew, in the map's metres (its bends), and its real length (km)." },
);

export type ScenarioExport = Static<typeof ScenarioExport>;

export const ScenarioDef = Type.Object({
  id: Type.String(),
  name: Type.String(),
  map: Type.String(),
  startHour: Type.Number(),
  weatherDays: Type.Number(),
  farm: Type.Object({
    layout: doc(
      Type.Union([Type.Literal('hexRings'), Type.Literal('custom')]),
      "'custom': the player's own layout from the Drawing Board (a build pack), not the hex rings.",
    ),
    custom: Type.Optional(CustomFarm),
    rings: Type.Number(),
    maxRings: Type.Number(),
    centre: Type.String(),
    jackets: Type.Object({
      deepest: Type.Number(),
    }),
    buildYaw: Type.Number(),
  }),
  stations: Type.Array(
    Type.Object({
      id: Type.String(),
      name: Type.String(),
      at: Type.Union([Type.Literal('oss'), Type.Literal('rcs')]),
    }),
  ),
  exports: Type.Array(
    Type.Object({
      id: Type.String(),
      points: Type.Array(
        Type.Union([Type.Literal('landfall'), Type.Literal('hddExit'), Type.Literal('rcs'), Type.Literal('oss')]),
      ),
      shoreEnd: Type.Optional(Type.Boolean()),
    }),
  ),
  wind: Type.Object({
    from: Type.Number(),
    stability: Type.String(),
  }),
  phases: Type.Array(Type.String()),
  turbine: Type.Optional(
    doc(
      ScenarioTurbine,
      "From the Chart Room's build pack: the turbine and the consent's conditions (the strike won patches the operating contract: sim/develop/handoff.ts).",
    ),
  ),
  consent: Type.Optional(ScenarioConsent),
  contract: Type.Optional(ScenarioContract),
  exportRoute: Type.Optional(ScenarioExport),
  navClearance: Type.Optional(
    doc(
      Type.Number(),
      "A drawn farm tighter than the map's (the drawn world shrinks the sea between turbines, not the vessels): every vessel's clearance from structures, scaled by this (0.5-1), so the jack-ups still find the gaps.",
    ),
  ),
  calendar: Type.Optional(
    doc(
      CalendarDef,
      'A scenario that runs for months: its start date and where the sun is (none: one summer day, over and over).',
    ),
  ),
  climate: Type.Optional(
    doc(Type.Literal('year'), "Its weather: the year's climate (operations.json) instead of the summer North Sea's."),
  ),
  days: Type.Optional(doc(Type.Number(), 'How long it runs (days): the report card at the end.')),
  story: Type.Optional(doc(StoryName, "The storyteller's personality (operations.json story: else its default).")),
  backlog: Type.Optional(
    doc(
      Type.Partial(Type.Record(FaultClass, Type.Number())),
      "The work it opens with (the winter's leftovers), by class; where the blades' erosion starts (a range of categories: else operations.json campaigns.blades.start_cat).",
    ),
  ),
  blades: Type.Optional(Type.Tuple([Type.Number(), Type.Number()])),
  script: Type.Optional(
    doc(
      Type.Object({
        export: Type.Optional(Type.Tuple([Type.Number(), Type.Number()])),
        serial: Type.Optional(Type.Tuple([Type.Number(), Type.Number()])),
      }),
      'Crises it scripts: an export cable fault and a serial defect, each at a time drawn between two days of the scenario.',
    ),
  ),
  charters: Type.Optional(
    doc(
      Type.Record(
        Type.String(),
        Type.Partial(Type.Record(Type.Union([Type.Literal('winter'), Type.Literal('summer')]), Type.Boolean())),
      ),
      "The charters a year starts with, by roster id and season (else the content's).",
    ),
  ),
});

export type ScenarioDef = Static<typeof ScenarioDef>;

export const Content = Type.Object({
  packs: Type.Array(
    Type.Object({
      id: Type.String(),
      version: Type.String(),
      name: Type.String(),
    }),
  ),
  ballpark: Ballpark,
  rules: Rules,
  fleet: FleetDef,
  species: Type.Record(Type.String(), SpeciesDef),
  captains: Type.Record(Type.String(), CaptainDef),
  audio: SoundPack,
  audioV03: SoundPack,
  music: MusicDef,
  vesselSpecs: TJsonObject,
  maps: Type.Record(Type.String(), MapDef),
  scenarios: Type.Record(Type.String(), ScenarioDef),
  operations: doc(OperationsDef, 'Running the farm.'),
  develop: doc(DevelopDef, 'The early phases: the zone, the auctions, the consent, the bank.'),
  extra: doc(TJsonObject, "Extra files a mod's pack brings, by key: plain data, for whoever reads them to check."),
  assets: doc(
    PackAssets,
    "The packs' assets by kind and key (models, textures, sound folders), urls from the site's root; a later pack's win.",
  ),
});

export type Content = Static<typeof Content>;

export {
  BankDef,
  BathymetryDef,
  Climate,
  CurtainKind,
  FleetDef,
  ForecastSkill,
  HarbourDef,
  Limit,
  MapDef,
  Package,
  Rect,
  RoleMeta,
  RosterEntry,
  RosterStart,
  SpeciesDef,
  Standby,
  VesselClass,
  VesselStart,
  VesselTerms,
} from '../../../libs/maritime/schemas';
