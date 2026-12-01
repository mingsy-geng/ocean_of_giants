// Scoring against the player's targets: Wierzbicki's reference-point method.
// Each target's measure becomes a margin in the target's own units, scaled (a euro of floor against a point of
// Harmony), positive when better than the target. A candidate's achievement is its smallest margin plus a hundredth of
// their sum: it honours the targets rather than trading one away for another. Those meeting every target come first;
// of the rest only those no shown one beats on every target are shown; a candidate that shows a tool is kept.
import type { Candidate, Decision, Measures, Option, TargetId, TargetLine, Targets } from './types';
import { TARGETS, TARGET_IDS } from './targets';

/** How near the best an achievement counts as a tie (scale units: €0.5 of floor, a point of Harmony, 0.1% of
 *  return). */
const TIE = 0.1;

/** A measured candidate. */
export interface Measured {
  cand: Candidate;
  measures: Measures;
}

/** The targets a decision is read on that the player has set (the budget can be off). */
const read = (uses: readonly TargetId[], t: Targets): TargetId[] => uses.filter((k) => k !== 'budget' || t.budget > 0);

/** A measure's margin over its target, in scale units (+ better). The budget's target is money left ≥ 0. */
export function margin(k: TargetId, value: number, t: Targets): number {
  const def = TARGETS[k],
    target = k === 'budget' ? 0 : t[k];

  return (def.up ? value - target : target - value) / def.scale;
}

export interface Scored extends Measured {
  margins: Partial<Record<TargetId, number>>;
  /** The smallest margin, plus a hundredth of their sum. */
  achievement: number;
  meets: boolean;
}

export function score(m: Measured, uses: readonly TargetId[], t: Targets): Scored {
  const margins: Partial<Record<TargetId, number>> = {},
    got: number[] = [];

  for (const k of read(uses, t)) {
    const v = m.measures[k];

    if (v === undefined) continue;
    const g = margin(k, v, t);
    margins[k] = g;
    got.push(g);
  }

  const least = got.length ? Math.min(...got) : 0;

  return {
    ...m,
    margins,
    achievement: least + 0.01 * got.reduce((a, b) => a + b, 0),
    meets: got.every((g) => g >= 0),
  };
}

/** One beats another on every target read (and somewhere strictly). */
const beats = (a: Scored, b: Scored): boolean => {
  let strict = false;

  for (const k of TARGET_IDS) {
    if (b.margins[k] === undefined) continue;

    const x = a.margins[k] ?? -Infinity,
      y = b.margins[k] ?? -Infinity;

    if (x < y) return false;

    if (x > y) strict = true;
  }

  return strict;
};

/** A target's line: met or not, the value and the target. */
function line(k: TargetId, s: Scored, t: Targets): TargetLine {
  const def = TARGETS[k],
    v = s.measures[k] ?? 0,
    g = s.margins[k] ?? 0,
    met = g >= 0;

  if (k === 'budget')
    return {
      id: k,
      met,
      text: met ? `within the budget (${def.show(v)})` : `over the budget by ${def.show(-v).replace(' left', '')}`,
    };

  const target = def.show(t[k]),
    name = def.label.replace(/ at (most|least)$/, '').replace(/^No concern above$/, 'the highest concern');

  return { id: k, met, text: `${name} ${def.show(v)} (${met ? 'target' : 'your target'} ${target})` };
}

/** The options chosen for a decision, and whether none meets every target. */
export interface Chosen {
  options: Option[];
  noneMeets: boolean;
}

/** The decision's candidates, scored and chosen: up to four options, the recommended first. */
export function choose(d: Decision, measured: readonly Measured[], t: Targets): Chosen {
  const scored = measured.map((m) => score(m, d.uses, t));

  // (the board's own questions: in the board's order, the advisor's first)
  const ranked = d.given
    ? scored
    : [...scored].sort((a, b) => Number(b.meets) - Number(a.meets) || b.achievement - a.achievement);

  // (near enough the best is as good: the advisor's own order breaks the tie, so GO isn't put off for a sampled
  // tenth of a percent)
  const top = ranked[0],
    first = top && scored.find((s) => s.meets === top.meets && s.achievement >= top.achievement - TIE);

  if (first && first !== top) {
    ranked.splice(ranked.indexOf(first), 1);
    ranked.unshift(first);
  }

  const shown: Scored[] = [];

  for (const s of ranked) {
    if (shown.length >= 4) break;

    // (one that meets every target is always worth showing; of the others, one no shown option beats)
    if (d.given || s.meets || !shown.some((o) => beats(o, s))) shown.push(s);
  }

  // (a candidate that shows how a tool works stays on the list)
  for (const s of ranked)
    if (s.cand.teach && !shown.includes(s)) {
      if (shown.length >= 4) shown.pop();
      shown.push(s);
    }

  const options = shown.map((s, i): Option => {
    const lines = TARGET_IDS.filter((k) => s.margins[k] !== undefined)
      .sort((a, b) => (s.margins[a] ?? 0) - (s.margins[b] ?? 0))
      .map((k) => line(k, s, t));

    return {
      id: s.cand.id,
      label: s.cand.label,
      pros: s.cand.pros ?? [],
      cons: s.cand.cons ?? [],
      lines,
      meets: s.meets,
      recommended: i === 0,
      cmds: s.cand.cmds,
      steps: s.cand.steps,
      learn: s.cand.learn,
    };
  });

  return { options, noneMeets: !d.given && !scored.some((s) => s.meets) && read(d.uses, t).length > 0 };
}
