import { readFileSync, writeFileSync } from 'node:fs';
import { expect } from 'vitest';
import type { CampaignResult, CampaignRun } from './campaign';
import { RECORDING } from './recordings';
import { fromJSON, isJsonObject, toJSON } from '../../src/kernel';
import baseline from '../fixtures/construct-baseline.json';

export interface BaselineRun extends CampaignResult {
  bySpread: Record<string, { name: string; cost: number; wow: number; aborts: number; holds: number }>;
}

export const BASELINE: BaselineRun[] = baseline.runs;

export const baselineOf = (seed: number, rings: number): BaselineRun =>
  BASELINE.find((r) => r.seed === seed && r.rings === rings)!;

const FILE = new URL('../fixtures/construct-baseline.json', import.meta.url);

/** Write a run into the baseline in place of the one for its seed and rings (`RECORD=1`, on the reference behaviour:
 *  `RECORD=1 npx vitest run --project slow tests/integration/campaigns.slow.test.ts` records all nine). */
function recordRun(r: CampaignRun): void {
  const now = fromJSON(readFileSync(FILE, 'utf8')),
    runs = isJsonObject(now) ? now.runs : null;

  if (!isJsonObject(now) || !Array.isArray(runs)) throw new Error('construct-baseline.json has no runs');

  const run = r.record,
    i = runs.findIndex((x) => isJsonObject(x) && x.seed === r.seed && x.rings === r.rings);

  if (i < 0) runs.push(run);
  else runs[i] = run;
  writeFileSync(FILE, `${toJSON(now, 1)}\n`);
}

/** The campaign is the baseline's: the same days, cost to the euro, events and every vessel's books. */
export function expectSameAsBaseline(r: CampaignRun): void {
  if (RECORDING) recordRun(r);

  const b: CampaignResult = RECORDING ? r : baselineOf(r.seed, r.rings);
  expect(r.done).toBe(true);
  expect({
    days: r.days,
    cost: r.cost,
    storms: r.storms,
    faults: r.faults,
    aborts: r.aborts,
    holds: r.holds,
    breaches: r.breaches,
  }).toEqual({
    days: b.days,
    cost: b.cost,
    storms: b.storms,
    faults: b.faults,
    aborts: b.aborts,
    holds: b.holds,
    breaches: b.breaches,
  });
  expect(r.firstPowerDay).toBe(b.firstPowerDay);
  expect(r.exportLiveDay).toBe(b.exportLiveDay);

  for (const [id, s] of Object.entries(b.bySpread)) expect(r.bySpread[id]?.cost, id).toBe(s.cost);
}
