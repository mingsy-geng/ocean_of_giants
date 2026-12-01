// The task planner: FID's readiness list as a small goal network. Each task
// says when it is done, whether it can be done now, how long the clock it starts runs (the longest first: the birds'
// 24 months set the consent's date, which sets the CfD's), and the decision it puts to the player. The planner offers
// the task FID waits on that is ready now; with none ready, Next month, naming what FID waits on and when it comes.
import { SUMMER, calendarOf, isReady, monthLabel, readiness, running, type DevGame, type Ledger } from '../../develop';
import { agenda, desk, leaseBid, lost } from './lease';
import { exportRoute, layout, retune, strings, tidy } from './drawing';
import {
  applyConsent,
  callFid,
  cfd,
  concern,
  fidBoard,
  grid,
  nextMonth,
  procure,
  slot,
  surveyDecision,
} from './business';
import type { Decision, PlanContext } from './types';

/** A task toward FID: the decision it puts when it is ready (null: done, or not ready), and the months of clock it
 *  starts (its priority among the ready). */
interface Task {
  id: string;
  clock: number;
  decide(G: DevGame, L: Ledger, ctx: PlanContext): Decision | null | Promise<Decision | null>;
}

const strung = (G: DevGame) => new Set(G.s.design.strings.flatMap((x) => x.ids));

/** The tasks of development, each with its clock. */
const TASKS: Task[] = [
  // (the board asks: its questions come first)
  { id: 'board', clock: 99, decide: (G) => agenda(G) },
  // (the clocks no money shortens: they gate the consent, which gates the CfD, which gates FID)
  { id: 'birds', clock: 24, decide: (G, L) => surveyDecision(G, L, 'birds') },
  { id: 'lidar', clock: 24, decide: (G, L) => surveyDecision(G, L, 'lidar') },
  { id: 'consent', clock: 16, decide: (G) => (consentReady(G) ? applyConsent(G) : null) },
  { id: 'concerns', clock: 15, decide: (G, L) => concern(G, L) },
  { id: 'grid', clock: 14, decide: (G) => grid(G) },
  // (the layout: the consent and the cone tests need it)
  { id: 'layout', clock: 12, decide: (G, _L, ctx) => (G.s.design.turbines.length ? null : layout(G, ctx)) },
  {
    id: 'retune',
    clock: 11,
    // (before the consent is applied for: after it, the layout is held to its envelope)
    decide: (G, L, ctx) => (G.s.design.turbines.length && G.s.consent.stage === 'none' ? retune(G, L, ctx) : null),
  },
  { id: 'tidy', clock: 10, decide: (G) => (G.s.design.turbines.length ? tidy(G) : null) },
  {
    id: 'strings',
    clock: 10,
    decide: (G, L) => {
      const d = G.s.design,
        on = strung(G);

      return d.turbines.some((t) => !on.has(t.id)) || L.issues.some((i) => i.kind === 'cross' || i.kind === 'over')
        ? strings(G)
        : null;
    },
  },
  {
    id: 'export',
    clock: 10,
    decide: (G) => (G.s.design.turbines.length && !G.s.design.exportVia.length ? exportRoute(G) : null),
  },
  { id: 'geo', clock: 6, decide: (G, L) => surveyDecision(G, L, 'geo') },
  { id: 'cpt', clock: 3, decide: (G, L) => surveyDecision(G, L, 'cpt') },
  { id: 'rov', clock: 2, decide: (G, L) => surveyDecision(G, L, 'rov') },
  { id: 'cfd', clock: 20, decide: (G, L) => cfd(G, L) },
  { id: 'packages', clock: 1, decide: (G) => procure(G) },
  { id: 'slot', clock: 1, decide: (G) => slot(G) },
  { id: 'fid', clock: 0, decide: (G) => (isReady(G) ? callFid() : null) },
];

/** The consent can be applied for (the envelope is set as part of applying). */
function consentReady(G: DevGame): boolean {
  const s = G.s,
    mapped = s.known.geo.reduce((a, b) => a + b, 0) / Math.max(1, s.known.geo.length);

  return (
    s.stage === 'develop' &&
    s.consent.stage === 'none' &&
    s.known.birds >= 24 &&
    mapped >= 0.9 &&
    s.design.turbines.length > 0
  );
}

/** What FID waits on that no decision can move today, and when it comes. */
export function waits(G: DevGame): string[] {
  const s = G.s,
    at = (m: number) => monthLabel(G.D, m),
    out: string[] = [],
    birds = running(G, 'birds');

  if (s.known.birds < 24 && birds)
    out.push(`the bird counts (${s.known.birds} of 24 months; done ${at(s.month + 24 - s.known.birds)})`);

  if (s.known.geo.some((g) => g < 1) && running(G, 'geo') && !SUMMER.includes(calendarOf(G.D, s.month).month))
    out.push('the geophysics (Sounder sails when the summer opens)');

  const c = s.consent;

  if (c.stage !== 'none' && c.stage !== 'consented' && c.stage !== 'refused')
    out.push(`the consent's decision (${at(c.decision)})`);

  if (!s.cfd.won && c.stage !== 'none' && s.cfd.open == null)
    out.push('the CfD round (each April once the application is accepted)');

  if (!s.grid.year && s.grid.applied != null) out.push('a grid date (the queue)');

  if (!out.length)
    out.push(
      ...readiness(G)
        .filter((r) => !r.ok && !r.soft)
        .map((r) => r.label.toLowerCase()),
    );

  return out;
}

/** The decision to put to the player now, the first of the ready tasks by their clocks (put-off ones skipped). */
export async function nextDecision(G: DevGame, L: Ledger, ctx: PlanContext): Promise<Decision | null> {
  const s = G.s,
    off = (d: Decision) => {
      const k = ctx.declined.get(d.id);

      return k !== undefined && (k === null || k === d.until);
    };

  if (s.stage === 'lease') {
    for (const d of [s.known.desk ? null : desk(G), leaseBid(G)]) if (d && !off(d)) return d;

    return null;
  }

  if (s.stage === 'lost') return lost(G);

  if (s.stage === 'fid') return fidBoard(G, ctx);

  if (s.stage !== 'develop') return null;

  for (const t of [...TASKS].sort((a, b) => b.clock - a.clock)) {
    const d = await t.decide(G, L, ctx);

    if (d && !off(d)) return d;
  }

  return nextMonth(G, waits(G));
}
