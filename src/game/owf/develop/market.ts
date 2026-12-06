// Procure before FID. The indices drift every month (a
// random walk, with seasons of trouble the Daily Gust warns of two months ahead); each package is open (it follows
// its index, and its slot can go), reserved (a deposit holds it; lost if you walk) or fixed (the price locked at a
// premium; its cost band closes). The jack-up's summers are a shared calendar: rivals book them too. Triggers you set
// call the board when an index moves.
import { INDEX_IDS, type IndexId } from '../content';
import type { CapexLine, PackageId } from './ledger';
import { addItem, calendarOf, draw, drawNormal, ledgerOf, say, type DevGame } from './state';

const PACKAGE_LINES: Record<PackageId, CapexLine[]> = {
  turbines: ['turbines'],
  foundations: ['foundations'],
  cables: ['array', 'export'],
  substation: ['substation'],
  vessels: ['installation'],
};

/** A package's value now (EUR), from the draft's ledger. */
export function packageValue(G: DevGame, id: PackageId): number {
  const L = ledgerOf(G);

  return PACKAGE_LINES[id].reduce((a, k) => a + L.capex.lines[k], 0);
}

/** The premium a supplier asks to fix now: the range's middle, a little dearer the further FID is off. */
export function premiumOf(G: DevGame, id: PackageId): number {
  const def = G.D.packages.find((p) => p.id === id);

  if (!def) return 0.08;

  return (def.premium[0] + def.premium[1]) / 2;
}

export function reservePackage(G: DevGame, id: PackageId): boolean {
  const st = G.s.packages.find((p) => p.id === id),
    def = G.D.packages.find((p) => p.id === id);

  if (!st || !def || st.state !== 'open' || G.s.stage !== 'develop') return false;
  st.state = 'reserved';
  st.deposit = def.deposit * packageValue(G, id);
  G.s.spent.deposits += st.deposit;
  say(
    G,
    'cfo',
    `${def.name}: reserved for a deposit of €${(st.deposit / 1e6).toFixed(1)}M. The price still follows the index.`,
  );

  return true;
}

export function fixPackage(G: DevGame, id: PackageId): boolean {
  const st = G.s.packages.find((p) => p.id === id),
    def = G.D.packages.find((p) => p.id === id);

  if (!st || !def || st.state === 'fixed' || !['develop', 'fid'].includes(G.s.stage)) return false;

  if (st.state === 'open') reservePackage(G, id);

  const f = G.s.indices.value[def.index] / G.D.indices[def.index].start,
    prem = premiumOf(G, id);

  st.state = 'fixed';
  st.locked = f * (1 + prem);
  say(
    G,
    'cfo',
    `${def.name}: fixed at ${((st.locked - 1) * 100).toFixed(1)}% over the start's price (premium ${(prem * 100).toFixed(0)}%).`,
  );

  return true;
}

/** Walk away from a reservation: the deposit is lost. */
export function releasePackage(G: DevGame, id: PackageId): boolean {
  const st = G.s.packages.find((p) => p.id === id);

  if (!st || st.state !== 'reserved') return false;

  const lost = st.deposit,
    def = G.D.packages.find((p) => p.id === id);

  st.state = 'open';
  G.s.spent.deposits -= lost;
  G.s.spent.forfeited = (G.s.spent.forfeited ?? 0) + lost;
  st.deposit = 0;
  say(G, 'cfo', `${def?.name ?? id}: let go. Its deposit of €${(lost / 1e6).toFixed(1)}M is forfeit.`);

  return true;
}

/** A jack-up summer's deposit, and how far ahead the yard books. */
const SLOT_DEPOSIT = 9_000_000,
  SLOTS_AHEAD = 8;

/** Book (or give up) a summer of the jack-up. A booking is a deposit; giving it up loses it. */
export function bookSlot(G: DevGame, year: number, on: boolean): boolean {
  const slot = G.s.slots.find((x) => x.year === year),
    now = calendarOf(G.D, G.s.month).year;

  if (!slot || year <= now) return false;

  if (on) {
    if (slot.holder) return false;
    slot.holder = 'you';
    G.s.spent.deposits += SLOT_DEPOSIT;
    say(G, 'cfo', `The jack-up's summer of Year ${year} is ours, for a €9M deposit.`);
  } else {
    if (slot.holder !== 'you') return false;
    slot.holder = null;
    G.s.spent.deposits -= SLOT_DEPOSIT;
    G.s.spent.forfeited = (G.s.spent.forfeited ?? 0) + SLOT_DEPOSIT;
  }

  return true;
}

