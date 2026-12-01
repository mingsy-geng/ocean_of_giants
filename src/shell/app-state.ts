// The view and the clock as you left them, saved with the game (SaveFile.app) and read back on load. A save comes
// from outside (a slot, a file), so reading it keeps only what checks out; whatever is missing stays as the app has it.
// Each part is checked against its schema.
import { Type, type Static } from '@sinclair/typebox';
import { TJsonObject, conforms, type Json } from '../kernel';
import { ART_STYLES, LENS_NAMES, PLAY_MODES, type ArtStyle, type Lenses, type PlayMode } from '../game/owf/ui';
import { VESSEL } from '../libs/maritime/components';
import type { AnySave } from '../game/owf/session/session-save';
import type { App } from './app';

export type AppState = {
  /** The way to play. */
  mode: PlayMode;
  style: ArtStyle;
  camera: { mode: '3d' | 'chart'; x: number; z: number; dist: number; yaw: number; pitch: number; width: number };
  lens: Lenses;
  sel: string | null;
  speed: number;
  timeMode: 'real' | 'turn';
};

const oneOf = <T extends string>(words: readonly T[]) => Type.Union(words.map((w) => Type.Literal(w)));

/** The parts of a saved app state, each as a schema (a part that fails is left out). */
export const AppStateParts = {
  mode: oneOf(PLAY_MODES),
  style: oneOf(ART_STYLES),
  camera: Type.Object({
    mode: oneOf(['3d', 'chart'] as const),
    x: Type.Number(),
    z: Type.Number(),
    dist: Type.Number(),
    yaw: Type.Number(),
    pitch: Type.Number(),
    width: Type.Number(),
  }),
  lens: Type.Partial(
    Type.Object({ under: Type.Boolean(), wake: Type.Boolean(), noise: Type.Boolean(), survey: Type.Boolean() }),
  ),
  sel: Type.String(),
  speed: Type.Number(),
  timeMode: oneOf(['real', 'turn'] as const),
};

/** The parts of a saved app state that are what they should be. */
export function readAppState(j: Json): Partial<AppState> {
  const out: Partial<AppState> = {},
    P = AppStateParts;

  if (!conforms(TJsonObject, j)) return out;

  if (conforms(P.style, j.style)) out.style = j.style;

  if (conforms(P.mode, j.mode)) out.mode = j.mode;

  if (conforms(P.camera, j.camera)) {
    const { mode, x, z, dist, yaw, pitch, width } = j.camera;
    out.camera = { mode, x, z, dist, yaw, pitch, width };
  }

  if (conforms(P.lens, j.lens)) {
    const L: Static<typeof P.lens> = j.lens;
    const lens: Lenses = { under: false, wake: false, noise: false, survey: false };

    for (const k of LENS_NAMES) lens[k] = L[k] ?? false;
    out.lens = lens;
  }

  if (conforms(P.sel, j.sel)) out.sel = j.sel;

  if (conforms(P.speed, j.speed)) out.speed = j.speed;

  if (conforms(P.timeMode, j.timeMode)) out.timeMode = j.timeMode;

  return out;
}

/** The view as a save keeps it: the way to play, the look, the camera, the lenses, the
 *  selection, the clock's speed and mode. */
export function appStateOf(app: App): AppState {
  const c = app.camera,
    chart = c.mode === 'chart',
    tg = chart ? c.chart.goal.target : c.goal.target;

  return {
    mode: app.mode,
    style: app.style,
    camera: {
      mode: c.mode,
      x: tg.x,
      z: tg.z,
      dist: c.goal.dist,
      yaw: c.goal.yaw,
      pitch: c.goal.pitch,
      width: c.chart.goal.width,
    },
    lens: { ...app.lens },
    sel: app.sel,
    speed: app.time.speed,
    timeMode: app.time.mode,
  };
}

/** A loaded save's view put back, the clock paused, and a word of what was loaded. */
export function restoreAppState(app: App, snap: AnySave): void {
  const A = readAppState(snap.app),
    c = A.camera;

  app.hud.get('help')?.hide();

  if (c) {
    if (c.mode === 'chart') app.camera.chartAt(c.x, c.z, c.width);
    else app.camera.jumpTo(c.x, c.z, { dist: c.dist, yaw: c.yaw, pitch: c.pitch });
  }

  if (A.lens) for (const k of LENS_NAMES) if (A.lens[k] && !app.lens[k]) app.setLens(k);

  if (A.sel && app.game.store.get(A.sel, VESSEL)) app.select(A.sel, false);

  if (A.speed != null) app.time.speed = A.speed;

  if (A.timeMode) app.time.setMode(A.timeMode);
  app.time.paused = true;
  setTimeout(
    () =>
      app.toast(
        `Loaded: ${snap.summary?.clock ?? ''}, ${snap.summary?.live ?? 0} of ${snap.summary?.sites ?? 0} turbines live. Space to play`,
        4000,
      ),
    600,
  );
}
