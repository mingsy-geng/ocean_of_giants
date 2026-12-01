// The ways to play as an app plugin, `owf.modes` (docs/architecture.md section 5): each a registry entry
// (`app.present.modes`) saying what holds the clock, the panels it adds to the HUD and its set-up on the game. The
// game's five are registered here; a mod's app hook may add its own (`app.present.modes.add`), and the start card
// offers it beside them.
import { WAY_KEYS, WAY_TEXT, modePanels } from '../../game/owf/ui/modes';
import { yearEnd } from '../../game/owf/queries';
import type { PanelDef } from '../../game/owf/ui';
import type { Registry } from '../../kernel';
import type { View } from '../../present/ui/kit';
import { PLAY_MODES } from '../../present/ui/context';
import type { App } from '../app';
import { FleetControl } from './fleet';
import { MorningControl } from './morning';
import { WatchControl } from './watch';

export interface WayToPlay {
  label: string;
  blurb: string;
  /** Its keys, for the start card (a string is shown as text). */
  keys: View | string;
  /** What holds the clock: every call, only a storm's, or none. */
  holds: 'all' | 'storm' | 'none';
  /** The panels it adds to the HUD, each with the one it stacks under. */
  panels(): { def: PanelDef; before?: string }[];
  /** Its set-up on the game, once it is taken up (`fresh`: a new game, at its start). */
  setup?(app: App, fresh: boolean): void;
}

/** A way as the start card offers it. */
export interface WayText {
  id: string;
  label: string;
  blurb: string;
  keys: View | string;
}

/** The ways registered, as the start card offers them. */
export const waysOf = (modes: Registry<WayToPlay>): WayText[] =>
  modes.entries().map(([id, w]) => ({ id, label: w.label, blurb: w.blurb, keys: w.keys }));

/** The way the address names, if it is registered (a mod's), else the one already chosen. */
export function askedWay(params: URLSearchParams, modes: Registry<WayToPlay>, chosen: string): string {
  const asked = params.get('mode') ?? '';

  return modes.has(asked) ? asked : chosen;
}

/** The game's own set-ups, by way. */
const SETUPS: Partial<Record<(typeof PLAY_MODES)[number], (app: App, fresh: boolean) => void>> = {
  command(app, fresh) {
    if (fresh) app.game.commands.dispatch('setStormWatch', { on: true });
  },
  // the build's books closed, the year runs on, and the mornings that need you hold the clock
  operate(app) {
    app.time.afterDone = true;
    app.time.stopAt = yearEnd(app.game);
    app.morning = new MorningControl(app);
    app.morning.setup();
  },
  watch(app, fresh) {
    app.watch = new WatchControl(app);
    app.watch.setup(fresh);
  },
  fleet(app, fresh) {
    app.fleet = new FleetControl(app);
    app.fleet.setup(fresh);
    const board = app.hud.get('board');

    if (board && !board.folded()) board.toggleFold();
  },
};

const HOLDS = { classic: 'all', command: 'all', fleet: 'none', watch: 'storm', operate: 'none' } as const;

/** The game's ways to play, as registry entries. */
export const BUILTIN_WAYS: [string, WayToPlay][] = PLAY_MODES.map((id) => [
  id,
  {
    ...WAY_TEXT[id],
    keys: WAY_KEYS[id],
    holds: HOLDS[id],
    panels: () => modePanels(id),
    setup: SETUPS[id],
  },
]);
