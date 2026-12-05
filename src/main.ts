// Ocean of Giants, the browser entry. The page is the shell (shell/shell.ts): it loads the
// content packs (the core pack and any mods named in ?mods=), then mounts the main menu (no ?mode=: shell/menu.ts),
// the Chart Room's app (?mode=develop: shell/develop.ts) or the 3D app (shell/app.ts), and swaps them in place as
// the address changes, with no reload.
import { loadPacks, type Content } from './game/owf/content';
import { App } from './shell/app';
import { DevelopApp, PACK_KEY } from './shell/develop';
import { MenuApp } from './shell/menu';
import { addPackScenarios, readBuildPack, type PackJson } from './game/owf/develop';
import { loadingScreen, type Loading } from './shell/loading';
import { Shell, type Activity } from './shell/shell';
import type { OwfSession } from './game/owf/session/session';
import { books } from './game/owf/construct/helpers';
import { beforeOf, startMods } from './shell/mod-manager';
import { fromJSON, toJSON, type Json } from './kernel';
import { SaveSlots, webStorage } from './shell/persistence';
import { draggableWindows } from './present/ui/drag';
import { fullScreenKey } from './present/ui/fullscreen';
import { openBridge, pageHost } from './shell/agent-page';
import { bootExperience } from './shell/experience';
import { WORKSPACE_KEY, WORKSPACE_MOD, workspaceFile } from './editor/workspace';
import { useFolders, PACK_DIRS, packFile } from './platform/content';

/** The page's own life (what lives as long as the page: the shell, the windows' grips). */
declare global {
  interface Window {
    /** The page's shell (the tests and the console). */
    oogShell?: Shell;
  }
}

const page = new AbortController();

/** The activity an address names, mounted with the content (the shell swaps them in place). */
async function mountFor(
  params: URLSearchParams,
  base: Content,
  loading: Loading,
  carried: OwfSession | null,
): Promise<Activity> {
  const mode = params.get('mode');
  const mods = [...new Set((params.get('mods') ?? '').split(',').filter(Boolean))];
  // (a build pack adds its scenarios to the content: each 3D game takes its own copy)
  const content = structuredClone(base);

  useFolders(content.assets); // where its packs keep their portraits, art, music and voices

  // the main menu: Develop, Construct or Operate
  if (!mode) {
    const m = new MenuApp(content, loading, params);
    await m.boot();

    return m;
  }

  // the early phases are the Chart Room's: no 3D world until the 3D check or FID
  if (mode === 'develop') {
    const d = new DevelopApp(content, params, loading, await startMods(mods.filter((m) => m !== WORKSPACE_MOD)));
    await d.boot();

    return d;
  }

  // a build pack: the player's own farm from the Chart Room (to check in 3D or to build), or (&farm=) one of
  // the pre-designed farms the main menu offers (public/data/farms/). A load plays the farm its save carries.
  const staged = params.has('load') ? new SaveSlots(webStorage(() => sessionStorage)).peek() : null,
    pack = staged ? (staged.farm ? readBuildPack(staged.farm.pack) : null) : await packOf(params);

  if (staged?.farm && !pack) throw new Error('the saved game’s farm is damaged');

  if (pack)
    try {
      addPackScenarios(content, pack);
    } catch (e) {
      throw new Error(`the farm’s file is damaged (${e instanceof Error ? e.message : String(e)})`, { cause: e });
    }

  // the mods' built code, imported (not bundled); each knows the content before it, for its unload
  const started = await startMods(mods.filter((m) => m !== WORKSPACE_MOD));

  for (const m of started)
    m.before = beforeOf(fromJSON(toJSON(await contentFor(mods.slice(0, mods.indexOf(m.id))))), m.manifest);

  const plugins = started.flatMap((m) => m.plugin?.sim ?? []);
  const owf = continued(carried, params);
  const app = new App({ content, params, loading, plugins, pluginIds: mods, pack, owf, started });

  for (const m of started) if (m.plugin) app.present.useMod(m.id, m.plugin); // its app hook, under its id

  await app.boot();

  return app;
}

/** The session the 3D world continues, if its address continues one: FID said Go and the farm is to be
 *  built (`pack=build`), or the farm is built and is to be run (`mode=operate&pack=check`). The session hands over in
 *  its own store; any other address starts afresh. */
