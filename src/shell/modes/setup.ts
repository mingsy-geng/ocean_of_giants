// A way to play taken up on the app, once (app.ts, applyMode): whether a call holds the clock, its panels and
// its set-up on the game. A fresh game waits for the start, so the start card can switch the way to play in place.
import { books } from '../../game/owf/construct/helpers';
import { menuAddress, modsTail } from '../../game/owf/ui/address';
import { autopilot } from '../../game/owf/session/autopilot';
import { lookup } from '../../kernel';
import type { App } from '../app';
import type { Loading } from '../loading';
import { PACK_SCENARIOS, packSeason } from '../../game/owf/develop';
import { draw, html, icon } from '../../present/ui/kit';
import { go } from '../../present/ui/dom';

/** The way to play taken up, from its registry entry (ways.ts: the game's, or a mod's): what holds the
 *  clock, its panels, its set-up. The command desk keeps the storm watch on; the fleet takes every vessel and
 *  folds the board; the Watch plans the first watch. Operating: the Control Room, the Ops desk and the mornings. */
export function takeUpMode(app: App, fresh: boolean): void {
  const { mode, hud } = app,
    way = app.present.modes.get(mode) ?? app.present.modes.get('classic');

  if (!way) return;
  app.time.holds = way.holds;

  for (const p of way.panels()) hud.add(p.def, p.before);
  hud.root.classList.add(`mode-${mode}`); // (a mode's stylesheet can rearrange the HUD)
  way.setup?.(app, fresh);
}

/** The operating scenarios, by ?season=: the full year (the default), the summer campaign,
 *  the first winter. */
export const SEASONS = { summer: 'operate-summer', winter: 'operate-winter' } as const;

/**
 * The scenario a fresh game is built from: operating is a year of the finished farm (or, by ?season=, its summer
 * campaign or its first winter), the rest the build. So choosing to operate, or to leave it, starts the game again
 * (App.chooseMode).
 */
/** The scenario a fresh game is built from, and the farm's size. */
export interface ScenarioChoice {
  scenario?: string;
  rings: number;
}

export function scenarioFor(app: App): ScenarioChoice {
  const q = new URLSearchParams(location.search),
    season = q.get('season') ?? '',
    pack = q.get('pack');

  // a farm from a build pack: operating, the farm built (in the season asked for); else its campaign. The way to
  // play decides, so a pack never mixes the build's HUD with a built farm.
  if ((pack === 'check' || pack === 'build') && app.content.scenarios[PACK_SCENARIOS.build]) {
    if (app.mode !== 'operate') return { scenario: PACK_SCENARIOS.build, rings: 3 };
    const s = season === 'summer' || season === 'winter' ? packSeason(season) : PACK_SCENARIOS.check;

    return { scenario: app.content.scenarios[s] ? s : PACK_SCENARIOS.check, rings: 3 };
  }

  return app.mode === 'operate'
    ? { scenario: lookup(SEASONS, season) ?? 'operate-year', rings: 3 }
    : { rings: app.rings };
}

/** (dev: ?at=H) Run H hours ahead before the curtain goes up: the calls answered by the auto-pilot, the mornings
 *  on the way planned by the desk. */
export async function jumpAhead(app: App, end: number, L: Loading): Promise<void> {
  const g = app.game;

  // (a build stops at its end, as the clock does: past it the day rates would run on after the report card's total)
  while (g.t < end - 1e-6 && (app.time.afterDone || !books(g).done)) {
    autopilot(g, 0.6, (id) => app.time.acknowledge(id), false);
    app.morning?.deskSigns();
    g.advance(Math.min(0.25, end - g.t));

    if (Math.floor(g.t) % 24 === 0 && g.t % 1 < 0.25) {
      L.set(0.84 + (0.08 * g.t) / end, `Running ahead to hour ${end}… day ${Math.floor(g.t / 24) + 1}`);
      await L.paint();
    }
  }
}

/** What the loading screen says while a fresh game is made. */
export const loadingFor = (app: App): string =>
  app.mode === 'operate'
    ? 'Drawing a year of Cornish weather, its air and the GB market…'
    : 'Forecasting 220 days of North Sea weather…';

/** A way to play chosen on the start card, put in the address (so a reload keeps it) without reloading. */
export function modeInUrl(mode: string): void {
  const q = new URLSearchParams(location.search);
  q.set('mode', mode);
  history.replaceState(history.state, '', `?${q}`);
}

/** A way back to the Chart Room (or the main menu) when the 3D game shows a farm from a build pack (only when
 *  the pack loaded: without it the game is the reference farm). */
export function packBanner(loaded: boolean): void {
  const pack = new URLSearchParams(location.search).get('pack');

  if (!pack || !loaded) return;

  // (a pre-designed farm from the main menu goes back there)
  const q = new URLSearchParams(location.search),
    preset = q.has('farm'),
    a = document.createElement('a');

  const to = preset ? menuAddress() : `?mode=develop${modsTail()}`;

  a.href = to;
  a.id = 'to-chartroom';
  // in this page, as every in-game link goes: the shell swaps the activity, no reload (a
  // middle-click still opens a tab)
  a.addEventListener('click', (e) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    go(to);
  });
  draw(
    a,
    preset
      ? html`${icon('main-menu')} Main menu`
      : html`${icon('back')} ${pack === 'check' && !q.has('built') ? 'Back to the Chart Room (the 3D check)' : 'The Chart Room'}`,
  );
  a.style.cssText =
    'position:fixed;right:14px;bottom:calc(300px * var(--k, 1));z-index:4;background:var(--highlight);color:var(--on-fill);border:2px solid var(--ink);border-radius:10px;padding:3px 12px;font:700 13px var(--font-body);text-decoration:none;box-shadow:0 2px 0 var(--ink)';
  document.body.appendChild(a);
}
