// The copilot's benchmark: over seeds and the three stakes, a game played on
// its recommendations (the default targets) reaches FID wherever the careful developer does, in no more months (and a
// few to spare for a different bid), clears the board's hurdle at GO, and every candidate it measured was one the game
// would take.
import { describe, expect, it } from 'vitest';
import { careful } from '../helpers/develop';
import { playCopilot } from '../helpers/copilot';

describe('the copilot’s benchmark', () => {
  for (const stakes of ['relaxed', 'standard', 'demanding'] as const)
    it(`on ${stakes} stakes, against the careful developer`, async () => {
      for (const seed of [7, 5, 13, 3]) {
        const bot = careful(seed, 'kindest'),
          r = await playCopilot(seed, stakes);

        expect(r.refused, `seed ${seed}`).toEqual([]);

        if (bot.G.s.stage !== 'fid') continue;
        expect(r.G.s.stage, `seed ${seed}`).toBe('built');
        expect(r.G.s.month, `seed ${seed}`).toBeLessThanOrEqual(bot.G.s.month + 3);
        expect(r.irr, `seed ${seed}`).toBeGreaterThanOrEqual(r.G.D.bank.hurdle);
      }
    }, 900_000);
});
