// The long recordings: the careful developer over every seed and goal, a year of operations, the Tight Grid built, and the careful
// developer's own farm built from its build pack. The parity suite: every change keeps these unchanged.
import { describe, expect, it } from 'vitest';
import {
  DEV_GOALS,
  DEV_SEEDS,
  carefulBuilt,
  developRun,
  farmCampaign,
  operatingYear,
  recorded,
} from '../helpers/recordings';

describe('the long runs, as recorded', () => {
  for (const seed of DEV_SEEDS)
    for (const goal of DEV_GOALS)
      it(`the careful developer: seed ${seed}, ${goal}`, () => {
        const made = developRun(seed, goal);

        expect(made).toEqual(recorded('develop-runs.json', `${seed}-${goal}`, made));
      });

  it('a year of operations (seed 7)', () => {
    const made = operatingYear(7);

    expect(made).toEqual(recorded('slow-runs.json', 'operate-year-7', made));
  }, 1_200_000);

  it('the Tight Grid built', () => {
    const made = farmCampaign('tight');

    expect(made).toEqual(recorded('slow-runs.json', 'farm-tight', made));
  }, 1_200_000);

  it('the careful developer’s farm built', () => {
    const made = carefulBuilt();

    expect(made).toEqual(recorded('slow-runs.json', 'careful-built', made));
  }, 1_200_000);
});
