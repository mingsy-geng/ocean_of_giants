// The structures the fleet keeps clear of, from the state: foundations and set jackets, the substations' jackets, the
// harbour's breakwater arms (a chain of discs: they are thinner than the depth grid sees reliably), and the jack-ups
// standing on their legs. Rebuilt into the navigation grid whenever one appears or goes (restructure).
import type { SimContext } from '../context';
import { SITE, VESSEL } from '../components';
import type { Structure } from './nav';

export function structures(ctx: SimContext): Structure[] {
  const S = ctx.store,
    out: Structure[] = [];

  const sites = S.all(SITE);

  for (const s of sites)
    if (!s.station && (s.found > 0 || s.jkt?.set)) out.push({ x: s.x, z: s.z, r: s.jacket ? 22 : 11 });

  for (const st of sites) if (st.station && st.jkt?.set) out.push({ x: st.x, z: st.z, r: 34 });
  const H = ctx.map.def.harbour;

  for (const arm of H.arms)
    for (let i = 1; i < arm.length; i++) {
      const [a0, a1] = [arm[i - 1], arm[i]],
        n = Math.ceil(Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) / 30);

      for (let k = 0; k <= n; k++)
        out.push({
          ...ctx.map.portToWorld(a0[0] + ((a1[0] - a0[0]) * k) / n, a0[1] + ((a1[1] - a0[1]) * k) / n),
          r: H.armW + 12 + (i === arm.length - 1 && k === n ? 10 : 0),
        });
    }

  for (const a of S.all(VESSEL))
    if (a.stationary && !a.alongside && !a.hidden && !a.onshore)
      out.push({ x: a.pos.x, z: a.pos.z, r: ctx.cls(a).radius * 0.85 });

  return out;
}

/** Rebuild the navigation grid's structure distances. */
export function restructure(ctx: SimContext): void {
  ctx.nav.setStructures(structures(ctx));
}
