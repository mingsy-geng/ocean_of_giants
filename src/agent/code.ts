// Code in a game, by any host: a mod's pack given whole loaded into a game (its data patched in as
// revisions, its code imported from its text and its sim plugins registered), unloaded, a script run. Each is logged
// in the game's session log by its hash with its body (kernel/log.ts), so a replay runs the same code at the same
// moment (`codeRunner`). A script's own commands and steps aren't logged apart from it: the replay runs the script,
// which makes them again. The headless world loads its mods with this; a page loads them through its mod manager
// (the panels too), which logs the same entries, and replays with this (the sim's side only).
import { isJsonObject, isString, plain, type Json, type JsonObject, type SessionLog } from '../kernel';
import { fileList, manifestOf, type PackManifest } from '../platform/content';
import type { Game } from '../game/owf/session/game';
import type { CodeRunner } from '../game/owf/session/replay';
import { oogApi, type ModFactory } from '../shell/mod-api';
import { patchInPack, patchOut } from '../shell/mod-manager';
import type { ModPlugin } from '../shell/mod-plugin';
import type { InlinePack, ScriptContext } from './world';

/** An ES module from its text (each host its own way: a data: URL in Node, a blob in a page). */
export type Importer = (code: string) => Promise<{ default?: unknown }>;

/** A script's entry point: given the API and the game, it answers JSON. */
export type Script = (ctx: ScriptContext) => Json | Promise<Json>;

interface Loaded {
  plugin: ModPlugin | null;
  before: Map<string, Json>;
  name: string;
  version: string;
  /** Its pack as it was loaded: a new session's game takes it again (carry). */
  pack: InlinePack;
}

/** A pack as its body in the log. */
export const packBody = (p: InlinePack): Json => plain({ manifest: p.manifest, files: p.files, code: p.code });

/** A pack from its body in the log. */
export function packOf(body: Json | null): InlinePack {
  if (!isJsonObject(body) || !isJsonObject(body.files)) throw new Error("the log's code is not a pack");
  const code = body.code;

  return { manifest: body.manifest ?? null, files: body.files, code: isString(code) ? code : null };
}

/** A pack's data by its content key (its manifest's files, read from the pack's files by path); a key of a collection
 *  by id (`scenarios`, `maps`: `{ id: path }`) as the loader merges it, `{ id: data }`. */
export function packData(manifest: PackManifest, files: Record<string, Json>): Map<string, Json> {
  const data = new Map<string, Json>();

  for (const [key, path, id] of fileList(manifest)) {
    const v = files[path];

    if (v === undefined) continue;

    if (id === null) {
      data.set(key, v);
      continue;
    }

    const t = data.get(key),
      table: JsonObject = isJsonObject(t) ? { ...t } : {};

    table[id] = v;
    data.set(key, table);
  }

  return data;
}

/** Mods and scripts in a game, logged as they come. */
export class GameCode {
  readonly loaded = new Map<string, Loaded>();
  /** Each mod's own log (`api.log`), the last 200 lines. */
  readonly logs = new Map<string, string[]>();

  /** The game the loaded mods are in. */
  private game: Game | null = null;
  /** Mods loaded before a session without a 3D world (the Chart Room): its next game takes them. */
  private waiting: InlinePack[] = [];

  constructor(private readonly importer: Importer) {}

  /** A new game (a new session's, or the next phase's): the mods loaded go into it too, each loaded afresh and logged
   *  in its log, so a module tried in one session is there in the next (as `mods.list` says). A session with no 3D
   *  world keeps them waiting for its first. The ids carried, and those waiting. */
  async carry(g: Game | null): Promise<{ carried: string[]; waiting: string[] }> {
    if (g && g === this.game) return { carried: [], waiting: [] };

    const packs = [...[...this.loaded.values()].map((m) => m.pack), ...this.waiting],
      ids = packs.map((p) => manifestOf(p.manifest, 'the module').id);

    this.loaded.clear();
    this.game = g;
    this.waiting = g ? [] : packs;

    if (!g) return { carried: [], waiting: ids };

    for (const p of packs) await this.load(g, p);

    return { carried: ids, waiting: [] };
  }

  private say(id: string, what: readonly (string | number | boolean | null)[]): void {
    const lines = this.logs.get(id) ?? [];
    lines.push(what.map(String).join(' '));

    if (lines.length > 200) lines.shift();
    this.logs.set(id, lines);
  }

  /** A mod's factory from its built code. */
  private async factory(code: string): Promise<ModFactory> {
    const m = await this.importer(code);

    if (!(m.default instanceof Function)) throw new Error("the module's code exports no factory as its default");

    // SAFETY: a mod's built module exports its factory (the Mod API's ModFactory), checked to be a function above
    return m.default as ModFactory;
  }

