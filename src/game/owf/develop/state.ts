// The development game's state: plain data, saved whole (the zone's truth is redrawn from the seed). A month is
// the turn: the lease round opens it, the board meets when a month is worth it,
// and it ends at FID. `DevGame` pairs the state with what is derived from the content and the seed.

import { Rng, gaussian } from '../../../kernel';
import { type Content, type DevelopDef } from '../content';
import { emptyDesign, modelOf, type Design } from './design';
import { emptyKnown } from './know';
import {
  CONCERN_IDS,
  PACKAGE_IDS,
  ledger,
  type ConcernId,
  type Ledger,
  type LedgerTerms,
  type PackageId,
  type Stakes,
} from './ledger';
import { windRose, type Rose } from './wind';
import { makeZone, type Zone } from './zone';
import { type AgendaItem, type CfdTerms, type ConcernCard, type DevState, type GameDate } from './state-types';

export interface DevGame {
  readonly D: DevelopDef;
  readonly zone: Zone;
  readonly rose: Rose;
  s: DevState;
  /** The month's systems, if the game has its own schedule of them (none: the month's: month.ts). */
  turns?: Schedule<DevGame>;
}

export const SUMMER = [4, 5, 6, 7, 8, 9];

export function calendarOf(D: DevelopDef, m: number): GameDate {
  const k = D.start.month - 1 + m;

  return { month: (k % 12) + 1, year: 1 + Math.floor(k / 12) };
}

export const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function monthLabel(D: DevelopDef, m: number): string {
  const c = calendarOf(D, m);

  return `${MONTH_NAMES[c.month - 1]} Year ${c.year}`;
}

/** A seeded draw from the game's own stream (its state saved). */
export function draw(G: DevGame): number {
  const r = new Rng(G.s.rng),
    v = r.next();

  G.s.rng = r.state;

  return v;
}

export const drawNormal = (G: DevGame): number => {
  const r = new Rng(G.s.rng),
    v = gaussian(r.next);

  G.s.rng = r.state;

  return v;
};

export function emptyConcerns(): Record<ConcernId, ConcernCard> {
  const card = (id: ConcernId): ConcernCard => ({ id, raised: false, answered: [], contested: false, outcome: null });

  return {
    fishing: card('fishing'),
    view: card('view'),
    kittiwake: card('kittiwake'),
    porpoise: card('porpoise'),
    shipping: card('shipping'),
    radar: card('radar'),
  };
}

export function newDevelop(content: Content, seed: number, stakes?: Stakes): DevGame {
  const D = content.develop,
    zone = makeZone(D, seed),
    rose = windRose(content);

  const s: DevState = {
    v: 1,
    seed,
    rng: (seed * 2654435761 + 99991) >>> 0,
    month: 0,
    stage: 'lease',
    budget: D.start.budget_eur,
    spent: { fee: 0, surveys: 0, consent: 0, team: 0, deposits: 0 },
    lease: { estimate: 0, sd: D.lease.estimate_sd[0], bids: [], fee: 0 },
    known: emptyKnown(zone),
    campaigns: [],
    design: emptyDesign(D),
    blueprints: [],
    consent: {
      stage: 'none',
      envelope: null,
      applied: null,
      accept: 0,
      examEnd: 0,
      rec: 0,
      decision: 0,
      slipped: 0,
      concerns: emptyConcerns(),
      conditions: [],
      variation: null,
    },
    grid: { applied: null, offered: null, year: null, slips: 0 },
    cfd: { won: null, ppa: false, rounds: [], open: null },
    packages: PACKAGE_IDS.map((id) => ({ id, state: 'open', locked: 1, deposit: 0 })),
    epci: false,
    slots: [4, 5, 6, 7, 8, 9, 10, 11].map((year) => ({ year, holder: null })),
    indices: {
      value: {
        steel: D.indices.steel.start,
        turbines: D.indices.turbines.start,
        vessels: D.indices.vessels.start,
        rate: D.indices.rate.start,
      },
      trouble: [],
      history: [],
    },
    triggers: [],
    uxoLoud: false,
    agenda: [],
    log: [],
    lastBand: [0, 0],
    next: 1,
    dossier: null,
  };

  // (a game's stakes are its own: none written is standard, as an older save's are)
  if (stakes && stakes !== 'standard') s.stakes = stakes;

  const G: DevGame = { D, zone, rose, s };
  s.lease.estimate = zone.leaseValue * (1 + drawNormal(G) * s.lease.sd);
  s.indices.history.push({ ...s.indices.value });

  return G;
}

/** Restore a saved state onto its seed's zone. */
export function restoreDevelop(content: Content, s: DevState): DevGame {
  return { D: content.develop, zone: makeZone(content.develop, s.seed), rose: windRose(content), s };
}

/** What the development budget has paid for: everything but the lease fee, the deposits (part
 *  of the packages' price) and a partner's price (sunk, but not development spend). The board, the header and the
 *  copilot read this one figure. */
export const devSpent = (s: DevState): number =>
  totalSpent(s) - s.spent.fee - s.spent.deposits - (s.spent.partner ?? 0);

export const totalSpent = (s: DevState): number =>
  s.spent.fee +
  s.spent.surveys +
  s.spent.consent +
  s.spent.team +
  s.spent.deposits +
  (s.spent.forfeited ?? 0) +
  (s.spent.partner ?? 0);

/** Spent before FID that buys nothing at FID: everything but the deposits still holding a package or a summer. */
export const sunkSpent = (s: DevState): number => totalSpent(s) - s.spent.deposits;

/** The index factor a package's price follows now (1 at the start). */
export function packageFactor(G: DevGame, id: PackageId): number {
  const def = G.D.packages.find((p) => p.id === id),
    st = G.s.packages.find((p) => p.id === id);

  if (st?.state === 'fixed') return st.locked;

  if (!def) return 1;
  const ix = def.index;

  return G.s.indices.value[ix] / G.D.indices[ix].start;
}

