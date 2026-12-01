// The careful developer's runs, as recorded: every meeting's state, the dossier and the build pack.
// The fast suite plays seed 7 under the three goals and a lost lease; recordings.slow.test.ts plays every seed.
// The parity suite: every change keeps these unchanged.
import { describe, expect, it } from 'vitest';
import { DEV_GOALS, developRun, recorded } from '../helpers/recordings';

describe('the careful developer, as recorded', () => {
  for (const goal of DEV_GOALS)
    it(`seed 7, ${goal}`, () => {
      const made = developRun(7, goal);

      expect(made).toEqual(recorded('develop-runs.json', `7-${goal}`, made));
    });

  it('seed 3, the lease lost (bid at 1.3 × the estimate)', () => {
    const made = developRun(3, 'kindest', 1.3);

    expect(made.won).toBe(false);
    expect(made).toEqual(recorded('develop-runs.json', '3-lost', made));
  });
});
