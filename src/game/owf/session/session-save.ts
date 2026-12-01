// Save v3 (docs/architecture.md section 7): one session, one save. It holds the store's snapshot (the
// develop game's state in it beside the world's), each key's version, the phase, the seed and, for a session that
// started at a phase, its scenario. Older saves load through migrations: a 3D game's (v2) becomes a session at
// construction or operations; the Chart Room's (its DevState, as it kept it) a session at development. The
// 3D app saves v3 too (with what its slots show: the summary, and its farm's address), and loads every save, v2 or
// v3, through `restoreSession`: a loaded game is a session again.
import { Type, type Static } from '@sinclair/typebox';
import { TJson, conforms, fromJSON, issues, isJsonObject, type Json } from '../../../kernel';
import type { Content } from '../content';
import { DevState } from '../develop';
import {
  SAVE_FORMAT,
  SAVE_GAME,
  SaveSummary,
  SavedFarm,
  SavedMod,
  StoreSnapshotSchema,
  parseSave,
  readSave,
  saveSummary,
  type SaveFile,
} from './save';
import { OwfSession, type Phase } from './session';
import type { Game, SimPlugin } from './game';

export const SESSION_SAVE_VERSION = 3;

export const SessionSaveFile = Type.Object({
  format: Type.Literal(SAVE_FORMAT),
  v: Type.Literal(SESSION_SAVE_VERSION),
  game: Type.String(),
  savedAt: Type.String(),
  phase: Type.Union([Type.Literal('develop'), Type.Literal('construct'), Type.Literal('operate')]),
  seed: Type.Number(),
  /** A session that started at a phase from a scenario (the reference farm, the menu's Operate), not a pack. */
  scenario: Type.Optional(Type.String()),
  rings: Type.Optional(Type.Number()),
  plugins: Type.Array(Type.String()),
  /** The mods by their hash, and those loaded since. */
  mods: Type.Optional(Type.Array(SavedMod)),
  /** The 3D app's: what its slots show, and its farm's address and pack (a farm from a build pack). */
  summary: Type.Optional(SaveSummary),
  farm: Type.Optional(SavedFarm),
  state: StoreSnapshotSchema,
  versions: Type.Record(Type.String(), Type.Number()),
  app: TJson,
});

export type SessionSaveFile = Static<typeof SessionSaveFile>;

/** The session as a save. */
export function snapshotSession(s: OwfSession, app: Json = {}, savedAt = '', plugins: string[] = []): SessionSaveFile {
  const g = s.game;

  const save: SessionSaveFile = {
    format: SAVE_FORMAT,
    v: SESSION_SAVE_VERSION,
    game: SAVE_GAME,
    savedAt,
    phase: s.phase,
    seed: s.seed,
    plugins,
    state: s.store.snapshot(),
    versions: s.store.versions(),
    app,
  };

  // (a world from a scenario, not a pack: the save names it)
  if (g && !s.pack()) {
    save.scenario = g.scenario.id;
    save.rings = g.rings;
  }

  return save;
}

/** A 3D world as a save (v3), for a game not in a session (one started on its own): its phase from its
 *  scenario, with what the app's slots show (the summary), its farm and its mods. */
export function snapshotWorld(
  g: Game,
  app: Json,
  savedAt: string,
  plugins: string[],
  farm?: SavedFarm,
  mods: SavedMod[] = [],
): SessionSaveFile {
  const phases = g.content.scenarios[g.scenario.id]?.phases ?? [],
    phase: Phase = phases.includes('operate') && !phases.includes('construct') ? 'operate' : 'construct';

  const save: SessionSaveFile = {
    format: SAVE_FORMAT,
    v: SESSION_SAVE_VERSION,
    game: SAVE_GAME,
    savedAt,
    phase,
    seed: g.seed,
    scenario: g.scenario.id,
    rings: g.rings,
    plugins,
    state: g.store.snapshot(),
    versions: g.store.versions(),
    app,
    summary: saveSummary(g),
  };

  if (farm) save.farm = farm;

  if (mods.length) save.mods = mods;

  return save;
}

/** A save either way: v3, or an older v2 (which loads by migrating, `readSessionSave`). */
export type AnySave = SaveFile | SessionSaveFile;

export type AnySaveRead = { ok: true; save: AnySave } | { ok: false; why: string };

export const isSessionSave = (s: AnySave): s is SessionSaveFile => s.v === SESSION_SAVE_VERSION;

/** A save from its text: v3 as it is, else as a v2 is read (or why not). */
export function parseAnySave(text: string): AnySaveRead {
  try {
    const d = fromJSON(text);

    if (conforms(SessionSaveFile, d)) return { ok: true, save: d };
  } catch {
    // (not JSON: v2's reader says why)
  }

  return parseSave(text);
}

/** A save from outside, as v3: v2 saves and the Chart Room's DevState saves migrated; or why not. */
export function readSessionSave(
  data: Json,
  content: Content,
): { ok: true; save: SessionSaveFile } | { ok: false; why: string } {
  if (conforms(SessionSaveFile, data)) return { ok: true, save: data };

  // the Chart Room's save: its DevState as it was
  if (conforms(DevState, data)) return { ok: true, save: fromDevState(data) };

  if (isJsonObject(data) && data.v === SESSION_SAVE_VERSION) {
    const [first] = issues(SessionSaveFile, data, 1);

    return { ok: false, why: `a damaged save (${first?.path ?? '/'}: ${first?.message ?? ''})` };
  }

  const r = readSave(data);

  return r.ok ? { ok: true, save: fromV2(r.save, content) } : r;
}

/** A session from a save (read by readSessionSave). */
export const restoreSession = (content: Content, save: SessionSaveFile, plugins: SimPlugin[] = []): OwfSession =>
  OwfSession.restore(content, save, plugins);

/** An older 3D save (v2): the world at construction or operations; its farm's pack, if it had one, the session's. */
function fromV2(v2: SaveFile, content: Content): SessionSaveFile {
  const phases = content.scenarios[v2.scenario]?.phases ?? [];
  const phase: Phase = phases.includes('operate') && !phases.includes('construct') ? 'operate' : 'construct';
  const pack = v2.farm?.pack;
  const session: Json = pack === undefined ? { phase, seed: v2.seed } : { phase, seed: v2.seed, pack };

  const save: SessionSaveFile = {
    format: SAVE_FORMAT,
    v: SESSION_SAVE_VERSION,
    game: v2.game,
    savedAt: v2.savedAt,
    phase,
    seed: v2.seed,
    plugins: v2.plugins,
    state: { ...v2.state, resources: { ...v2.state.resources, session } },
    versions: v2.versions ?? {},
    app: v2.app,
  };

  if (pack === undefined) {
    save.scenario = v2.scenario;
    save.rings = v2.rings;
  }

  if (v2.mods) save.mods = v2.mods;

  return save;
}

/** The Chart Room's save: a session at development, its state the store's `develop.state`. */
function fromDevState(s: DevState): SessionSaveFile {
  return {
    format: SAVE_FORMAT,
    v: SESSION_SAVE_VERSION,
    game: SAVE_GAME,
    savedAt: '',
    phase: 'develop',
    seed: s.seed,
    plugins: [],
    state: {
      ids: [],
      components: {},
      resources: { 'develop.state': structuredClone(s), session: { phase: 'develop', seed: s.seed } },
    },
    versions: {},
    app: {},
  };
}
