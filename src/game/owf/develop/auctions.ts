// The two auctions. The seabed: a sealed bid of an
// option fee (EUR a MW a year), highest wins, the rivals each valuing the zone with their own error and style, so the
// winner is the one who guessed highest (the winner's curse appears on its own). The revenue: a sealed strike under
// the ceiling, pay-as-clear against the other projects in the pot, up to a budget the minister may raise once he has
// seen the bids (AR7's reform).
import {
  addItem,
  calendarOf,
  draw,
  drawNormal,
  firstPowerYear,
  ledgerOf,
  say,
  type CfdBidLine,
  type DevGame,
} from './state';

/** The desk study before the bid: the CFO's estimate of what the zone can bear narrows. */
export function buyDesk(G: DevGame): void {
  const s = G.s,
    L = G.D.lease;

  if (s.known.desk || s.stage !== 'lease') return;
  s.known.desk = true;
  s.spent.surveys += L.desk_cost_eur;
  s.lease.sd = L.estimate_sd[1];
  s.lease.estimate = G.zone.leaseValue * (1 + drawNormal(G) * s.lease.sd);
  say(
    G,
    'cfo',
    `The desk study is in. I'd put the zone at €${Math.round(s.lease.estimate / 1000)}k a MW a year, give or take ${Math.round(s.lease.sd * 100)}%.`,
  );
}

/** The rivals' sealed bids for the seabed. */
export function rivalLeaseBids(G: DevGame): { name: string; bid: number }[] {
  return G.D.rivals.map((r) => ({
    name: r.name,
    bid: Math.max(G.D.lease.min_bid, G.zone.leaseValue * (1 + r.lease_bias) * (1 + drawNormal(G) * r.lease_sd)),
  }));
}

/** The envelopes open: highest fee wins the zone, its fee owed every year until FID. */
export function leaseRound(G: DevGame, fee: number): boolean {
  const s = G.s;

  if (s.stage !== 'lease') return false;

  const rivals = rivalLeaseBids(G),
    top = Math.max(...rivals.map((r) => r.bid)),
    won = fee > top;

  s.lease.bids = [
    ...rivals.map((r) => ({ ...r, yours: false })),
    { name: 'The Boathouse (you)', bid: fee, yours: true },
  ].sort((a, b) => b.bid - a.bid);

  if (won) {
    s.stage = 'develop';
    s.lease.fee = fee;
    const margin = (fee - top) / top;
    say(
      G,
      'cfo',
      `We won the East Front at €${Math.round(fee / 1000)}k a MW a year, ${(margin * 100).toFixed(1)}% over the next bid. That's €${((fee * G.D.zone.capacity_mw) / 1e6).toFixed(1)}M a year until FID.`,
    );
    addItem(G, {
      kind: 'auction',
      who: 'cfo',
      title: 'The East Front is ours',
      text: `The envelopes are open: we won by ${(margin * 100).toFixed(1)}%. The fee runs every year until we sign the lease at FID, so every slow month costs €${((fee * G.D.zone.capacity_mw) / 12 / 1e6).toFixed(1)}M.`,
      choices: [],
    });
    addItem(G, {
      kind: 'decision',
      who: 'chief-engineer',
      title: 'Start the clocks',
      text: 'Two campaigns no money can shorten: the floating lidar (12 or 24 months of wind) and the bird counts (24 monthly flights; the consent waits on them). Start them now, or wait and save the money.',
      choices: [
        {
          id: 'both',
          label: 'Start the lidar (24 months) and the bird counts',
          cost: '€0.3M now, then €0.46M a month',
          worth: 'P90/P50 0.88 → 0.94; the consent can be asked in two years',
          cmd: { type: 'survey', kind: 'lidar', months: 24, cluster: -1, both: true },
        },
        {
          id: 'birds',
          label: 'Start only the bird counts',
          cost: '€0.13M a month',
          worth: 'the consent can be asked in two years',
          cmd: { type: 'survey', kind: 'birds', months: 24, cluster: -1 },
        },
      ],
    });
  } else {
    s.stage = 'lost';
    const w = s.lease.bids[0];
    say(G, 'cfo', `${w.name} took the zone at €${Math.round(w.bid / 1000)}k. Ours was €${Math.round(fee / 1000)}k.`);
  }

  return won;
}

