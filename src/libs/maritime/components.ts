// The game's state: every component and resource the simulation keeps in the store.
// All plain data: references between entities are ids. Even the working fields
// (sp.after, sp.pilotTries, t.bestD...) are declared here, so the whole state is visible in one place.

import { Type, type Static } from '@sinclair/typebox';
import { doc, TP2, TPose } from '../../kernel/schema';
import { StepSpec } from './jobs/spec';
import { GroundKind, Package, Standby } from './schemas';
import {
  component,
  found,
  isJsonObject,
  isNumber,
  isString,
  resource,
  rle,
  unrle,
  type ResourceCodec,
} from '../../kernel';

/** A turbine site, or a substation (`station`). */
export const Site = Type.Object(
  {
    id: Type.String(),
    name: Type.String(),
    x: Type.Number(),
    z: Type.Number(),
    q: Type.Optional(doc(Type.Number(), 'Hex cell (turbine sites).')),
    r: Type.Optional(Type.Number()),
    station: Type.Optional(Type.Boolean()),
    future: doc(Type.Boolean(), 'Still a buoy: nothing built.'),
    build: Type.Optional(doc(Type.Boolean(), 'Built in this campaign.')),
    found: doc(Type.Number(), 'Foundation: 0 none, 1 monopile in, 2 TP on (a jacket counts 2 once grouted).'),
    stage: Type.Optional(doc(Type.Number(), 'Turbine: 0 none ... 5 three blades on, 6 installed.')),
    live: Type.Optional(Type.Boolean()),
    yaw: Type.Optional(doc(Type.Number(), 'Nacelle yaw (rad).')),
    u: Type.Optional(doc(Type.Number(), "The wake solver's results.")),
    ct: Type.Optional(Type.Number()),
    p: Type.Optional(Type.Number()),
    ti: Type.Optional(Type.Number()),
    tiEff: Type.Optional(Type.Number()),
    rpm: Type.Optional(Type.Number()),
    run: Type.Optional(Type.Boolean()),
    yawOffset: Type.Optional(Type.Number()),
    scour: doc(Type.Number(), 'Scour rock placed (0..1); the scour hole on a bare pile (0..1, the clock).'),
    hole: Type.Number(),
    busy: doc(Type.Union([Type.String(), Type.Null()]), 'The crew working here.'),
    fault: Type.Optional(doc(Type.Union([Type.String(), Type.Null()]), 'Fault id, while faulted.')),
    stopped: Type.Optional(doc(Type.Union([Type.String(), Type.Null()]), "Stopped by this crew's lift next door.")),
    derate: Type.Optional(
      doc(Type.Boolean(), 'Derated to spare a warned part: its power capped (operations.json wear.derate).'),
    ),
    pRaw: Type.Optional(
      doc(
        Type.Number(),
        "Its power before erosion and caps (the kept wake solution's); the share eroded blades lose; the rotor slowed in heavy rain (erosion-safe mode); what erosion and the caps cost it this substep (MW).",
      ),
    ),
    erosion: Type.Optional(Type.Number()),
    safe: Type.Optional(Type.Boolean()),
    lossE: Type.Optional(Type.Number()),
    lossD: Type.Optional(Type.Number()),
    bulletin: Type.Optional(
      doc(
        Type.Boolean(),
        "Derated under the OEM's bulletin until its blades are inspected (or strengthened); what the export's loss took from it this substep (MW).",
      ),
    ),
    lossG: Type.Optional(Type.Number()),
    checkUntil: Type.Optional(Type.Number()),
    checked: Type.Optional(Type.Boolean()),
    depth: Type.Number(),
    jacket: Type.Optional(Type.Boolean()),
    jkt: Type.Optional(
      Type.Object({
        set: Type.Boolean(),
        legs: Type.Number(),
        grouted: Type.Boolean(),
      }),
    ),
    tpSet: Type.Optional(Type.Boolean()),
    surveyed: Type.Optional(Type.Boolean()),
    cable: Type.Optional(
      doc(Type.Union([Type.String(), Type.Null()]), 'The array cable from this site toward the OSS.'),
    ),
    ground: Type.Optional(
      doc(
        GroundKind,
        'From the build pack: the ground under it, whether a CPT saw it, and (unseen and hard) a refusal waiting.',
      ),
    ),
    cpt: Type.Optional(Type.Boolean()),
    refusal: Type.Optional(Type.Boolean()),
    handover: Type.Optional(
      doc(Type.Number(), 'The foundation handed over to the next package at this time (the interface).'),
    ),
    curtain: Type.Optional(doc(Type.Array(Type.Number()), 'The curtain rings asked for at this site (m).')),
    topside: Type.Optional(doc(Type.Boolean(), 'Substations.')),
    hooked: Type.Optional(Type.Boolean()),
  },
  { description: 'A turbine site, or a substation (`station`).' },
);

