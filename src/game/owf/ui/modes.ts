// The panels each way to play adds to the HUD (ui/context.ts, PLAY_MODES): the command desk's desk and storm
// logbook; the fleet's rings, command card and alerts; the Watch's planning table, strip and handover report. Classic
// adds none: the HUD alone. Operating adds the Control Room, in the board's place, the Ops desk and the morning plan's card. They are
// added to the HUD once the way to play is taken up (app.ts, applyMode), so the start card can switch it in place.
import { panelDef, type PanelDef, type PanelsMadeBy } from '../../../present/ui/hud';
import type { BuiltinMode } from '../../../present/ui/context';
import { makeDesk } from './panels/desk';
import { makeStormLog } from './panels/stormlog';
import { makeFleet } from './panels/fleet';
import { makeWatch } from './panels/watch';
import { makeControlRoom } from './panels/controlroom';
import { makeOpsDesk } from './panels/opsdesk';
import { makeMorning } from './panels/morning';
import { makeSeasonBoard } from './panels/season';
import { html, type View } from '../../../present/ui/kit';

/** The ways to play's panels, by id. */
const MODE_PANELS = {
  desk: makeDesk,
  stormlog: makeStormLog,
  fleet: makeFleet,
  watch: makeWatch,
  controlRoom: makeControlRoom,
  opsDesk: makeOpsDesk,
  morning: makeMorning,
  seasonBoard: makeSeasonBoard,
};

declare module '../../../present/ui/hud' {
  // the ways to play's panels' kinds: what their makers return
  interface HudPanels extends PanelsMadeBy<typeof MODE_PANELS> {}
}

const def = (id: keyof typeof MODE_PANELS): PanelDef => panelDef(id, MODE_PANELS[id]);

/** A way to play's panels, each with the panel it stacks under (none: on top of the others). */
export function modePanels(mode: BuiltinMode): { def: PanelDef; before?: string }[] {
  if (mode === 'command') return [{ def: def('desk'), before: 'card' }, { def: def('stormlog') }];

  if (mode === 'fleet') return [{ def: def('fleet'), before: 'card' }];

  if (mode === 'watch') return [{ def: def('watch'), before: 'storm' }];

  if (mode === 'operate')
    return [
      { def: def('controlRoom'), before: 'storm' },
      { def: def('opsDesk'), before: 'storm' },
      { def: def('morning') },
      { def: def('seasonBoard') },
    ];

  return [];
}

/** The built-in ways to play, as the start card offers them: their names and what they are (the
 *  `owf.modes` plugin registers them, shell/modes/ways.ts). */
export const WAY_TEXT = {
  classic: {
    label: 'Classic',
    blurb:
      'Call by call: each call holds the clock; you command Sea Giant and Anvil, the contractors go by themselves at 70%.',
  },
  command: {
    label: 'Command desk',
    blurb:
      'Command by exception: each call priced both ways, storms watched and revised, standing orders, calm windows to arm a GO for, and a logbook after every storm.',
  },
  fleet: {
    label: 'Fleet',
    blurb:
      'Real-time control of every vessel, as in StarCraft: box-select, control groups, right-click orders, hold and port. Calls queue as alerts while the clock runs on.',
  },
  watch: {
    label: 'The Watch',
    blurb:
      'Plan by the 12-hour watch, as the marine coordinator: each crew works or stands down, from when, at what confidence, against the forecast fan. Sign it, watch the sea play it out, read the handover report, plan again.',
  },
  operate: {
    label: 'Operate (a year)',
    blurb:
      'The farm built and exporting, from 1 October for a year off Cornwall. The sea sets the windows, the wind what waiting costs, the market when stopping is free. Five classes of fault, and parts that wear; you plan the mornings that need you, the Ops desk the rest by your standing orders. Read the report card.',
  },
} satisfies Record<BuiltinMode, { label: string; blurb: string }>;

