// What the UI is given: the game to read (through sim/queries), commands to dispatch,
// and narrow handles on the clock, the camera, the 3D view, the sound and the app's own actions. The UI imports
// none of render, audio or app: the app hands it these, so a panel can be written, tested or replaced on its own,
// and a later engine can provide the same handles.
import type { Json, ResultOf } from '../../kernel';
import type { CaptainDef } from '../../game/owf/content';
import type { Crew } from '../../libs/maritime/components';
import type { SimCommandResults, SimCommands } from '../../game/owf/session/commands';
import type { SimContext } from '../../libs/maritime/context';
import type { Bar, BoatPlan, MorningView } from '../../game/owf/queries';
import type { View } from './kit';
import type { WakePrefs } from '../theme/wakes';
import type { Moisture, WakeVisibility } from '../../libs/maritime/env/moisture';

export const ART_STYLES = ['A', 'B', 'C'] as const;

export type ArtStyle = (typeof ART_STYLES)[number];

/**
 * The ways to play: classic (call by call), the command desk (priced
 * calls, the storm watch, standing orders, calm windows, the storm's logbook) and the fleet (real-time control of every
 * vessel: selection, control groups, direct orders; calls don't hold the clock) and the Watch (plan every crew's next
 * 12 hours against the forecast, sign, watch it play out, read the handover report). And operate: the finished
 * farm for a year (a scenario of its own: choosing it starts the game again).
 */
export const PLAY_MODES = ['classic', 'command', 'fleet', 'watch', 'operate'] as const;

/** The ways to play the game ships (the `owf.modes` plugin registers them). */
export type BuiltinMode = (typeof PLAY_MODES)[number];

/** A way to play: one the game ships, or one a mod registers (`app.present.modes`). */
export type PlayMode = BuiltinMode | (string & {});

/** A thing that wants your attention, newest first. */
export interface FleetAlert {
  key: string;
  /** Game hours when it came up. */
  t: number;
  text: string;
  kind: 'call' | 'storm' | 'warn' | 'bad' | 'info';
  crew: string | null;
}

/** What the selection can be told to do (the command card). */
export type FleetAction = 'go' | 'wait' | 'hold' | 'port' | 'release' | 'auto' | 'stormIn' | 'stormRide';

/** The selection, the control groups and the alerts, as the UI sees them. */
export interface UiFleet {
  readonly selection: readonly string[];
  readonly groups: Readonly<Record<string, readonly string[]>>;
  /** The box being dragged on screen (CSS px), or null. */
  readonly marquee: { x0: number; y0: number; x1: number; y1: number } | null;
  readonly alerts: readonly FleetAlert[];
  /** Real seconds left before the storm call's defaults are taken (it doesn't hold the clock here), or null. */
  readonly stormDeadline: number | null;
  select(ids: readonly string[], add?: boolean): void;
  act(action: FleetAction): void;
  /** Jump to an alert (its vessel), or the newest. */
  jump(key?: string): void;
}

/** A crew's orders for one watch: work or stand down, her GO floor, and from when (hours in). */
export interface WatchOrder {
  work: boolean;
  goAt: number;
  from: number;
}

/** A stretch of what a crew did, recorded as the watch ran. */
export interface WatchSegment {
  t0: number;
  t1: number;
  chip: 'work' | 'transit' | 'away' | 'wait' | 'stby' | 'call';
  label: string;
}

/** The handover report: each crew's plan against what she did, and the sea against its forecast. */
export interface WatchReport {
  n: number;
  start: number;
  end: number;
  crews: {
    id: string;
    name: string;
    order: WatchOrder;
    planned: readonly Bar[];
    actual: readonly WatchSegment[];
    cost: number;
    plannedWorkH: number;
    workH: number;
    wowH: number;
    blockedH: number;
    aborts: number;
    holds: number;
    gos: number;
  }[];
  cost: number;
  /** The forecast as signed (median and band of Hs) and the sea as it came, hourly. */
  fan: readonly { t: number; hs: number; h10: number; h90: number }[];
  real: readonly { t: number; hs: number }[];
}

