// Mods into a running game (docs/architecture.md section 8): load a pack by
// its folder's address (its manifest, its data patched into the content as revisions, its code imported and
// registered), reload it (its code swapped, the game's state kept), unload it (all it registered goes, the content
// as it was before it). A code mod runs with the game's privileges: the manager says so (its trust mark). In
// development, a loaded mod whose built code changes (`oog mod dev`) reloads within a second. Each load,
// reload and unload is in the session's log with the pack whole (kernel/log.ts), so the game replays with it; the
// mods an address names (`?mods=`) load their built code here too (`startMods`), not bundled with the game.
import { fromJSON, hashText, isJsonObject, isString, toJSON, type Json, type JsonObject } from '../kernel';
import type { SavedMod } from '../game/owf/session/save';
import { assetsOf, manifestOf, patch, type ContentRevisions, type PackManifest } from '../platform/content';
import { oogApi } from './mod-api';
import type { ModPlugin } from './mod-plugin';
import { reloadMod } from './hot';
import type { App } from './app';

export interface LoadedMod {
  id: string;
  /** Its folder's address ('mods/example-tug'). */
  url: string;
  manifest: PackManifest;
  /** Runs code (the trust mark). */
  code: boolean;
  /** The content keys its pack changed, and their values before it. */
  before: Map<string, Json>;
  plugin: ModPlugin | null;
  /** Its files' text when loaded (development: a change reloads it). */
  stamp: string;
  /** Loaded with the game (an address's `?mods=`): its data is the game's content from the start. */
  atStart?: boolean;
  /** Its pack's hash as loaded (the session's log names it so; a save too). */
  hash: string;
  /** The pack whole, for one given inline (a save carries it). */
  body?: Json;
  /** Its data as patched in (a mod loaded in the game, not at the start): patched in again when
   *  one loaded before it comes out. */
  data?: ReadonlyMap<string, Json>;
}

/** Each mod's own log (`api.log`), the last 200 lines: one for the page (a mod loaded at the start says
 *  things before its game's manager exists). */
const MOD_LOGS = new Map<string, string[]>();

const say = (id: string, what: readonly (string | number | boolean | null)[]): void => {
  const lines = MOD_LOGS.get(id) ?? [];
  lines.push(what.map(String).join(' '));

  if (lines.length > 200) lines.shift();
  MOD_LOGS.set(id, lines);
};

/** An ES module from its text, as a blob: a fresh module each time, and no dev server or bundle in the way. */
export async function importModule(text: string): Promise<{ default?: unknown }> {
  const href = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));

  try {
    // SAFETY: built code (`oog mod build`, `module.load`, `script.run`); each caller checks its default export
    return (await import(/* @vite-ignore */ href)) as { default?: unknown };
  } finally {
    URL.revokeObjectURL(href);
  }
}

/** A mod's plugin from its built code's text: its factory given the Mod API (with the mod's own log). */
export async function pluginOf(text: string, id: string, where: string): Promise<ModPlugin> {
  const m = await importModule(text);

  if (!(m.default instanceof Function)) throw new Error(`${where}: its default export is not a mod's factory`);

  // SAFETY: a mod's built module exports its factory (the Mod API's ModFactory), checked to be a function above
  const factory = m.default as (api: typeof oogApi) => ModPlugin;

  return factory({ ...oogApi, log: (...what) => say(id, what) });
}

/** A mod the address names, as the page boots: its manifest, and its plugin from its built code. */
export interface StartMod {
  id: string;
  url: string;
  manifest: PackManifest;
  plugin: ModPlugin | null;
  /** Its pack's hash (its manifest, data and code as loaded). */
  hash: string;
  /** What its pack changed, as it was before it (for its unload: `beforeOf`). */
  before?: Map<string, Json>;
}

/** What a start mod's pack changed, as it was before it: its keys' values in the content without it. */
export function beforeOf(without: Json, manifest: PackManifest): Map<string, Json> {
  const before = new Map<string, Json>(),
    o = isJsonObject(without) ? without : {};

  for (const key of Object.keys(manifest.files)) {
    const v = o[key];

    if (v !== undefined) before.set(key, v);
    else before.set('extra', o.extra ?? {});
  }

  if (Object.keys(manifest.assets).length) before.set('assets', o.assets ?? {});

  return before;
}