export type Site = Static<typeof Site>;

export const CableState = Type.Union([
  Type.Literal('none'),
  Type.Literal('laid'),
  Type.Literal('buried'),
  Type.Literal('damaged'),
]);

export type CableState = Static<typeof CableState>;

export const Cable = Type.Object({
  id: Type.String(),
  child: Type.Optional(doc(Type.String(), 'Array cables: the site at the outer end and the one toward the OSS.')),
  parent: Type.Optional(Type.String()),
  pts: Type.Array(TP2),
  state: CableState,
  laid: Type.Number(),
  buried: Type.Number(),
  live: Type.Boolean(),
  build: Type.Boolean(),
  km: Type.Number(),
  busy: Type.Union([Type.String(), Type.Null()]),
  layFrom: Type.Optional(Type.Number()),
  buryFrom: Type.Optional(Type.Number()),
  exposedSince: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
  guard: Type.Optional(Type.Boolean()),
  guardAsked: Type.Optional(Type.Boolean()),
  repairUntil: Type.Optional(Type.Number()),
  pulledA: Type.Optional(Type.Boolean()),
  surveyed: Type.Optional(Type.Boolean()),
  export: Type.Optional(doc(Type.Boolean(), 'Export cables.')),
  plough: Type.Optional(Type.Boolean()),
  ends: Type.Optional(
    Type.Object({
      a: Type.Boolean(),
      b: Type.Boolean(),
    }),
  ),
  shoreFrac: Type.Optional(Type.Number()),
});

export type Cable = Static<typeof Cable>;

/** An array cable's outer end (a turbine), and the end toward the OSS. */
export const childOf = (c: Cable): string => found(c.child, `the outer end of cable ${c.id}`);

export const parentOf = (c: Cable): string => found(c.parent, `the inner end of cable ${c.id}`);

/** An export cable's two ends: pulled ashore (a), into the OSS (b). */
export const endsOf = (c: Cable): { a: boolean; b: boolean } => found(c.ends, `the ends of export cable ${c.id}`);

/** The share of an export cable laid by the shore pull. */
export const shoreFracOf = (c: Cable): number => found(c.shoreFrac, `the shore pull's share of cable ${c.id}`);

export const AnchorState = Type.Object({
  x: Type.Number(),
  z: Type.Number(),
  depth: Type.Number(),
  chain: Type.Number(),
  phase: Type.Union([Type.Literal('letgo'), Type.Literal('riding'), Type.Literal('weigh')]),
  t: Type.Number(),
  paid: Type.Number(),
  splash: Type.Boolean(),
  from: Type.Optional(Type.Number()),
  pending: Type.Optional(
    doc(
      Type.Object({
        path: Type.Union([Type.Array(TP2), Type.Null()]),
        wp: Type.Number(),
        goal: Type.Union([TP2, Type.Null()]),
        note: Type.String(),
        state: Type.String(),
      }),
      'The route she was given while riding: taken up once the anchor is aweigh.',
    ),
  ),
});

export type AnchorState = Static<typeof AnchorState>;

