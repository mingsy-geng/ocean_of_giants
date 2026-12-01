// The layout search: a hill climb on the achievement score from a layout,
// within a budget of ledgers (each about 22 ms), pausing between them so the room keeps drawing. Its moves are ones a
// player makes on the Drawing Board, so the result can be shown: take out the turbine that adds most to a missed
// target (the fishers' outline corner, the town's seen turbine, the kittiwakes' worst, one in the lane or the radar's
// view, the dearest foundation), give back a fishing lane and clear it, raise the hub, or put a turbine back on a
// free spot of the cheapest draft when the farm is short of the lease.
import type { ChartPoint } from '../../content';
import { MOST_ASKED, pullIn } from '../bubbles';
import {
  CONCERN_STEPS,
  addGiveBack,
  addTurbine,
  autoDraft,
  clipToZone,
  farmOutline,
  modelOf,
  potsAt,
  removeTurbines,
  seenStrongly,
  segDistance,
  setModel,
  trawlAt,
  type ConcernId,
  type Design,
  type DevGame,
  type Ledger,
} from '../../develop';
import { ledgerMeasures } from './measure';
import { score } from './score';
import type { PlanContext, TargetId } from './types';

/** A move on the Drawing Board, as the pointer would make it. */
export type Move =
  | { kind: 'erase'; ids: string[]; why: string }
  | { kind: 'lane'; a: ChartPoint; b: ChartPoint; clear: string[] }
  | { kind: 'hub'; hub: number }
  | { kind: 'add'; at: ChartPoint };

/** The least gain in achievement a move must make to be taken (scale units). */
const MIN_GAIN = 0.1;

/** For each concern above level 0, the fewest turbines whose going takes it down a level (none: more than a
 *  handful would be needed): the fishers' outline corners, the harbour's nearest-the-ring, the kittiwakes' worst, the
 *  lane's and the radar's. */
function levelDrops(G: DevGame, d: Design, L: Ledger): { concern: ConcernId; move: Move }[] {
  const steps = CONCERN_STEPS[G.s.stakes ?? 'standard'],
    out: { concern: ConcernId; move: Move }[] = [],
    below = (k: Exclude<ConcernId, 'porpoise'>) => steps[k][Math.max(0, L.concerns[k] - 1)] ?? 0,
    take = (concern: ConcernId, ids: readonly string[] | null, why: string) => {
      if (ids?.length && ids.length <= MOST_ASKED) out.push({ concern, move: { kind: 'erase', ids: [...ids], why } });
    };

  if (L.concerns.fishing > 0) take('fishing', pullIn(G.zone, d, below('fishing')), 'stands on the fishers’ grounds');

  if (L.concerns.view > 0) {
    const v = G.D.zone.views[0],
      seen = seenStrongly(G.D, d),
      far = (id: string) => {
        const t = d.turbines.find((x) => x.id === id);

        return t && v ? Math.hypot(t.x - v.x, t.z - v.z) : 0;
      };

    take(
      'view',
      [...seen].sort((a, b) => far(b) - far(a)).slice(0, seen.length - (below('view') - 1)),
      'is seen strongly from the harbour',
    );
  }

  if (L.concerns.kittiwake > 0) {
    const sum = L.turbines.reduce((a, t) => a + t.birds, 0),
      each = sum > 0 ? L.env.collisions / sum : 0,
      ids: string[] = [];

    let left = L.env.collisions;

    for (const t of [...L.turbines].sort((a, b) => b.birds - a.birds)) {
      if (left < below('kittiwake') || ids.length > MOST_ASKED) break;
      ids.push(t.id);
      left -= t.birds * each;
    }

    take('kittiwake', left < below('kittiwake') ? ids : null, 'kills the most kittiwakes');
  }

  for (const k of ['shipping', 'radar'] as const) {
    const ids = L.turbines.filter((t) => (k === 'shipping' ? t.inLane : t.inRadar)).map((t) => t.id);

    if (L.concerns[k] > 0)
      take(
        k,
        ids.slice(0, ids.length - (below(k) - 1)),
        k === 'shipping' ? 'stands in the lane’s buffer' : 'stands in the radar’s view',
      );
  }

  return out;
}

/** The Give back tool's corridor half width (m), as the chart draws it. */
export const LANE_HALF_W = 600;

const USES: readonly TargetId[] = ['floor', 'harmony', 'concern'];

/** A design after a move (its turbine ids: what the move put down, for the steps). */
function apply(G: DevGame, d: Design, m: Move): Design {
  switch (m.kind) {
    case 'erase':
      return removeTurbines(d, m.ids);
    case 'lane':
      return removeTurbines(addGiveBack(d, 'fishing', m.a, m.b, LANE_HALF_W), m.clear);
    case 'hub':
      return setModel(G.D, d, d.model, m.hub);
    case 'add':
      return addTurbine(G.zone, d, m.at);
  }
}

/** A segment cut to the lease (the copilot's pointer stays on the chart). */
export const inLease = (G: DevGame, a: ChartPoint, b: ChartPoint): [ChartPoint, ChartPoint] =>
  clipToZone(G.zone, a, b, 200) ?? [a, b];

