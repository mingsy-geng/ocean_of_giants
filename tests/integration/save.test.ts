// Save and load: a game saved mid-campaign and loaded into a fresh game continues exactly as the original does.
import { describe, expect, it } from 'vitest';
import { toJSON } from '../../src/kernel';
import { createSim } from '../../src/game/owf/session/create';
import { autopilot } from '../../src/game/owf/session/autopilot';
import { checkSave, readSave, restoreGame, snapshotGame } from '../../src/game/owf/session/save';
import { coreContent } from '../helpers/content';
import { saveOf } from '../helpers/save';
import type { Game } from '../../src/game/owf/session/game';

const play = (g: Game, until: number) => {
  while (g.t < until - 1e-9) {
    autopilot(g, 0.6);
    g.advance(0.25);
  }
};

describe('save and load', () => {
  it('a loaded game continues exactly as the saved one', () => {
    const a = createSim({ content: coreContent(), seed: 7, rings: 1 });
    play(a, 12 * 24);
    const text = toJSON(snapshotGame(a, { camera: 'farm' }, '2026-10-07T12:00:00Z'));
    expect(text.length).toBeLessThan(250_000);
    const b = restoreGame(coreContent(), saveOf(text));
    expect(toJSON(b.store.snapshot())).toBe(toJSON(a.store.snapshot()));
    play(a, 18 * 24);
    play(b, 18 * 24);
    expect(toJSON(b.store.snapshot())).toBe(toJSON(a.store.snapshot()));
  }, 300_000); // (24 s alone; past 120 s under coverage with the suite in parallel, like the campaign replays)

  it('refuses saves it cannot read', () => {
    expect(checkSave(null)).toBe('not a saved game');
    expect(checkSave({ v: 1, game: 'p03-v0.3' })).toMatch(/older build/);
    expect(checkSave({ format: 'ocean-of-giants-save', v: 99 })).toMatch(/another version/);
    const future = { ...snapshotGame(createSim({ content: coreContent(), seed: 7, rings: 1 })), v: 99 };
    expect(readSave(future)).toEqual({ ok: false, why: 'a save from another version of the game (v99)' });
    expect(() => restoreGame(coreContent(), future)).toThrow(/cannot load/);
  });
});