/** What happens when a vessel reaches the end of her route, as data. */
export const Arrival = doc(
  Type.Union([
    Type.Object({
      kind: Type.Literal('step'),
      berth: Type.Boolean(),
    }),
    Type.Object({
      kind: Type.Literal('standbyBerth'),
    }),
    Type.Object({
      kind: Type.Literal('standbyAnchor'),
    }),
    Type.Object({
      kind: Type.Literal('towWaiting'),
    }),
    Type.Object({
      kind: Type.Literal('towHome'),
    }),
  ]),
  'What happens when a vessel reaches the end of her route, as data.',
);

export type Arrival = Static<typeof Arrival>;

export const TrenchTool = Type.Composite([
  TPose,
  Type.Object({
    down: Type.Number(),
    jetting: Type.Boolean(),
  }),
]);

export type TrenchTool = Static<typeof TrenchTool>;

/** A vessel's body and navigation. Her class (hull, speed...) is content, looked up by `kind`. */
export const Vessel = Type.Object(
  {
    id: Type.String(),
    name: Type.String(),
    kind: doc(Type.String(), 'Vessel class key (content fleet.classes).'),
    role: Type.String(),
    pos: TP2,
    heading: Type.Number(),
    v: doc(Type.Number(), 'Drawn m/s.'),
    path: Type.Union([Type.Array(TP2), Type.Null()]),
    wp: Type.Number(),
    goal: Type.Union([TP2, Type.Null()]),
    hold: doc(Type.Number(), 'Seconds left holding station.'),
    stationary: doc(Type.Boolean(), 'Jacked up: an obstacle, never moves.'),
    hidden: Type.Boolean(),
    onshore: Type.Boolean(),
    surveying: Type.Boolean(),
    state: Type.String(),
    note: Type.String(),
    avoid: doc(Type.Union([Type.String(), Type.Null()]), 'The vessel she is giving way to.'),
    alongside: doc(Type.Union([Type.String(), Type.Null()]), 'Berth ids.'),
    dockTo: Type.Union([Type.String(), Type.Null()]),
    piloted: Type.Boolean(),
    ignore: doc(Type.Union([TP2, Type.Null()]), 'A structure she is working at, not counted as an obstacle.'),
    blocked: Type.Number(),
    replanned: Type.Boolean(),
    slowKn: Type.Optional(doc(Type.Number(), 'A working speed that overrides the service speed while set (kn).')),
    speedK: doc(Type.Number(), 'Eased in waves.'),
    jack: Type.Optional(doc(Type.Number(), 'Jack-ups: legs 0 (afloat) .. 1 (hull up).')),
    anchor: Type.Union([AnchorState, Type.Null()]),
    arrive: Type.Union([Arrival, Type.Null()]),
    attached: Type.Optional(Type.String()),
    working: Type.Boolean(),
    rock: Type.Optional(Type.Number()),
    pipe: Type.Optional(Type.Number()),
    dumping: Type.Optional(Type.Boolean()),
    dumpAt: Type.Optional(Type.Union([TP2, Type.Null()])),
    tool: Type.Optional(Type.Union([TrenchTool, Type.Null()])),
  },
  {
    description: "A vessel's body and navigation. Her class (hull, speed...) is content, looked up by `kind`.",
  },
);

export type Vessel = Static<typeof Vessel>;

export const CrewState = Type.Union([
  Type.Literal('idle'),
  Type.Literal('ready'),
  Type.Literal('blocked'),
  Type.Literal('working'),
  Type.Literal('done'),
]);

export type CrewState = Static<typeof CrewState>;

export const SurveyTarget = Type.Object({
  key: Type.String(),
  kind: Type.Union([Type.Literal('block'), Type.Literal('site'), Type.Literal('cable')]),
  obj: doc(Type.Union([Type.String(), Type.Null()]), 'Site or cable id.'),
  name: Type.String(),
});

export type SurveyTarget = Static<typeof SurveyTarget>;

/** A survey order or programme item, as data. */
export const SurveyJob = Type.Object(
  {
    lines: Type.Array(Type.Tuple([TP2, TP2])),
    rect: Type.Optional(
      Type.Object({
        x0: Type.Number(),
        z0: Type.Number(),
        x1: Type.Number(),
        z1: Type.Number(),
      }),
    ),
    target: Type.Optional(Type.Union([SurveyTarget, Type.Null()])),
  },
  { description: 'A survey order or programme item, as data.' },
);

