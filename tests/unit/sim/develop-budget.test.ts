// The development budget and the consent's variation: the board is told once
// the budget is passed, asks for a partner at a quarter over and brings one in at half over; a design that leaves the
// consented envelope starts a variation, which widens the envelope to the design when it is granted.
import { describe, expect, it } from 'vitest';
import { coreContent } from '../../helpers/content';
import {
  autoDraft,
  budgetMonth,
  devCommand,
  newDevelop,
  outsideEnvelope,
  totalSpent,
  variationMonth,
  type DevGame,
} from '../../../src/game/owf/develop';

const fresh = (): DevGame => newDevelop(coreContent(), 7);

/** Spend on surveys until the development spend (the fee and deposits aside) is `share` of the budget. */
function spendTo(G: DevGame, share: number): void {
  const s = G.s,
    devex = totalSpent(s) - s.spent.fee - s.spent.deposits;

  s.spent.surveys += share * s.budget - devex;
}

const titles = (G: DevGame) => G.s.agenda.map((i) => i.title);

describe('the development budget', () => {
  it('says nothing while the spend is inside the budget', () => {
    const G = fresh();

    spendTo(G, 0.9);
    budgetMonth(G);
    expect(G.s.overBudget ?? 0).toBe(0);
    expect(titles(G)).toEqual([]);
  });

  it('is told once when the budget is passed, then asks for a partner, then brings one in', () => {
    const G = fresh(),
      P = G.D.start.partner,
      budget = G.s.budget;

    spendTo(G, 1.05);
    budgetMonth(G);
    budgetMonth(G);
    expect(G.s.overBudget).toBe(1);
    expect(titles(G)).toEqual(['Over the development budget']);

    spendTo(G, 1.3);
    budgetMonth(G);
    expect(G.s.overBudget).toBe(2);
    expect(G.s.agenda.at(-1)?.choices.map((c) => c.cmd)).toEqual([{ type: 'partner' }]);

    spendTo(G, 1.6);
    budgetMonth(G);
    expect(G.s.overBudget).toBe(3);
    expect(G.s.budget).toBe(budget + P.budget_eur);
    expect(G.s.spent.partner).toBe(P.price_eur);
    expect(titles(G).at(-1)).toBe('The board brought in a partner');
  });

  it('takes a partner once, whether asked for or brought in', () => {
    const G = fresh(),
      P = G.D.start.partner;

    spendTo(G, 1.3);
    budgetMonth(G);
    budgetMonth(G);
    expect(devCommand(G, { type: 'partner' }).ok).toBe(true);
    expect(G.s.spent.partner).toBe(P.price_eur);

    spendTo(G, 1.6);
    budgetMonth(G);
    expect(G.s.spent.partner).toBe(P.price_eur);
  });
});

describe('the development budget, in jumps', () => {
  it('a lump sum past half over brings the partner in at once; past its money too, the board is told', () => {
    const G = fresh(),
      P = G.D.start.partner;

    spendTo(G, 1.55);
    budgetMonth(G);
    expect(G.s.overBudget).toBe(3);
    expect(G.s.spent.partner).toBe(P.price_eur);
    expect(titles(G)).toEqual(['The board brought in a partner']);

    // (the partner's price is not development spend: the budget it brings is all headroom)
    const devex = () => totalSpent(G.s) - G.s.spent.fee - G.s.spent.deposits - (G.s.spent.partner ?? 0);

    G.s.spent.surveys += G.s.budget * 0.99 - devex();
    budgetMonth(G);
    expect(G.s.overBudget).toBe(3);

    G.s.spent.surveys += G.s.budget * 0.02;
    budgetMonth(G);
    expect(G.s.overBudget).toBe(4);
    expect(titles(G).at(-1)).toBe('Past the partner’s money too');
  });
});

describe('a variation to the consent', () => {
  /** A consented game whose envelope holds one turbine fewer than the design. */
  function consentedTight(): DevGame {
    const G = fresh(),
      d = autoDraft(G.D, G.zone, 'kindest');

    G.s.design = d;
    G.s.consent.stage = 'consented';
    G.s.consent.envelope = { maxTurbines: d.turbines.length - 1, maxTip: 999, models: G.D.turbines.map((t) => t.id) };

    return G;
  }

  it('starts when the design leaves the envelope, and widens the envelope when granted', () => {
    const G = consentedTight(),
      c = G.s.consent;

    expect(outsideEnvelope(G)).toHaveLength(1);
    variationMonth(G);
    expect(c.variation).toBe(G.s.month + G.D.consent.variation_months);
    expect(titles(G)).toEqual(['A variation to the consent']);

    G.s.month = c.variation ?? Infinity;
    variationMonth(G);
    expect(c.variation).toBeNull();
    expect(c.envelope?.maxTurbines).toBe(G.s.design.turbines.length);
    expect(outsideEnvelope(G)).toEqual([]);
    expect(titles(G).at(-1)).toBe('The variation is granted');
  });

  it('is withdrawn when the design comes back inside', () => {
    const G = consentedTight(),
      c = G.s.consent;

    variationMonth(G);
    expect(c.variation).not.toBeNull();
    G.s.design = { ...G.s.design, turbines: G.s.design.turbines.slice(1) };
    variationMonth(G);
    expect(c.variation).toBeNull();
    expect(c.envelope?.maxTurbines).toBe(G.s.design.turbines.length);
  });

  it('does nothing before consent', () => {
    const G = consentedTight();

    G.s.consent.stage = 'examining';
    variationMonth(G);
    expect(G.s.consent.variation).toBeNull();
  });
});
