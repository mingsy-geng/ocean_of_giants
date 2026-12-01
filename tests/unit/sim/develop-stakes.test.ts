// The stakes: a new game chooses how much the sea's other users (fishing, sealife and shipping) ask of the layout.
// Standard is the reference game (and a game without stakes, an old save, is standard); relaxed lets the Chief Engineer's sensible drafts
// pass most advisors; demanding asks more. The stakes are the game's own and reach the ledger.
import { describe, expect, it } from 'vitest';
import {
  AUTO_GOALS,
  CONCERN_IDS,
  autoDraft,
  ledgerOf,
  newDevelop,
  terms,
  type Stakes,
} from '../../../src/game/owf/develop';
import { coreContent } from '../../helpers/content';

const concerns = (stakes: Stakes | undefined, goal: (typeof AUTO_GOALS)[number]) => {
  const G = newDevelop(coreContent(), 7, stakes);
  G.s.design = autoDraft(G.D, G.zone, goal);

  return ledgerOf(G).concerns;
};

describe('the stakes', () => {
  it('standard is the reference game, with or without the setting', () => {
    expect(concerns(undefined, 'cheapest')).toEqual({
      fishing: 1,
      view: 2,
      kittiwake: 1,
      porpoise: 2,
      shipping: 0,
      radar: 2,
    });
    expect(concerns('standard', 'cheapest')).toEqual(concerns(undefined, 'cheapest'));
    expect(newDevelop(coreContent(), 7, 'standard').s.stakes).toBeUndefined();
  });

  it('relaxed lets the cheapest draft pass the fishers and the birds', () => {
    const c = concerns('relaxed', 'cheapest');

    expect([c.fishing, c.kittiwake, c.porpoise]).toEqual([0, 0, 1]);
  });

  it('asks less when relaxed and more when demanding, of every draft and every concern', () => {
    for (const goal of AUTO_GOALS) {
      const [r, s, d] = (['relaxed', 'standard', 'demanding'] as const).map((k) => concerns(k, goal));

      for (const k of CONCERN_IDS) {
        expect(r[k], `${goal} ${k}`).toBeLessThanOrEqual(s[k]);
        expect(s[k], `${goal} ${k}`).toBeLessThanOrEqual(d[k]);
      }
    }
  });

  it('is the game’s own: kept in its state and handed to the ledger', () => {
    const G = newDevelop(coreContent(), 7, 'relaxed');

    expect(G.s.stakes).toBe('relaxed');
    expect(terms(G).stakes).toBe('relaxed');
  });
});
