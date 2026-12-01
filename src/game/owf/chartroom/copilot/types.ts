// The copilot's language. A decision the planner puts to the player has candidates:
// each the game's own commands (tried on a copy of the game and measured on the ledger) and the steps that play it on
// the real controls. Scored against the player's targets, the best few become the proposal's options. plan.ts makes
// them; driver.ts plays the steps; panel.ts shows the rest.
import type { ChartPoint } from '../../content';
import type { Design, DevCommand, Ledger } from '../../develop';

/** A control the copilot works: the first visible element matching `css` (and holding `text`, if given). */
export interface Target {
  css: string;
  text?: string;
  /** Inside this container (the first match): a button that appears in more than one place (a concern's Contest). */
  in?: Target;
}

/** One move on the real controls, with what the copilot says as it makes it. */
export type Step =
  | { do: 'click'; at: Target; say: string; unless?: string }
  | { do: 'type'; at: Target; value: string; say: string }
  | { do: 'tap'; on: ChartPoint; say: string }
  | { do: 'drag'; from: ChartPoint; to: ChartPoint; say: string }
  | { do: 'key'; key: string; say: string };

/** The player's targets, by what they measure. */
export type TargetId = 'floor' | 'harmony' | 'concern' | 'lease' | 'cfd' | 'irr' | 'budget';

/** The targets as set: a number each (`budget`: 1 on, 0 off). */
export type Targets = Record<TargetId, number>;

/** What a candidate scores on each target it is read on (`budget`: the money left after it, €). */
export type Measures = Partial<Record<TargetId, number>>;

/** A way through a decision, before it is scored. */
export interface Candidate {
  id: string;
  label: string;
  /** The game's own commands it amounts to (tried on a copy to measure it). */
  cmds: DevCommand[];
  /** What it commits of the development budget (€), when its commands don't spend it at once (a survey's months). */
  cost?: number;
  /** Measures worked out another way (the sampled futures), taking the place of the copy's. */
  measures?: Measures;
  /** What the targets can't say of it, as lines (+ gains, − costs). */
  pros?: string[];
  cons?: string[];
  /** A candidate that shows how a tool works ("by hand"): always offered when it is a candidate. */
  teach?: boolean;
  steps: Step[];
  /** How to do it yourself next time, in a line. */
  learn: string;
}

/** A decision the planner puts to the player: its advisor, its words, its candidates, the targets it is read on. */
export interface Decision {
  /** Its kind (a "not now" holds for the month, by this id). */
  id: string;
  /** When set, a "not now" holds while this stays the same (not just the month): what the decision turns on. */
  until?: string;
  who: string;
  title: string;
  text: string;
  /** Why it is the decision now (the task planner's chain: "the counts, then the consent, then FID"). */
  why?: string;
  candidates: Candidate[];
  /** The targets it is read on. */
  uses: TargetId[];
  /** Ranked by the given order, not the targets (the board's own choices: the advisor's first). */
  given?: boolean;
  /** What is still unknown, and how far it could move the measures. */
  confidence?: string;
}

/** A target's line on an option: met or not, and by how much. */
export interface TargetLine {
  id: TargetId;
  met: boolean;
  text: string;
}

/** A way through a decision as shown: scored, with its reasons. */
export interface Option {
  id: string;
  label: string;
  pros: string[];
  cons: string[];
  /** The targets' lines, the binding one first. */
  lines: TargetLine[];
  /** Every target it is read on is met. */
  meets: boolean;
  recommended: boolean;
  /** The game's own commands it amounts to (what the steps do; a policy plays these headless). */
  cmds: DevCommand[];
  steps: Step[];
  /** How to do it yourself next time, in a line. */
  learn: string;
}

/** A decision the copilot puts to the player, in an advisor's voice. */
export interface Proposal {
  id: string;
  until?: string;
  who: string;
  title: string;
  text: string;
  why?: string;
  options: Option[];
  /** No option meets every target (the best compromise is recommended). */
  noneMeets: boolean;
  confidence?: string;
}

/** What the planner may ask of the room: a design's ledger (cached), the toolbox's spacing, the player's targets, the
 *  proposals put off, and a pause to let the room draw between pieces of work. */
export interface PlanContext {
  ledgerOf(d: Design): Ledger;
  spacingD: number;
  targets: Targets;
  /** The proposals put off, by id: until the month turns (null), or while their `until` holds. */
  declined: ReadonlyMap<string, string | null>;
  /** Let the page draw (between ledgers); resolves at once in tests. */
  pause: () => Promise<void>;
}
