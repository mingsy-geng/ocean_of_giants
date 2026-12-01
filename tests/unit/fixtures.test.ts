import { describe, expect, it } from 'vitest';
import baseline from '../fixtures/construct-baseline.json';
import leaf from '../fixtures/model-baseline.json';

// The recorded baselines the game is checked against.
describe('the baselines', () => {
  it('has whole campaigns for every baseline seed, all finished', () => {
    const { runs } = baseline;
    expect(runs.length).toBe(9);

    for (const r of runs) expect(r.done, `seed ${r.seed} rings ${r.rings}`).toBe(true);
  });
  it('has the leaf-model fixtures', () => {
    for (const k of [
      'rng',
      'weather',
      'conditions',
      'efficiency',
      'tides',
      'geo',
      'bathy',
      'routes',
      'survey',
      'wakes',
      'noise',
      'world',
    ])
      expect(leaf).toHaveProperty(k);
  });
});
