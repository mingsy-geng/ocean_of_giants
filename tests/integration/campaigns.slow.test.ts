// Every baseline campaign (6, 18 and 36 turbines): exactly the baseline's. The slow suite: npm run test:slow.
import { describe, it } from 'vitest';
import { runCampaign } from '../helpers/campaign';
import { BASELINE, expectSameAsBaseline } from '../helpers/baseline';

describe.each(BASELINE.map((b) => [b.seed, b.rings] as const))('seed %i, %i rings', (seed, rings) => {
  it('plays out exactly as the reference run', () => expectSameAsBaseline(runCampaign(seed, rings)));
});
