// A whole campaign headless with the test auto-pilot, summarised as the baseline recorder summarised its runs.
import { createSim } from '../../src/game/owf/session/create';
import { autopilot } from '../../src/game/owf/session/autopilot';
import { summary } from '../../src/game/owf/construct/summary';
import { books } from '../../src/game/owf/construct/helpers';
import type { Game } from '../../src/game/owf/session/game';
import { coreContent } from './content';

export interface CampaignResult {
  seed: number;
  rings: number;
  done: boolean;
  days: number;
  cost: number;
  storms: number;
  faults: number;
  aborts: number;
  holds: number;
  breaches: number;
  firstPowerDay: number | null;
  exportLiveDay: number | null;
  bySpread: Record<string, { name: string; cost: number; wow: number }>;
}

/** Play to the end (or maxDays), the auto-pilot answering. stop: checked each quarter hour (a watchdog). */
export function playOut(g: Game, maxDays = 260, goAt = 0.6): void {
  while (g.t < maxDays * 24 && !books(g).done) {
    autopilot(g, goAt);
    g.advance(0.25);
  }
}

export function runCampaign(seed: number, rings: number, maxDays = 260): CampaignResult {
  const g = createSim({ content: coreContent(), seed, rings });
  playOut(g, maxDays);
  const S = summary(g);

  return {
    seed,
    rings,
    done: S.done,
    days: +S.days.toFixed(3),
    cost: Math.round(S.cost),
    storms: S.storms,
    faults: S.faults,
    aborts: S.aborts,
    holds: S.holds,
    breaches: S.breaches,
    firstPowerDay: S.firstPowerDay,
    exportLiveDay: S.exportLiveDay,
    bySpread: S.bySpread,
  };
}
