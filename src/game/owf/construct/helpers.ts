// Shared helpers of the construction phase: lookups (sites, substations, cables), the books, the ledger, a crew's list
// of sites, and geometry the planners share.
import type { SimContext } from '../../../libs/maritime/context';
import {
  CABLE,
  CREW,
  SITE,
  VESSEL,
  type Cable,
  type Crew,
  type P2,
  type Site,
} from '../../../libs/maritime/components';
import { BOOKS, PILING, type Books, type Hose, type Piling } from './state';
import { vesselOf } from '../../../libs/maritime/jobs/engine';
import { dist, found } from '../../../kernel';

// (the geometry the planners share is the engine's)
export { along, clamp01, dist, headingOf, unit } from '../../../kernel';

export const books = (ctx: SimContext): Books => ctx.store.resource(BOOKS);

export const piling = (ctx: SimContext): Piling => ctx.store.resource(PILING);

/** A site or substation by id. */
export const site = (ctx: SimContext, id: string | null | undefined): Site | undefined =>
  id ? ctx.store.get(id, SITE) : undefined;

export const siteReq = (ctx: SimContext, id: string): Site => ctx.store.req(id, SITE);

/** A jacket site's jacket: its legs piled, set, grouted. */
export const jacketOf = (s: Site): NonNullable<Site['jkt']> => found(s.jkt, `the jacket at ${s.id}`);

/** The turbine sites, in cell order. */
export const turbineSites = (ctx: SimContext): Site[] => ctx.store.all(SITE).filter((s) => !s.station);

/** The substations (the OSS, the RCS). */
export const stations = (ctx: SimContext): Site[] => ctx.store.all(SITE).filter((s) => s.station);

export const oss = (ctx: SimContext): Site => ctx.store.req('oss', SITE);

export const rcs = (ctx: SimContext): Site => ctx.store.req('rcs', SITE);

export const cable = (ctx: SimContext, id: string | null | undefined): Cable | undefined =>
  id ? ctx.store.get(id, CABLE) : undefined;

export const allCables = (ctx: SimContext): readonly Cable[] => ctx.store.all(CABLE);

export const exportCables = (ctx: SimContext): Cable[] => ctx.store.all(CABLE).filter((c) => c.export);

/** The two export cables, landfall's first (the phase builds a map's two; another number is not a map it can build). */
export function exportPair(ctx: SimContext): [Cable, Cable] {
  const [a, b, ...more] = exportCables(ctx);

  if (!a || !b || more.length) throw new Error('the map should have two export cables');

  return [a, b];
}

/** Spend money on a ledger line (and on a crew's own account). */
export function charge(ctx: SimContext, kind: string, eur: number, crew: Crew | null = null): void {
  const L = books(ctx).ledger;
  L[kind] = (L[kind] ?? 0) + eur;

  if (crew) crew.stats.cost += eur;
}

export function totalCost(ctx: SimContext): number {
  return Object.values(books(ctx).ledger).reduce((a, b) => a + b, 0);
}

/** From the farm's centre toward a site (for the stand-offs); toward the port for the centre itself. */
export function outward(s: P2): P2 {
  const d = Math.hypot(s.x, s.z);

  return d < 1 ? { x: -0.6, z: 0.8 } : { x: s.x / d, z: s.z / d };
}

/** A jack-up standing on her legs within r of a point (another crew's). */
export function jackupNear(ctx: SimContext, p: P2, r: number, except: Crew | null = null): boolean {
  return ctx.store.all(CREW).some((o) => {
    if (o === except) return false;
    const a = ctx.store.req(o.id, VESSEL);

    return (a.kind === 'wtiv' || a.kind === 'tpj') && a.stationary && dist(a.pos, p) < r;
  });
}

/** A target on a list: a site, or a site standing for its cable. */
export interface Pickable extends P2 {
  id: string;
}

/** The first of her list that is workable now (taken off the list), else the nearest. */
export function pick<T extends Pickable>(ctx: SimContext, crew: Crew, list: T[]): T | null {
  if (crew.after) {
    const p = list.find((s) => s.id === crew.after);
    crew.after = null;

    if (p) return p;
  }

  for (const id of crew.queue) {
    const p = list.find((s) => s.id === id);

    if (p) {
      crew.queue = crew.queue.filter((x) => x !== id);

      return p;
    }
  }

  const pos = vesselOf(ctx, crew).pos;

  return list.slice().sort((a, b) => dist(a, pos) - dist(b, pos))[0] ?? null;
}

/** Something on her list (or the job she left) is in this list. */
export const queued = (crew: Crew, list: Pickable[]): boolean =>
  list.some((x) => crew.queue.includes(x.id) || x.id === crew.after);

/** The curtain hose at a site (not being recovered). */
export function hoseAt(ctx: SimContext, siteId: string | null | undefined): Hose | undefined {
  return siteId ? piling(ctx).hoses.find((h) => h.site === siteId && !h.recovering) : undefined;
}

export const hoseById = (ctx: SimContext, id: string | undefined): Hose | undefined =>
  id ? piling(ctx).hoses.find((h) => h.id === id) : undefined;

/** A foundation's piling done: a monopile in, or a jacket grouted. */
export const pileDone = (s: Site): boolean => (s.jacket ? !!s.jkt?.grouted : s.found >= 1);
