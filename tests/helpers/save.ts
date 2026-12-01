import { parseSave, type SaveFile } from '../../src/game/owf/session/save';

/** A save back from its JSON text, which must read as one. */
export function saveOf(text: string): SaveFile {
  const r = parseSave(text);

  if (!r.ok) throw new Error(r.why);

  return r.save;
}
