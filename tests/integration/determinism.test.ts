// The same scenario and seed give the same game: two runs agree on every bit of state.
import { describe, expect, it } from 'vitest';
import { toJSON } from '../../src/kernel';
import { createSim } from '../../src/game/owf/session/create';
import { autopilot } from '../../src/game/owf/session/autopilot';
import { coreContent } from '../helpers/content';

describe('determinism', () => {
  it('two games of one seed are the same, state for state', () => {
    const run = () => {
      const g = createSim({ content: coreContent(), seed: 11, rings: 1 });

      while (g.t < 5 * 24) {
        autopilot(g, 0.6);
        g.advance(0.25);
      }

      return toJSON(g.store.snapshot());
    };

    expect(run()).toBe(run());
  });
});
