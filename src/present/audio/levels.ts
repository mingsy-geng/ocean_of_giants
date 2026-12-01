// The sound levels the browser keeps (the sound menu's, every page's: the 3D game's engine and the menus'
// jukebox), as a schema: a file from an older build, or one spoiled, reads as none (the defaults).
import { Type, type Static } from '@sinclair/typebox';
import { expectSchema, fromJSON, toJSON } from '../../kernel';

const Vol = Type.Number({ minimum: 0, maximum: 1 });

export const LevelsFile = Type.Object({
  vol: Type.Optional(
    Type.Partial(Type.Object({ master: Vol, music: Vol, voice: Vol, ambience: Vol, machinery: Vol, interface: Vol })),
  ),
  muted: Type.Optional(Type.Boolean()),
  music: Type.Optional(Type.Boolean()),
});

export type LevelsFile = Static<typeof LevelsFile>;

/** The levels as kept (none if the text isn't a levels file). */
export function readLevelsFile(text: string | null | undefined): LevelsFile {
  try {
    return expectSchema(LevelsFile, fromJSON(text ?? '{}'), 'the sound levels');
  } catch {
    return {};
  }
}

/** The levels as text to keep. */
export const levelsText = (f: LevelsFile): string => toJSON(f);
