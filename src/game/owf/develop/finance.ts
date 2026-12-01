// The bank. Revenue is energy times the strike, CPI-linked
// for the CfD's years and at the merchant price after; the lenders size the debt on the P90's cash at a cover ratio
// (sculpted: each year's service is that year's P90 cash over the DSCR), up to a share of the funded capex; the
// equity is the rest, plus what was spent before FID. The return is the equity's IRR against the board's hurdle. The
// strike floor is the lowest strike that meets the hurdle. No construction years: the farm runs from year 1.

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';
import { type LenderDef } from '../content';

export const FinanceCase = Type.Object({
  capex: doc(Type.Number(), 'P50 capex and the contingency the bank wants funded (EUR).'),
  contingency: Type.Number(),
  sunk: doc(Type.Number(), "Spent before FID (the team, the surveys, the fee): equity's too."),
  p50: doc(Type.Number(), 'MWh a year.'),
  p90: Type.Number(),
  opex: doc(Type.Number(), "EUR a year (today's money)."),
  strike: Type.Number(),
  rate: doc(Type.Number(), 'The interest rate index; the bank adds its margin.'),
  cfdYears: doc(
    Type.Number(),
    "Years of the CfD (fewer if the delivery year was missed); a PPA's lower price and gearing instead.",
  ),
  gearingAdj: Type.Number(),
});

export type FinanceCase = Static<typeof FinanceCase>;

export const TermSheet = Type.Object({
  funded: Type.Number(),
  debt: Type.Number(),
  gearing: Type.Number(),
  equity: Type.Number(),
  irr: Type.Number(),
  rate: Type.Number(),
  cfads1: doc(Type.Number(), "The first year's P50 cash after opex, and its debt service."),
  service1: Type.Number(),
});

export type TermSheet = Static<typeof TermSheet>;

/** The IRR of cash flows from year 0 (bisection; -99% if they never pay back). */
export function irr(cfs: readonly number[]): number {
  const npv = (r: number) => cfs.reduce((a, c, t) => a + c / (1 + r) ** t, 0);

  let lo = -0.99,
    hi = 1;

  if (npv(lo) < 0) return -0.99;

  if (npv(hi) > 0) return 1;

  for (let i = 0; i < 80; i++) {
    const m = (lo + hi) / 2;

    if (npv(m) > 0) lo = m;
    else hi = m;
  }

  return (lo + hi) / 2;
}

export function termSheet(B: LenderDef, c: FinanceCase): TermSheet {
  const rate = c.rate + B.margin,
    cfd50: number[] = [],
    cfd90: number[] = [];

  for (let t = 1; t <= B.life; t++) {
    const price = t <= c.cfdYears ? c.strike : B.merchant_eur,
      g = (1 + B.cpi) ** t,
      op = c.opex * g;

    cfd50.push(c.p50 * price * g - op);
    cfd90.push(c.p90 * price * g - op);
  }

  const funded = c.capex + c.contingency;
  let full = 0;

  for (let t = 1; t <= B.tenor; t++) full += Math.max(0, cfd90[t - 1]) / B.dscr / (1 + rate) ** t;

  const cap = Math.max(0, Math.min(0.9, B.gearing_cap + c.gearingAdj)) * funded,
    debt = Math.min(full, cap),
    k = full > 0 ? debt / full : 0;

  const service = (t: number) => (t <= B.tenor ? (k * Math.max(0, cfd90[t - 1])) / B.dscr : 0);
  const equity = funded - debt;
  const flows = [-(equity + c.sunk), ...cfd50.map((x, i) => x - service(i + 1))];

  return {
    funded,
    debt,
    gearing: funded > 0 ? debt / funded : 0,
    equity,
    irr: irr(flows),
    rate,
    cfads1: cfd50[0],
    service1: service(1),
  };
}

/** The lowest strike (EUR/MWh) at which the equity meets the hurdle. */
export function strikeFloor(B: LenderDef, c: Omit<FinanceCase, 'strike'>): number {
  let lo = 20,
    hi = 400;

  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;

    if (termSheet(B, { ...c, strike: m }).irr < B.hurdle) lo = m;
    else hi = m;
  }

  return (lo + hi) / 2;
}

/** The levelised cost (EUR/MWh): the capex annuitised at the WACC over the life, plus opex, over the P50. */
export function lcoe(B: LenderDef, capex: number, opex: number, p50: number): number {
  const r = B.wacc,
    crf = (r * (1 + r) ** B.life) / ((1 + r) ** B.life - 1);

  return p50 > 0 ? (capex * crf + opex) / p50 : Infinity;
}
