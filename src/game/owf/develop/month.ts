// The month. Each month the team and the fee are paid, the campaigns sail
// or wait for their season, the market moves, the consent's and the grid's clocks run, and the CfD round opens each
// spring once the project may enter. The board meets only when the month brought something worth deciding (a reveal,
// a band that moved, a deadline, an auction, a slot, a trigger); otherwise the clock runs on, as operations' morning plan
// stops only on a morning worth planning.
import { cfdEligible, cfdRound, openCfd } from './auctions';
import { consentMonth, gridMonth } from './consent';
import { leaseMonth } from './fid';
import { marketMonth } from './market';
import { surveysMonth } from './surveys';
import { addItem, calendarOf, draw, ledgerOf, monthLabel, say, devSpent, type DevGame } from './state';
import { Schedule, type System } from '../../../kernel';

const BAND_MOVE = 0.02;

/** The month's systems (a `turn` cadence: each runs once a month, in order):
 *  the month opens and its costs are paid, then the surveys, the market, the consent's and the grid's clocks, the CfD
 *  round, the bands, the budget, the Daily Gust and, at the month's end, the option on the seabed. A plugin may put its own between them (their orders leave gaps). */
export function monthSystems(): System<DevGame>[] {
  const turn = (id: string, order: number, run: (G: DevGame) => void): System<DevGame> => ({
    id: `develop.${id}`,
    order,
    cadence: 'turn',
    run: (G) => run(G),
  });

  return [
    turn('month', 0, openMonth),
    turn('surveys', 10, surveysMonth),
    turn('market', 20, marketMonth),
    turn('consent', 30, consentMonth),
    turn('grid', 40, gridMonth),
    turn('cfd', 50, (G) => {
      if (calendarOf(G.D, G.s.month).month === G.D.cfd.month && cfdEligible(G)) openCfd(G);
    }),
    turn('bands', 60, bandsMonth),
    turn('budget', 70, budgetMonth),
    turn('gust', 80, gustMonth),
    turn('lease', 90, leaseMonth),
  ];
}

/** A schedule of the month's systems (a development session's, `DevGame.turns`). */
export function monthSchedule(): Schedule<DevGame> {
  const S = new Schedule<DevGame>();

  for (const sys of monthSystems()) S.add(sys);

  return S;
}

const MONTH = monthSchedule();

/** One month of the world: its schedule's turn (the game's own, or the month's systems). */
export function nextMonth(G: DevGame): void {
  (G.turns ?? MONTH).turn(G);
}

/** The month opens: a round left open is sat out, the team and the lease fee are paid. */
function openMonth(G: DevGame): void {
  const s = G.s,
    D = G.D;

  if (s.cfd.open != null) cfdRound(G, null);
  s.month++;
  s.spent.team += D.start.team_eur_month;
  s.spent.fee += (s.lease.fee * D.zone.capacity_mw) / 12;
}

/** The draft's bands moved more than 2% since the board last met: the CFO says so. */
function bandsMonth(G: DevGame): void {
  const s = G.s,
    L = ledgerOf(G),
    [p50, p90] = s.lastBand;

  if (
    L.n &&
    p50 > 0 &&
    (Math.abs(L.energy.p50 / p50 - 1) > BAND_MOVE || Math.abs(L.energy.p90 / p90 - 1) > BAND_MOVE)
  ) {
    addItem(G, {
      kind: 'band',
      who: 'cfo',
      title: 'The bands have moved',
      text: `The draft's P50 is ${(L.energy.p50 / 1000).toFixed(0)} GWh (was ${(p50 / 1000).toFixed(0)}), its P90 ${(L.energy.p90 / 1000).toFixed(0)} (was ${(p90 / 1000).toFixed(0)}). The strike floor is €${L.floor.toFixed(1)}.`,
      choices: [],
    });
  }
}

/** The Daily Gust: what rivals are up to (flavour, now and then). */
function gustMonth(G: DevGame): void {
  const D = G.D;

  if (draw(G) < 0.05) {
    const r = D.rivals[Math.floor(draw(G) * D.rivals.length)];
    addItem(G, {
      kind: 'rival',
      who: 'rival-ceo',
      title: `The Daily Gust: ${r.name}`,
      text: `${r.name} (${r.style}): ${r.text}`,
      choices: [],
    });
  }
}

