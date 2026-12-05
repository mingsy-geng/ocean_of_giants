// The Chart Room's clock for the protocol's `time.advance` and `time.step` (calls.ts). A turn is a board meeting: the
// `next` command runs the months until the board has something to hear (at most 18), as the Chart Room's Next month
// button does. A month is one month (`next { months: 1 }`), and `until` is tested month by month. A run stops at what
// the board must answer (each turn clears the agenda, and a CfD round left open is sat out when the month turns), and
// says what the board heard on the way, so nothing passes unseen.
import { isString, plain, type Json, type JsonObject } from '../kernel';
import { devDispatchJson, monthLabel, type AgendaItem, type DevGame, type DevSession } from '../game/owf/develop';
import { HostError, type CallContext } from './protocol';
import { met, tick } from './support';
import type { World } from './world';

/** How far a Chart Room run goes: board meetings, months, or until a condition (month by month); within a wall-clock
 *  budget (ms); stopping at what the board must answer (`time.advance`) or not (`time.step`). */
export interface DevRun {
  turns?: number;
  months?: number;
  until: JsonObject | null;
  budget: number;
  stopAtAsks: boolean;
}

/** The most months a run goes looking for its `until` (the option on the seabed ends development well before). */
const MOST_MONTHS = 1200;

/** What the board must answer: an item with choices, a deadline, the FID board, or a CfD round open. */
export function asks(G: DevGame): AgendaItem[] {
  return G.s.agenda.filter(
    (i) =>
      i.choices.length > 0 ||
      i.kind === 'deadline' ||
      i.kind === 'fid' ||
      (i.kind === 'auction' && G.s.cfd.open !== null),
  );
}

/** An `until` the Chart Room can't reach by its months: why, or null. */
function unreachable(until: JsonObject): string | null {
  if (isString(until.event))
    return 'the Chart Room raises no events: use { query, pointer, test } on a Chart Room query (query.list)';

  if (isString(until.phase) && until.phase !== 'develop')
    return `the Chart Room's months never reach ${until.phase}: FID does (readiness, then fid { choice: 'open' } and fid { choice: 'go' }), and then session.handover`;

  return null;
}

/** Run the Chart Room's clock: its result says how far it went, why it stopped, the board's agenda now, and the titles
 *  of what the board heard and let pass on the way. */
export async function devAdvance(w: World, d: DevSession, run: DevRun, cx: CallContext): Promise<Json> {
  const { until } = run,
    why = until ? unreachable(until) : null;

  if (why) throw new HostError('refused', why);

  const byMonth = run.months !== undefined || (until !== null && run.turns === undefined),
    steps = run.months ?? run.turns ?? (until ? MOST_MONTHS : 1),
    start = Date.now(),
    m0 = d.G.s.month,
    passed: string[] = [],
    seen = new Set<string>();

  const result = (stop: string, reached: boolean): Json =>
    plain({
      reached,
      why: stop,
      month: d.G.s.month,
      clock: monthLabel(d.G.D, d.G.s.month),
      stage: d.G.s.stage,
      months: d.G.s.month - m0,
      agenda: d.G.s.agenda.map((i) => ({
        id: i.id,
        kind: i.kind,
        title: i.title,
        text: i.text,
        // (each choice with its command: send it as command.dispatch { type: cmd.type, payload: cmd })
        choices: i.choices.map((c) => ({ id: c.id, label: c.label, cmd: c.cmd })),
      })),
      passed,
    });

  for (let i = 0; i < steps; i++) {
    if (until && met(w, until, seen)) return result('until', true);

    if (Date.now() - start > run.budget) return result('budget', false);

    // (the agenda this step clears: the last step's, which no result has shown)
    if (i > 0) passed.push(...d.G.s.agenda.map((a) => a.title));

    const r = devDispatchJson(d, byMonth ? { type: 'next', months: 1 } : { type: 'next' });

    if (!r.ok) return result(`the month didn't turn: ${r.why ?? ''}`, false);

    cx.progress(i + 1, steps, monthLabel(d.G.D, d.G.s.month));

    if (until && met(w, until, seen)) return result('until', true);

    const asked = run.stopAtAsks && i < steps - 1 ? asks(d.G) : [];

    if (asked.length) return result(`the board asks: ${asked.map((a) => a.title).join('; ')}`, false);

    await tick();

    if (cx.signal.aborted) return result('cancelled', false);
  }

  return until
    ? result(`${steps} ${byMonth ? 'months' : 'turns'} and not yet`, met(w, until, seen))
    : result(byMonth ? 'months' : 'turns', true);
}