  async load(g: Game, p: InlinePack): Promise<Json> {
    const manifest = manifestOf(p.manifest, 'the module'),
      data = packData(manifest, p.files);

    // one already loaded is reloaded: its data and code swapped, the game keeping its state
    if (this.loaded.has(manifest.id)) return this.reload(g, p);

    // (its code first: a module that doesn't build or exports no factory changes nothing)
    const factory = p.code === null ? null : await this.factory(p.code);

    const before = patchInPack(g.revisions, manifest, data, `inline:${manifest.id}`),
      plugin = factory ? factory({ ...oogApi, log: (...what) => this.say(manifest.id, what) }) : null;

    for (const s of plugin?.sim ?? []) g.plugins.reloadSync(s, g.pluginApi());

    this.loaded.set(manifest.id, { plugin, before, name: manifest.name, version: manifest.version, pack: p });
    this.game = g;
    g.log.code('load', manifest.id, packBody(p));

    return plain({ id: manifest.id, plugins: (plugin?.sim ?? []).map((s) => s.id), keys: [...data.keys()] });
  }

  /** A mod again, as its pack is now: its data re-patched, its code swapped; the game keeps its state (a mod not
   *  loaded loads). */
  async reload(g: Game, p: InlinePack): Promise<Json> {
    const manifest = manifestOf(p.manifest, 'the module'),
      was = this.loaded.get(manifest.id);

    if (!was) return this.load(g, p);

    const data = packData(manifest, p.files),
      factory = p.code === null ? null : await this.factory(p.code);

    patchOut(g.revisions, was.before, manifest.id);

    const before = patchInPack(g.revisions, manifest, data, `inline:${manifest.id}`),
      plugin = factory ? factory({ ...oogApi, log: (...what) => this.say(manifest.id, what) }) : null,
      now = new Set((plugin?.sim ?? []).map((s) => s.id));

    for (const old of was.plugin?.sim ?? []) if (!now.has(old.id)) g.plugins.unload(old.id);

    for (const s of plugin?.sim ?? []) g.plugins.reloadSync(s, g.pluginApi());

    this.loaded.set(manifest.id, { plugin, before, name: manifest.name, version: manifest.version, pack: p });
    g.log.code('reload', manifest.id, packBody(p));

    return plain({ id: manifest.id, plugins: [...now], keys: [...data.keys()] });
  }

  /** Take a mod out: its plugins go, the content as it was before it. */
  unload(g: Game, id: string): void {
    const m = this.loaded.get(id);

    if (!m) return;

    for (const p of m.plugin?.sim ?? []) g.plugins.unload(p.id);
    patchOut(g.revisions, m.before, id);
    this.loaded.delete(id);
    g.log.code('unload', id, null);
  }

  list(): Json {
    return plain([
      ...[...this.loaded].map(([id, m]) => ({ id, name: m.name, version: m.version, code: m.plugin !== null })),
      ...this.waiting.map((p) => {
        const m = manifestOf(p.manifest, 'the module');

        return { id: m.id, name: m.name, version: m.version, code: p.code !== null, waiting: 'for a 3D world' };
      }),
    ]);
  }

  /** Run a script's built module once, logged (by its hash) in the game's log. */
  async exec(g: Game | null, code: string): Promise<Json> {
    const m = await this.importer(code);

    if (!(m.default instanceof Function)) throw new Error('a script exports a function as its default');
    // SAFETY: a script built by `oog` (script.run) exports a function of its context, checked above
    const run = m.default as Script;

    return runScript(run, g, code);
  }
}

/** A script run in a game: logged as one entry (its commands and steps are its own, made again by a replay). */
export async function runScript(run: Script, g: Game | null, code: string): Promise<Json> {
  const log: SessionLog | null = g?.log ?? null;

  log?.code('script', 'script', { code });
  const was = log?.recording ?? false;

  if (log) log.recording = false;

  try {
    return plain(
      await run({
        api: oogApi,
        game: g,
        query: (name, args = {}) => {
          if (!g) throw new Error('no 3D world');

          return g.query(name, args);
        },
        dispatch: (type, payload = {}) => (g ? g.dispatchJson(type, payload) : { ok: false, why: 'no 3D world' }),
      }),
    );
  } finally {
    if (log) log.recording = was;
  }
}

/** What a replay does with its log's code: each mod loaded or unloaded, each script run, as the log has them. A
 *  script that failed when it ran fails again the same way; the replay goes on, as the session did. */
export function codeRunner(importer: Importer): CodeRunner {
  const code = new GameCode(importer);

  return async (e, body, g) => {
    if (e.op === 'unload') {
      if (g) code.unload(g, e.id);

      return;
    }

    if (e.op === 'script') {
      const src = isJsonObject(body) ? body.code : null;

      if (!isString(src)) throw new Error("the log's script has no code");
      await code.exec(g, src).catch(() => null);

      return;
    }

    if (!g) throw new Error(`the log loads ${e.id} where there is no 3D world`);

    if (e.op === 'reload') await code.reload(g, packOf(body));
    else await code.load(g, packOf(body));
  };
}
