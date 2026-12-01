// The capture director's script as data (public/data/capture/<id>.json; `?capture=<id>`, played by
// shell/capture/demo.ts one fixed frame at a time for the video, tools/capture.mjs): the experiences' beats
// (experience.ts) in frames rather than seconds, with what a deterministic edit needs besides: calls held and
// answered on a frame, the captains' lines, the art style, the sun held at an hour. Its conditions are the
// experiences' and the capture's own.
import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../kernel';
import { BeatCondition } from './experience';
import { packFile } from './folders';

/** When a cut ends: an experience's condition (an event: seen since the capture began), or the capture's own. */
export const CaptureCondition = Type.Union([
  BeatCondition,
  Type.Object({
    call: doc(Type.String(), "A crew's call is waiting ('fiv')."),
    notStep: Type.Optional(doc(Type.String(), 'For a step other than this one.')),
  }),
  Type.Object({ stormCall: doc(Type.Literal(true), 'The storm call is waiting.') }),
  Type.Object({
    hsAbove: doc(Type.Number(), 'The sea (Hs, m) is above this.'),
    byDay: Type.Optional(doc(Type.Boolean(), 'And it is day (06:30 to 19:00).')),
  }),
  Type.Object({ hour: doc(Type.Tuple([Type.Number(), Type.Number()]), 'The hour of the day is in [from, to).') }),
  Type.Object({
    movedOn: doc(Type.String(), 'The crew whose site (her task now) is done to `stage`, and she has gone on.'),
    stage: Type.Number(),
  }),
]);

export type CaptureCondition = Static<typeof CaptureCondition>;

/** A step of a beat's cut (the clock run, unseen): until a condition, into a crew's step, or held for daylight. */
export const CaptureCut = Type.Union([
  Type.Object({
    until: CaptureCondition,
    max: Type.Optional(doc(Type.Number(), 'At most this many game hours (default 960).')),
  }),
  Type.Object({
    into: doc(
      Type.Object({ crew: Type.String(), step: Type.String(), hours: Type.Optional(Type.Number()) }),
      'To the crew at her step, then this many hours into it (or to its end).',
    ),
  }),
  Type.Object({
    dayLift: doc(Type.String(), 'Her call held so that her first blade goes up by day (tried on copies of the game).'),
  }),
]);

export type CaptureCut = Static<typeof CaptureCut>;

/** Where the camera is cut to. */
export const CaptureShot = Type.Object({
  at: doc(
    Type.String(),
    "'view:farm' (a camera view: its place, distance and angles), 'vessel:<id>', 'site:<id>', 'turbine' (the one a beat remembered), 'firstPower' (the first to export), 'landfall-from:<id>' (between a vessel and the landfall)",
  ),
  dx: Type.Optional(Type.Number()),
  dz: Type.Optional(Type.Number()),
  y: Type.Optional(doc(Type.Number(), "The target's height (m); else the sea's, or the seabed's under water.")),
  dist: Type.Optional(Type.Number()),
  yaw: Type.Optional(Type.Number()),
  pitch: Type.Optional(Type.Number()),
  follow: Type.Optional(doc(Type.Boolean(), "Keep the vessel in view ('vessel:<id>' only).")),
});

export type CaptureShot = Static<typeof CaptureShot>;

/** A captain's line, for the edit's radio (its portrait, its subtitle). */
const Voice = Type.Object({ crew: Type.String(), event: Type.String(), n: doc(Type.Number(), 'Which of her lines.') });

const Hud = Type.Union([Type.Literal('full'), Type.Literal('play'), Type.Literal('clean')], {
  description: 'full: the HUD with the board open; play: the board folded; clean: no HUD.',
});

const Style = Type.Union([Type.Literal('A'), Type.Literal('B'), Type.Literal('C')]);

/** What happens on a frame of a beat (before the clock runs that frame). */
export const CaptureAction = Type.Object({
  frame: doc(Type.Number(), "The beat's frame (from 0)."),
  run: Type.Optional(doc(Type.Number(), 'From now, game hours a frame.')),
  orbit: Type.Optional(doc(Type.Number(), "From now, the camera's turn a frame (radians).")),
  voice: Type.Optional(Voice),
  go: Type.Optional(doc(Type.String(), 'Her call answered GO (and no longer held).')),
  answerStorm: Type.Optional(doc(Type.Literal(true), 'The storm call answered (its defaults).')),
  lens: Type.Optional(Type.Array(Type.String())),
  camera: Type.Optional(CaptureShot),
  hud: Type.Optional(Hud),
  style: Type.Optional(Style),
});

export type CaptureAction = Static<typeof CaptureAction>;

/** A beat: its cut (in order: the calls held, the clock run to its moment), how it is shown, and its frames. */
export const CaptureBeat = Type.Object({
  id: Type.String(),
  note: Type.Optional(doc(Type.String(), 'What it shows (for the edit).')),
  hold: Type.Optional(doc(Type.Array(Type.String()), "Crews whose calls are held (until a frame's `go`).")),
  holdStorm: Type.Optional(doc(Type.Literal(true), "The storm call held (until a frame's `answerStorm`).")),
  cut: Type.Optional(Type.Array(CaptureCut)),
  skipAtNight: Type.Optional(doc(Type.Literal(true), 'At night after its cut: one frame, the last shot held.')),
  hour: Type.Optional(doc(Type.Union([Type.Number(), Type.Null()]), 'The sun held at this hour (null: its own).')),
  style: Type.Optional(Style),
  lens: Type.Optional(doc(Type.Array(Type.String()), 'The lenses on (none: the sea).')),
  hud: Type.Optional(Hud),
  select: Type.Optional(doc(Type.Union([Type.String(), Type.Null()]), 'The vessel selected (null: none).')),
  chart: Type.Optional(doc(Type.Literal(true), 'The camera to the chart of the whole project.')),
  remember: Type.Optional(doc(Type.Literal('turbine'), "Sea Giant's site now, as 'turbine' for the shots after.")),
  voice: Type.Optional(Voice),
  toast: Type.Optional(Type.Object({ text: doc(Type.String(), "{firstPower}: that site's name."), ms: Type.Number() })),
  camera: Type.Optional(CaptureShot),
  summary: Type.Optional(doc(Type.Literal(true), "A marker with the report's numbers (the edit's closing card).")),
  frames: doc(Type.Number(), 'How many frames it plays.'),
  endOn: Type.Optional(doc(Type.String(), 'Or until this event has been seen (since the capture began).')),
  run: doc(Type.Number(), 'Game hours a frame (0: the clock held).'),
  orbit: doc(Type.Number(), "The camera's turn a frame (radians)."),
  zoom: Type.Optional(doc(Type.Number(), "The camera's pull back a frame (m; negative: in).")),
  at: Type.Optional(Type.Array(CaptureAction)),
});

export type CaptureBeat = Static<typeof CaptureBeat>;

export const CaptureScript = Type.Object({
  id: Type.String(),
  about: Type.Optional(Type.String()),
  fps: Type.Number(),
  beats: Type.Array(CaptureBeat),
});

export type CaptureScript = Static<typeof CaptureScript>;

/** A capture script's address (public/data/capture/<id>.json). */
export function captureUrl(id: string): string {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`there is no capture script called “${id}”`);

  return packFile('capture', `${id}.json`);
}