/** The development budget: the board is told once it is passed (whatever passed it: a month, a survey's lump sum); at a
 *  quarter over it asks for a partner; at half over it brings one in (a jump past several marks goes to the last). A
 *  partner adds to the budget and takes its price, which is sunk before FID (the strike floor feels it) and is not
 *  development spend. Past the partner's money too, the board is told once more. (The lease fee and the deposits are
 *  not the development budget's.) */
export function budgetMonth(G: DevGame): void {
  const s = G.s,
    D = G.D,
    devex = devSpent(s),
    stage = s.overBudget ?? 0,
    P = D.start.partner;

  if (stage === 3 && devex > s.budget) {
    s.overBudget = 4;
    addItem(G, {
      kind: 'news',
      who: 'cfo',
      title: 'Past the partner’s money too',
      text: `€${(devex / 1e6).toFixed(0)}M spent against €${(s.budget / 1e6).toFixed(0)}M, the partner's included. There is no more to raise: every euro from here is the equity's, and the board will weigh it at FID.`,
      choices: [],
    });
  } else if (stage < 1 && devex > s.budget && devex <= s.budget * 1.25) {
    s.overBudget = 1;
    addItem(G, {
      kind: 'news',
      who: 'cfo',
      title: 'Over the development budget',
      text: `We've spent €${(devex / 1e6).toFixed(0)}M of the €${(s.budget / 1e6).toFixed(0)}M the board gave us. A quarter more and it will want a partner.`,
      choices: [],
    });
  } else if (stage < 2 && devex > s.budget * 1.25 && devex <= s.budget * 1.5) {
    s.overBudget = 2;
    addItem(G, {
      kind: 'decision',
      who: 'cfo',
      title: 'The board wants a partner',
      text: `€${(devex / 1e6).toFixed(0)}M spent against €${(s.budget / 1e6).toFixed(0)}M. The board will fund no more alone: a partner brings €${(P.budget_eur / 1e6).toFixed(0)}M, for a price of €${(P.price_eur / 1e6).toFixed(0)}M (sunk before FID). At half over, the board brings one in itself.`,
      choices: [
        {
          id: 'partner',
          label: 'Bring in a partner',
          cost: `€${(P.price_eur / 1e6).toFixed(0)}M, sunk`,
          worth: `€${(P.budget_eur / 1e6).toFixed(0)}M more to spend`,
          cmd: { type: 'partner' },
        },
      ],
    });
  } else if (stage < 3 && devex > s.budget * 1.5) {
    bringPartner(G);
    addItem(G, {
      kind: 'news',
      who: 'cfo',
      title: 'The board brought in a partner',
      text: `Half over the budget: the board has taken a partner, on its terms. €${(P.budget_eur / 1e6).toFixed(0)}M more, €${(P.price_eur / 1e6).toFixed(0)}M sunk.`,
      choices: [],
    });
  }
}

/** A partner in: more budget, its price sunk. */
export function bringPartner(G: DevGame): boolean {
  const s = G.s,
    P = G.D.start.partner;

  if ((s.overBudget ?? 0) >= 3) return false;
  s.overBudget = 3;
  s.budget += P.budget_eur;
  s.spent.partner = (s.spent.partner ?? 0) + P.price_eur;
  say(G, 'cfo', `A partner is in: €${(P.budget_eur / 1e6).toFixed(0)}M more, for €${(P.price_eur / 1e6).toFixed(0)}M.`);

  return true;
}

/** The most months a turn runs with nothing for the board: a year and a half of quiet. */
export const QUIET_MONTHS = 18;

/** Run months until the board has something to hear (or a year and a half of quiet), or `most` months (then the quiet
 *  goes unsaid: the caller asked for so many). Returns the months run. */
export function advance(G: DevGame, most = QUIET_MONTHS): number {
  const s = G.s;

  if (s.stage !== 'develop') return 0;
  s.agenda = [];
  const L = ledgerOf(G);
  s.lastBand = [L.energy.p50, L.energy.p90];
  let n = 0;

  while (n < most) {
    nextMonth(G);
    n++;

    if (s.agenda.length) break;
  }

  if (!s.agenda.length && n >= QUIET_MONTHS)
    addItem(G, {
      kind: 'news',
      who: 'cfo',
      title: `${monthLabel(G.D, s.month)}: a quiet stretch`,
      text: 'Nothing has needed the board for a while. The clocks run on.',
      choices: [],
    });

  return n;
}
