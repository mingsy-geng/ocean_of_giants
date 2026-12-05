// The workspace pack (docs/architecture.md section 9): what the editors save is a pack, and a pack is a
// mod. Each target edited is written whole, as it is now (`$replace`), so the pack gives a new game exactly the
// content the edits left, whatever the packs under it hold; a map or a scenario is one file by its id. There is no
// level format of its own: a new game loads the pack as it loads any mod.
import { fromJSON, isJsonObject, type Json, type JsonObject } from '../kernel';

/** A pack as plain files: its manifest (pack.json) and its data files, by path. */
export interface PackFiles {
  manifest: JsonObject;
  files: Record<string, Json>;
}

/** The content keys whose files wrap their table in a key (the loader unwraps them: species.json is `{ species }`). */
const WRAPPED = { species: 'species', captains: 'captains', vesselSpecs: 'classes' } satisfies Record<string, string>;

const wrapperOf = (key: string): string | undefined => Object.entries(WRAPPED).find(([k]) => k === key)?.[1];

/** The file a target is written to ('maps/north-sea-east' -> maps/north-sea-east.json; 'rules' -> rules.json). */
export const fileOf = (target: string): string => `${target}.json`;

/**
 * The workspace as a data pack: each target's value now, whole. `read` gives a target's value (plain data).
 * `version` is the pack's own (the editor bumps it as it saves).
 */
export function workspacePack(
  o: { id: string; name: string; version?: string; about?: string },
  targets: readonly string[],
  read: (target: string) => Json | undefined,
): PackFiles {
  const files: Record<string, Json> = {},
    manifestFiles: JsonObject = {},
    tables = new Set(targets.filter((t) => !t.includes('/')));

  // (a table saved whole holds its maps or scenarios: one of them edited too is in it already)
  for (const target of [...targets].sort().filter((t) => !tables.has(t.split('/')[0] ?? '') || tables.has(t))) {
    const value = read(target);

    if (value === undefined) throw new Error(`the workspace has no '${target}' to save`);

    if (!isJsonObject(value)) throw new Error(`'${target}' is not a table: the workspace saves tables whole`);

    const [key, id] = target.split('/'),
      whole: JsonObject = { $replace: true, ...value };

    const wrap = wrapperOf(key);
    files[fileOf(target)] = wrap ? { [wrap]: whole } : whole;

    if (id) {
      const had = manifestFiles[key],
        byId: JsonObject = isJsonObject(had) ? had : {};

      byId[id] = fileOf(target);
      manifestFiles[key] = byId;
    } else manifestFiles[key] = fileOf(target);
  }

  return {
    manifest: {
      _about:
        o.about ??
        'Made in the game\'s editors : each table edited, whole as the edits left it ("$replace"). Load it as any mod.',
      id: o.id,
      version: o.version ?? '0.1.0',
      name: o.name,
      api: '^1.0',
      kind: 'data',
      files: manifestFiles,
    },
    files,
  };
}

/** Where the browser keeps the workspace between pages (a new game loads it as the mod `@workspace`). */
export const WORKSPACE_KEY = 'oog.workspace';

/** Where the browser keeps the history that made the workspace. */
export const HISTORY_KEY = 'oog.workspace.history';

/** The id a new game names to load the browser's workspace (`?mods=@workspace`). */
export const WORKSPACE_MOD = '@workspace';

/** A file of the workspace pack kept in the browser, as the content loader reads it (`mods/@workspace/<path>`); null
 *  if there is none, or what is kept is not one (damaged). */
export function workspaceFile(stored: string | null, path: string): Json | null {
  if (!stored) return null;
  let pack: Json;

  try {
    pack = fromJSON(stored);
  } catch {
    return null;
  }

  if (!isJsonObject(pack) || !isJsonObject(pack.manifest) || !isJsonObject(pack.files)) return null;

  return path === 'pack.json' ? pack.manifest : (pack.files[path] ?? null);
}