/** The mods an address names (`?mods=`), their code imported (public/mods/<id>/, built by `oog mod build`;
 *  the dev server builds a stale one as it is asked for). Their data comes with the content's packs. */
export async function startMods(ids: readonly string[]): Promise<StartMod[]> {
  const out: StartMod[] = [];

  for (const id of ids) {
    const url = `mods/${id}`,
      manifest = manifestOf(await getJson(`${url}/pack.json`), `${url}/pack.json`);

    const code = manifest.code ? await getText(`${url}/${manifest.code}`) : null,
      plugin = code === null ? null : await pluginOf(code, id, `${url}/${manifest.code}`),
      hash = hashText(toJSON(bodyOf(manifest, await packFiles(url, manifest), code)));

    out.push({ id, url, manifest, plugin, hash });
  }

  return out;
}

/** The address's part for a save's start mods. */
export const modsParam = (ids: readonly string[]): string => (ids.length ? `&mods=${ids.join(',')}` : '');

/** A pack's data files, read, by their content keys. */
async function packFiles(folder: string, manifest: PackManifest): Promise<Map<string, Json>> {
  const data = new Map<string, Json>();

  for (const [key, path] of Object.entries(manifest.files))
    if (isString(path)) data.set(key, await getJson(`${folder}/${path}`));

  return data;
}

/** A pack as the session's log keeps it (agent/code.ts's shape): its manifest, its files by path, its code. */
function bodyOf(manifest: PackManifest, data: ReadonlyMap<string, Json>, code: string | null): Json {
  const files: JsonObject = {};

  for (const [key, path] of Object.entries(manifest.files)) {
    const v = data.get(key);

    if (isString(path) && v !== undefined) files[path] = v;
  }

  return fromJSON(toJSON({ manifest, files, code }));
}

const getJson = async (url: string): Promise<Json> => {
  const r = await fetch(url, { cache: 'no-store' });

  if (!r.ok) throw new Error(`${url}: ${r.status}`);

  return fromJSON(await r.text());
};

const getText = async (url: string): Promise<string> => (await fetch(url, { cache: 'no-store' })).text();

/** A pack's data patched over the content as revisions by the pack (a key the game doesn't know: the pack's own, in
 *  `extra`), and its assets over the content's (each url from its folder). Returns the keys' values before it. */
export function patchInPack(
  R: ContentRevisions,
  manifest: PackManifest,
  data: ReadonlyMap<string, Json>,
  folder: string,
): Map<string, Json> {
  const before = new Map<string, Json>();

  for (const [key, value] of data) {
    const now = R.get(key);

    if (now === undefined) {
      const extra = R.get('extra');

      if (!before.has('extra')) before.set('extra', extra ?? {});
      const next: JsonObject = isJsonObject(extra) ? { ...extra } : {};
      next[key] = value;
      R.set('extra', next, manifest.id);
    } else {
      if (!before.has(key)) before.set(key, now);
      R.set(key, patch(now, value), manifest.id);
    }
  }

  if (Object.keys(manifest.assets).length) {
    const now = R.get('assets');
    before.set('assets', now ?? {});
    R.set('assets', patch(now, assetsOf([{ manifest, folder }])), manifest.id);
  }

  return before;
}

/** The content as it was before a pack. */
export function patchOut(R: ContentRevisions, before: ReadonlyMap<string, Json>, id: string): void {
  for (const [key, value] of before) R.set(key, value, `unload:${id}`);
}

export class ModManager {
  readonly loaded = new Map<string, LoadedMod>();
  /** Each mod's own log (`api.log`), the last 200 lines. */
  readonly logs = MOD_LOGS;

  /** A pack given whole (an agent's module, built: `module.load`): its data and its code's text. */
  async loadInline(manifest: PackManifest, data: Map<string, Json>, code: string | null): Promise<LoadedMod> {
    // one already loaded is reloaded: its data and code swapped, the game keeping its state (its vessels stay)
    const was = this.loaded.get(manifest.id),
      folder = `inline:${manifest.id}`,
      plugin = code === null ? null : await pluginOf(code, manifest.id, folder);

    let before = new Map<string, Json>();

    if (was)
      this.rework(manifest.id, (R) => {
        before = patchInPack(R, manifest, data, folder);
      });
    else before = patchInPack(this.app.game.revisions, manifest, data, folder);

    if (was) {
      const now = new Set((plugin?.sim ?? []).map((p) => p.id));

      for (const old of was.plugin?.sim ?? []) if (!now.has(old.id)) this.app.game.plugins.unload(old.id);
    }

    if (plugin) reloadMod(this.app, manifest.id, plugin);

    const body = bodyOf(manifest, data, code),
      hash = this.app.game.log.code(was ? 'reload' : 'load', manifest.id, body);

    const mod: LoadedMod = {
      id: manifest.id,
      url: folder,
      manifest,
      code: code !== null,
      before,
      plugin,
      stamp: '',
      hash,
      body,
      data,
    };

    this.loaded.set(mod.id, mod);

    return mod;
  }