/** How much worse the envelope's worst case reads than the draft, per concern. */
export function envelopeExtra(G: DevGame): Record<ConcernId, number> {
  const out: Record<ConcernId, number> = { fishing: 0, view: 0, kittiwake: 0, porpoise: 0, shipping: 0, radar: 0 },
    e = G.s.consent.envelope,
    d = G.s.design,
    m = modelOf(G.D, d);

  if (!e || !d.turbines.length) return out;
  const tip = d.hub + m.D / 2;

  if (e.maxTip > tip + 15) out.view += 1;

  if (e.maxTurbines > d.turbines.length + 4) out.kittiwake += 1;

  if (e.maxTurbines > d.turbines.length + 8) out.fishing += 1;

  // (any model: the examiner assesses the biggest rotor, and the view from the town worst)
  if (e.models.length > 1) out.view += 1;

  return out;
}

/** The consent's promises as the ledger takes them (and, once applied for, the envelope's worst case). */
export function mitigationTerms(G: DevGame): LedgerTerms['mitigation'] {
  const out: LedgerTerms['mitigation'] = {
    capex: 0,
    opex: 0,
    yield: 0,
    harmony: 0,
    answered: { fishing: 0, view: 0, kittiwake: 0, porpoise: 0, shipping: 0, radar: 0 },
  };

  for (const c of G.D.consent.concerns) {
    // SAFETY: the content's concern ids are the ledger's ConcernIds (develop.json; checked by the content test)
    const card = G.s.consent.concerns[c.id as ConcernId];

    if (!card) continue;

    for (const mid of card.answered) {
      const m = c.mitigations.find((x) => x.id === mid);

      if (!m) continue;
      out.capex += m.capex_eur;
      out.opex += m.opex_eur;
      out.yield += m.yield;
      out.harmony += m.harmony;
      out.answered[card.id] += m.answers;
    }

    if (card.outcome === 'dismissed') out.answered[card.id] += 3;
    else if (card.id === 'radar' && card.answered.includes('fee')) out.radarFee = true;
  }

  if (G.s.consent.applied != null) {
    const extra = envelopeExtra(G);

    for (const k of CONCERN_IDS) out.answered[k] -= extra[k];
  }

  return out;
}

export function cfdTerms(G: DevGame): CfdTerms {
  const B = G.D.bank,
    s = G.s;

  let gearingAdj = s.epci ? B.epci_gearing : 0;

  if (s.cfd.ppa) gearingAdj += B.ppa_gearing;

  if (!s.cfd.won) return { years: B.cfd_years, gearingAdj };
  const first = firstPowerYear(G);

  return {
    years: Math.max(0, B.cfd_years - Math.max(0, first - s.cfd.won.delivery) * G.D.grid.short_years_per_year),
    gearingAdj,
  };
}

/** The year the farm would first export: its installation summer's next year, after the grid's date. */
export function firstPowerYear(G: DevGame): number {
  const s = G.s,
    fidYear = calendarOf(G.D, s.month).year,
    mine = s.slots.filter((x) => x.holder === 'you' && x.year > fidYear).map((x) => x.year),
    install = mine.length ? Math.min(...mine) : fidYear + G.D.start.construct_years - 1;

  return Math.max(install + 1, s.grid.year ?? 0);
}

export function terms(G: DevGame): LedgerTerms {
  const price = (id: PackageId) => ({
    factor: packageFactor(G, id),
    fixed: G.s.packages.find((p) => p.id === id)?.state === 'fixed',
  });

  const prices: LedgerTerms['prices'] = {
    turbines: price('turbines'),
    foundations: price('foundations'),
    cables: price('cables'),
    substation: price('substation'),
    vessels: price('vessels'),
  };

  const c = cfdTerms(G);

  return {
    prices,
    rate: G.s.indices.value.rate,
    sunk: sunkSpent(G.s), // (a live deposit is part of its package's price; a lost one is sunk)
    mitigation: mitigationTerms(G),
    cfdYears: c.years,
    gearingAdj: c.gearingAdj,
    uxoLoud: G.s.uxoLoud,
    epci: G.s.epci,
    stakes: G.s.stakes,
  };
}

/** The ledger of a design (the draft's if none), as known now. */
export function ledgerOf(G: DevGame, design: Design = G.s.design, hindsight = false): Ledger {
  return ledger(
    { D: G.D, zone: G.zone, rose: G.rose, known: G.s.known, terms: terms(G), seed: G.s.seed, hindsight },
    design,
  );
}

export function say(G: DevGame, who: string, text: string): void {
  G.s.log.push({ month: G.s.month, who, text });

  if (G.s.log.length > 400) G.s.log.splice(0, G.s.log.length - 400);
}

export function addItem(G: DevGame, item: Omit<AgendaItem, 'id'>): AgendaItem {
  const it = { ...item, id: `A${G.s.next++}` };
  G.s.agenda.push(it);

  return it;
}

export const faceName = (D: DevelopDef, id: string): string => D.faces.find((f) => f.id === id)?.name ?? id;

export {
  AgendaItem,
  Campaign,
  CfdBidLine,
  CfdRound,
  CfdState,
  CfdTerms,
  Choice,
  ConcernCard,
  ConsentStage,
  ConsentState,
  DevCommand,
  DevState,
  Dossier,
  Envelope,
  GameDate,
  GridState,
  IndexState,
  LeaseState,
  LogLine,
  PackageState,
  Slot,
  Spent,
  Stage,
  SurveyKind,
  Trigger,
} from './state-types';

import type { Schedule } from '../../../kernel';
