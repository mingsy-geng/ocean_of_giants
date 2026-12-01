// Save and load on the whole 36-turbine farm: saved at day 40, loaded, both played to the end: the same campaign,
// state for state.
import { describe, expect, it } from 'vitest';
import { toJSON } from '../../src/kernel';
import { createSim } from '../../src/game/owf/session/create';
import { restoreGame, snapshotGame } from '../../src/game/owf/session/save';
import { summary } from '../../src/game/owf/construct/summary';
import { playOut } from '../helpers/campaign';
import { coreContent } from '../helpers/content';
import { saveOf } from '../helpers/save';
import { autopilot } from '../../src/game/owf/session/autopilot';

describe('save and load, the whole farm', () => {
  it('a game saved at day 40 and loaded finishes exactly as the original', () => {
    const a = createSim({ content: coreContent(), seed: 7, rings: 3 });

    while (a.t < 40 * 24) {
      autopilot(a, 0.6);
      a.advance(0.25);
    }

    const text = toJSON(snapshotGame(a));
    console.info(`save at day 40: ${(text.length / 1024).toFixed(0)} KB`);
    const b = restoreGame(coreContent(), saveOf(text));
    playOut(a);
    playOut(b);
    expect(summary(b)).toEqual(summary(a));
    expect(toJSON(b.store.snapshot())).toBe(toJSON(a.store.snapshot()));
  });
});