function continued(s: OwfSession | null, params: URLSearchParams): OwfSession | null {
  const pack = params.get('pack'),
    mode = params.get('mode');

  if (s?.phase === 'develop' && pack === 'build' && s.dev?.G.s.stage === 'built') {
    s.toConstruction();

    return s;
  }

  if (s?.phase === 'construct' && pack === 'check' && mode === 'operate' && s.game && books(s.game).done) {
    s.toOperations();

    return s;
  }

  return null;
}

/** The content packs: the core and the mods named. */
async function contentFor(mods: string[]): Promise<Content> {
  const read = async (path: string): Promise<Json> => {
    // the editors' workspace, kept in the browser: the mod `@workspace`
    if (path.startsWith(`mods/${WORKSPACE_MOD}/`)) {
      const file = workspaceFile(localStorage.getItem(WORKSPACE_KEY), path.slice(`mods/${WORKSPACE_MOD}/`.length));

      if (file === null) throw new Error('there is no workspace from the editors in this browser (or it is damaged)');

      return file;
    }

    const text = await fetchData(path);

    if (text === null)
      throw new Error(`${path} is missing${path.startsWith('mods/') ? ' (is the mod’s name right?)' : ''}`);

    return fromJSON(text);
  };

  return loadPacks(read, '', [PACK_DIRS.core, ...mods.map((m) => packFile('mods', m))]);
}

async function boot(): Promise<void> {
  draggableWindows(page.signal); // every pop-up window moves by its = grip
  fullScreenKey(page.signal); // F11: the desktop window over the whole screen, and back

  const shell: Shell = new Shell(mountFor, contentFor, page.signal, fatal, (id) => {
    void openExperience(shell, id);
  });

  window.oogShell = shell;
  openBridge(pageHost(shell), page.signal); // the engine host: window.oogHost, and the dev bridge
  const exp = new URLSearchParams(location.search).get('experience');

  // an experience: its manifest says what to open and what to run
  if (exp) await bootExperience(shell, exp);
  else await shell.open(location.search, false);
}

/** An experience come back to by the browser's Back: launched, or the fatal screen. */
async function openExperience(shell: Shell, id: string): Promise<void> {
  try {
    await bootExperience(shell, id);
  } catch (e) {
    fatal(e instanceof Error ? e : new Error(String(e)));
  }
}

/** A data file's text, or null when there is none (a dev server answers a missing file with the page itself). */
async function fetchData(path: string): Promise<string | null> {
  const r = await fetch(path);

  if (!r.ok || (r.headers.get('content-type') ?? '').includes('text/html')) return null;

  return r.text();
}

/** The build pack the address names: &farm= a shipped farm, else the Chart Room's hand-over; null without &pack. */
async function packOf(p: URLSearchParams): Promise<PackJson | null> {
  if (!p.has('pack')) return null;
  const farm = p.get('farm') ?? '';

  if (farm && !/^[a-z0-9-]+$/.test(farm)) throw new Error(`there is no farm called “${farm}”`);

  const pack = readPack(farm ? await fetchData(packFile('farms', `${farm}.json`)) : localStorage.getItem(PACK_KEY));

  if (!pack)
    throw new Error(farm ? `there is no farm called “${farm}”` : 'the Chart Room has no farm to hand over yet');

  return pack;
}

/** A build pack from its text (its fields checked; a pack the storage spoiled reads as none). */
function readPack(text: string | null): PackJson | null {
  if (!text) return null;

  try {
    return readBuildPack(fromJSON(text));
  } catch {
    return null;
  }
}

/** The game didn't start: say why, with a way back to the menu (over the loading screen, and as text only). */
function fatal(e: Error): void {
  console.error(e);
  const loading = loadingScreen();
  const hint = /webgl/i.test(e.message) ? ' This window cannot draw 3D. Try the game in a browser (see README).' : '';
  loading.set(1, `It didn't load: ${e.message}${hint}`);

  const box = document.createElement('pre'),
    back = document.createElement('a');

  box.className = 'fatal';
  back.href = './';
  back.className = 'fatal-back';
  back.textContent = '◀ Back to the main menu';
  box.append(back, `\n\n${e.stack ?? String(e)}`);
  document.body.append(box);
}

try {
  await boot();
} catch (err) {
  fatal(err instanceof Error ? err : new Error(String(err)));
}
