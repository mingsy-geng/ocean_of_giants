// The copilot's decisions before the design: the desk study, the lease bid
// (five levels, each with its sampled chance to win and its fee), a zone lost, and the board's own questions (in the
// board's order: the advisor's first).
import type { DevGame } from '../../develop';
import { M, inCard, nav, pct } from './controls';
import { leaseOdds } from './sims';
import type { Candidate, Decision } from './types';

export function desk(G: DevGame): Decision {
  const cost = G.D.lease.desk_cost_eur;

  return {
    id: 'desk',
    who: 'cfo',
    title: 'Before we bid: buy the desk study?',
    text: `My estimate of what the zone is worth is wide (±${pct(G.s.lease.sd)}). A desk study narrows it before the envelopes are sealed.`,
    uses: ['budget'],
    given: true,
    candidates: [
      {
        id: 'buy',
        label: `Buy it (${M(cost)})`,
        cmds: [{ type: 'desk' }],
        pros: [
          `the estimate narrows to about ±${pct(G.D.lease.estimate_sd[1])}`,
          'shows who else bought the data pack',
        ],
        steps: [nav('lease', 'The Bid Room, on the top bar'), inCard('Buy the desk study', 'Buy the desk study')],
        learn: 'The Bid Room → Buy the desk study.',
      },
      {
        id: 'skip',
        label: 'Bid without it',
        cmds: [],
        pros: [`keeps ${M(cost)}`],
        cons: ['a wider guess: we may overpay every year, or lose the zone'],
        steps: [nav('lease', 'The Bid Room, on the top bar')],
        learn: 'The Bid Room holds the bid.',
      },
    ],
  };
}

/** The bid's levels, as multiples of the CFO's estimate. */
const BID_LEVELS = [0.9, 1, 1.1, 1.25, 1.4];

export function leaseBid(G: DevGame): Decision {
  const est = G.s.lease.estimate,
    mw = G.D.zone.capacity_mw;

  return {
    id: 'lease',
    who: 'cfo',
    title: 'The lease round: how much do we bid?',
    text: `The highest option fee wins, sealed. It is paid every year until FID, so a high bid hurts every slow month. My estimate: €${Math.round(est / 1000)}k a MW a year (±${pct(G.s.lease.sd)}).`,
    uses: ['lease'],
    confidence: `The odds are sampled from my estimate and each rival's habit; nobody knows the zone's true worth.`,
    candidates: BID_LEVELS.map((k): Candidate => {
      const fee = Math.round((est * k) / 1000) * 1000;

      return {
        id: `bid-${k}`,
        label: `€${fee / 1000}k a MW a year`,
        cmds: [{ type: 'leaseBid', fee }],
        measures: { lease: leaseOdds(G, fee) },
        cons: [`${M(fee * mw)} a year until FID`],
        steps: [
          nav('lease', 'The Bid Room, on the top bar'),
          {
            do: 'type',
            at: { css: '#cr-card [data-leasebid]' },
            value: String(fee / 1000),
            say: `Our bid: €${fee / 1000}k`,
          },
          { do: 'click', at: { css: '#cr-card [data-seal]' }, say: 'Seal the envelope' },
        ],
        learn: 'The Bid Room: type the bid, then Seal the envelope.',
      };
    }),
  };
}

export function lost(G: DevGame): Decision {
  return {
    id: 'lost',
    who: 'cfo',
    title: 'The zone went to a rival',
    text: 'We can try another sea, or the same zone again.',
    uses: [],
    given: true,
    candidates: [
      {
        id: 'another',
        label: `Another zone (seed ${G.s.seed + 1})`,
        cmds: [],
        pros: ['a fresh sea and a fresh round'],
        steps: [inCard('Another zone', 'Another zone')],
        learn: 'The Bid Room’s result card: Another zone.',
      },
      {
        id: 'same',
        label: 'The same zone again',
        cmds: [],
        cons: ['the rivals bid as before: bid higher'],
        steps: [inCard('The same zone again', 'The same zone again')],
        learn: 'The Bid Room’s result card: The same zone again.',
      },
    ],
  };
}

/** The board's business with choices: the advisor's own options, the first theirs. */
export function agenda(G: DevGame): Decision | null {
  const a = G.s.agenda.find((x) => x.choices.length);

  if (!a) return null;

  return {
    id: `agenda-${a.id}`,
    who: a.who,
    title: a.title,
    text: a.text.split('\n')[0] ?? '',
    why: 'The board asks now: its questions come first.',
    uses: ['budget'],
    given: true,
    candidates: [
      ...a.choices.map((c): Candidate => ({
        id: c.id,
        label: c.label,
        cmds: [c.cmd, { type: 'dismiss', item: a.id }],
        pros: [`worth: ${c.worth}`],
        cons: [c.cost],
        steps: [nav('meeting', 'The board, on the top bar'), inCard(c.label, c.label)],
        learn: `The board (top bar) → ${c.label}.`,
      })),
      {
        id: 'noted',
        label: 'Neither: just note it',
        cmds: [{ type: 'dismiss', item: a.id }],
        cons: ['the question may come back, dearer'],
        steps: [nav('meeting', 'The board, on the top bar'), inCard('Noted', 'Noted')],
        learn: 'The board (top bar) → Noted.',
      },
    ],
  };
}
