// The FID Gate. The readiness checklist; the bank's term
// sheet at the strike won (capex with every open band's contingency, debt on the P90 at the DSCR up to the cap, the
// equity's return against the hurdle); Go, Delay, Renegotiate or Walk. Go writes the dossier and the build pack (the
// layout, the ground, the conditions, the strike, the installation summer) that starts the construction campaign.

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';
import { CableString, modelOf } from './design';
import { ChartPoint, GroundKind } from '../content';
import { fixPackage } from './market';
import { termSheet, type TermSheet } from './finance';
import { allKnown, hasCpt } from './know';
import { ledger, type ConcernId, type Ledger, type PackageId } from './ledger';
import { outsideEnvelope } from './consent';
import { groundAt } from './zone';
import {
  addItem,
  calendarOf,
  draw,
  firstPowerYear,
  ledgerOf,
  monthLabel,
  say,
  terms,
  totalSpent,
  type DevGame,
  type Dossier,
} from './state';

export const Ready = Type.Object({
  label: Type.String(),
  ok: Type.Boolean(),
  soft: doc(Type.Boolean(), 'A warning, not a block: FID can go without it.'),
  why: Type.String(),
});

export type Ready = Static<typeof Ready>;

export const BuildTurbine = Type.Composite([
  ChartPoint,
  Type.Object({
    id: Type.String(),
    jacket: Type.Boolean(),
    ground: GroundKind,
    surveyed: Type.Boolean(),
    depth: Type.Number(),
  }),
]);

export type BuildTurbine = Static<typeof BuildTurbine>;

/** The build pack: what FID hands the construction campaign (and, after it, the year of operations). */
export const BuildPack = Type.Object(
  {
    v: Type.Literal(1),
    seed: Type.Number(),
    model: Type.Object({
      id: Type.String(),
      name: Type.String(),
      rated: Type.Number(),
      D: Type.Number(),
      hub: Type.Number(),
    }),
    turbines: Type.Array(BuildTurbine),
    oss: ChartPoint,
    strings: Type.Array(CableString),
    exportRoute: Type.Array(ChartPoint),
    conditions: Type.Array(Type.String()),
    pilingSeason: Type.Boolean(),
    curtain: Type.Boolean(),
    nights: Type.Boolean(),
    cableSeason: doc(Type.Boolean(), "The fishers' condition: no cable laying August to October."),
    strike: Type.Number(),
    strikeIsFloor: Type.Optional(
      doc(Type.Boolean(), "No contract yet (the 3D check before the CfD round): the strike is the design's floor."),
    ),
    cfdYears: Type.Number(),
    ppa: Type.Boolean(),
    epci: Type.Boolean(),
    installYear: Type.Number(),
    firstPower: Type.Number(),
  },
  { description: 'The build pack: what FID hands the construction campaign (and, after it, the year of operations).' },
);

export type BuildPack = Static<typeof BuildPack>;