/** May the project enter this year's CfD round? (AR7: once the application is accepted for examination.) */
export function cfdEligible(G: DevGame): boolean {
  const s = G.s;

  return !s.cfd.won && !s.cfd.ppa && ['examining', 'recommending', 'deciding', 'consented'].includes(s.consent.stage);
}

/** The month the next CfD round opens, this one or later (the round opens in its month each year). */
export function nextCfdMonth(G: DevGame): number {
  let m = G.s.month;

  while (calendarOf(G.D, m).month !== G.D.cfd.month) m++;

  return m;
}

/** Open the round (its month): the bid card goes on the agenda. */
export function openCfd(G: DevGame): void {
  const s = G.s,
    C = G.D.cfd;

  s.cfd.open = s.month;
  addItem(G, {
    kind: 'auction',
    who: 'minister',
    title: `The CfD round opens (${calendarOf(G.D, s.month).year})`,
    text: `A sealed strike for ${Math.round(ledgerOf(G).mw) || G.D.zone.capacity_mw} MW (the farm as drawn) at or under the ceiling (€${C.ceiling_eur}), pay-as-clear: every winner gets the last price accepted. The budget is set once the bids are seen. Your ledger's strike floor is your break-even at the hurdle.`,
    choices: [],
  });
}

/** Seal your strike (or sit the round out): the round clears at once. */
export function cfdRound(G: DevGame, strike: number | null): boolean {
  const s = G.s,
    C = G.D.cfd;

  if (s.cfd.open == null) return false;
  s.cfd.open = null;

  const lines: CfdBidLine[] = C.others.map((o) => {
    const rival = G.D.rivals.find((r) => o.name.includes(r.name));

    return {
      name: o.name,
      mw: o.mw,
      bid: Math.min(C.ceiling_eur, o.floor * (1 + drawNormal(G) * o.sd) * (1 + (rival?.cfd_shade ?? 0))),
      won: false,
      yours: false,
    };
  });

  if (strike != null)
    lines.push({
      name: 'The East Front (you)',
      // (the farm as drawn, not the lease's ceiling: the budget clears the MW bid)
      mw: Math.round(ledgerOf(G).mw) || G.D.zone.capacity_mw,
      bid: Math.min(C.ceiling_eur, strike),
      won: false,
      yours: true,
    });
  lines.sort((a, b) => a.bid - b.bid);

  let budget = C.budget_mw[0] + draw(G) * (C.budget_mw[1] - C.budget_mw[0]),
    raised = false;

  // the minister sees the bids: a cheap round tempts a bigger budget
  const offered = lines.reduce((a, l) => a + l.mw, 0);

  if (offered > budget && lines[0].bid < 100 && draw(G) < C.raise_chance) {
    budget *= 1.25 + draw(G) * 0.2;
    raised = true;
  }

  let used = 0,
    clearing: number | null = null;

  for (const l of lines) {
    if (used + l.mw > budget) break;
    used += l.mw;
    l.won = true;
    clearing = l.bid;
  }

  s.cfd.rounds.push({ month: s.month, budgetMw: Math.round(budget), raised, clearing, lines });
  const mine = lines.find((l) => l.yours);

  if (mine?.won && clearing != null) {
    s.cfd.won = { strike: clearing, delivery: firstPowerYear(G) };
    say(
      G,
      'minister',
      `The round cleared at €${clearing.toFixed(2)}${raised ? ' after the budget was raised' : ''}. The East Front is in.`,
    );
  } else if (strike != null)
    say(G, 'minister', `The round cleared at €${clearing?.toFixed(2) ?? '—'}. The East Front's bid was over it.`);
  else say(G, 'cfo', 'We sat the round out.');

  return !!mine?.won;
}

/** A corporate PPA for the output instead of the CfD: a lower price, and the bank lends less against it. */
export function signPpa(G: DevGame): void {
  if (G.s.cfd.won) return;
  G.s.cfd.ppa = true;
  G.s.cfd.open = null; // (the revenue settled, the CfD round's door shuts)
  G.s.cfd.won = { strike: G.D.bank.ppa_price_eur, delivery: 999 };
  say(
    G,
    'cfo',
    `We signed a corporate PPA at €${G.D.bank.ppa_price_eur}. The bank will lend less against it than against a CfD.`,
  );
}
