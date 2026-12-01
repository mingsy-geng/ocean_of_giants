// Save and load (format v2): the whole game is its store, so a save is a snapshot of it (the survey's coverage grid
// run-length coded) with the scenario, seed and farm size it was built from; a load builds a fresh game from those
// (the weather, the seabed and the other derived services come from them), puts the snapshot back and rebuilds what
// is derived from the state. The loaded game continues exactly as the saved one would have: every plan, step in
// hand, random stream and forecast issue is in the snapshot.
// Older formats pass through the migration registry; v1 saves are not read.
import { Type, type Static } from '@sinclair/typebox';
import {
  TJson,
  conforms,
  doc,
  fromJSON,
  isJsonObject,
  isNumber,
  isString,
  issues,
  toJSON,
  type Json,
} from '../../../kernel';
import type { Content } from '../content';
import { SURVEY } from '../../../libs/maritime/components';
import { createSim } from './create';
import type { Game, SimPlugin } from './game';
import { when } from '../../../libs/maritime/journal';
import { totalCost, turbineSites } from '../construct/helpers';
import { operating } from './phase';
import { ops } from '../operate/books';

export const SAVE_FORMAT = 'ocean-of-giants-save';

export const SAVE_VERSION = 2;

export const SAVE_GAME = 'p07-v0.7';

export const SaveSummary = Type.Object({
  day: Type.Number(),
  clock: Type.String(),
  cost: Type.Number(),
  live: Type.Number(),
  sites: Type.Number(),
  /** An operating farm's: what it has earned (its saves show that, not a build's cost). */
  revenue: Type.Optional(Type.Number()),
});

export type SaveSummary = Static<typeof SaveSummary>;

/** A game on a build pack's farm: the pack (its scenario is made from it) and the address that names it. */
export const SavedFarm = Type.Object({ address: Type.String(), pack: TJson });

export type SavedFarm = Static<typeof SavedFarm>;

/** A mod in a save, by its hash: the start's (the address names it) or one loaded into the game since. */
export const SavedMod = Type.Object({
  id: Type.String(),
  hash: doc(Type.String(), "Its pack's hash (its manifest, data and code as loaded): a load says if it differs."),
  atStart: doc(Type.Boolean(), 'Loaded with the game (its address names it), not into it since.'),
  url: Type.Optional(doc(Type.String(), "Its folder's address: a load fetches it from there.")),
  body: Type.Optional(doc(TJson, "The pack whole, for one given inline (an agent's module): a load loads it.")),
});

export type SavedMod = Static<typeof SavedMod>;

/** A whole store as plain data (kernel/store.ts). */
export const StoreSnapshotSchema = Type.Object({
  ids: Type.Array(Type.String()),
  components: Type.Record(Type.String(), Type.Record(Type.String(), TJson)),
  resources: Type.Record(Type.String(), TJson),
});

/** A save file (format v2), as a schema: a load checks it before it reads a field. */
export const SaveFile = Type.Object({
  format: Type.Literal(SAVE_FORMAT),
  v: Type.Number(),
  game: Type.String(),
  savedAt: Type.String(),
  scenario: Type.String(),
  seed: Type.Number(),
  rings: Type.Number(),
  t: Type.Number(),
  plugins: doc(Type.Array(Type.String()), 'Plugins beyond the built-in ones (mods), by id: a load needs them too.'),
  mods: Type.Optional(doc(Type.Array(SavedMod), 'The mods by their hash, and those loaded since.')),
  state: StoreSnapshotSchema,
  app: doc(
    TJson,
    "The app's view and settings as you left them (the camera, lenses, speed...): the app reads it back.",
  ),
  summary: SaveSummary,
  farm: Type.Optional(
    doc(SavedFarm, "A game on a build pack's farm (`&pack=…&farm=…&built=…`); absent for the reference farm."),
  ),
  versions: Type.Optional(
    doc(Type.Record(Type.String(), Type.Number()), "Each store key's version when it was saved."),
  ),
});

export type SaveFile = Static<typeof SaveFile>;

/** A save read from outside: the save, or why this build can't load it. */
export type SaveRead = { ok: true; save: SaveFile } | { ok: false; why: string };