export type SurveyJob = Static<typeof SurveyJob>;

/** What a crew is on: ids of what she holds, and the job's own books. */
export const Task = Type.Object(
  {
    site: Type.Optional(Type.String()),
    cable: Type.Optional(Type.String()),
    pkg: Type.Optional(Package),
    cost: Type.Optional(Type.Number()),
    breach: Type.Optional(Type.Boolean()),
    pam: Type.Optional(Type.Number()),
    zoneNoted: Type.Optional(Type.Boolean()),
    hose: Type.Optional(Type.String()),
    transfer: Type.Optional(Type.String()),
    survey: Type.Optional(SurveyJob),
    block: Type.Optional(Type.String()),
  },
  { description: "What a crew is on: ids of what she holds, and the job's own books." },
);

export type Task = Static<typeof Task>;

export const CrewStats = Type.Object({
  cost: Type.Number(),
  wow: Type.Number(),
  idleGood: Type.Number(),
  aborts: Type.Number(),
  holds: Type.Number(),
  gos: Type.Number(),
  lostNight: Type.Number(),
  lostWx: Type.Number(),
  fuel: Type.Number(),
  fuelDay: Type.Number(),
});

export type CrewStats = Static<typeof CrewStats>;

export const EtaNow = Type.Object({
  eta: Type.Number(),
  light: Type.Number(),
  weather: Type.Number(),
  vis: Type.Number(),
  day: Type.Number(),
  rain: Type.Number(),
  why: Type.String(),
});

export type EtaNow = Static<typeof EtaNow>;

/** A standing order on one of yours: she GOes by herself once the call reaches `goAt`; below `waitBelow` she waits without calling you (the app's clock reads it); between the two the call is yours. `once`: an armed GO for this call only (a calm-window chip), cleared when she GOes or the call changes (`key`). */
export const StandingOrder = Type.Object(
  {
    goAt: Type.Number(),
    waitBelow: Type.Number(),
    once: Type.Optional(Type.Boolean()),
    key: Type.Optional(doc(Type.String(), 'The call it was armed for (app/time.ts callKey).')),
    notBefore: Type.Optional(
      doc(Type.Number(), 'In force only from this time and before that one: before it she waits without calling you.'),
    ),
    until: Type.Optional(Type.Number()),
  },
  {
    description:
      "A standing order on one of yours: she GOes by herself once the call reaches `goAt`; below `waitBelow` she waits without calling you (the app's clock reads it); between the two the call is yours. `once`: an armed GO for this call only (a calm-window chip), cleared when she GOes or the call changes (`key`).",
  },
);

export type StandingOrder = Static<typeof StandingOrder>;

/** Your direct order, until you release her: hold a position, or go in to port. */
export const Helm = doc(
  Type.Union([
    Type.Object({
      kind: Type.Literal('hold'),
      x: Type.Number(),
      z: Type.Number(),
    }),
    Type.Object({
      kind: Type.Literal('port'),
    }),
  ]),
  'Your direct order, until you release her: hold a position, or go in to port.',
);

export type Helm = Static<typeof Helm>;

