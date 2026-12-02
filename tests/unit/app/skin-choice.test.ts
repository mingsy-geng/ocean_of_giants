// Which skin a page wears (shell/skins.ts): `?skin=` first, then the player's setting, then the default
// (Instrument); a skin that isn't one, in either, is passed over.
import { describe, expect, it } from 'vitest';
import { DEFAULT_SKIN, chosenSkin } from '../../../src/shell/skins';
import { Settings, memoryStorage } from '../../../src/shell/persistence';

const choose = (query: string, saved: string | null = null): string => {
  const settings = new Settings(memoryStorage());

  if (saved !== null) settings.set('skin', saved);

  return chosenSkin(new URLSearchParams(query), settings);
};

describe('the skin a page wears', () => {
  it('is Instrument for a player who never chose one', () => {
    expect(DEFAULT_SKIN).toBe('instrument');
    expect(choose('')).toBe('instrument');
  });

  it("is the player's own, once chosen (paper too)", () => {
    expect(choose('', 'night-watch')).toBe('night-watch');
    expect(choose('', 'paper')).toBe('paper');
  });

  it("is the address's first, for that page", () => {
    expect(choose('?skin=logbook', 'night-watch')).toBe('logbook');
    expect(choose('?skin=mod:dusk')).toBe('mod:dusk');
  });

  it("passes over a skin that isn't one", () => {
    expect(choose('?skin=nonesuch', 'blueprint')).toBe('blueprint');
    expect(choose('', 'nonesuch')).toBe('instrument');
  });
});
