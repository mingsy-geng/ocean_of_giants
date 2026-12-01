// The build pack's terms in the construction campaign (FID hands Construct the
// layout, the ground, the consent's conditions). Each turbine's ground lengthens its drive (soft clay, dense sand,
// boulders, rock), and where no CPT looked at hard ground a refusal may be waiting: the pile stops short, the plug is
// drilled out and the drive goes on. The consent's conditions bind: the curtain on every pile, and no cable laid in
// the fishers' season. Without a pack (the scenario's own farm) none of this applies, so the campaigns stay exact.
import type { ConditionFn, EffectFn, SimContext } from '../../../libs/maritime/context';
import { note } from '../../../libs/maritime/journal';
import { str } from '../../../libs/maritime/jobs/spec';
import type { Package } from '../content';
import { SITE, type Site } from '../../../libs/maritime/components';

/** How much longer the hammer works in this site's ground (1 on sand, or where the ground isn't known). */
export function driveFactor(ctx: SimContext, s: Site): number {
  return s.ground ? ctx.content.develop.zone.ground[s.ground].drive_x : 1;
}

/** Draw the refusals waiting on unsurveyed hard ground (seeded: the same pack, the same surprises). */
export function drawRefusals(ctx: SimContext, sites: readonly Site[]): void {
  const G = ctx.content.develop.zone.ground,
    r = ctx.rng('ground').seed((ctx.seed * 7919 + 101) >>> 0);

  for (const s of sites) if (s.ground && !s.cpt && r.next() < G[s.ground].risk) s.refusal = true;
}

/** The campaign's day (Day 1 from 06:00). */
const dayOf = (ctx: SimContext) =>
  Math.floor((ctx.t + ctx.scenario.startHour) / 24) + 1 - Math.floor(ctx.scenario.startHour / 24);

export const packConditions = {
  /** The fishers' condition: no cable laid in their season (the campaign's days the consent names). */
  cableSeason: (ctx) => {
    const w = ctx.scenario.consent?.cableBlock;

    if (!w) return null;
    const d = dayOf(ctx);

    return d >= w[0] && d <= w[1] ? `the consent: no cable laying until day ${w[1] + 1} (the fishers' season)` : null;
  },
} satisfies Record<string, ConditionFn>;

export const packEffects = {
  /** The refusal, as it happens: the Chief Engineer's ground band comes home. */
  refusalNote(ctx, crew, _st, a) {
    const s = ctx.store.get(str(a, 'site'), SITE);

    if (s)
      note(
        ctx,
        `${s.name}: the pile refused on ${ctx.content.develop.zone.ground[s.ground ?? 'sand'].label} no CPT had seen; drilling out the plug (${ctx.content.develop.zone.ground.refusal_h} h)`,
        'bad',
        crew.id,
      );
  },
} satisfies Record<string, EffectFn>;

/** An EPCI wrap's margin on every day rate (1 under multi-contract, or without a pack). */
export function epciFactor(ctx: SimContext): number {
  return ctx.scenario.contract?.epci ? 1 + ctx.content.develop.construct.epci_premium : 1;
}

/** The jack-up's charter past her booked summer: the day rate's premium (1 within it, or without a pack). */
export function slotFactor(ctx: SimContext, role: string): number {
  const c = ctx.scenario.contract;

  return c && role === 'wtiv' && dayOf(ctx) > c.slotEnd ? 1 + ctx.content.develop.construct.slot_overrun : 1;
}

/** Note the day the jack-up's summer ends with her still at work. */
export function slotEnds(ctx: SimContext, crewId: string, h: number): void {
  const c = ctx.scenario.contract;

  if (!c) return;
  const before = Math.floor((ctx.t - h + ctx.scenario.startHour) / 24) + 1 - Math.floor(ctx.scenario.startHour / 24);

  if (before <= c.slotEnd && dayOf(ctx) > c.slotEnd)
    note(
      ctx,
      `Sea Giant's booked summer (Year ${c.installYear}) is over: her charter runs on at +${Math.round(ctx.content.develop.construct.slot_overrun * 100)}%, the yard's next client waiting`,
      'bad',
      crewId,
    );
}

/** A foundation finished: under multi-contract, the next package waits for the interface's handover. */
export function handOver(ctx: SimContext, s: Site): void {
  const c = ctx.scenario.contract;

  if (c && !c.epci) s.handover = ctx.t + ctx.content.develop.construct.interface_h;
}

/** Is a foundation handed over to the turbine and cable crews? */
export const handedOver = (ctx: SimContext, s: Site): boolean => ctx.t >= (s.handover ?? 0);

/** Does the consent forbid this mitigation package? (A curtain condition: the double curtain and the soft start.) */
export function packageRefused(ctx: SimContext, pkg: Partial<Package>): string | null {
  if (!ctx.scenario.consent?.curtain) return null;

  if ((pkg.curtain && pkg.curtain !== 'dbbc') || pkg.soft === false)
    return 'The consent requires a double bubble curtain and a soft start on every pile';

  return null;
}