/** The keys, by the way to play (the fleet's letters are its command card's). */
export const WAY_KEYS = {
  classic: html`<kbd>Space</kbd> play/pause · <kbd>1</kbd>–<kbd>5</kbd> speed (1 min, ⅛, ¼, 1, 4 h a second) · <kbd>T</kbd> turns (then <kbd>Space</kbd> is +1 day) · <kbd>G</kbd> GO · <kbd>W</kbd> wait · <kbd>L</kbd> look · <kbd>V</kbd> next vessel · <kbd>U</kbd> <kbd>K</kbd> <kbd>N</kbd> <kbd>Y</kbd> lenses · <kbd>B</kbd> fold the board · <kbd>I</kbd> tags · <kbd>Tab</kbd> chart (<kbd>X</kbd> its grid) · <kbd>Esc</kbd> close · <kbd>M</kbd> mute · <kbd>J</kbd> music · <kbd>F11</kbd> full screen · <kbd>H</kbd> help<br>
      Drag to pan, right-drag to orbit, wheel to zoom; double-click a vessel to follow her; click a turbine for its SCADA reading (and, under the wake lens, its wake alone). With the Survey lens on, <kbd>Ctrl</kbd>+drag a box on the sea.`,
  command: html`<kbd>Space</kbd> play/pause · <kbd>1</kbd>–<kbd>5</kbd> speed · <kbd>T</kbd> turns · <kbd>G</kbd> GO · <kbd>W</kbd> wait · <kbd>C</kbd> fold the desk · <kbd>L</kbd> look · <kbd>V</kbd> next vessel · <kbd>U</kbd> <kbd>K</kbd> <kbd>N</kbd> <kbd>Y</kbd> lenses · <kbd>B</kbd> fold the board · <kbd>I</kbd> tags · <kbd>Tab</kbd> chart (<kbd>X</kbd> its grid) · <kbd>Esc</kbd> close · <kbd>M</kbd> mute · <kbd>J</kbd> music · <kbd>F11</kbd> full screen · <kbd>H</kbd> help<br>
      Drag to pan, right-drag to orbit, wheel to zoom; double-click a vessel to follow her; click a turbine for its SCADA reading (and, under the wake lens, its wake alone). With the Survey lens on, <kbd>Ctrl</kbd>+drag a box on the sea.`,
  watch: html`<b>Planning:</b> per crew, <b>Work</b> or <b>Stand down</b>, her GO floor (− +) and her start (◀ ▶). <b>Drag</b> her bars: right to start her later, past the handover to stand her down; drag a later job left to make it her next. Right-click a site on the sea: its jobs · <kbd>Enter</kbd> sign the watch plan · <kbd>B</kbd> fold the table<br>
      <b>The watch:</b> <kbd>Space</kbd> pause · <kbd>1</kbd>–<kbd>5</kbd> speed · only a storm call stops it · <b>Handover:</b> <kbd>Enter</kbd> plan the next watch · <kbd>Tab</kbd> chart (<kbd>X</kbd> its grid) · <kbd>H</kbd> help`,
  operate: html`<kbd>Space</kbd> play/pause · <kbd>1</kbd>–<kbd>5</kbd> speed (¼, 1, 4, 12, 24 h a second) · <kbd>R</kbd> the report card (the crises, the warranty card) · <kbd>S</kbd> the season board (the cables' survey, the fleet's charters) · <kbd>B</kbd> fold the Control Room · <kbd>V</kbd> next vessel · <kbd>L</kbd> look · <kbd>K</kbd> wakes · <kbd>Tab</kbd> chart (<kbd>X</kbd> its grid) · <kbd>M</kbd> mute · <kbd>F11</kbd> full screen · <kbd>H</kbd> help<br>
      Hover a turbine on the farm strip for what it is doing and losing; click it to look. Drag to pan, right-drag to orbit, wheel to zoom.`,
  fleet: html`<kbd>Space</kbd> play/pause · <kbd>+</kbd> <kbd>−</kbd> speed · click, <kbd>Shift</kbd>-click, <kbd>Ctrl</kbd>+drag a box, <kbd>Ctrl</kbd>-click her class · <kbd>Ctrl</kbd>+<kbd>1</kbd>–<kbd>9</kbd> set a group, <kbd>1</kbd>–<kbd>9</kbd> recall (twice: look) · right-click a site: its job (<kbd>Shift</kbd>: queue it); the sea: hold there<br>
      <kbd>G</kbd> GO · <kbd>W</kbd> wait · <kbd>S</kbd> hold · <kbd>R</kbd> port · <kbd>E</kbd> release · <kbd>A</kbd> auto · storm <kbd>I</kbd> in, <kbd>O</kbd> ride · <kbd>,</kbd> newest alert · <kbd>.</kbd> next call · drag, the arrows or the window's edge pan, right-drag orbits · <kbd>Tab</kbd> chart (<kbd>X</kbd> its grid) · <kbd>H</kbd> help`,
} satisfies Record<BuiltinMode, View>;
