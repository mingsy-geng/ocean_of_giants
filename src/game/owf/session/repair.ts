// After a map changes (docs/architecture.md section 8): a vessel the new coast leaves on land is moved
// to the nearest water (searched outward in rings), and her crew drops what she was doing and plans again; a vessel
// alongside goes with her berth; a vessel under way on a route the new map has closed is routed again.
import type { SimContext } from '../../../libs/maritime/context';
import type { P2 } from '../../../kernel';
import type { MapGeometry } from '../../../libs/maritime/map';
import { CREW, VESSEL } from '../../../libs/maritime/components';
import { interrupt } from '../../../libs/maritime/jobs/engine';
import { goTo, limits } from '../../../libs/maritime/fleet/motion';

/** The nearest point at sea to (x, z), searching rings 50 m apart; the point itself if it is at sea. */
function nearestWater(ctx: SimContext, x: number, z: number): P2 {
  if (!ctx.map.onLand(x, z)) return { x, z };

  for (let r = 50; r < 20000; r += 50)
    for (let a = 0; a < 32; a++) {
      const px = x + r * Math.cos((a / 32) * 2 * Math.PI),
        pz = z + r * Math.sin((a / 32) * 2 * Math.PI);

      if (!ctx.map.onLand(px, pz)) return { x: px, z: pz };
    }

  return { x, z };
}

/** Move every vessel left on land to the nearest water; her crew plans again. Returns the vessels moved. */
export function repairOnLand(ctx: SimContext): string[] {
  const moved: string[] = [];

  for (const id of ctx.store.ids(VESSEL)) {
    const v = ctx.store.req(id, VESSEL);

    if (v.hidden || v.alongside || !ctx.map.onLand(v.pos.x, v.pos.z)) continue;
    v.pos = nearestWater(ctx, v.pos.x, v.pos.z);
    v.path = null;
    v.goal = null;
    moved.push(id);
    const crew = ctx.store.get(id, CREW);

    if (crew) interrupt(ctx, crew);
  }

  return moved;
}

/** A vessel alongside a berth goes with it when the harbour moves: by as much as her berth moved (she keeps
 *  where she lies along it). `before` is the map as it was. Returns the vessels moved. */
export function followBerths(ctx: SimContext, before: MapGeometry): string[] {
  const moved: string[] = [];

  for (const id of ctx.store.ids(VESSEL)) {
    const v = ctx.store.req(id, VESSEL),
      was = v.alongside ? before.berths[v.alongside] : undefined,
      now = v.alongside ? ctx.map.berths[v.alongside] : undefined;

    if (!was || !now || (was.x === now.x && was.z === now.z && was.heading === now.heading)) continue;
    v.pos = { x: v.pos.x + now.x - was.x, z: v.pos.z + now.z - was.z };
    v.heading += now.heading - was.heading;
    moved.push(id);
  }

  return moved;
}

/** A vessel under way whose route the new map closes (a breakwater or a shoal across what is left of it) is routed
 *  again to where she was going; with no way there, her crew plans again. Returns the vessels routed again. */
export function reroute(ctx: SimContext): string[] {
  const out: string[] = [];

  for (const id of ctx.store.ids(VESSEL)) {
    const v = ctx.store.req(id, VESSEL),
      path = v.path;

    if (v.hidden || !path || !v.goal) continue;

    // (what she can't pass, as she moves: her draft and a third of her clearance)
    const needs = limits(ctx.cls(v)),
      legs = [v.pos, ...path.slice(v.wp)];

    if (legs.every((p, i) => i === 0 || ctx.nav.lineFree(legs[i - 1], p, needs))) continue;
    out.push(id);

    if (goTo(ctx, v, v.goal, v.note)) continue;
    const crew = ctx.store.get(id, CREW);

    if (crew) interrupt(ctx, crew);
  }

  return out;
}