/** A vessel's crew and her work (her spread). */
export const Crew = Type.Object(
  {
    id: Type.String(),
    role: Type.String(),
    group: Type.Union([Type.Literal('yours'), Type.Literal('contractors'), Type.Literal('ops')]),
    manual: doc(Type.Boolean(), 'Yours: GOs wait for the player.'),
    threshold: doc(Type.Number(), 'Contractors auto-go at this forecast confidence.'),
    dayRate: Type.Number(),
    onHire: Type.Boolean(),
    onCall: Type.Boolean(),
    joinAt: Type.Union([Type.Number(), Type.Null()]),
    start: Type.String(),
    offHire: Type.Boolean(),
    onshore: Type.Boolean(),
    plan: Type.Array(StepSpec),
    planAt: Type.Optional(doc(Type.Number(), 'A plan given as data: the step of it she planned last.')),
    i: Type.Number(),
    progress: Type.Number(),
    state: CrewState,
    committed: Type.Boolean(),
    decisionPending: Type.Boolean(),
    why: Type.String(),
    task: Type.Union([Task, Type.Null()]),
    cargo: Type.Number(),
    standby: Standby,
    nightRule: Type.Union([Type.Literal('work'), Type.Literal('dawn')]),
    mode: Type.String(),
    eta: Type.Union([EtaNow, Type.Null()]),
    stats: CrewStats,
    wxWait: Type.Number(),
    wxStopped: Type.Boolean(),
    finished: Type.Boolean(),
    queue: doc(Type.Array(Type.String()), 'Her list: site or cable ids, in order.'),
    away: Type.Boolean(),
    fuel: Type.Number(),
    stores: Type.Number(),
    crewT: Type.Number(),
    after: doc(Type.Union([Type.String(), Type.Null()]), 'A job to take up after bunkering or a load.'),
    shelter: Type.Union([
      Type.Object({
        until: Type.Number(),
      }),
      Type.Null(),
    ]),
    shelterAfter: Type.Boolean(),
    held: Type.Union([Type.String(), Type.Null()]),
    pkgDefault: Type.Optional(Package),
    orders: Type.Optional(doc(Type.Array(SurveyJob), 'Survey orders (Sounder).')),
    servePaused: Type.Boolean(),
    alongsideH: Type.Number(),
    fuelWarned: Type.Boolean(),
    mobAsk: Type.Union([
      Type.Object({
        t: Type.Number(),
        stock: Type.Number(),
        sets: Type.Number(),
        ready: Type.Number(),
      }),
      Type.Null(),
    ]),
    blockedT: Type.Number(),
    idleT: Type.Number(),
    stepStartT: Type.Number(),
    arrived: Type.Boolean(),
    bestD: Type.Union([Type.Number(), Type.Null()]),
    bestT: Type.Union([Type.Number(), Type.Null()]),
    pilotTries: Type.Number(),
    order: Type.Optional(doc(Type.Union([StandingOrder, Type.Null()]), 'Her standing order (yours), if any.')),
    helm: Type.Optional(doc(Type.Union([Helm, Type.Null()]), 'Your direct order (the fleet mode), if any.')),
  },
  { description: "A vessel's crew and her work (her spread)." },
);

export type Crew = Static<typeof Crew>;

/** Atlas's jacket barge and its tug. */
export const Tow = Type.Object(
  {
    mode: Type.Union([
      Type.Literal('loading'),
      Type.Literal('port'),
      Type.Literal('out'),
      Type.Literal('waiting'),
      Type.Literal('in'),
      Type.Literal('moored'),
      Type.Literal('back'),
    ]),
    cargo: Type.Number(),
    readyAt: Type.Number(),
    site: Type.Union([Type.String(), Type.Null()]),
    piece: Type.Union([
      Type.Object({
        site: Type.String(),
        kind: Type.Union([Type.Literal('jacket'), Type.Literal('topside')]),
      }),
      Type.Null(),
    ]),
    moor: Type.Union([TPose, Type.Null()]),
    bestD: Type.Union([Type.Number(), Type.Null()]),
    bestT: Type.Union([Type.Number(), Type.Null()]),
  },
  { description: "Atlas's jacket barge and its tug." },
);

export type Tow = Static<typeof Tow>;

