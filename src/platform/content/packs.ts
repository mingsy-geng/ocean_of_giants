// Content packs, the generic part (docs/architecture.md section 6): a pack's manifest, the patch rules, the
// load order and the assets packs declare. Nothing here knows the game's tables: the game assembles its Content from
// these (game/owf/content/loader.ts). A patch deep-merges objects by key; arrays and values replace;
// `{ "$replace": true, ... }` replaces an object whole; `"$delete"` as a value removes the key;
// `{ "$by": "id", "items": [...] }` merges an array of objects by their id (adds, patches, `"$delete": true` removes).
import { Type, type Static } from '@sinclair/typebox';
import { doc, expectSchema, isJsonObject, isString, uncommented, type Json, type JsonObject } from '../../kernel';
import { MOD_API_VERSION, satisfies } from './semver';

/** A font's face (a skin's fonts): its family and its @font-face descriptors. The metric overrides let a skin's font
 *  take paper's layout: sized to paper's x-height and given paper's line box, so no panel reflows. */
export const FontFaceSpec = Type.Object({
  family: doc(Type.String(), 'The family the tokens name (`"font-display": "\'Cormorant Garamond\', serif"`).'),
  weight: Type.Optional(doc(Type.String(), "Its weight, or a variable font's range ('300 700').")),
  style: Type.Optional(doc(Type.String(), "'normal' or 'italic'.")),
  sizeAdjust: Type.Optional(
    doc(Type.String(), "Scale its glyphs ('120%'): to match the x-height of the font it replaces."),
  ),
  ascentOverride: Type.Optional(doc(Type.String(), "Its ascent ('81.5%'), so its line box is the replaced font's.")),
  descentOverride: Type.Optional(doc(Type.String(), "Its descent ('21%').")),
  lineGapOverride: Type.Optional(doc(Type.String(), "Its line gap ('0%').")),
  unicodeRange: Type.Optional(
    doc(Type.String(), 'The characters it covers (the rest fall to the next font in the token).'),
  ),
});

export type FontFaceSpec = Static<typeof FontFaceSpec>;

/** An asset a pack brings: a file (relative to the pack's folder) and what the game needs to know of it. */
export const AssetRef = Type.Object({
  url: doc(Type.String(), "The file, relative to the pack's folder."),
  meta: Type.Optional(doc(Type.String(), "A companion file (an atlas's cells), relative to the pack's folder.")),
  parts: Type.Optional(doc(Type.Array(Type.String()), 'The named parts the game animates (a winch, a crane).')),
  source: Type.Optional(doc(Type.String(), 'Where it came from (a tool, a library, a person).')),
  licence: Type.Optional(Type.String()),
  face: Type.Optional(doc(FontFaceSpec, "A font's face (assets.fonts).")),
});

export type AssetRef = Static<typeof AssetRef>;

/** A pack's assets by kind (models, textures, sounds...) and key. */
export const PackAssets = Type.Record(Type.String(), Type.Record(Type.String(), AssetRef));

export type PackAssets = Static<typeof PackAssets>;

/** Manifest v2 (pack.json). v1's fields still read: `dependsOn` as a list of ids, no `api`, no `kind`. */
export const PackManifestFile = Type.Object({
  id: doc(Type.String({ pattern: '^[a-z0-9][a-z0-9.-]*$' }), "The pack's id: lower case, digits, dots and dashes."),
  version: doc(Type.String(), "The pack's own version (semver)."),
  name: doc(Type.String(), 'Its title in the mod manager.'),
  api: Type.Optional(doc(Type.String(), 'The Mod API it needs, as a range (`^1.0`).')),
  kind: Type.Optional(
    doc(
      Type.Union([Type.Literal('data'), Type.Literal('code'), Type.Literal('skin')]),
      "data (safe to share), code (runs code: the mod manager says so) or skin (the interface's look).",
    ),
  ),
  dependsOn: Type.Optional(
    doc(
      Type.Union([Type.Array(Type.String()), Type.Record(Type.String(), Type.String())]),
      'The packs that must load first: their ids, or their ids and version ranges.',
    ),
  ),
  files: doc(
    Type.Record(Type.String(), Type.Union([Type.String(), Type.Record(Type.String(), Type.String())])),
    'Content keys to files (relative to the pack); maps and scenarios by id.',
  ),
  assets: Type.Optional(PackAssets),
  code: Type.Optional(doc(Type.String(), "The plugin's module, relative to the pack (kind: code).")),
});

/** A manifest as the loader uses it: v1 or v2, read the same way. */
export interface PackManifest {
  id: string;
  version: string;
  name: string;
  api: string;
  kind: 'data' | 'code' | 'skin';
  /** Packs that must load first, with the versions they must have ('*': any). */
  dependsOn: Record<string, string>;
  /** Content keys to file paths (relative to the pack); maps and scenarios by id. */
  files: Record<string, string | Record<string, string>>;
  assets: PackAssets;
  code: string | null;
}

