// Every player and AI intent, as typed, serializable commands. The handlers are
// registered by the phase that owns them (construct/commands.ts).

import { Type, type Static } from '@sinclair/typebox';
import { TJson, doc } from '../../../kernel/schema';
import { WarningAct } from '../operate/wear';
import { BoatPlan, ServiceOrder } from '../operate/state';
import { GoSource } from '../../../libs/maritime/events';
import { Helm, Package, StandingOrder } from '../../../libs/maritime/components';
import { DeskOrders, Standby, StoryName } from '../content';

/** A summer campaign's setting, by key. */
export const CampaignSetting = doc(
  Type.Union([
    Type.Object({
      key: Type.Union([Type.Literal('serviceStart'), Type.Literal('drones')]),
      value: Type.Number(),
    }),
    Type.Object({
      key: Type.Literal('serviceOrder'),
      value: ServiceOrder,
    }),
    Type.Object({
      key: Type.Union([
        Type.Literal('serviceCheap'),
        Type.Literal('fly'),
        Type.Literal('safe'),
        Type.Literal('survey'),
        Type.Literal('rock'),
      ]),
      value: Type.Boolean(),
    }),
    Type.Object({
      key: Type.Literal('repairAt'),
      value: Type.Number(),
    }),
  ]),
  "A summer campaign's setting, by key.",
);

export type CampaignSetting = Static<typeof CampaignSetting>;

/** A JSON Patch operation (RFC 6902) on a content key. */
export const PatchOpSchema = Type.Union([
  Type.Object({ op: Type.Union([Type.Literal('add'), Type.Literal('replace')]), path: Type.String(), value: TJson }),
  Type.Object({ op: Type.Literal('remove'), path: Type.String() }),
  Type.Object({ op: Type.Literal('test'), path: Type.String(), value: TJson }),
]);

