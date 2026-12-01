// A game replayed from its session log (kernel/log.ts): a new game from the same options, then every
// command and every step of the sim in the order they came. It is the game it was logged from, state for state; a
// command that comes out otherwise than it did says where the two part. A log that loads code (a mod, a
// script) replays with that code: the host that loads code (agent/code.ts) runs each code entry as it comes, which
// is asynchronous (code is imported), so such a replay is too.
import type { CodeEntry, Json, LogEntry, SessionLog } from '../../../kernel';
import { createSim } from './create';
import type { Game, GameOptions } from './game';

/** What a replay does with the code its log loads or runs: a mod loaded (its pack whole) or unloaded (null), a
 *  script run (its built module), into the game being replayed. */
export type CodeRunner = (e: CodeEntry, body: Json | null, game: Game | null) => void | Promise<void>;

/** A command or a run of steps from the log, again in the game (or where the replay parts). */
export function replayEntry(g: Game, e: Exclude<LogEntry, CodeEntry>, i: number): void {
  if (e.k === 'step') {
    for (let n = 0; n < e.n; n++) g.update(e.h);

    return;
  }

  const r = g.dispatchJson(e.type, e.payload);

  if (r.ok !== e.ok)
    throw new Error(`the replay parts from the log at entry ${i} (${e.type}): ${r.ok ? 'done' : (r.why ?? 'refused')}`);
}

/** Where a replay without code meets code. */
export const codeNeeded = (e: CodeEntry, i: number): Error =>
  new Error(`the log ${e.op === 'script' ? 'runs a script' : `loads ${e.id}`} at entry ${i}: replay it with its code`);

export function replayGame(opts: GameOptions, entries: readonly LogEntry[]): Game {
  const g = createSim(opts);

  entries.forEach((e, i) => {
    if (e.k === 'code') throw codeNeeded(e, i);
    replayEntry(g, e, i);
  });

  return g;
}

/** A game replayed from a log that may load code: each code entry run by `run` as it comes. */
export async function replayGameWithCode(opts: GameOptions, log: SessionLog, run: CodeRunner): Promise<Game> {
  const g = createSim(opts);

  for (const [i, e] of log.entries.entries())
    if (e.k === 'code') await run(e, e.hash ? log.body(e.hash) : null, g);
    else replayEntry(g, e, i);

  return g;
}
