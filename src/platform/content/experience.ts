// Experiences (docs/architecture.md section 11): what the same build runs besides the game. An
// experience is a manifest (public/data/experiences/<id>.json) naming its packs, its activity (an address), its time
// model and input, its skin and its entry: the game itself, a sandbox (the world and the editors, no goals, the clock
// yours), a guided demo (beats as data, played by a director; in kiosk mode with no game interface, an attract loop
// and a reset when idle), or a batch study (headless: a scenario over seeds and variants, with a policy in the
// player's place, to a CSV).
import { Type, type Static } from '@sinclair/typebox';
import { TJson, doc } from '../../kernel';
import { packFile } from './folders';

/** When a beat's cut ends: a crew at a step (and hours into it), a query's value passing a test, an event, hours. */
export const BeatCondition = Type.Union([
  Type.Object({
    crew: doc(Type.String(), "A crew's vessel id ('fiv', 'wtiv')."),
    step: doc(Type.String(), "The step she is at ('load', 'pile.drive', 'tower', 'blade1')."),
    into: Type.Optional(doc(Type.Number(), 'And this many hours into it.')),
  }),
  Type.Object({
    query: Type.String(),
    args: Type.Optional(TJson),
    pointer: Type.Optional(Type.String()),
    test: doc(TJson, '{ eq, ne, gt, gte, lt, lte, truthy }'),
  }),
  Type.Object({ event: doc(Type.String(), 'An event of the sim.') }),
  Type.Object({ hours: doc(Type.Number(), 'This many game hours.') }),
]);

export type BeatCondition = Static<typeof BeatCondition>;

/** Where the camera looks: a place ('farm', 'quay', 'oss', 'landfall', 'vessel:<id>', 'turbine': Sea Giant's). */
export const BeatCamera = Type.Object({
  at: Type.String(),
  dx: Type.Optional(Type.Number()),
  dz: Type.Optional(Type.Number()),
  y: Type.Optional(doc(Type.Number(), "The target's height (m): a lift's height, say.")),
  dist: Type.Optional(Type.Number()),
  yaw: Type.Optional(Type.Number()),
  pitch: Type.Optional(Type.Number()),
  follow: Type.Optional(doc(Type.Boolean(), "Keep the vessel in view ('vessel:<id>' only).")),
});

export const Beat = Type.Object({
  id: Type.String(),
  caption: Type.Optional(doc(Type.String(), 'What the screen says.')),
  say: Type.Optional(doc(Type.String(), 'Narration: what is said (spoken from public/voice/demo/<id>.mp3).')),
  cut: Type.Optional(doc(BeatCondition, 'Fast-forward, unseen, until this holds; then cut to the beat.')),
  camera: Type.Optional(BeatCamera),
  lens: Type.Optional(doc(Type.Array(Type.String()), 'The lenses on: under, wake, noise, survey (none: the sea).')),
  seconds: doc(Type.Number(), 'How long the beat plays (real seconds).'),
  rate: Type.Optional(doc(Type.Number(), 'Game hours a real second while it plays (0: the clock held).')),
  orbit: Type.Optional(doc(Type.Number(), "The camera's turn (radians a second).")),
  zoom: Type.Optional(doc(Type.Number(), "The camera's pull back (metres a second; negative: in).")),
  hud: Type.Optional(
    doc(Type.Union([Type.Literal('none'), Type.Literal('play')]), 'The game interface (a kiosk: none).'),
  ),
  wait: Type.Optional(doc(Type.Literal('click'), 'Pause at its end for a click (not in a kiosk).')),
});

export type Beat = Static<typeof Beat>;

/** A study's variant: a strategy, as the commands given at the start. */
export const StudyVariant = Type.Object({
  id: Type.String(),
  about: Type.Optional(Type.String()),
  commands: doc(Type.Array(Type.Object({ type: Type.String(), payload: TJson })), 'Commands given at the start.'),
});

export const Study = Type.Object({
  scenario: Type.String(),
  rings: Type.Optional(Type.Number()),
  seeds: Type.Object({ from: Type.Number(), count: Type.Number() }),
  variants: Type.Array(StudyVariant),
  mods: Type.Optional(doc(Type.Array(Type.String()), "Mods to load (a policy mod in the player's place).")),
  auto: Type.Optional(
    doc(Type.Number(), "The dev autopilot answers the calls (GO at this chance): the player's place."),
  ),
  until: Type.Optional(doc(BeatCondition, "When a run ends (default: the scenario's report card done).")),
  measure: doc(
    Type.Array(Type.Object({ name: Type.String(), query: Type.String(), pointer: Type.Optional(Type.String()) })),
    'The columns: a query and a JSON pointer in its answer.',
  ),
  out: doc(Type.String(), "The CSV, from the project's root (studies/<id>.csv)."),
});

export type Study = Static<typeof Study>;

export const Experience = Type.Object({
  id: Type.String(),
  name: Type.String(),
  about: Type.Optional(Type.String()),
  kind: Type.Union([Type.Literal('game'), Type.Literal('sandbox'), Type.Literal('demo'), Type.Literal('study')]),
  address: Type.Optional(doc(Type.String(), "The activity's address (`?mode=classic&seed=7`); the packs by &mods=.")),
  skin: Type.Optional(Type.String()),
  auto: Type.Optional(doc(Type.Number(), 'The dev autopilot answers the calls (GO at this chance).')),
  kiosk: Type.Optional(
    Type.Object({
      idle_s: doc(Type.Number(), 'After a visitor touches it: start again when idle this long (s).'),
      pause_s: doc(Type.Number(), 'At the end: start again after this long (s), the attract loop.'),
      title: Type.Optional(Type.String()),
    }),
  ),
  beats: Type.Optional(Type.Array(Beat)),
  study: Type.Optional(Study),
});

export type Experience = Static<typeof Experience>;

/** Where an experience's manifest is: the game's (`<id>`) or a mod's (`<mod>:<id>`). */
export function experienceUrl(id: string): string {
  const m = /^(?:([a-z0-9][a-z0-9.-]*):)?([a-z0-9-]+)$/.exec(id);

  if (!m?.[2]) throw new Error(`there is no experience called “${id}”`);

  return m[1] ? packFile('mods', `${m[1]}/experiences/${m[2]}.json`) : packFile('experiences', `${m[2]}.json`);
}