/** The watch in hand, as the UI sees it. */
export interface UiWatch {
  readonly phase: 'plan' | 'run' | 'report';
  readonly n: number;
  readonly start: number;
  readonly end: number;
  readonly plan: Readonly<Record<string, WatchOrder>>;
  readonly report: WatchReport | null;
  /** The crews the plan covers (yours: every vessel but the Ops desk's), in the board's order. */
  crews(): readonly string[];
  set(crew: string, change: Partial<WatchOrder>): void;
  sign(): void;
  /** From the handover to planning the next watch. */
  next(): void;
}

/** The morning plan, as the UI sees it. */
export interface UiMorning {
  /** A morning waiting for your plan (the clock stopped there), with the desk's proposal; null between them. */
  readonly open: MorningView | null;
  /** The quiet mornings are skipped (the desk signs them), or every morning stops for you. */
  skipQuiet: boolean;
  /** Quiet mornings the desk has signed since you last planned one. */
  readonly skipped: number;
  /** Sign the day's plan: the boats go by it, and the clock runs on to the next morning that needs you. */
  sign(plan: { boats: Record<string, BoatPlan>; skip: string[] }): void;
}

export const LENS_NAMES = ['under', 'wake', 'noise', 'survey'] as const;

export type LensName = (typeof LENS_NAMES)[number];

export type Lenses = Record<LensName, boolean>;

/** The clock (app/time.ts). */
export interface UiTime {
  readonly mode: 'real' | 'turn';
  readonly paused: boolean;
  readonly autoPaused: boolean;
  readonly speed: number;
  readonly tempoNote: string;
  autoPause: boolean;
  adaptive: boolean;
  readonly speeds: readonly number[];
  readonly speedLabels: readonly string[];
  togglePause(): void;
  request(hours: number): void;
  setSpeed(i: number): void;
  setMode(m: 'real' | 'turn'): void;
  unanswered(): Crew[];
  acknowledge(id?: string | null): void;
  /** Whether a call holds the clock (not in the fleet mode). */
  readonly holdsClock: boolean;
}

/** A view to jump the camera to. */
export interface CameraGoal {
  dist?: number;
  yaw?: number;
  pitch?: number;
  to3d?: boolean;
}

/** The camera, as the UI sees it. */
export interface UiCamera {
  readonly mode: '3d' | 'chart';
  /** How far the view reaches: the chart's width, or the orbit's distance. */
  readonly reach: number;
  readonly dist: number;
  readonly chartWidth: number;
  readonly focus: { x: number; z: number };
  readonly position: { x: number; y: number; z: number };
  following: string | false;
  /** Where a world point is on screen (CSS px), or null behind the camera or off screen. */
  project(x: number, y: number, z: number): { x: number; y: number } | null;
  jumpTo(x: number, z: number, goal?: CameraGoal): void;
  chartAt(x: number, z: number, width?: number): void;
  setMode(mode: '3d' | 'chart'): void;
}

/** The 3D view, as the UI sees it. */
export interface UiView {
  readonly night: number;
  /** A vessel's hull roll now (rad), for the card's wheelhouse window. */
  roll(id: string): number;
  /** Show the whole seabed (dev). */
  revealAll: boolean;
  /** The turbines' 3D wakes: how the wake lens draws them (its style, colours, opacity) and whether the weather's
   *  show without it; set whole, kept between games. */
  wakePrefs: WakePrefs;
  /** The air's moisture now and how visible it makes the farm's wakes (no moisture under the sea, or before the
   *  first frame; nothing seen while the weather's wakes are off). */
  readonly wakeAir: { moisture: Moisture | null; seen: WakeVisibility };
  /** The turbine selected by its site id (its SCADA card open; under the wake lens its wake drawn alone), or null;
   *  set to select one (a vessel's selection goes) or none. */
  selectedSite: string | null;
}