/** The yard's book runs eight summers ahead as the years pass; a summer of ours that passed unused loses its deposit. */
function slotsMonth(G: DevGame, year: number): void {
  const s = G.s;

  for (let y = Math.max(...s.slots.map((x) => x.year)) + 1; y <= year + SLOTS_AHEAD; y++)
    s.slots.push({ year: y, holder: null });

  for (const slot of s.slots)
    if (slot.holder === 'you' && slot.year <= year && !slot.lapsed && s.stage !== 'built' && s.stage !== 'walked') {
      slot.lapsed = true;
      s.spent.deposits -= SLOT_DEPOSIT;
      s.spent.forfeited = (s.spent.forfeited ?? 0) + SLOT_DEPOSIT;
      say(G, 'cfo', `The jack-up's summer of Year ${slot.year} passed unused: its €9M deposit is lost.`);
    }
}

export function setTrigger(G: DevGame, index: IndexId, pct: number): void {
  G.s.triggers = G.s.triggers.filter((t) => t.index !== index);

  if (pct > 0) G.s.triggers.push({ index, pct, base: G.s.indices.value[index] });
}

/** The month's market: the indices walk, trouble is warned and comes, rivals book slots, triggers fire. */
export function marketMonth(G: DevGame): void {
  const s = G.s,
    I = s.indices;

  // trouble two months off: the Daily Gust has it first
  for (const id of INDEX_IDS) {
    const def = G.D.indices[id];

    if (!I.trouble.some((t) => t.index === id) && draw(G) < def.trouble[0]) {
      I.trouble.push({ index: id, push: def.trouble[1] * (draw(G) < 0.7 ? 1 : -1), left: def.trouble[2], warned: 2 });
      addItem(G, {
        kind: 'news',
        who: 'cfo',
        title: `The Daily Gust: ${def.label.toLowerCase()} ${id === 'rate' ? 'may turn' : 'under pressure'}`,
        text:
          id === 'rate'
            ? 'The central bank is talking about rates again. Debt could cost more by the summer.'
            : `Traders expect ${def.label.toLowerCase()} prices to move hard within a couple of months. Fixing now would insure against it.`,
        choices: [],
      });
    }
  }

  for (const id of INDEX_IDS) {
    const def = G.D.indices[id],
      t = I.trouble.find((x) => x.index === id && x.warned <= 0),
      push = t ? t.push : 0;

    if (id === 'rate') I.value.rate = Math.max(0.005, I.value.rate + def.drift + def.vol * drawNormal(G) + push);
    else I.value[id] = I.value[id] * Math.exp(def.drift + def.vol * drawNormal(G) + push);
  }

  for (const t of I.trouble)
    if (t.warned > 0) t.warned--;
    else t.left--;
  I.trouble = I.trouble.filter((t) => t.left > 0);
  I.history.push({ ...I.value });

  if (I.history.length > 120) I.history.shift();

  const year = calendarOf(G.D, s.month).year;

  slotsMonth(G, year);

  // rivals book the jack-up's summers, the earliest first
  const free = s.slots.filter((x) => !x.holder && x.year > year + 1);

  if (free.length && s.stage === 'develop' && draw(G) < 0.045) {
    const r = G.D.rivals[Math.floor(draw(G) * G.D.rivals.length)],
      slot = free[0];

    slot.holder = r.id;
    const next = s.slots.find((x) => !x.holder && x.year > slot.year);
    addItem(G, {
      kind: 'slot',
      who: 'rival-ceo',
      title: `${r.name} has booked the jack-up for Year ${slot.year}`,
      text: next
        ? `The yard offers us her summer of Year ${next.year} for a €9M deposit. Take it, or wait for a cancellation?`
        : 'Every summer she has is booked.',
      choices: next
        ? [
            {
              id: 'book',
              label: `Book Year ${next.year}`,
              cost: '€9M deposit',
              worth: `an installation summer: first power in Year ${next.year + 1}`,
              cmd: { type: 'slot', year: next.year, on: true },
            },
          ]
        : [],
    });
  }

  for (const t of s.triggers) {
    const v = I.value[t.index],
      moved = t.index === 'rate' ? (v - t.base) / Math.max(0.01, t.base) : v / t.base - 1;

    if (Math.abs(moved) >= t.pct) {
      const def = G.D.indices[t.index];
      addItem(G, {
        kind: 'trigger',
        who: 'cfo',
        title: `${def.label}: ${moved >= 0 ? 'up' : 'down'} ${Math.abs(moved * 100).toFixed(1)}%`,
        text: `Your trigger: call me if ${def.label.toLowerCase()} moves ${Math.round(t.pct * 100)}%. The packages that follow it are on the Procurement Desk.`,
        choices: [],
      });
      t.base = v;
    }
  }
}