export function readiness(G: DevGame): Ready[] {
  const s = G.s,
    L = ledgerOf(G),
    year = calendarOf(G.D, s.month).year,
    mine = s.slots.filter((x) => x.holder === 'you' && x.year > year);

  const hard = L.issues;

  return [
    { label: 'The consent', ok: s.consent.stage === 'consented', soft: false, why: s.consent.stage },
    {
      label: 'The grid date',
      ok: s.grid.year != null,
      soft: false,
      why: s.grid.year ? `Year ${s.grid.year}` : 'no offer yet',
    },
    {
      label: 'The revenue (CfD or PPA)',
      ok: !!s.cfd.won,
      soft: false,
      why: s.cfd.won ? `€${s.cfd.won.strike.toFixed(2)}${s.cfd.ppa ? ' (PPA)' : ''}` : 'no contract',
    },
    {
      label: 'The design frozen',
      ok: hard.length === 0 && outsideEnvelope(G).length === 0 && L.n > 0,
      soft: false,
      why:
        [
          ...hard.map((i) => i.text),
          ...outsideEnvelope(G),
          ...(s.consent.variation != null
            ? [`a variation to the consent, to ${monthLabel(G.D, s.consent.variation)}`]
            : []),
        ].join('; ') || `${L.n} turbines, ${L.mw} MW`,
    },
    {
      label: 'Every package reserved or fixed',
      ok: s.packages.every((p) => p.state !== 'open'),
      soft: false,
      why:
        s.packages
          .filter((p) => p.state === 'open')
          .map((p) => p.id)
          .join(', ') || 'all held',
    },
    {
      label: "The jack-up's summer",
      ok: mine.length > 0,
      soft: false,
      why: mine.length ? `Year ${Math.min(...mine.map((x) => x.year))}` : 'no summer booked',
    },
    {
      label: 'The ground surveyed',
      ok: L.turbines.every((t) => hasCpt(G.D, s.known, t)),
      soft: true,
      why: `${L.turbines.filter((t) => !hasCpt(G.D, s.known, t)).length} turbines without a CPT (their risk goes to Construct)`,
    },
  ];
}

export const isReady = (G: DevGame): boolean => readiness(G).every((r) => r.ok || r.soft);

/** The bank's sheet at the strike won. */
export function fidSheet(G: DevGame, L: Ledger = ledgerOf(G)): TermSheet {
  const t = terms(G);

  return termSheet(G.D.bank, {
    capex: L.capex.total,
    contingency: L.capex.contingency,
    sunk: t.sunk,
    p50: L.energy.p50,
    p90: L.energy.p90,
    opex: L.opex,
    strike: G.s.cfd.won?.strike ?? G.D.cfd.ceiling_eur,
    rate: t.rate,
    cfdYears: t.cfdYears,
    gearingAdj: t.gearingAdj,
  });
}

export function openFid(G: DevGame): boolean {
  if (G.s.stage !== 'develop') return false;
  G.s.stage = 'fid';
  const sh = fidSheet(G);
  addItem(G, {
    kind: 'fid',
    who: 'cfo',
    title: 'The FID board',
    text: `The bank lends €${(sh.debt / 1e6).toFixed(0)}M (${(sh.gearing * 100).toFixed(0)}%) at ${(sh.rate * 100).toFixed(2)}%. The equity returns ${(sh.irr * 100).toFixed(1)}% against the board's ${(G.D.bank.hurdle * 100).toFixed(0)}%. Go, delay, renegotiate or walk.`,
    choices: [],
  });

  return true;
}

/** Ask a supplier to re-price: a month, and maybe 2-4% off. */
export function renegotiate(G: DevGame, id: PackageId): boolean {
  const st = G.s.packages.find((p) => p.id === id);

  if (!st || G.s.stage !== 'fid' || st.renegotiated) return false;
  st.renegotiated = true;

  if (draw(G) < 0.55) {
    const cut = 0.02 + draw(G) * 0.02;

    // the cut comes off the price the supplier would fix at now (today's index and its premium), not the start's
    if (st.state !== 'fixed') fixPackage(G, id);
    st.locked *= 1 - cut;

    say(G, 'cfo', `The ${id} supplier came down ${(cut * 100).toFixed(1)}%.`);
  } else say(G, 'cfo', `The ${id} supplier wouldn't move. We've lost a month.`);

  return true;
}