/** Upgrades from an older version to the next, by the version they read. */
export const MIGRATIONS: Record<number, (save: SaveFile) => SaveFile> = {};

export function saveSummary(g: Game): SaveSummary {
  const sites = turbineSites(g),
    out: SaveSummary = {
      day: Math.floor(g.t / 24) + 1,
      clock: when(g, g.t),
      cost: totalCost(g),
      live: sites.filter((s) => s.live).length,
      sites: sites.length,
    };

  // (an operating farm: its date on the calendar, and what it has earned)
  if (operating(g) && g.calendar) {
    out.clock = `${g.calendar.label(g.t)} ${String(Math.floor(g.calendar.date(g.t).hour)).padStart(2, '0')}:00`;
    out.revenue = ops(g).money.revenue;
  }

  return out;
}

/** The game as a save (savedAt: the wall-clock time, which the sim does not know). */
export function snapshotGame(
  g: Game,
  app: Json = {},
  savedAt = '',
  plugins: string[] = [],
  farm?: SavedFarm,
  mods: SavedMod[] = [],
): SaveFile {
  const save: SaveFile = {
    format: SAVE_FORMAT,
    v: SAVE_VERSION,
    game: SAVE_GAME,
    savedAt,
    scenario: g.scenario.id,
    seed: g.seed,
    rings: g.rings,
    t: g.t,
    plugins,
    state: g.store.snapshot(),
    app,
    summary: saveSummary(g),
    versions: g.store.versions(),
  };

  if (farm) save.farm = farm;

  if (mods.length) save.mods = mods;

  return save;
}

/** Why a save of this version can't be brought up to this one, or null. */
function versionWhy(v: number): string | null {
  let n = v;

  while (n < SAVE_VERSION && MIGRATIONS[n]) n++;

  return n === SAVE_VERSION ? null : `a save from another version of the game (v${v})`;
}

/** Is this a save this build can load? (null if so, else why not) */
export function checkSave(save: Json | undefined): string | null {
  if (!isJsonObject(save)) return 'not a saved game';

  if (save.format !== SAVE_FORMAT)
    return isString(save.game) && save.game.startsWith('p03')
      ? 'a save from an older build: this one reads only its own saves'
      : 'not a saved game';

  return versionWhy(isNumber(save.v) ? save.v : 0);
}

/** A save from JSON data: checked for its format and version, then against the save's schema. */
export function readSave(data: Json): SaveRead {
  const why = checkSave(data);

  if (why) return { ok: false, why };

  if (!conforms(SaveFile, data)) {
    const [first] = issues(SaveFile, data, 1);

    return { ok: false, why: `a damaged save (${first?.path ?? '/'}: ${first?.message ?? 'not a save'})` };
  }

  return { ok: true, save: data };
}

/** A save from its JSON text. */
export function parseSave(text: string): SaveRead {
  let data: Json;

  try {
    data = fromJSON(text);
  } catch (e) {
    return { ok: false, why: `not a saved game (${e instanceof Error ? e.message : 'not JSON'})` };
  }

  return readSave(data);
}

/** Bring an older save up to this version. */
export function migrate(save: SaveFile): SaveFile {
  let s = save;

  while (s.v < SAVE_VERSION) {
    const m = MIGRATIONS[s.v];

    if (!m) throw new Error(`no migration from save version ${s.v}`);
    s = m(s);
  }

  return s;
}

/** A fresh game from the save's scenario, seed and size, with the saved state put back. */
export function restoreGame(content: Content, save: SaveFile, plugins: SimPlugin[] = []): Game {
  const why = save.format === SAVE_FORMAT ? versionWhy(save.v) : 'not a saved game';

  if (why) throw new Error(`cannot load: ${why}`);
  const s = migrate(save);
  const g = createSim({ content, scenario: s.scenario, seed: s.seed, rings: s.rings, plugins });
  g.store.restore(s.state, [SURVEY]);
  const broken = g.store.check(3);

  if (broken.length) throw new Error(`cannot load: a damaged save (${broken.join('; ')})`);
  g.rebuildDerived();

  return g;
}

export { toJSON as saveToJSON };