export type ReadJson = (path: string) => Promise<Json>;

export type ReadJsonSync = (path: string) => Json;

/** A pack's manifest (its pack.json), checked against the manifest's schema; comment keys (`_about`) set aside. */
export function manifestOf(j: Json, path: string): PackManifest {
  const m = expectSchema(PackManifestFile, uncommented(j), `${path} is not a pack manifest`);
  const deps = m.dependsOn ?? {};
  const api = m.api ?? '*';

  if (!satisfies(MOD_API_VERSION, api))
    throw new Error(`pack ${m.id} needs the Mod API ${api}; this game has ${MOD_API_VERSION}`);

  return {
    id: m.id,
    version: m.version,
    name: m.name,
    api,
    kind: m.kind ?? (m.code ? 'code' : 'data'),
    dependsOn: Array.isArray(deps) ? Object.fromEntries(deps.map((d) => [d, '*'])) : deps,
    files: m.files,
    assets: m.assets ?? {},
    code: m.code ?? null,
  };
}

/** An array merged by its items' key: each patch item patches the item with its key, or is added; `$delete` drops. */
function patchBy(base: Json | undefined, key: string, items: Json[]): Json {
  const out = Array.isArray(base) ? [...base] : [];

  for (const item of items) {
    if (!isJsonObject(item)) throw new Error(`a "$by": "${key}" patch has an item that is not an object`);

    const id = item[key],
      at = out.findIndex((o) => isJsonObject(o) && o[key] === id);

    if (item.$delete === true) {
      if (at >= 0) out.splice(at, 1);
    } else if (at >= 0) out[at] = patch(out[at], item);
    else out.push(structuredClone(item));
  }

  return out;
}

/** Deep-merge `patch` into `base` (both plain JSON), returning a new value. */
export function patch(base: Json | undefined, p: Json): Json {
  if (!isJsonObject(p)) return structuredClone(p);

  if (p.$replace === true) {
    const { $replace: _, ...rest } = p;

    return structuredClone(rest);
  }

  if (isString(p.$by)) {
    if (!Array.isArray(p.items)) throw new Error(`a "$by" patch needs "items", an array`);

    return patchBy(base, p.$by, p.items);
  }

  const out: JsonObject = isJsonObject(base) ? { ...base } : {};

  for (const [k, v] of Object.entries(p)) {
    const o = out[k];

    if (v === '$delete') delete out[k];
    else out[k] = isJsonObject(v) && (isJsonObject(o) || isString(v.$by)) ? patch(o, v) : structuredClone(v);
  }

  return out;
}

/** A pack's files: [content key, path, id (maps and scenarios by id) or null]. */
export function fileList(m: PackManifest): [string, string, string | null][] {
  const out: [string, string, string | null][] = [];

  for (const [key, f] of Object.entries(m.files)) {
    if (isString(f)) out.push([key, f, null]);
    else for (const [id, path] of Object.entries(f)) out.push([key, path, id]);
  }

  return out;
}

/** Packs in load order: each after its dependencies (at a version they accept), otherwise as given. */
export function order(manifests: PackManifest[]): PackManifest[] {
  const byId = new Map(manifests.map((m) => [m.id, m]));
  const out: PackManifest[] = [];
  const seen = new Set<string>();

  const visit = (m: PackManifest, path: string[]): void => {
    if (seen.has(m.id)) return;

    if (path.includes(m.id)) throw new Error(`content pack cycle: ${[...path, m.id].join(' -> ')}`);

    for (const [d, range] of Object.entries(m.dependsOn)) {
      const dep = byId.get(d);

      if (!dep) throw new Error(`content pack '${m.id}' needs '${d}', which is not loaded`);

      if (!satisfies(dep.version, range))
        throw new Error(`content pack '${m.id}' needs '${d}' ${range}; '${d}' is ${dep.version}`);
      visit(dep, [...path, m.id]);
    }

    seen.add(m.id);
    out.push(m);
  };

  for (const m of manifests) visit(m, []);

  return out;
}

/** A path relative to a pack's folder, as a path from the content root's parent (`../../models/x.glb` from
 *  `data/core/` is `models/x.glb`). */
export function resolveIn(folder: string, url: string): string {
  const parts: string[] = [];

  for (const seg of `${folder}/${url}`.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }

  return parts.join('/');
}

/** Every pack's assets, by kind and key, the later pack's winning; urls resolved from each pack's folder. */
export function assetsOf(packs: { manifest: PackManifest; folder: string }[]): PackAssets {
  const out: PackAssets = {};

  for (const { manifest, folder } of packs)
    for (const [kind, table] of Object.entries(manifest.assets))
      for (const [key, ref] of Object.entries(table)) {
        const resolved: AssetRef = { ...ref, url: resolveIn(folder, ref.url) };

        if (ref.meta) resolved.meta = resolveIn(folder, ref.meta);
        (out[kind] ??= {})[key] = resolved;
      }

  return out;
}
