// Berths and sailing: send a vessel to her berth (routed, then eased alongside)
// or to the anchorage off the port if she has none; short hops go straight if the water allows, anything else is
// planned on the navigation grid.
import type { SimContext } from '../context';
import type { P2, Vessel } from '../components';
import { goTo } from './motion';

/** Send a vessel to her berth, or to the anchorage off the port if she has none. */
export function dock(ctx: SimContext, a: Vessel, note = 'to her berth'): boolean {
  const b = ctx.homeBerth(a.id);

  if (!b) {
    a.alongside = null;
    a.dockTo = null;

    return sail(ctx, a, ctx.map.anchorage(a.kind), note);
  }

  a.alongside = null;
  a.dockTo = b;
  const B = ctx.map.berths[b];

  return sail(ctx, a, { x: B.x, z: B.z }, note, true);
}

/** Arrived near the berth she was sent to: alongside. */
export function berthArrive(ctx: SimContext, a: Vessel): boolean {
  const b = a.dockTo ? ctx.map.berths[a.dockTo] : null;

  if (!b || Math.hypot(a.pos.x - b.x, a.pos.z - b.z) > 80) return false;
  a.dockTo = null;
  a.alongside = b.id;
  a.state = 'alongside';
  a.note = `alongside, berth ${b.id}`;

  return true;
}

/** Short hops straight if the water allows; anything else planned. Leaving: no longer alongside. */
export function sail(ctx: SimContext, a: Vessel, to: P2, note: string, toBerth = false): boolean {
  a.alongside = null;

  if (!toBerth) a.dockTo = null;
  a.hold = 0;

  if (ctx.nav.lineFree(a.pos, to, ctx.cls(a)) && Math.hypot(to.x - a.pos.x, to.z - a.pos.z) < 1500) {
    a.path = [{ ...a.pos }, { x: to.x, z: to.z }];
    a.wp = 1;
    a.goal = { x: to.x, z: to.z };
    a.note = note;
    a.state = 'underway';

    return true;
  }

  return goTo(ctx, a, to, note);
}

/** A stand-off point by a structure: on the side facing the vessel, `off` metres from its centre. */
export function standoff(s: P2, a: Vessel, off: number): P2 {
  const dx = a.pos.x - s.x,
    dz = a.pos.z - s.z,
    d = Math.hypot(dx, dz) || 1;

  return { x: s.x + (dx / d) * off, z: s.z + (dz / d) * off };
}
