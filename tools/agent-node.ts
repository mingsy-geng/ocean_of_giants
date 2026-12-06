// The engine host in a Node process (the `--headless` target of `oog mcp` and `oog call`): the game's packs
// read from public/data and public/mods, sessions without a view. `oog` bundles this file with esbuild and imports it.
// Mods and scripts load into its sessions as they do into a page: a pack's data patched in as revisions, its
// code (built by `oog`) imported from its text and its sim plugins registered; unloaded, the game is as it was.
import { existsSync, readFileSync } from 'node:fs';
import { loadPacksSync, type Content } from '../src/game/owf/content';
import { fromJSON, type Json } from '../src/kernel';
import { fileList, manifestOf } from '../src/platform/content';
import { EngineHost, type Level } from '../src/agent/protocol';
import { addCalls } from '../src/agent/calls';
import { HeadlessWorld, gameOf, type ModsPort } from '../src/agent/world';
import { GameCode } from '../src/agent/code';
import { oogApi, type ModFactory } from '../src/shell/mod-api';
import { PACK_DIRS, packFile } from '../src/platform/content/folders';

export interface Headless {
  host: EngineHost;
  world: HeadlessWorld;
}

/** An ES module from its text (a data: URL: a fresh module each time). */
async function importText(code: string): Promise<{ default?: unknown }> {
  // SAFETY: built by `oog` (module.load, script.run); its default export is checked by the caller before it is used
  return (await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)) as { default?: unknown };
}

/** Mods and scripts in the headless world's session (agent/code.ts: each logged in the session's log). */
export function headlessMods(world: HeadlessWorld): ModsPort {
  const code = new GameCode(importText);

  const game = () => {
    const g = gameOf(world);

    if (!g) throw new Error('no 3D world in this session: mods load from construction on');

    return g;
  };

  return {
    list: () => code.list(),
    load: (p) => code.load(game(), p),
    unload: (id) => {
      if (!code.loaded.has(id))
        throw new Error(`no mod '${id}' is loaded (${[...code.loaded.keys()].join(', ') || 'none is'})`);
      code.unload(game(), id);
    },
    carry: () => code.carry(gameOf(world)),
    logs: (id) => code.logs.get(id) ?? [],
    exec: (src) => code.exec(gameOf(world), src),
  };
}

/** The host over a headless world; `root` is the project's folder (with public/ in it). */
export function headless(root: string, level: Level = 'direct'): Headless {
  const read = (p: string): Json => fromJSON(readFileSync(`${root}/public/${p}`, 'utf8'));

  const load = (mods: string[]): Content => {
    // (a mod is a folder of public/mods by its id: a module of one's own is loaded by module.load, and carries over)
    for (const m of mods)
      if (!/^[a-z0-9][a-z0-9.-]*$/.test(m) || !existsSync(`${root}/public/${packFile('mods', `${m}/pack.json`)}`))
        throw new Error(
          `no mod '${m}' in public/mods/ (a mod by its id; a module of your own: module.load it, and it carries into the next session)`,
        );

    return loadPacksSync(read, '', [PACK_DIRS.core, ...mods.map((m) => packFile('mods', m))]);
  };

  // (a mod with code, from public/mods/<id>/: its built code imported, its factory handed the API)
  const plugins = async (mods: string[]) => {
    const out = [];

    for (const id of mods) {
      const m = manifestOf(read(packFile('mods', `${id}/pack.json`)), packFile('mods', id));

      if (!m.code) continue;
      const code = await importText(readFileSync(`${root}/public/${packFile('mods', `${id}/${m.code}`)}`, 'utf8'));

      if (!(code.default instanceof Function)) throw new Error(`mod ${id}: its code exports no factory`);
      // SAFETY: a mod's built module exports its factory, checked to be a function above
      const factory = code.default as ModFactory;
      out.push(...(factory(oogApi).sim ?? []));
    }

    return out;
  };

  const world = new HeadlessWorld(load, plugins);
  world.mods = headlessMods(world);
  world.importer = importText;
  const host = new EngineHost(level);
  addCalls(host, world);

  return { host, world };
}

/** A module's pack checked as the loader checks a mod: over the core pack, each file against its key's schema.
 *  `folder` is the module's, from the project's root ('mods/.scratch/guard-boat'). Why not, or null. */
export function checkPack(root: string, folder: string): string | null {
  const read = (p: string): Json =>
    fromJSON(readFileSync(p.startsWith(`${PACK_DIRS.core}/`) ? `${root}/public/${p}` : `${root}/${p}`, 'utf8'));

  // a file the pack names that isn't there: its key and its path, in the module (not the loader's ENOENT, a path
  // from the disk's root)
  try {
    const m = manifestOf(fromJSON(readFileSync(`${root}/${folder}/pack.json`, 'utf8')), 'pack.json');

    for (const [key, path, id] of fileList(m))
      if (!existsSync(`${root}/${folder}/${path}`))
        return `pack.json's files: '${id ? `${key}/${id}` : key}' names ${path}, which is not in the module`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }

  try {
    loadPacksSync(read, '', [PACK_DIRS.core, folder]);

    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
