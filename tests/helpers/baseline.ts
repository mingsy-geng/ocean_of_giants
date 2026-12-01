import { expect } from 'vitest';
import type { CampaignResult } from './campaign';
import baseline from '../fixtures/construct-baseline.json';

export interface BaselineRun extends CampaignResult {
  bySpread: Record<string, { name: string; cost: number; wow: number; aborts: number; holds: number }>;
}

export const BASELINE: BaselineRun[] = baseline.runs;

export const baselineOf = (seed: number, rings: number): BaselineRun =>
  BASELINE.find((r) => r.seed === seed && r.rings === rings)!;

/** The campaign is the baseline's: the same days, cost to the euro, events and every vessel's books. */
export function expectSameAsBaseline(r: CampaignResult): void {
  const b = baselineOf(r.seed, r.rings);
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