export function buildPack(G: DevGame): BuildPack {
  const s = G.s,
    d = s.design,
    m = modelOf(G.D, d),
    L = ledgerOf(G),
    year = calendarOf(G.D, s.month).year,
    mine = s.slots.filter((x) => x.holder === 'you' && x.year > year).map((x) => x.year);

  const answered = (k: ConcernId, id: string) => s.consent.concerns[k].answered.includes(id);

  return {
    v: 1,
    seed: s.seed,
    model: { id: m.id, name: m.name, rated: m.rated, D: m.D, hub: d.hub },
    turbines: L.turbines.map((t) => ({
      id: t.id,
      x: t.x,
      z: t.z,
      jacket: t.jacket,
      ground: groundAt(G.zone, t),
      surveyed: hasCpt(G.D, s.known, t),
      depth: t.depth,
    })),
    oss: { ...d.oss },
    strings: d.strings.map((x) => ({ ...x, ids: [...x.ids] })),
    exportRoute: [d.oss, ...d.exportVia, { x: G.D.zone.landfall.x, z: G.D.zone.landfall.z }],
    conditions: [...s.consent.conditions],
    pilingSeason: answered('porpoise', 'season'),
    curtain: answered('porpoise', 'curtain'),
    nights: answered('kittiwake', 'nights'),
    cableSeason: answered('fishing', 'season'),
    // (before the round, the 3D check runs on the design's floor rather than on the reference farm's AR7 price)
    strike: s.cfd.won?.strike ?? Math.round(L.floor * 100) / 100,
    strikeIsFloor: !s.cfd.won,
    cfdYears: terms(G).cfdYears,
    ppa: s.cfd.ppa,
    epci: s.epci,
    installYear: mine.length ? Math.min(...mine) : year + 1,
    firstPower: firstPowerYear(G),
  };
}

/** How a development ends with a dossier: built (FID said Go), walked from, or the option on the seabed run out. */
export type DevEnd = 'built' | 'walked' | 'lapsed';

const VERDICTS: Record<Exclude<DevEnd, 'built'>, string> = {
  walked: 'You walked away. What was spent is written off; the zone can be sold.',
  lapsed: 'The option ran out before FID: the seabed went back, and what was spent is written off.',
};

/** The report card at FID (or at the walk, or the option's end): the return, the bands, the money, the time, what
 *  each survey was worth. */
