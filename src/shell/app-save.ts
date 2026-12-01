// The 3D app's saves, v3 (docs/architecture.md section 7): the game as a save (its session's, with what
// the app's slots show, or its world's on its own), and any save as v3 to load (a v2 migrated).
import { fromJSON, type Json } from '../kernel';
import type { Content } from '../game/owf/content';
import type { Game } from '../game/owf/session/game';
import { saveSummary, saveToJSON, type SavedFarm, type SavedMod } from '../game/owf/session/save';
import {
  isSessionSave,
  readSessionSave,
  snapshotSession,
  snapshotWorld,
  type AnySave,
  type SessionSaveFile,
} from '../game/owf/session/session-save';
import type { OwfSession } from '../game/owf/session/session';

/** The game as a save: its session's (with the summary, the farm and the mods), or its world's on its own. */
export function appSnapshot(
  game: Game,
  owf: OwfSession | undefined,
  app: Json,
  plugins: string[],
  farm: SavedFarm | undefined,
  mods: SavedMod[],
): SessionSaveFile {
  const at = new Date().toISOString();

  if (!owf) return snapshotWorld(game, app, at, plugins, farm, mods);
  const save = snapshotSession(owf, app, at, plugins);
  save.summary = saveSummary(game);

  if (farm) save.farm = farm;

  if (mods.length) save.mods = mods;

  return save;
}

/** A save as v3 (a v2 migrated: the session-save reader's). */
export function asSession(save: AnySave, content: Content): SessionSaveFile {
  if (isSessionSave(save)) return save;
  const r = readSessionSave(fromJSON(saveToJSON(save)), content);

  if (!r.ok) throw new Error(`cannot load: ${r.why}`);

  return r.save;
}