  /** A line in a mod's own log. */
  say(id: string, what: readonly (string | number | boolean | null)[]): void {
    say(id, what);
  }

  /** The mods the game started with (`?mods=`): listed, reloaded as they change, unloaded like the rest. */
  adopt(started: readonly StartMod[]): void {
    for (const m of started)
      this.loaded.set(m.id, {
        id: m.id,
        url: m.url,
        manifest: m.manifest,
        code: m.manifest.kind === 'code',
        before: m.before ?? new Map<string, Json>(),
        plugin: m.plugin,
        stamp: '',
        atStart: true,
        hash: m.hash,
      });

    void Promise.all(
      started.map(async (m) => {
        const mod = this.loaded.get(m.id);

        if (mod) mod.stamp = await this.stampOf(m.url, m.manifest);
      }),
    );
  }

  constructor(private readonly app: App) {}

  /** Load a pack (its folder's address); a mod already loaded reloads. */
  async load(url: string): Promise<LoadedMod> {
    const folder = url.replace(/\/$/, ''),
      manifest = manifestOf(await getJson(`${folder}/pack.json`), `${folder}/pack.json`);

    if (this.loaded.has(manifest.id)) this.unload(manifest.id);

    const data = await this.data(folder, manifest),
      before = patchInPack(this.app.game.revisions, manifest, data, folder);

    let plugin: ModPlugin | null = null;

    const stamp = await this.stampOf(folder, manifest),
      code = manifest.code ? await getText(`${folder}/${manifest.code}`) : null;

    if (code !== null) {
      plugin = await pluginOf(code, manifest.id, `${folder}/${manifest.code}`);
      reloadMod(this.app, manifest.id, plugin);
    }

    const mod: LoadedMod = {
      id: manifest.id,
      url: folder,
      manifest,
      code: manifest.kind === 'code',
      before,
      plugin,
      stamp,
      hash: this.app.game.log.code('load', manifest.id, bodyOf(manifest, data, code)),
      data,
    };

    this.loaded.set(mod.id, mod);

    return mod;
  }

  /** The mod again, as its files are now: its data re-patched and its code swapped; the game keeps its state. */
  async reload(id: string): Promise<void> {
    const mod = this.loaded.get(id);

    if (!mod) return;

    const data = await this.data(mod.url, mod.manifest),
      code = mod.manifest.code ? await getText(`${mod.url}/${mod.manifest.code}`) : null;

    this.rework(id, (R) => {
      mod.before = patchInPack(R, mod.manifest, data, mod.url);
    });
    mod.data = data;
    mod.stamp = await this.stampOf(mod.url, mod.manifest);

    if (code !== null) {
      mod.plugin = await pluginOf(code, id, `${mod.url}/${mod.manifest.code}`);
      reloadMod(this.app, id, mod.plugin);
    }

    mod.hash = this.app.game.log.code('reload', id, bodyOf(mod.manifest, data, code));
  }

  /** The loaded mods as a save names them: each by its hash; one given inline, whole. */
  saved(): SavedMod[] {
    return [...this.loaded.values()].map((m) => {
      const s: SavedMod = { id: m.id, hash: m.hash, atStart: m.atStart === true };

      if (m.body !== undefined) s.body = m.body;
      else s.url = m.url;

      return s;
    });
  }

