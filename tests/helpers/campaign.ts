// A whole campaign headless with the test auto-pilot, summarised as the baseline recorder summarised its runs.
import { createSim } from '../../src/game/owf/session/create';
import { autopilot } from '../../src/game/owf/session/autopilot';
import { summary } from '../../src/game/owf/construct/summary';
import { books } from '../../src/game/owf/construct/helpers';
import type { Game } from '../../src/game/owf/session/game';
import { coreContent } from './content';
import { fromJSON, toJSON, type Json } from '../../src/kernel';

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

/** A campaign run: its result, and the whole of it as the baseline records it (`RECORD=1` writes it there). */
export interface CampaignRun extends CampaignResult {
  record: Json;
}

/** Play to the end (or maxDays), the auto-pilot answering. stop: checked each quarter hour (a watchdog). */
export function playOut(g: Game, maxDays = 260, goAt = 0.6): void {
  while (g.t < maxDays * 24 && !books(g).done) {
    autopilot(g, goAt);
    g.advance(0.25);
  }
}

/** The events too many or too small to tell one run from another by (the milestones are what a baseline counts). */
const CHATTER = new Set([
  'step.start',
  'step.done',
  'step.resume',
  'marine.surface',
  'log',
  'notice',
  'go',
  'decision',
]);

export function runCampaign(seed: number, rings: number, maxDays = 260): CampaignRun {
  const g = createSim({ content: coreContent(), seed, rings });
  const events: Record<string, number> = {};

  g.events.onAny((type) => {
    if (!CHATTER.has(String(type))) events[String(type)] = (events[String(type)] ?? 0) + 1;
  });
  playOut(g, maxDays);
  const S = summary(g);

  const r: CampaignResult = {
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

  // the whole run, for the baseline: what it compares, and what tells you how a change moved it
  const record = fromJSON(
    toJSON({
      seed,
      rings,
      sites: S.target,
      done: r.done,
      days: r.days,
      cost: r.cost,
      ledger: S.ledger,
      wow: +S.wow.toFixed(1),
      aborts: S.aborts,
      holds: S.holds,
      lostNight: +S.lostNight.toFixed(1),
      lostWx: +S.lostWx.toFixed(1),
      damages: S.damages,
      cablesDamaged: S.cablesDamaged,
      gos: S.gos,
      autoGos: S.autoGos,
      firstPowerDay: S.firstPowerDay,
      exportLiveDay: S.exportLiveDay,
      faults: S.faults,
      faultsFixed: S.faultsFixed,
      breaches: S.breaches,
      checks: S.checks,
      storms: S.storms,
      energyNewMWh: Math.round(S.energy.new),
      availability: +S.energy.availability.toFixed(4),
      wildlife: S.wildlife,
      bySpread: S.bySpread,
      events,
    }),
  );

  return { ...r, record };
}