export const SimCommands = Type.Object({
  'edit.apply': doc(
    Type.Object({
      target: doc(
        Type.String(),
        "What is edited: a content key ('rules', 'fleet') or a map or scenario by id ('maps/north-sea-east').",
      ),
      ops: Type.Array(PatchOpSchema),
      label: Type.Optional(doc(Type.String(), "The edit's name in the history ('move berth C').")),
      by: Type.Optional(doc(Type.String(), 'Who edits: the designer, an agent, a pack.')),
    }),
    "An editor's edit: a JSON Patch on a content key or one of its maps or scenarios (paths within the target), checked against its schema; its inverse comes back for undo. Logged, so a replay makes it at the same tick.",
  ),
  'state.patch': doc(
    Type.Object({
      ops: Type.Array(PatchOpSchema),
      by: Type.Optional(doc(Type.String(), 'Who writes: a debugger, an agent.')),
    }),
    "Write the store's plain data: a JSON Patch on /entities/<id>/<component>/... or /resources/<name>/... (add or remove /entities/<id> spawns or despawns), each value checked against its key's schema. The `direct` level's write; logged.",
  ),
  'plugin.command': doc(
    Type.Object({
      name: doc(Type.String(), "The command's name, as its plugin registered it (reg.commands)."),
      args: Type.Optional(doc(TJson, 'Its arguments (checked against its schema).')),
    }),
    "A command a plugin adds (a mod's own), by name: its arguments checked against its schema. Logged.",
  ),
  'systems.set': doc(
    Type.Object({ id: Type.String(), on: Type.Boolean() }),
    "Switch one of the sim's systems on or off (the schedule's id). The `direct` level's switch; logged.",
  ),
  'content.patch': doc(
    Type.Object({
      key: doc(Type.String(), 'The content key (rules, fleet, maps...).'),
      ops: Type.Array(PatchOpSchema),
      by: Type.Optional(doc(Type.String(), 'Who edits: an editor, an agent, a pack.')),
    }),
    'Edit the content: a JSON Patch on one key, checked against its schema; the game rebuilds what it derived from it.',
  ),
  go: doc(
    Type.Object({
      crew: Type.String(),
      source: Type.Optional(GoSource),
    }),
    "GO on a crew's waiting call.",
  ),
  withdrawGo: doc(
    Type.Object({
      crew: Type.String(),
    }),
    'Take a GO back before the step starts: she waits for your call again.',
  ),
  order: doc(
    Type.Object({
      crew: Type.String(),
      site: Type.String(),
      mode: Type.Union([Type.Literal('next'), Type.Literal('queue')]),
    }),
    "Order a crew to a site: next (now if she hasn't started) or to the end of her list; the same again cancels.",
  ),
  unqueue: doc(
    Type.Object({
      crew: Type.String(),
      target: Type.String(),
    }),
    'Take a target off her list.',
  ),
  mobilise: doc(
    Type.Object({
      crew: Type.String(),
    }),
    'Put one of yours on hire now: they wait alongside, off hire (no day rate), until you mobilise them.',
  ),
  answerNotice: doc(
    Type.Object({
      key: doc(Type.String(), "The notice's key (the store's notices resource lists those open)."),
      action: doc(Type.String(), "One of the notice's actions, by id (a mobilise call's 'mobilise')."),
    }),
    'Answer a notice (a call that waits for you, as the radio shows it): a vessel to mobilise, a guard over an exposed cable, a standing order for those to come. It goes once answered.',
  ),
  setStormChoice: doc(
    Type.Object({
      crew: Type.String(),
      choice: Type.Union([Type.Literal('in'), Type.Literal('ride')]),
    }),
    "Under a storm call, the answer for one crew on it (the call's `choices` name them; each starts at its default, 'in' if the storm passes her limit): 'in' (break off and shelter) or 'ride' (ride it out). answerStorm sends the call.",
  ),
  answerStorm: doc(
    Type.Record(Type.String(), Type.Never()),
    "Send the storm call as it stands (each crew's choice): those sent in break off, keeping what is done, and shelter until the storm has passed. A call not sent by the time the storm comes is sent then, as it stands.",
  ),
  orderSurvey: doc(
    Type.Object({
      x0: Type.Number(),
      z0: Type.Number(),
      x1: Type.Number(),
      z1: Type.Number(),
    }),
    'A survey of a box on the sea, for Sounder.',
  ),
  setPackage: doc(
    Type.Object({
      crew: Type.String(),
      pkg: Type.Partial(Package),
      toDefault: Type.Optional(Type.Boolean()),
    }),
    "Change the mitigation package: this pile's (if she has one in hand) or her default for the next.",
  ),
  packageAsDefault: doc(
    Type.Object({
      crew: Type.String(),
    }),
    "This pile's package becomes her default from the next pile.",
  ),
  setThreshold: doc(
    Type.Object({
      crew: Type.String(),
      threshold: doc(Type.Number(), 'A share, 0 to 1 (kept within it).'),
    }),
    "A contractor's own GO: she goes by herself at this forecast confidence or better.",
  ),
  setManual: doc(
    Type.Object({
      crew: Type.String(),
      manual: Type.Boolean(),
    }),
    'Take a contractor over (manual) or hand her back.',
  ),
  setNightRule: doc(
    Type.Object({
      crew: Type.String(),
      rule: Type.Union([Type.Literal('work'), Type.Literal('dawn')]),
    }),
    "Her critical steps at night: 'work' through it, or wait for 'dawn'.",
  ),
  setStandby: doc(
    Type.Object({
      crew: Type.String(),
      standby: Standby,
    }),
    'Where she waits when idle.',
  ),
  setGranularity: doc(
    Type.Object({
      granularity: Type.Union([Type.Literal('task'), Type.Literal('lift')]),
    }),
    "How much a GO covers: the 'task' (her critical steps to the end of it) or one 'lift' (each critical step its own GO).",
  ),
  setWind: doc(
    Type.Object({
      from: Type.Optional(doc(Type.Number(), 'Where the wind blows from (degrees).')),
      fixed: Type.Optional(
        doc(Type.Union([Type.Number(), Type.Null()]), 'The wind at the hub held at this (m/s); null: the weather.'),
      ),
      stability: Type.Optional(
        doc(Type.String(), "The air's stability, for the wakes' turbulence: stable, neutral or unstable."),
      ),
    }),
    "The wind dial, for the farm's wakes and yield (what the farm makes: the store's farm resource, the wake lens): its direction, a fixed speed, the air's stability. It moves no weather: the crews' sea and their holds keep the forecast's. In operations the direction follows the year's weather again as it runs.",
  ),
  setOrder: doc(
    Type.Object({
      crew: Type.String(),
      order: Type.Union([StandingOrder, Type.Null()]),
    }),
    'One of yours GOes by herself at or above goAt (null: no standing order).',
  ),
  setStormWatch: doc(
    Type.Object({
      on: Type.Boolean(),
    }),
    'Keep reading the forecast after a storm call, revising it.',
  ),
  helm: doc(
    Type.Object({
      crew: Type.String(),
      helm: Type.Union([Helm, Type.Null()]),
    }),
    'Hold a position, go in to port, or (null) back to her work.',
  ),
  setDeskOrder: doc(
    Type.Object({
      key: Type.KeyOf(DeskOrders),
      value: Type.Union([Type.Number(), Type.Boolean()]),
    }),
    "The Ops desk's standing orders: one of them set.",
  ),
  setDayPlanning: doc(
    Type.Object({
      on: Type.Boolean(),
    }),
    'You plan each morning (the boats wait for it), or the desk plans every day.',
  ),
  signDay: doc(
    Type.Object({
      boats: Type.Record(Type.String(), BoatPlan),
      skip: Type.Array(Type.String()),
      by: Type.Union([Type.Literal('desk'), Type.Literal('you')]),
    }),
    "The day's plan signed: each boat's turbines (or held in port) and floor; turbines kept off.",
  ),
  setStoryteller: doc(
    Type.Object({
      name: StoryName,
    }),
    "The storyteller's personality.",
  ),
  warning: doc(
    Type.Object({
      id: Type.String(),
      act: WarningAct,
    }),
    'What you do about a warning.',
  ),
  setMonitoring: doc(
    Type.Object({
      cms: Type.Optional(Type.Boolean()),
      sensitivity: Type.Optional(Type.Union([Type.Literal('sensitive'), Type.Literal('calibrated')])),
    }),
    'The condition monitoring: fitted or not, and its sensitivity.',
  ),
  setSpares: doc(
    Type.Object({
      part: Type.String(),
      n: Type.Number(),
    }),
    "How many of a large part (or 'small': kits) the shelf keeps.",
  ),
  bookJackup: doc(
    Type.Record(Type.String(), Type.Never()),
    'Book the jack-up now, for the large replacements waiting.',
  ),
  setCampaign: doc(
    CampaignSetting,
    "A summer campaign's setting: the service's start (game hours), order and cheap hours; the drones' start and whether they fly; the blade category to repair at (0: none); erosion-safe mode.",
  ),
  hireTechs: doc(
    Type.Object({
      n: Type.Number(),
      from: Type.Number(),
      to: Type.Number(),
      boat: Type.Optional(Type.Boolean()),
    }),
    "Book the summer's contractors: how many (0: cancel a hire not begun), from when to when.",
  ),
  setCharter: doc(
    Type.Object({
      vessel: Type.String(),
      season: Type.Union([Type.Literal('winter'), Type.Literal('summer')]),
      on: Type.Boolean(),
    }),
    'Charter a vessel, by her id (sov: Beacon; swath: Petrel), for a season or not: it takes effect after her notice.',
  ),
});

export type SimCommands = Static<typeof SimCommands>;

/** What a command's handler adds to its result (ResultOf in engine/commands.ts makes each addition optional). */
export const SimCommandResults = Type.Object(
  {
    'state.patch': doc(Type.Object({ inverse: Type.Array(PatchOpSchema) }), 'The ops that undo the write.'),
    'edit.apply': doc(
      Type.Object({ inverse: Type.Array(PatchOpSchema), revision: Type.Number() }),
      "The edit's inverse (the ops that undo it, within the target) and the content's revision after it.",
    ),
    order: doc(
      Type.Object({
        now: Type.Boolean(),
        already: Type.Boolean(),
        cancelled: Type.Boolean(),
        kind: Type.String(),
        pos: Type.Number(),
      }),
      'Where the order put the site on her list: now, already hers, cancelled (the same order again), or queued.',
    ),
    orderSurvey: Type.Object({
      lines: Type.Number(),
    }),
    setPackage: doc(
      Type.Object({
        curtain: Type.String(),
      }),
      'The curtain her package now has, by name.',
    ),
  },
  {
    description:
      "What a command's handler adds to its result (ResultOf in engine/commands.ts makes each addition optional).",
  },
);

export type SimCommandResults = Static<typeof SimCommandResults>;
