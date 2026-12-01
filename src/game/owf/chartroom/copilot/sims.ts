// The sampled futures: for the three decisions whose outcome hangs on what
// nobody knows yet. Each samples from what the player knows, never the truth: the lease from the CFO's estimate and
// the rivals' habits; the CfD round from the rival farms' floors (the Bid Room shows them) and the minister's rule;
// FID from copies of the game whose random stream is re-seeded, run only at FID, where nothing hidden is left that a
// month could reveal. Seeded, so the same game gets the same advice.
import { Rng, gaussian } from '../../../../kernel';
import {
  devCommand,
  fidSheet,
  ledgerOf,
  terms,
  termSheet,
  type DevCommand,
  type DevGame,
  type Ledger,
} from '../../develop';
import { copyOf } from './measure';

/** A seeded stream for a sampled question (the game's seed, its month, and what is asked). */
const streamFor = (G: DevGame, salt: number): Rng => new Rng((G.s.seed * 7919 + G.s.month * 104729 + salt) >>> 0);

/** The chance a lease fee (€ a MW a year) beats every rival's, sampled. */
export function leaseOdds(G: DevGame, fee: number, n = 2000): number {
  const r = streamFor(G, Math.round(fee)),
    est = G.s.lease.estimate,
    sd = G.s.lease.sd;

  let won = 0;

  for (let i = 0; i < n; i++) {
    // (the zone's worth as the CFO believes it, then each rival's bid on it by its habit)
    const v = est * (1 + gaussian(r.next) * sd);

    if (G.D.rivals.every((x) => fee > v * (1 + x.lease_bias) * (1 + gaussian(r.next) * x.lease_sd))) won++;
  }

  return won / n;
}

/** The CfD round for a strike: the chance it clears, and the price it would be paid (pay-as-clear), sampled. */
/** A strike's prospects in the CfD round. */
export interface CfdOdds {
  /** The chance it clears. */
  chance: number;
  /** The price it would be paid if it clears (the round's last accepted bid). */
  price: number;
}

export function cfdOdds(G: DevGame, L: Ledger, strike: number, n = 2000): CfdOdds {
  const C = G.D.cfd,
    r = streamFor(G, Math.round(strike * 10)),
    mine = Math.round(L.mw) || G.D.zone.capacity_mw,
    bid = Math.min(C.ceiling_eur, strike);

  let cleared = 0,
    paid = 0;

  for (let i = 0; i < n; i++) {
    const lines = C.others.map((o) => {
      const rival = G.D.rivals.find((x) => o.name.includes(x.name));

      return {
        mw: o.mw,
        bid: Math.min(C.ceiling_eur, o.floor * (1 + gaussian(r.next) * o.sd) * (1 + (rival?.cfd_shade ?? 0))),
        mine: false,
      };
    });

    lines.push({ mw: mine, bid, mine: true });
    lines.sort((a, b) => a.bid - b.bid);

    let budget = C.budget_mw[0] + r.next() * (C.budget_mw[1] - C.budget_mw[0]);

    if (lines.reduce((a, l) => a + l.mw, 0) > budget && (lines[0]?.bid ?? 999) < 100 && r.next() < C.raise_chance)
      budget *= 1.25 + r.next() * 0.2;

    let used = 0,
      clearing = 0,
      ours = false;

    for (const l of lines) {
      if (used + l.mw > budget) break;
      used += l.mw;
      clearing = l.bid;
      ours ||= l.mine;
    }

    if (ours) {
      cleared++;
      paid += clearing;
    }
  }

  return { chance: cleared / n, price: cleared ? paid / cleared : bid };
}

/** The equity's return if the farm were paid this strike (the term sheet on today's terms). */
export function irrAt(G: DevGame, L: Ledger, strike: number): number {
  const t = terms(G);

  return termSheet(G.D.bank, {
    capex: L.capex.total,
    contingency: L.capex.contingency,
    sunk: t.sunk,
    p50: L.energy.p50,
    p90: L.energy.p90,
    opex: L.opex,
    strike,
    rate: t.rate,
    cfdYears: t.cfdYears,
    gearingAdj: t.gearingAdj,
  }).irr;
}

/** At the FID board: the equity's return after a choice (none: GO now), over copies whose futures are re-seeded. The
 *  mean, and the worst and best of the samples. */
export async function fidOutcome(
  G: DevGame,
  cmd: DevCommand | null,
  pause: () => Promise<void>,
  n = 6,
): Promise<{ irr: number; lo: number; hi: number }> {
  if (!cmd) {
    const irr = fidSheet(G).irr;

    return { irr, lo: irr, hi: irr };
  }

  const r = streamFor(G, 31),
    got: number[] = [];

  for (let i = 0; i < n; i++) {
    const c = copyOf(G);
    c.s.rng = Math.floor(r.next() * 2 ** 32) >>> 0;

    if (devCommand(c, cmd).ok) got.push(fidSheet(c, ledgerOf(c)).irr);
    await pause();
  }

  if (!got.length) return { irr: -1, lo: -1, hi: -1 };

  return { irr: got.reduce((a, b) => a + b, 0) / got.length, lo: Math.min(...got), hi: Math.max(...got) };
}
