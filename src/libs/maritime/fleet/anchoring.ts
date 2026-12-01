// Anchoring. A vessel that stops at sea for a while, in water she can anchor in and clear of the farm's cables and
// structures, lets go her anchor instead of holding position on her engines. Work that needs a precise position (crew
// transfer, walk-to-work, cable work, piling, survey lines) stays on DP, and nobody anchors inside the farm: an anchor
// dragged over a cable is the classic way to cut one.
//   letgo   the anchor goes to the seabed; the chain runs out to ~4x the depth (the scope) as she drops back on it
//   riding  she lies head to wind at the end of her chain, swinging round the anchor as the wind shifts
//   weigh   before she sails, the windlass heaves in, she steams up to the anchor, and breaks it out
// An order while at anchor waits for the anchor to come up (her new route is kept until then). Distances are drawn
// metres; the chain and swing are true size (so are the vessels), the depth is the seabed's.
import type { SimContext } from '../context';
import { CABLE, VESSEL, type Vessel } from '../components';

export const ANCHOR = {
  kinds: ['ahts', 'clv', 'sov', 'ctv', 'survey', 'fiv', 'barge', 'fpv', 'tsv'],
  scope: 4,
  extra: 15, // chain = scope x depth + a little (m)
  letgo: 0.12,
  weigh: 0.3, // hours to let go and settle, to heave in and break out
  minHold: 1800, // s: shorter stops hold on the engines
  maxDepth: 60,
  clearCables: 300,
  clearStructs: 450,
};

/** Distance from a point to the nearest cable (world metres). */
function cableDist(ctx: SimContext, x: number, z: number): number {
  let best = Infinity;

  for (const c of ctx.store.all(CABLE))
    for (let i = 1; i < c.pts.length; i++) {
      const a = c.pts[i - 1],
        b = c.pts[i],
        dx = b.x - a.x,
        dz = b.z - a.z;

      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - a.x - t * dx, z - a.z - t * dz));
    }

  return best;
}

/** She may anchor here: an anchoring class, stopped for a while, in anchorable water clear of cables and structures. */
export function canAnchor(ctx: SimContext, a: Vessel): boolean {
  if (!ANCHOR.kinds.includes(a.kind) || a.alongside || a.stationary) return false;

  if (a.hold < ANCHOR.minHold || a.surveying) return false;
  const d = ctx.bathy.depthAt(a.pos.x, a.pos.z, 1);

  if (d < ctx.cls(a).draft + 2 || d > ANCHOR.maxDepth) return false;
  const reach = d * ANCHOR.scope + ANCHOR.extra + ctx.cls(a).hull; // the circle she may swing through

  return (
    cableDist(ctx, a.pos.x, a.pos.z) > ANCHOR.clearCables + reach &&
    ctx.nav.structDist(a.pos.x, a.pos.z) > ANCHOR.clearStructs
  );
}

/** Let go: o.scope and o.extra for a harbour mooring's short scope. */
export function letGo(ctx: SimContext, a: Vessel, o: { scope?: number; extra?: number } = {}): void {
  const d = ctx.bathy.depthAt(a.pos.x, a.pos.z, 1),
    chain = d * (o.scope ?? ANCHOR.scope) + (o.extra ?? ANCHOR.extra);

  const hull = ctx.cls(a).hull;
  const bow = { x: a.pos.x + Math.cos(a.heading) * hull * 0.9, z: a.pos.z - Math.sin(a.heading) * hull * 0.9 };
  a.anchor = { x: bow.x, z: bow.z, depth: d, chain, phase: 'letgo', t: 0, paid: 0, splash: true };
  a.state = 'at anchor';
  a.note = `letting go the anchor in ${d.toFixed(0)} m`;
}

/** The chain's horizontal reach from the hawse pipe to the anchor, `paid` (0..1) of the way out. */
export function chainSpan(an: { chain: number; paid: number; depth: number }, paid = an.paid): number {
  const len = an.chain * paid;

  return Math.max(0, Math.sqrt(Math.max(0, len * len - an.depth * an.depth)) * 0.92);
}

/** Before the fleet moves: an anchored vessel given a route heaves in first. */
export function anchorPre(a: Vessel): void {
  const an = a.anchor;

  if (!an || !a.path) return;
  an.pending = { path: a.path, wp: a.wp, goal: a.goal, note: a.note, state: a.state };
  a.path = null;

  if (an.phase !== 'weigh') {
    an.phase = 'weigh';
    an.t = 0;
    an.from = an.paid;
  }

  a.note = 'weighing anchor';
}

/** After the fleet moves: pay out, ride, or heave in. */
export function anchorStep(ctx: SimContext, a: Vessel, dtH: number): boolean {
  const an = a.anchor;

  if (!an) return false;
  an.t += dtH;

  const flow = ctx.windNow().flow,
    hullOff = ctx.cls(a).hull * 0.9;

  if (an.phase === 'letgo') {
    an.paid = Math.min(1, an.t / ANCHOR.letgo);

    if (an.paid >= 1) {
      an.phase = 'riding';
      an.t = 0;
      a.note = `at anchor in ${an.depth.toFixed(0)} m, ${Math.round(an.chain)} m of chain out`;
    }
  } else if (an.phase === 'weigh') {
    an.paid = Math.max(0, (an.from ?? 1) * (1 - an.t / ANCHOR.weigh));

    if (an.paid <= 0) {
      // anchor aweigh: on her way
      a.anchor = null;

      if (an.pending) Object.assign(a, an.pending, { hold: 0 });
      else a.hold = 0;

      if (a.path) a.state = 'underway';

      return true;
    }
  }

  // lie downwind of the anchor at the chain's reach, bow to the anchor; eased, so a wind shift swings her round
  const R = chainSpan(an) + hullOff;

  const tx = an.x + flow.x * R,
    tz = an.z + flow.z * R,
    k = Math.min(1, dtH / 0.08);

  a.v = 0;
  a.pos.x += (tx - a.pos.x) * k;
  a.pos.z += (tz - a.pos.z) * k;
  const want = Math.atan2(-(an.z - a.pos.z), an.x - a.pos.x);

  if (Math.hypot(an.x - a.pos.x, an.z - a.pos.z) > hullOff * 0.5)
    a.heading += Math.atan2(Math.sin(want - a.heading), Math.cos(want - a.heading)) * Math.min(1, dtH / 0.05);

  return false;
}

/** The anchoring systems: heave in before the fleet moves, pay out and ride after. */
export function anchorsPre(ctx: SimContext): void {
  for (const a of ctx.store.all(VESSEL)) anchorPre(a);
}

export function anchorsStep(ctx: SimContext, dtH: number): void {
  for (const a of ctx.store.all(VESSEL)) anchorStep(ctx, a, dtH);
}
