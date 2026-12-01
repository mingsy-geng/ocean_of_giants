// The whole campaign, 6 turbines, seed 9 (the quickest, with the most aborts and holds): exactly the baseline's.
import { describe, it } from 'vitest';
import { runCampaign } from '../helpers/campaign';
import { expectSameAsBaseline } from '../helpers/baseline';

describe('the whole campaign (6 turbines, seed 9)', () => {
  // ~30 s alone; under coverage, beside the other suites in parallel, it can take four times that (300 s)
  it('plays out exactly as the reference run', () => expectSameAsBaseline(runCampaign(9, 1)), 300_000);
});
