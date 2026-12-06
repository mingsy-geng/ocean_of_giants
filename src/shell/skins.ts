// Which skin the player wears: `?skin=` first, then their setting (saved with the player's settings, not
// the game), then the default (Instrument); every page applies it as it boots, and Settings switches it live.
import { fromJSON } from '../kernel';
import { SKINS, applySkin, loadSkin, wornSkin } from '../present/theme/skin';

/** A skin's name (a mod's: its id). */
export const skinName = (id: string): string => SKINS.find((s) => s.id === id)?.name ?? id;

import { applyTheme } from '../present/theme/theme';
import type { Content } from '../game/owf/content';
import { Settings, webStorage } from './persistence';
import { PACK_DIRS, packFile } from '../platform/content';

const SKIN_SETTING = 'skin';

/** The skin a player wears who never chose one. (Paper, the stylesheet's own, is still what a skin that won't load
 *  falls back to.) */
export const DEFAULT_SKIN = 'instrument';

/** A skin the game ships, or a mod's (`mod:<id>`, its pack in mods/<id>/). */
const known = (id: string | null): string | null =>
  id && (SKINS.some((s) => s.id === id) || /^mod:[a-z0-9][a-z0-9.-]*$/.test(id)) ? id : null;

/** The skin to wear on this page. */
export const chosenSkin = (params: URLSearchParams, settings: Settings): string =>
  known(params.get('skin')) ?? known(settings.get(SKIN_SETTING)) ?? DEFAULT_SKIN;

/** A skin's file (a dev server answers a missing one with the page itself: no skin). */
const read = async (url: string) => {
  const r = await fetch(url);

  if (!r.ok || (r.headers.get('content-type') ?? '').includes('text/html')) throw new Error(`no skin file at ${url}`);

  return fromJSON(await r.text());
};

/** Whether the server has a file (a dev server answers a missing one with the page itself). */
const has = async (url: string): Promise<boolean> => {
  const r = await fetch(url);

  return r.ok && !(r.headers.get('content-type') ?? '').includes('text/html');
};

/** Where a mod's skin is: its pack (mods/<id>/), or in development, a module not promoted yet, its scratch folder
 *  (mods/.scratch/<id>/, module.scaffold's), so its author can wear it (`ui.skin { id: 'mod:<id>' }`) before
 *  mods.promote. */
async function located(id: string): Promise<string> {
  const m = id.startsWith('mod:') ? id.slice('mod:'.length) : null;

  if (!import.meta.env.DEV || !m || m.startsWith('.') || (await has(packFile('mods', `${m}/pack.json`)))) return id;

  return (await has(packFile('mods', `.scratch/${m}/pack.json`))) ? `mod:.scratch/${m}` : id;
}

/** Wear a skin (and remember it when `remember`); the paper skin is the stylesheet's own, so it needs no fetch to
 *  start with, but switching back to it clears what another skin set. */
export async function wearSkin(id: string, settings: Settings | null = null): Promise<void> {
  applySkin(await loadSkin(read, PACK_DIRS.skins, await located(id)));
  settings?.set(SKIN_SETTING, id);
}

/** As a page boots: wear the chosen skin. Returns its id. Paper is the stylesheet's own, so a page that wears
 *  nothing else needs no fetch; but the shell swaps activities in place, so the last one's skin may still be on (its
 *  stylesheets, fonts and icons: the shell clears only the tokens), and paper chosen must take it off. */
export async function wearChosen(params: URLSearchParams): Promise<string> {
  const settings = new Settings(webStorage(() => localStorage)),
    id = chosenSkin(params, settings);

  // a skin that won't load (a mod's gone): paper, and forgotten, rather than a page that won't open
  try {
    if (id !== 'paper' || wornSkin() !== 'paper') await wearSkin(id);
  } catch (e) {
    console.warn(`the skin '${id}' would not load: paper instead`, e);

    if (settings.get(SKIN_SETTING) === id) settings.set(SKIN_SETTING, 'paper');
    await wearSkin('paper');

    return 'paper';
  }

  return id;
}

/** Wear another skin on the running page, now (the panels, the canvases and the 3D chart follow), and
 *  remember it; a pack's theme goes back over it. (The main menu, the Chart Room and the 3D game's Settings.) */
export async function switchSkin(id: string, settings: Settings, content: Content): Promise<void> {
  await wearSkin(id, settings);
  applyTheme(content.extra.theme);
}

/** The player's settings in this browser (the skin among them). */
export const playerSettings = (): Settings => new Settings(webStorage(() => localStorage));
