// The copilot's planner: the task planner picks the decision FID waits on (tasks.ts);
// its candidates are measured on copies of the game, or by their sampled futures (measure.ts, sims.ts); scored
// against the player's targets, the best few become the proposal's options, the recommended first, each with its
// reasons (score.ts). Asynchronous: it pauses between ledgers so the room keeps drawing.
import { ledgerOf as ledgerOfGame, type DevGame, type Ledger } from '../../develop';
import { measureOn } from './measure';
import { choose, type Measured } from './score';
import { nextDecision } from './tasks';
import type { PlanContext, Proposal } from './types';

export type { Option, PlanContext, Proposal, Step, Target, Targets } from './types';

export { leaseOdds } from './sims';

/** The next decision, its options scored against the targets (null: nothing to propose). `refused`: each candidate
 *  whose commands the game refused (not offered), with why. */
export async function propose(
  G: DevGame,
  L: Ledger,
  ctx: PlanContext,
  refused: (id: string, why: string) => void = () => {},
): Promise<Proposal | null> {
  const d = await nextDecision(G, L, ctx);

  if (!d) return null;
  const measured: Measured[] = [];

  for (const cand of d.candidates) {
    const m = measureOn(G, cand, d.uses, (c) => (c.s.design === G.s.design ? L : ledgerOfGame(c)));

    if (m.why !== undefined) refused(`${d.id}/${cand.id}`, m.why);
    else measured.push({ cand, measures: m.measures });

    if (d.uses.some((k) => k === 'floor' || k === 'harmony' || k === 'concern')) await ctx.pause();
  }

  if (!measured.length) return null;
  const { options, noneMeets } = choose(d, measured, ctx.targets);

  return {
    id: d.id,
    until: d.until,
    who: d.who,
    title: d.title,
    text: d.text,
    why: d.why,
    options,
    noneMeets,
    confidence: d.confidence,
  };
}