/** The moves worth trying from a layout, for the targets it misses. */
function movesFor(G: DevGame, d: Design, L: Ledger, t: PlanContext['targets']): Move[] {
  const out: Move[] = [],
    // (a concern over its target, or one that costs Harmony when Harmony is short)
    over = (k: ConcernId) => L.concerns[k] > t.concern || (L.harmony < t.harmony && L.concerns[k] > 0),
    byId = new Map(L.turbines.map((x) => [x.id, x])),
    one = (ids: readonly string[], why: string, n: number) => {
      for (const id of ids.slice(0, n)) out.push({ kind: 'erase', ids: [id], why });
    };

  // (a concern moves in whole levels, so single turbines can stall below the next step: first, the set that takes
  // each concern over its target down a level at once, as the advisors' bubbles ring it)
  for (const m of levelDrops(G, d, L)) if (over(m.concern)) out.push(m.move);

  if (over('fishing')) {
    const corners = farmOutline(d.turbines)
      .map((c) => ({ id: c.id, v: trawlAt(G.zone, c) + potsAt(G.zone, c) }))
      .filter((c) => c.v >= 0.05)
      .sort((a, b) => b.v - a.v)
      .map((c) => c.id);

    one(corners, 'stands on the fishers’ grounds', 3);

    const lane = autoDraft(G.D, G.zone, 'kindest').giveBack.find((g) => g.kind === 'fishing');

    if (lane && !d.giveBack.some((g) => g.kind === 'fishing')) {
      const [a, b] = inLease(G, lane.a, lane.b);

      out.push({
        kind: 'lane',
        a,
        b,
        clear: d.turbines.filter((x) => segDistance(x, a, b) < LANE_HALF_W).map((x) => x.id),
      });
    }
  }

  if (over('view')) {
    const v = G.D.zone.views[0],
      far = (id: string) => {
        const x = byId.get(id);

        return x && v ? Math.hypot(x.x - v.x, x.z - v.z) : 0;
      };

    one(
      [...seenStrongly(G.D, d)].sort((a, b) => far(b) - far(a)),
      'is seen strongly from the harbour',
      2,
    );
  }

  if (over('kittiwake')) {
    one(
      [...L.turbines].sort((a, b) => b.birds - a.birds).map((x) => x.id),
      'kills the most kittiwakes',
      2,
    );
    const m = modelOf(G.D, d);

    if (d.hub < m.hub_max) out.push({ kind: 'hub', hub: Math.min(m.hub_max, d.hub + 10) });
  }

  if (over('shipping'))
    one(
      L.turbines.filter((x) => x.inLane).map((x) => x.id),
      'stands in the lane’s buffer',
      2,
    );

  if (over('radar'))
    one(
      L.turbines.filter((x) => x.inRadar).map((x) => x.id),
      'stands in the radar’s view',
      2,
    );

  if (L.floor > t.floor) {
    // (the dearest foundations first; and, short of the lease, a turbine back on the cheapest draft's free spots)
    one(
      [...L.turbines].sort((a, b) => b.cost - a.cost).map((x) => x.id),
      'has the dearest foundation',
      2,
    );
    const m = modelOf(G.D, d);

    if (L.mw + m.rated <= G.D.zone.capacity_mw) {
      const free = autoDraft(G.D, G.zone, 'cheapest').turbines.filter((p) =>
        d.turbines.every((x) => Math.hypot(x.x - p.x, x.z - p.z) > 4 * m.D),
      );

      for (const p of free.slice(0, 2)) out.push({ kind: 'add', at: { x: p.x, z: p.z } });
    }
  }

  return out;
}

/** The searches already made, by their start and the targets (a redraw doesn't search again). */
const tuned = new Map<string, Promise<{ design: Design; moves: Move[] }>>();

/** The layout climbed toward the targets from `start`: the moves taken and the design they make (kept). */
export function tune(
  G: DevGame,
  start: Design,
  ctx: PlanContext,
  budget = 40,
): Promise<{ design: Design; moves: Move[] }> {
  const key = JSON.stringify([G.s.seed, G.s.month, G.s.stakes, start, ctx.targets]);
  let got = tuned.get(key);

  if (!got) {
    if (tuned.size > 24) tuned.clear();
    got = climb(G, start, ctx, budget);
    tuned.set(key, got);
  }

  return got;
}

async function climb(
  G: DevGame,
  start: Design,
  ctx: PlanContext,
  budget = 40,
): Promise<{ design: Design; moves: Move[] }> {
  let d = start,
    L = ctx.ledgerOf(d),
    best = score(
      { cand: { id: '', label: '', cmds: [], steps: [], learn: '' }, measures: ledgerMeasures(L) },
      USES,
      ctx.targets,
    );

  const moves: Move[] = [];

  while (budget > 0 && !best.meets) {
    let pick: { m: Move; d: Design; L: Ledger; s: typeof best } | null = null;

    for (const m of movesFor(G, d, L, ctx.targets)) {
      if (budget-- <= 0) break;

      const nd = apply(G, d, m),
        nL = ctx.ledgerOf(nd),
        s = score({ cand: best.cand, measures: ledgerMeasures(nL) }, USES, ctx.targets);

      // (a real gain only: a sliver of floor is no reason to take a turbine out)
      if (s.achievement > (pick?.s.achievement ?? best.achievement + MIN_GAIN)) pick = { m, d: nd, L: nL, s };
      await ctx.pause();
    }

    if (!pick) break;
    moves.push(pick.m);
    d = pick.d;
    L = pick.L;
    best = pick.s;
  }

  return { design: d, moves };
}