export function makeDossier(G: DevGame, end: DevEnd): Dossier {
  const s = G.s,
    L = ledgerOf(G),
    sh = fidSheet(G, L),
    t = terms(G);

  const hind = ledger(
    { D: G.D, zone: G.zone, rose: G.rose, known: allKnown(G.zone), terms: t, seed: s.seed, hindsight: true },
    s.design,
  );

  // what the lidar was worth: the debt it raised; the CPTs: the contingency they closed
  const noLidar = ledger(
    { D: G.D, zone: G.zone, rose: G.rose, known: { ...s.known, lidar: 0 }, terms: t, seed: s.seed, hindsight: false },
    s.design,
  );

  const noCpt = ledger(
    { D: G.D, zone: G.zone, rose: G.rose, known: { ...s.known, cpts: [] }, terms: t, seed: s.seed, hindsight: false },
    s.design,
  );

  const sheetOf = (x: Ledger) =>
    termSheet(G.D.bank, {
      capex: x.capex.total,
      contingency: x.capex.contingency,
      sunk: t.sunk,
      p50: x.energy.p50,
      p90: x.energy.p90,
      opex: x.opex,
      strike: s.cfd.won?.strike ?? G.D.cfd.ceiling_eur,
      rate: t.rate,
      cfdYears: t.cfdYears,
      gearingAdj: t.gearingAdj,
    });

  const noCpts = L.turbines.filter((x) => !hasCpt(G.D, s.known, x)).length;

  const shadows = [
    `Wake loss ${(L.energy.wake * 100).toFixed(1)}%: every year of Operate.`,
    // (the farm in the water is radial, rings or not: three-phase needs none, so Operate's cable faults take a string)
    ...(s.design.strings.length
      ? [
          `In Operate the strings run radial: a cable fault takes up to ${Math.max(...s.design.strings.map((x) => x.ids.length))} turbines off.`,
        ]
      : []),
    ...(noCpts ? [`${noCpts} turbines on ground no CPT has seen: Construct's refusals and soft layers.`] : []),
    ...(L.env.contacts ? [`${L.env.contacts} contact clusters left to the pre-construction survey.`] : []),
    ...(s.consent.concerns.kittiwake.answered.includes('tower')
      ? ["A nesting tower: colonies take 2-5 years to come (Operate's Harmony)."]
      : []),
    ...s.consent.conditions.map((c) => `Condition: ${c}.`),
  ];

  const irr = sh.irr;

  return {
    irr,
    hurdle: G.D.bank.hurdle,
    strike: s.cfd.won?.strike ?? 0,
    months: s.month,
    spent: { ...s.spent },
    harmony: L.harmony,
    promises: [...s.consent.conditions],
    p50: L.energy.p50,
    p90: L.energy.p90,
    hindP50: hind.energy.p50,
    worth: [
      {
        label: 'The lidar',
        // (the site's wind can come in under the desk's: then the lidar's worth was the truth, and less debt)
        value: ((dl) =>
          Math.round(dl / 1e6) === 0
            ? 'no change in the debt'
            : `€${Math.abs(dl / 1e6).toFixed(0)}M ${dl > 0 ? 'more' : 'less'} debt${dl < 0 ? ' (the site’s wind came in under the desk’s)' : ''}`)(
          sheetOf(L).debt - sheetOf(noLidar).debt,
        ),
      },
      {
        label: 'The CPTs',
        value: `€${((noCpt.capex.contingency - L.capex.contingency) / 1e6).toFixed(0)}M less contingency`,
      },
      {
        label: 'Before FID',
        value: `€${(totalSpent(s) / 1e6).toFixed(0)}M spent in ${s.month} months${s.spent.deposits ? ` (€${(s.spent.deposits / 1e6).toFixed(0)}M of it deposits, part of the packages' price)` : ''}`,
      },
    ],
    shadows,
    verdict:
      end !== 'built'
        ? VERDICTS[end]
        : irr >= G.D.bank.hurdle
          ? 'The board approved it. The farm will be built.'
          : 'Built under the hurdle: the board will remember.',
  };
}

export function fidGo(G: DevGame): boolean {
  if (G.s.stage !== 'fid') return false;
  G.s.stage = 'built';
  G.s.dossier = makeDossier(G, 'built');
  say(G, 'cfo', 'FID. The button is pushed.');

  return true;
}

export function fidWalk(G: DevGame): boolean {
  if (G.s.stage !== 'fid' && G.s.stage !== 'develop') return false;
  G.s.stage = 'walked';
  G.s.dossier = makeDossier(G, 'walked');
  say(G, 'cfo', 'We walked away.');

  return true;
}

/** The month the option on the seabed runs out: the award (month 0, the lease round) and its years. */
export const optionEnds = (G: DevGame): number => G.D.lease.option_years * 12;

/** The option on the seabed, at the month's end: the CFO warns two years and one year ahead; at its end, with no FID
 *  (in development, or at the board), the seabed goes back. (Round 4's agreement for lease: ten years to sign the
 *  lease, or it lapses.) */
export function leaseMonth(G: DevGame): void {
  const s = G.s,
    end = optionEnds(G),
    left = end - s.month;

  if (s.stage !== 'develop' && s.stage !== 'fid') return;

  if (left <= 0) {
    s.stage = 'lapsed';
    s.dossier = makeDossier(G, 'lapsed');
    addItem(G, {
      kind: 'deadline',
      who: 'cfo',
      title: 'The option ran out',
      text: `${G.D.lease.option_years} years and no FID: the agreement for lease has lapsed, and the seabed goes back. Everything spent is written off.`,
      choices: [],
    });
    say(G, 'cfo', 'The option ran out: the seabed went back.');

    return;
  }

  if (left === 24 || left === 12)
    addItem(G, {
      kind: 'deadline',
      who: 'cfo',
      title: `The option runs out in ${left / 12 === 1 ? 'a year' : 'two years'}`,
      text: `The agreement for lease gives us until ${monthLabel(G.D, end)} to sign the lease, at FID. If FID hasn't said Go by then, the seabed goes back and everything spent is written off.`,
      choices: [],
    });
}