  /** A save's mods back in the game: those loaded into it since its start loaded again (from their folder or
   *  whole), each checked against its hash; the player told what differs (a mod changed since, or not to be had). */
  async restore(saved: readonly SavedMod[]): Promise<string[]> {
    const said: string[] = [];

    for (const s of saved) {
      const now = this.loaded.get(s.id);

      if (s.atStart) {
        if (!now) said.push(`${s.id} is not loaded (the save was made with it)`);
        else if (now.hash !== s.hash) said.push(`${s.id} has changed since the save`);

        continue;
      }

      try {
        const m = s.body === undefined ? await this.load(s.url ?? `mods/${s.id}`) : await this.loadBody(s.body);

        if (m.hash !== s.hash) said.push(`${s.id} has changed since the save`);
      } catch (e) {
        said.push(`${s.id} could not be loaded (${e instanceof Error ? e.message : String(e)})`);
      }
    }

    if (said.length) this.app.toast(`Mods: ${said.join('; ')}`, 8000);

    return said;
  }

  /** A pack whole (a save's, the log's): its manifest, its files by path, its code. */
  private async loadBody(body: Json): Promise<LoadedMod> {
    if (!isJsonObject(body) || !isJsonObject(body.files)) throw new Error('the saved mod is damaged');

    const manifest = manifestOf(body.manifest ?? null, 'the saved mod'),
      files = body.files,
      data = new Map<string, Json>();

    for (const [key, path] of Object.entries(manifest.files)) {
      const v = isString(path) ? files[path] : undefined;

      if (v !== undefined) data.set(key, v);
    }

    return this.loadInline(manifest, data, isString(body.code) ? body.code : null);
  }

  /** A pack's data files, read. */
  private async data(folder: string, manifest: PackManifest): Promise<Map<string, Json>> {
    const data = new Map<string, Json>();

    for (const [key, path] of Object.entries(manifest.files))
      if (isString(path)) data.set(key, await getJson(`${folder}/${path}`));

    return data;
  }

  /**
   * Change one mod's patch where it stands (take it out; `change` may patch it in again): the mods
   * loaded in the game after it come out first, newest first, and go back in after, oldest first, each over the
   * content as it is then. A patch out restores whole tables, so unloading one out of order would otherwise take the
   * later ones' patches of the same tables with it. (A start mod's "before" is the content without it alone: the
   * other start mods' data is in it, so none of them replays.)
   */
  private rework(id: string, change: (R: ContentRevisions) => void): void {
    const R = this.app.game.revisions,
      mods = [...this.loaded.values()],
      mod = this.loaded.get(id);

    if (!mod) return;
    const later = mods.slice(mods.indexOf(mod) + 1).filter((m) => !m.atStart);

    for (const m of [...later].reverse()) patchOut(R, m.before, m.id);
    patchOut(R, mod.before, id);
    change(R);

    for (const m of later) if (m.data) m.before = patchInPack(R, m.manifest, m.data, m.url);
  }

  /** What the mod's files say now (its code and its data), to see a change. */
  private async stampOf(folder: string, manifest: PackManifest): Promise<string> {
    const files: string[] = Object.values(manifest.files).filter(isString);

    if (manifest.code) files.push(manifest.code);

    return (await Promise.all(files.map((f) => getText(`${folder}/${f}`)))).join('\u0000');
  }

  /** Take a mod out: what it registered goes, what it overrode comes back, the content as it was before it. */
  unload(id: string): void {
    const mod = this.loaded.get(id);

    if (!mod) return;

    for (const p of mod.plugin?.sim ?? []) this.app.game.plugins.unload(p.id);
    const panels = this.app.present.panels.describe().flatMap((e) => (e.owner === id ? [e.key] : []));
    this.app.present.host.unload(id);

    for (const panel of panels) this.app.hud.remove(panel);

    this.rework(id, () => undefined);
    this.loaded.delete(id);
    this.app.game.log.code('unload', id, null);

    // (what was selected may have gone with it: a mod's vessel)
    if (this.app.sel && !this.app.game.store.exists(this.app.sel)) this.app.select(null);
  }

  /** (development) Reload any loaded mod whose files changed (its built code, its numbers). */
  async poll(): Promise<void> {
    for (const mod of this.loaded.values())
      if (!mod.url.startsWith('inline:') && (await this.stampOf(mod.url, mod.manifest)) !== mod.stamp)
        await this.reload(mod.id);
  }

  /** Watch the loaded mods' code every second (development), while `signal` lives. */
  watch(signal: AbortSignal): void {
    const timer = setInterval(() => void this.poll(), 1000);
    signal.addEventListener('abort', () => clearInterval(timer), { once: true });
  }
}
