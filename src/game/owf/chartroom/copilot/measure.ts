// Measuring a candidate: its commands are tried on a copy of the game (its
// state is small: a copy is a tenth of a millisecond) and the copy's ledger is read, on what the player knows (never
// the ledger's hindsight). The budget's measure is the money left after what the candidate commits.
import { CONCERN_IDS, devCommand, devSpent, type DevCommand, type DevGame, type Ledger } from '../../develop';
import type { Candidate, Measures, TargetId } from './types';

/** A copy of the game: its own state, the zone and the content shared (read only). */
export const copyOf = (G: DevGame): DevGame => ({ ...G, s: structuredClone(G.s) });

/** The copy after these commands, or why one was refused. */
export function tryOn(G: DevGame, cmds: readonly DevCommand[]): { G: DevGame } | { why: string } {
  const c = copyOf(G);

  for (const cmd of cmds) {
    const r = devCommand(c, cmd);

    if (!r.ok) return { why: `${cmd.type}: ${r.why ?? 'refused'}` };
  }

  return { G: c };
}

/** The development budget left (€): the budget, less what the team, the surveys and the consent have cost. */
export const budgetLeft = (G: DevGame): number => {
  const s = G.s;

  return s.budget - devSpent(s);
};

/** What the ledger says on the targets it speaks to. */
export const ledgerMeasures = (L: Ledger): Measures => ({
  floor: L.floor,
  harmony: L.harmony,
  concern: L.n ? Math.max(...CONCERN_IDS.map((k) => L.concerns[k])) : 0,
});

/** A candidate measured on the targets a decision uses: tried on a copy (its ledger, the budget left after it), its
 *  own sampled measures over those. Null if its commands are refused (it is not offered). */
export function measureOn(
  G: DevGame,
  cand: Candidate,
  uses: readonly TargetId[],
  ledgerOf: (G: DevGame) => Ledger,
): { measures: Measures; why?: undefined } | { measures?: undefined; why: string } {
  // (measures worked out another way for every target read: no copy needed)
  if (uses.every((k) => cand.measures?.[k] !== undefined || (k === 'budget' && !cand.cmds.length))) {
    const m: Measures = { ...cand.measures };

    if (uses.includes('budget')) m.budget = budgetLeft(G) - (cand.cost ?? 0);

    return { measures: m };
  }

  const tried = tryOn(G, cand.cmds);

  if ('why' in tried) return { why: tried.why };
  const needsLedger = uses.some((k) => k === 'floor' || k === 'harmony' || k === 'concern');

  const m: Measures = needsLedger ? ledgerMeasures(ledgerOf(tried.G)) : {};
  m.budget = budgetLeft(tried.G) - (cand.cost ?? 0);

  return { measures: { ...m, ...cand.measures } };
}
