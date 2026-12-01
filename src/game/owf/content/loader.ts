// Content packs (Factorio's data stage): each pack is a manifest (pack.json) naming its files; packs load in order
// and a later pack patches what came before (the rules: platform/content/packs.ts). The result is read-only
// content the game is built from. File reading is injected (fetch in the browser, fs in Node).
import type { TSchema } from '@sinclair/typebox';
import { Content, MapDef, ScenarioDef, type Rules, type SpeciesDef, type CaptainDef, type VesselTerm } from './types';
import { isJsonObject, issues, lookup, uncommented, type Json, type JsonObject } from '../../../kernel';
import {
  assetsOf,
  fileList,
  manifestOf,
  order,
  patch,
  type PackManifest,
  type ReadJson,
  type ReadJsonSync,
} from '../../../platform/content';

export { order, patch, type PackManifest, type ReadJson, type ReadJsonSync };

/** The tables every game has, empty until a pack fills them. A pack's other files go to `extra`. */
function emptyContent(): Map<string, Json> {
  const content = new Map<string, Json>();

  for (const k of [
    'ballpark',
    'rules',
    'species',
    'captains',
    'audio',
    'audioV03',
    'vesselSpecs',
    'maps',
    'scenarios',
    'operations',
    'develop',
  ])
    content.set(k, {});
  content.set('music', {});
  content.set('fleet', { classes: {}, roles: {}, roster: [] });

  return content;
}

// Some files wrap their table in a key (species.json: { species }, captains.json: { captains }).
const UNWRAP = { species: 'species', captains: 'captains', vesselSpecs: 'classes' } satisfies Record<string, string>;

function apply(content: Map<string, Json>, extra: JsonObject, key: string, data: Json): void {
  const inner = lookup(UNWRAP, key);
  const value = inner && isJsonObject(data) && inner in data ? data[inner] : data;

  // the `extra` table itself (the editors' workspace saves it whole): merged into the extras
  if (key === 'extra') {
    const merged = patch({ ...extra }, value);

    for (const k of Object.keys(extra)) Reflect.deleteProperty(extra, k);
    Object.assign(extra, isJsonObject(merged) ? merged : {});

    return;
  }

  if (content.has(key)) content.set(key, patch(content.get(key), value));
  else extra[key] = patch(extra[key], value);
}

/** The schema of a content table, or of one item of a table kept by id. */
const ITEMS = { maps: MapDef, scenarios: ScenarioDef } satisfies Record<string, TSchema>;

const schemaOf = (table: string, id: string | null): TSchema | undefined =>
  id ? lookup(ITEMS, table) : lookup(Content.properties, table);

/**
 * After a pack has loaded, each table it touched is checked against its schema (the content keys are
 * Content's properties). A wrong value names the pack, its files and the path: `example (rules.json): rules
 * /limits/tow/hs: Expected number`. Extra keys a mod brings are its own to check.
 */
function checkPack(
  m: PackManifest,
  content: Map<string, Json>,
  extra: JsonObject,
  touched: Map<string, string[]>,
): void {
  for (const [at, files] of touched) {
    const [table, id = null] = at.split('/'),
      schema = schemaOf(table, id);

    if (!schema) continue;

    const t = table === 'extra' ? extra : content.get(table),
      value = id && isJsonObject(t) ? t[id] : t,
      found = issues(schema, uncommented(value ?? null));

    if (found.length)
      throw new Error(
        `content pack ${m.id} (${files.join(', ')}): ${at} ${found.map((x) => `${x.path}: ${x.message}`).join('; ')}`,
      );
  }
}

function assemble(
  manifests: PackManifest[],
  read: (pack: string, path: string) => Json,
  folderOf: (pack: string) => string,
): Content {
  const content = emptyContent(),
    packs: Json[] = [],
    extra: JsonObject = {};

  const ordered = order(manifests);

  for (const m of ordered) {
    packs.push({ id: m.id, version: m.version, name: m.name });
    const touched = new Map<string, string[]>();

    for (const [key, path, id] of fileList(m)) {
      const data = read(m.id, path),
        at = id ? `${key}/${id}` : key;

      touched.set(at, [...(touched.get(at) ?? []), path]);

      if (id) {
        const t = content.get(key),
          table = isJsonObject(t) ? t : {};

        table[id] = patch(table[id], data);
        content.set(key, table);
      } else apply(content, extra, key, data);
    }

    checkPack(m, content, extra, touched);
  }

  const assets = assetsOf(ordered.map((m) => ({ manifest: m, folder: folderOf(m.id) })));
  const merged: JsonObject = { ...Object.fromEntries(content), packs, extra, assets };

  const found = issues(Content, uncommented(merged));

  if (found.length)
    throw new Error(
      `the content packs (${manifests.map((m) => m.id).join(', ')}): ${found.map((x) => `${x.path}: ${x.message}`).join('; ')}`,
    );

  // SAFETY: with its comment keys set aside, `merged` is a Content (just checked). The comments stay: no
  // code reads a key starting with `_`.
  return merged as JsonObject & Content;
}

/** Load packs (by their folder under `root`, e.g. 'data/') in the browser or anywhere `read` can fetch. */
export async function loadPacks(read: ReadJson, root: string, packs: string[]): Promise<Content> {
  const manifests = await Promise.all(
    packs.map(async (p) => manifestOf(await read(`${root}${p}/pack.json`), `${root}${p}/pack.json`)),
  );

  const files = new Map<string, Json>();
  await Promise.all(
    manifests.flatMap((m) =>
      fileList(m).map(async ([, path]) =>
        files.set(`${m.id}/${path}`, await read(`${root}${packs[manifests.indexOf(m)]}/${path}`)),
      ),
    ),
  );

  return assemble(
    manifests,
    (pack, path) => files.get(`${pack}/${path}`) ?? null,
    (pack) => `${root}${packs[manifests.findIndex((m) => m.id === pack)]}`,
  );
}

/** The same, synchronously (Node tests and tools). */
export function loadPacksSync(read: ReadJsonSync, root: string, packs: string[]): Content {
  const manifests = packs.map((p) => manifestOf(read(`${root}${p}/pack.json`), `${root}${p}/pack.json`));

  const folderOf = (pack: string): string => `${root}${packs[manifests.findIndex((m) => m.id === pack)]}`;

  return assemble(manifests, (pack, path) => read(`${folderOf(pack)}/${path}`), folderOf);
}

/** A numeric term a vessel's role needs (a load's size, its hours): the rules must give it. */
export function termOf(rules: Rules, vessel: string, key: VesselTerm): number {
  const v = lookup(rules.vessels, vessel)?.[key];

  if (v === undefined) throw new Error(`the rules give vessel '${vessel}' no '${key}'`);

  return v;
}

export function mapOf(content: Content, id: string): MapDef {
  const m = content.maps[id];

  if (!m) throw new Error(`unknown map '${id}' (packs: ${content.packs.map((p) => p.id).join(', ')})`);

  return m;
}

export function scenarioOf(content: Content, id: string): ScenarioDef {
  const s = content.scenarios[id];

  if (!s) throw new Error(`unknown scenario '${id}'`);

  return s;
}

export type { Json, SpeciesDef, CaptainDef };
