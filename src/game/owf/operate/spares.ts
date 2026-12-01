// The spares on the shelf. A large
// replacement needs its part, a small one a kit. One on the shelf goes at once; with none, the job takes the first on
// order, or one is ordered for it (its lead time): the boats and the jack-up can't start it before it comes. The desk
// keeps the shelf at its targets, reordering what is used; what is held costs its keep.
import type { SimContext } from '../../../libs/maritime/context';
import type { Fault } from '../construct/state';
import { SMALL_KIT, WEAR, type Wear } from './state';

export const wearOf = (ctx: SimContext): Wear => ctx.store.resource(WEAR);

/** The large parts kept as spares. */
export const largeParts = (ctx: SimContext): string[] => Object.keys(ctx.content.operations.spares.large);

/** Days to get one (a large part, or a small kit). */
export function leadDays(ctx: SimContext, key: string): number {
  const S = ctx.content.operations.spares;

  return key === SMALL_KIT ? S.small_lead_days : (S.large[key]?.lead_days ?? 0);
}

/** A year's keep of one on the shelf (€). */
export function holdCost(ctx: SimContext, key: string): number {
  const S = ctx.content.operations.spares;

  return key === SMALL_KIT ? S.small_hold_eur_year : (S.large[key]?.hold_eur_year ?? 0);
}

const onOrder = (W: Wear, key: string) => W.incoming.filter((x) => x.part === key).length;

/** Order what the shelf is short of its target. */
export function restock(ctx: SimContext, key: string): void {
  const W = wearOf(ctx),
    at = ctx.t + leadDays(ctx, key) * 24;

  while ((W.stock[key] ?? 0) + onOrder(W, key) < (W.target[key] ?? 0)) W.incoming.push({ part: key, at });
  W.incoming.sort((a, b) => a.at - b.at);
}

/** What a job needs from the shelf: a large replacement its part, a small one a kit (none: nothing). */
export function partFor(f: Fault): string | null {
  return f.cls === 'large' ? (f.part ?? f.kind) : f.cls === 'small' ? SMALL_KIT : null;
}

/** A job takes its part: off the shelf, or the first on order, or one ordered for it; the shelf is restocked. */
export function takePart(ctx: SimContext, f: Fault): void {
  const key = partFor(f);

  if (!key || !(key === SMALL_KIT || key in ctx.content.operations.spares.large)) return;
  const W = wearOf(ctx);
  f.part = key;

  if ((W.stock[key] ?? 0) > 0) {
    W.stock[key]--;
    f.partAt = null;
  } else {
    const i = W.incoming.findIndex((x) => x.part === key);

    f.partAt = i >= 0 ? W.incoming.splice(i, 1)[0].at : ctx.t + leadDays(ctx, key) * 24;

    if (key === SMALL_KIT) W.stats.kitWaits++;
    else W.stats.partWaitDays += (f.partAt - ctx.t) / 24;
  }

  restock(ctx, key);
}

/** Parts arriving onto the shelf. */
export function arrivals(ctx: SimContext): void {
  const W = wearOf(ctx);

  for (let x = W.incoming.at(0); x && x.at <= ctx.t; x = W.incoming.at(0)) {
    W.incoming.shift();
    W.stock[x.part] = (W.stock[x.part] ?? 0) + 1;
  }
}

/** The shelf's keep a year now (€). */
export function holdingPerYear(ctx: SimContext): number {
  const W = wearOf(ctx);

  return Object.entries(W.stock).reduce((a, [k, n]) => a + n * holdCost(ctx, k), 0);
}

/** A job still waiting for its part. */
export const waitsForPart = (ctx: SimContext, f: Fault): boolean => f.partAt != null && f.partAt > ctx.t;