export const MarineGroup = Type.Object({
  id: Type.String(),
  sp: Type.String(),
  n: Type.Number(),
  pos: TP2,
  heading: Type.Number(),
  v: Type.Number(),
  depth: Type.Number(),
  wantDepth: Type.Number(),
  mode: Type.String(),
  timer: Type.Number(),
  goal: Type.Union([TP2, Type.Null()]),
  wander: Type.Number(),
  site: Type.Union([Type.String(), Type.Null()]),
  jacket: Type.Boolean(),
  reefAge: Type.Number(),
  surf: Type.Number(),
  breaths: Type.Number(),
  nextBreath: Type.Number(),
  diveLeft: Type.Number(),
  fear: Type.Union([
    Type.Object({
      x: Type.Number(),
      z: Type.Number(),
      r: Type.Number(),
      until: Type.Number(),
    }),
    Type.Null(),
  ]),
  dose: Type.Object({
    pile: Type.Number(),
    e: Type.Number(),
  }),
  harm: Type.Object({
    tts: Type.Boolean(),
    pts: Type.Boolean(),
  }),
  rl: doc(Type.Number(), 'The level it hears now (dB).'),
  disturbed: Type.Boolean(),
  cool: Type.Number(),
  prey: Type.Union([Type.String(), Type.Null()]),
  hunter: Type.Union([Type.String(), Type.Null()]),
  rider: Type.Union([Type.String(), Type.Null()]),
  events: doc(
    Type.Array(
      Type.Object({
        type: Type.String(),
      }),
    ),
    'Brief surface moments (the first six; the view hears them on the bus: `marine.surface`).',
  ),
  phase: Type.Number(),
});

export type MarineGroup = Static<typeof MarineGroup>;

export const ClockState = Type.Object({
  t: Type.Number(),
});

export type ClockState = Static<typeof ClockState>;

export const WeatherIssue = Type.Object({
  issued: Type.Number(),
});

export type WeatherIssue = Static<typeof WeatherIssue>;

export const WindDial = Type.Object({
  from: Type.Number(),
  fixed: Type.Union([Type.Number(), Type.Null()]),
  stability: Type.String(),
});

export type WindDial = Static<typeof WindDial>;

export const FarmState = Type.Object({
  total: Type.Number(),
  free: Type.Number(),
  loss: Type.Number(),
  ti: Type.Number(),
  old: Type.Number(),
  new: Type.Number(),
  wakeKey: Type.String(),
});

export type FarmState = Static<typeof FarmState>;

export const MarineBooks = Type.Object({
  now: Type.Number(),
  nextId: Type.Number(),
  harm: Type.Record(
    Type.String(),
    Type.Object({
      tts: Type.Number(),
      pts: Type.Number(),
    }),
  ),
});

export type MarineBooks = Static<typeof MarineBooks>;

export interface Coverage {
  cov: Uint8Array;
  version: number;
}

/** The state of every random stream (saved, so a load continues exactly). */
export const RngStates = doc(
  Type.Record(Type.String(), Type.Number()),
  'The state of every random stream (saved, so a load continues exactly).',
);

export type RngStates = Static<typeof RngStates>;

export { CurtainKind, Package } from './schemas';

export type { P2, Pose } from '../../kernel';

export const SITE = component('site', Site);

export const CABLE = component('cable', Cable);

export const VESSEL = component('vessel', Vessel);

export const CREW = component('crew', Crew);

export const TOW = component('tow', Tow);

export const MARINE = component('marine', MarineGroup);

export const CLOCK = resource('clock', ClockState, () => ({ t: 0 }));

export const WEATHER = resource('weather', WeatherIssue, () => ({ issued: 0 }));

export const WIND = resource('wind', WindDial, () => ({ from: 240, fixed: null, stability: 'neutral' }));

export const FARM = resource('farm', FarmState, () => ({
  total: 0,
  free: 0,
  loss: 0,
  ti: 0,
  old: 0,
  new: 0,
  wakeKey: '',
}));

export const MARINE_BOOKS = resource('marineBooks', MarineBooks, () => ({ now: 0, nextId: 0, harm: {} }));

export const RNG = resource('rng', RngStates, () => ({}));

const coverageCodec: ResourceCodec<Coverage> = {
  encode: (c) => ({ n: c.cov.length, rle: rle(c.cov), version: c.version }),
  decode: (d) => {
    if (!isJsonObject(d) || !isNumber(d.n) || !isString(d.rle) || !isNumber(d.version))
      throw new Error('the survey coverage in this save is not { n, rle, version }');

    return { cov: unrle(d.rle, new Uint8Array(d.n)), version: d.version };
  },
};

export const SURVEY = resource<Coverage>('survey', undefined, { codec: coverageCodec });
