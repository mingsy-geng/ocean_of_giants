// The UI adapter: the built-in panels, registered in the HUD's stacking order, and the HUD.
import { panelDef, type PanelRegistry, type PanelsMadeBy } from '../../../present/ui/hud';
import { makeTags } from './tags';
import { makeRibbon } from './panels/ribbon';
import { makeLog, makeRadio } from './panels/radio';
import { makeCard } from './card';
import { makeTurbineCard } from './panels/turbinecard';
import { makeBoard } from './board';
import { makeLegend } from './panels/legend';
import { makeChartPanel } from './chartpanel';
import { makeStorm } from './panels/storm';
import { makeHelp, makeReport } from './panels/help';
import { makeSaves, makeSettings, makeSoundMenu } from './panels/menus';
import { makeWakeMenu } from './panels/wakes';
import { makeWhy } from './panels/why';
import { makeSiteMenu } from './panels/sitemenu';
import { makeOpsReport } from './panels/opsreport';

/** The built-in panels by id, in the HUD's stacking order. */
const BUILTIN = {
  tags: makeTags,
  ribbon: makeRibbon,
  radio: makeRadio,
  card: makeCard,
  turbineCard: makeTurbineCard,
  board: makeBoard,
  legend: makeLegend,
  chart: makeChartPanel,
  storm: makeStorm,
  report: makeReport,
  log: makeLog,
  settings: makeSettings,
  wakeMenu: makeWakeMenu,
  saves: makeSaves,
  audioMenu: makeSoundMenu,
  help: makeHelp,
  why: makeWhy,
  siteMenu: makeSiteMenu,
  opsReport: makeOpsReport,
};

declare module '../../../present/ui/hud' {
  // the built-in panels' kinds: what their makers return
  interface HudPanels extends PanelsMadeBy<typeof BUILTIN> {}
}

/** Register the built-in panels, in the HUD's stacking order (the `owf.ui` app plugin). */
export function registerBuiltinPanels(panels: PanelRegistry): void {
  // SAFETY: BUILTIN is an object literal: its own keys are exactly its ids
  for (const id of Object.keys(BUILTIN) as (keyof typeof BUILTIN)[]) panels.add(id, panelDef(id, BUILTIN[id]));
}

export { Hud, panelDef, type HudPanels, type Panel, type PanelDef, type PanelRegistry } from '../../../present/ui/hud';

export { modePanels } from './modes';

export type {
  UiContext,
  UiApp,
  UiAudio,
  UiCamera,
  UiTime,
  UiView,
  UiSlotInfo,
  UiFleet,
  UiWatch,
  UiMorning,
  WatchOrder,
  WatchReport,
  WatchSegment,
  FleetAlert,
  FleetAction,
  PlayMode,
  ArtStyle,
  LensName,
  Lenses,
} from '../../../present/ui/context';

export { ART_STYLES, LENS_NAMES, PLAY_MODES } from '../../../present/ui/context';

export type { Board } from './board';

export type { MorningPanel } from './panels/morning';

export type { SeasonBoard } from './panels/season';

export type { UnitCard } from './card';

export type { TurbineCard } from './panels/turbinecard';

export type { Tags } from './tags';

export type { ChartPanel } from './chartpanel';

export type { SiteMenu } from './panels/sitemenu';

export type { Desk } from './panels/desk';

export type { WatchPanel } from './panels/watch';

export type { ControlRoom } from './panels/controlroom';

export { views as cameraViews } from './chartpanel';

export { crewStatus, nameOf, taskName } from './status';

export * from './watch-plan';

export { mount } from '../../../present/ui/dom';

export { applyTheme } from '../../../present/theme/theme';

export { ChartRoom } from '../chartroom/room';

export type { RoomHost } from '../chartroom/model';