/** The sound, as the UI sees it. */
export interface UiAudio {
  readonly channels: readonly string[];
  readonly vol: Readonly<Record<string, number>>;
  readonly muted: boolean;
  readonly musicOn: boolean;
  /** The captain on the air now, if any. */
  readonly speaker: string | null;
  setVolume(channel: string, v: number): void;
  voiceLevel(): number;
}

/** A saved game in a slot. */
export interface UiSlotInfo {
  clock: string;
  live: number;
  sites: number;
  cost: number;
  /** An operating farm's earnings (its save says so, not a build's cost). */
  revenue?: number;
  seed: number;
  savedAt: string;
}

/** The app's state and actions the UI uses. */
export interface UiApp {
  /** The way to play, and the fleet mode's handles (null in the others). */
  readonly mode: PlayMode;
  readonly fleet: UiFleet | null;
  readonly watch: UiWatch | null;
  /** The morning plan's handle (operating; null in the other ways to play). */
  readonly morning: UiMorning | null;
  readonly seed: number;
  readonly rings: number;
  readonly style: ArtStyle;
  /** The game is on screen (not booting or jumping ahead). */
  readonly ready: boolean;
  readonly sel: string | null;
  readonly lens: Readonly<Lenses>;
  autosaveOn: boolean;
  /** Each captain's last line, and the last one said on the radio. */
  readonly lastLine: Readonly<Record<string, string>>;
  readonly lastSaid: { who: string; text: string; when: string; t: number } | null;
  readonly captains: Readonly<Record<string, CaptainDef>>;
  select(id: string | null, voice?: boolean): void;
  lookAt(id?: string): void;
  setLens(name: LensName | 'sea' | (string & {})): void;
  /** The lenses plugins add (render.lenses): each by its name, its label, and whether it is on. */
  pluginLenses(): { id: string; label: string; on: boolean }[];
  go(id?: string): void;
  wait(id?: string): void;
  answerStorm(): void;
  /** The report card: the campaign's, or the year's. */
  report(): void;
  start(): void;
  restart(seed: number, rings?: number, play?: boolean, mode?: PlayMode): void;
  /** The way to play, switched in place on the start card: false once it is taken up (then it takes a restart). */
  chooseMode(mode: PlayMode): boolean;
  /** The ways to play registered (the game's and mods'), as the start card offers them. */
  ways(): { id: string; label: string; blurb: string; keys: View | string }[];
  setStyle(s: ArtStyle): void;
  /** The skin worn, and wearing another. */
  readonly skin: string;
  /** The activity's life: a panel's window listeners take it. */
  readonly life: AbortController;
  /** Wear another skin (resolved once it is on). */
  setSkin(id: string): Promise<void>;
  toggleMute(): void;
  toggleMusic(): void;
  /** The chart's hex grid shows (the player's setting). */
  readonly hexGrid: boolean;
  /** Show or hide the chart's hex grid (the X key; the chart panel's Grid button). */
  toggleHexGrid(): void;
  saveGame(slot: string): void;
  loadGame(slot: string): void;
  exportGame(): void;
  importGame(): void;
  slotInfo(slot: string): UiSlotInfo | null;
  deleteSlot(slot: string): void;
  say(id: string, event: string): void;
}

export interface UiContext {
  /** The game now (a load may swap it). */
  game(): SimContext;
  dispatch<K extends keyof SimCommands>(type: K, payload: SimCommands[K]): ResultOf<SimCommandResults, K>;
  /** A named query on the game (what agents and studies read: `crews`, `summary`, a mod's own). */
  query(name: string, args?: Json): Json;
  readonly time: UiTime;
  readonly camera: UiCamera;
  readonly view: UiView;
  readonly audio: UiAudio;
  readonly app: UiApp;
}
