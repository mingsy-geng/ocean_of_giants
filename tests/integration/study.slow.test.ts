// The batch runner: a study run headless in worker threads, a row a run, to its CSV. (The full study,
// a thousand seeds: `node tools/oog.ts study om-study`.)
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { study } from '../../tools/study.ts';

describe('a study, headless', () => {
  it('runs seeds of an O&M strategy in worker threads, to a CSV', async () => {
    const r = await study('om-study', { seeds: 3, workers: 3, out: 'studies/test-om-study.csv' });

    const text = readFileSync(new URL('../../studies/test-om-study.csv', import.meta.url), 'utf8')
      .trim()
      .split('\n');

    expect(r).toMatchObject({ runs: 3, errors: [] });
    expect(text[0]).toBe('variant,seed,reached,revenue,cost,net,availability,availabilityEnergy,capacityFactor');
    expect(text).toHaveLength(4);
    expect(
      text.slice(1).every((l) => /^bundle-and-curtail,\d+,true,[\d.]+,[\d.]+,-?[\d.]+,0\.\d+,0\.\d+,0\.\d+$/.test(l)),
    ).toBe(true);
  }, 600_000);
});
