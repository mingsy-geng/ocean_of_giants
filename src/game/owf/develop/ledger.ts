// The ledger: what a design is worth, as far as it is known. Energy (P50 and
// P90), capex with its band, opex, the LCOE, the strike floor (the lowest CfD price it can take at the hurdle), and its
// sea: collisions, habitat, fishing grounds, turbines seen from the towns, the lane and the radar; the concerns these
// raise, Harmony, and the Farm Rating Compass. Every number keeps its causes for "Why?". The same function, with
// `hindsight`, reads the truth (the dossier).

import {
  CONCERN_STEPS,
  type LedgerTerms,
  type Stakes,
  type CapexLine,
  type Cause,
  type ConcernId,
  type ContactHit,
  type Ledger,
  type PackageId,
  type TurbineReport,
  type WhyKey,
} from './ledger-types';
import { type Known } from './know';
import { type ChartPoint, type DevelopDef, type GroundKind, type TurbineDef } from '../content';
import {
  exportRoute,
  issues,
  meanSpacingD,
  modelOf,
  polyLength,
  ringLink,
  stringRoute,
  type Design,
  type GiveBackKind,
} from './design';
import { lcoe, strikeFloor, termSheet } from './finance';
import { birdTruth, groundOdds, hasCpt, lidarLevel, mapped, windEstimate } from './know';
import { freeEnergy, turbineModel, wakeYear, type Rose } from './wind';
import {
  birdsAt,
  cellCentre,
  depthAt,
  inLane,
  inRadar,
  inZone,
  potsAt,
  reefAt,
  sandwaveAt,
  segDistance,
  trawlAt,
  type Zone,
} from './zone';

export interface LedgerInput {
  D: DevelopDef;
  zone: Zone;
  rose: Rose;
  known: Known;
  terms: LedgerTerms;
  seed: number;
  hindsight: boolean;
}

export const PACKAGE_IDS: readonly PackageId[] = ['turbines', 'foundations', 'cables', 'substation', 'vessels'];

export const CONCERN_IDS: readonly ConcernId[] = ['fishing', 'view', 'kittiwake', 'porpoise', 'shipping', 'radar'];

export const CAPEX_LINES: readonly CapexLine[] = [
  'turbines',
  'foundations',
  'installation',
  'array',
  'substation',
  'export',
  'mitigation',
];

const LINE_PACKAGE: Record<CapexLine, PackageId | null> = {
  turbines: 'turbines',
  foundations: 'foundations',
  installation: 'vessels',
  array: 'cables',
  substation: 'substation',
  export: 'cables',
  mitigation: null,
};

const INSTALL_PER_TURBINE = 4_400_000;

const clamp = (v: number, a = 0, b = 100) => Math.max(a, Math.min(b, v));

const scale01 = (v: number, lo: number, hi: number) => clamp(((v - lo) / (hi - lo)) * 100);

/** The foundation for a ground at a depth: a monopile (or a jacket where deep or where it's cheaper). */
export function foundationCost(
  D: DevelopDef,
  m: TurbineDef,
  depth: number,
  g: GroundKind,
): { cost: number; jacket: boolean } {
  const C = D.costs,
    k = 1 + C.found_per_mw * (m.rated - 15),
    extra = D.zone.ground[g].extra_eur;

  const mono = (C.monopile_eur + Math.max(0, depth - C.monopile_depth_ref) * C.monopile_eur_per_m) * k + extra,
    jacket = (C.jacket_eur + Math.max(0, depth - C.monopile_depth_ref) * C.jacket_eur_per_m) * k + extra * 0.4;

  return depth > D.zone.depth.monopile_max || jacket < mono
    ? { cost: jacket, jacket: true }
    : { cost: mono, jacket: false };
}

/** The farm's outline: the turbines at its corners, in order. The trawlers lose all the grounds inside it and
 *  600 m round (`fishingOf`), so these are the turbines that set what the fishers lose. */
export const farmOutline = <P extends ChartPoint>(turbines: readonly P[]): P[] => hull(turbines);

/** The convex hull of points (monotone chain). */
function hull<P extends ChartPoint>(pts: readonly P[]): P[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.z - b.z);

  if (p.length < 3) return p;
  const cross = (o: ChartPoint, a: ChartPoint, b: ChartPoint) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);

  const lo: P[] = [],
    hi: P[] = [];

  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }

  for (const q of p.reverse()) {
    while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop();
    hi.push(q);
  }

  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}

/** Is a point inside a convex polygon, or within `pad` metres of it? */
function nearHull(h: readonly ChartPoint[], p: ChartPoint, pad: number): boolean {
  if (h.length < 3) return h.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < pad);
  let inside = true;

  for (let i = 0; i < h.length; i++) {
    const a = h[i],
      b = h[(i + 1) % h.length];

    if ((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x) < 0) inside = false;
  }

  if (inside) return true;

  for (let i = 0; i < h.length; i++) if (segDistance(p, h[i], h[(i + 1) % h.length]) < pad) return true;

  return false;
}

/** Cables' points, every segment, for the contact and sand-wave checks. */
function cableSegments(D: DevelopDef, d: Design): [ChartPoint, ChartPoint][] {
  const segs: [ChartPoint, ChartPoint][] = [];

  for (const s of d.strings) {
    const r = stringRoute(d, s);

    for (let i = 1; i < r.length; i++) segs.push([r[i - 1], r[i]]);
    const ring = ringLink(d, s);

    if (ring) segs.push(ring);
  }

  const e = exportRoute(D, d);

  for (let i = 1; i < e.length; i++) segs.push([e[i - 1], e[i]]);

  return segs;
}

/** Sample a segment every `step` metres. */
function* along(a: ChartPoint, b: ChartPoint, step: number): Generator<ChartPoint> {
  const L = Math.hypot(b.x - a.x, b.z - a.z),
    n = Math.max(1, Math.ceil(L / step));

  for (let k = 0; k < n; k++) yield { x: a.x + ((b.x - a.x) * (k + 0.5)) / n, z: a.z + ((b.z - a.z) * (k + 0.5)) / n };
}

/** The floor's causes: the costs' shares, scaled to add up to the floor (the bank's sums are not linear), and the
 *  wake's part, already inside them, as a note. */
function floorWhy(costs: Cause[], floor: number, wake: number, loss: number): Cause[] {
  const sum = costs.reduce((a, c) => a + c.value, 0),
    k = sum > 0 ? floor / sum : 1;

  return [
    ...costs.map((c) => ({ label: c.label, value: c.value * k })),
    {
      label: `of which the wake loss ${(loss * 100).toFixed(1)}% costs €${wake.toFixed(1)} (in the rows above)`,
      value: 0,
    },
  ];
}

/** What every section of the ledger reads: the inputs, the design, its model and how many turbines. */
interface Basis {
  I: LedgerInput;
  d: Design;
  m: TurbineDef;
  T: ReturnType<typeof turbineModel>;
  n: number;
}

type WakeYear = ReturnType<typeof wakeYear>;

/** The nearest worry among the mapped contacts near a point: one not investigated, or a confirmed munition. */
function contactFinder({ D, zone, known: K, hindsight }: LedgerInput): (p: ChartPoint) => ContactHit | null {
  return (p) => {
    for (const c of zone.contacts) {
      if (Math.hypot(c.x - p.x, c.z - p.z) > 2500 || !(hindsight || mapped(zone, K, c))) continue;
      const inv = hindsight || K.investigated.includes(c.i);

      for (let k = 0; k < c.pts.length; k++) {
        const q = c.pts[k];

        if (Math.hypot(q.x - p.x, q.z - p.z) > D.costs.contact_m) continue;

        if (!inv) return { kind: 'risk', cluster: c.i, item: k };

        if (c.uxo.includes(k)) return { kind: 'uxo', cluster: c.i, item: k };
      }
    }

    return null;
  };
}

/** The turbines' reports, and what the foundations add up to: their band, the jackets, the ground known. */
interface TurbineWork {
  turbines: TurbineReport[];
  foundSd2: number;
  jackets: number;
  knownGround: number;
}

/** Each turbine: its ground (as known), its foundation, its wake, its sea. */
function turbineReports(
  B: Basis,
  wy: WakeYear,
  near: (p: ChartPoint) => ContactHit | null,
  hits: ContactHit[],
): TurbineWork {
  const { D, zone, known: K, hindsight } = B.I,
    { d, m } = B,
    C = D.costs,
    btruth = birdTruth(K, hindsight);

  let foundSd2 = 0,
    jackets = 0,
    knownGround = 0;

  const turbines: TurbineReport[] = d.turbines.map((t, i) => {
    const depth = depthAt(zone, t),
      odds = groundOdds(D, zone, K, t, hindsight);

    let cost = 0,
      c2 = 0,
      jacket = false,
      best = 0,
      ground: GroundKind | null = null;

    for (const [g, p] of odds) {
      const f = foundationCost(D, m, depth, g);
      cost += p * f.cost;
      c2 += p * f.cost * f.cost;

      if (p > best) {
        best = p;
        jacket = f.jacket;
        ground = g;
      }
    }

    const certain = odds.size === 1,
      hit = near(t);

    if (hit) hits.push(hit);

    if (certain) knownGround++;
    else ground = null;

    if (jacket) jackets++;
    // the band: the odds' own spread, and a conservative design's margin on ground no CPT has seen
    const sd = Math.sqrt(Math.max(0, c2 - cost * cost)) + (certain && !hindsight && !hasCpt(D, K, t) ? 0.05 * cost : 0);
    foundSd2 += sd * sd + (certain ? 0 : (C.unsurveyed_sd * cost) ** 2 * 0.3);

    return {
      id: t.id,
      x: t.x,
      z: t.z,
      depth,
      ground,
      jacket,
      cost,
      wake: wy.each[i] ?? 0,
      known: certain,
      contact: hit ? hit.kind : null,
      birds: birdsAt(zone, t, btruth),
      inLane: inLane(zone, t) && !d.giveBack.some((g) => g.kind === 'shipping' && segDistance(t, g.a, g.b) < g.half_w),
      inRadar: inRadar(zone, t),
    };
  });

  return { turbines, foundSd2, jackets, knownGround };
}

/** The cables: their lengths, the rings, what faults cost in availability, sand waves and reef under them. */
interface CableWork {
  arrayKm: number;
  exportKm: number;
  rings: number;
  faultLoss: number;
  waveKm: number;
  habitat: number;
}

function cableWork(B: Basis, near: (p: ChartPoint) => ContactHit | null, hits: ContactHit[]): CableWork {
  const { D, zone, known: K, hindsight } = B.I,
    { d, n } = B,
    C = D.costs;

  let arrayM = 0,
    rings = 0,
    faultLoss = 0;

  for (const s of d.strings) {
    const r = stringRoute(d, s),
      ring = ringLink(d, s);

    arrayM += polyLength(r);

    if (ring) {
      arrayM += Math.hypot(ring[0].x - ring[1].x, ring[0].z - ring[1].z);
      rings++;
    }

    // a fault on a segment takes every turbine beyond it off (radial) until the repair; a ring re-routes them
    const closed = !!ring || d.strings.some((o) => o.ringTo === s.id);

    for (let k = 1; k < r.length; k++) {
      const km = Math.hypot(r[k].x - r[k - 1].x, r[k].z - r[k - 1].z) / 1000,
        beyond = r.length - k;

      faultLoss +=
        C.cable_fault_per_km_year * km * (beyond / Math.max(1, n)) * (C.cable_repair_days / 365) * (closed ? 0.08 : 1);
    }
  }

  const exportM = polyLength(exportRoute(D, d));

  // sand waves under the cables: deeper burial; contacts on the cable routes
  let waveKm = 0,
    habitat = 0;

  for (const [a, b] of cableSegments(D, d))
    for (const p of along(a, b, 200)) {
      if ((hindsight || mapped(zone, K, p)) && sandwaveAt(zone, p)) waveKm += 0.2;

      if (reefAt(zone, p) > 0.35) habitat += 0.2 * 1000 * 30 * 1e-4; // a 30 m trench through the reef (ha)
      const hit = near(p);

      if (hit) hits.push(hit);
    }

  return { arrayKm: arrayM / 1000, exportKm: exportM / 1000, rings, faultLoss, waveKm, habitat };
}

/** The energy: the free stream, the wake, the electrical losses and the availability; P50, and P90 from its band. */
function energyOf(B: Basis, wy: WakeYear, cab: CableWork) {
  const { D, zone, known: K, hindsight, terms: R } = B.I,
    { d, m, T, n } = B,
    C = D.costs;

  const wf = windEstimate(D, zone, K, hindsight, B.I.seed),
    free1 = freeEnergy(T, B.I.rose, wf),
    elec = C.elec_loss_base + C.elec_loss_per_km * (cab.arrayKm + cab.exportKm),
    avail = C.availability - (m.proven ? 0 : C.unproven_avail) - cab.faultLoss,
    free = free1 * n,
    p50 = free * (1 - wy.loss) * (1 - elec) * avail * (1 + R.mitigation.yield);

  const spacingD = meanSpacingD(D, d),
    sdWind = hindsight ? D.wind.band_sd[2] : D.wind.band_sd[lidarLevel(K)],
    sdTight = D.wind.tight_sd * Math.max(0, 7 - spacingD),
    sd = Math.sqrt(sdWind ** 2 + sdTight ** 2 + (m.proven ? 0 : 0.012) ** 2 + (cab.rings ? 0 : 0.004) ** 2),
    p90 = p50 * (1 - 1.2816 * sd);

  return { wf, free, elec, avail, p50, spacingD, sdWind, sdTight, sd, p90 };
}

/** The capex, line by line, with its band (the contingency), and the contacts the design meets. */
function capexOf(B: Basis, turbines: TurbineReport[], cab: CableWork, hits: ContactHit[], foundSd2: number) {
  const { D, terms: R } = B.I,
    { d, m, n } = B,
    C = D.costs,
    P = R.prices;

  const foundBase = turbines.reduce((a, t) => a + t.cost, 0),
    uxoItems = new Set<string>(),
    riskClusters = new Set<number>();

  for (const h of hits)
    if (h.kind === 'uxo') uxoItems.add(`${h.cluster}:${h.item}`);
    else riskClusters.add(h.cluster);

  const lines: Record<CapexLine, number> = {
    turbines: n * (m.price_eur + (d.hub - m.hub) * C.hub_eur_per_m) * P.turbines.factor,
    foundations: foundBase * P.foundations.factor,
    installation:
      n * INSTALL_PER_TURBINE * (m.rated / 15) ** 0.5 * P.vessels.factor * (R.epci ? 1 + D.construct.epci_premium : 1),
    array:
      (cab.arrayKm * C.array_eur_km + cab.waveKm * D.zone.sandwaves.burial_eur_km + cab.rings * C.ring_switchgear_eur) *
      P.cables.factor,
    substation: (C.oss_eur * (0.6 + (0.4 * (n * m.rated)) / D.zone.capacity_mw) + C.onshore_eur) * P.substation.factor,
    export: (cab.exportKm * C.export_eur_km + C.landfall_eur) * P.cables.factor,
    mitigation:
      R.mitigation.capex +
      uxoItems.size * C.uxo_item_eur * (R.uxoLoud ? 0.6 : 1) +
      turbines.filter((t) => t.inRadar).length * D.zone.radar.fee_eur * (R.mitigation.radarFee ? 1 : 0),
  };

  const total = CAPEX_LINES.reduce((a, k) => a + lines[k], 0);

  // the band: unfixed packages ride their index; unknown ground; an unproven model; contacts not investigated
  let sd2 = foundSd2 * P.foundations.factor ** 2;

  for (const line of CAPEX_LINES) {
    const pk = LINE_PACKAGE[line];

    if (pk && !P[pk].fixed) sd2 += (0.07 * lines[line]) ** 2;
  }

  if (!m.proven) sd2 += (C.unproven_sd * lines.turbines) ** 2;
  sd2 += riskClusters.size * 900_000 ** 2;

  return { lines, total, contingency: 1.2816 * Math.sqrt(sd2), uxoItems, riskClusters };
}

/** How far a turbine of this tip height (m) is seen, against the 268 m tip the view rings are drawn for. */
const viewReach = (tip: number): number => Math.sqrt(tip / 268);

/** The turbines the first town (the harbour) sees strongly: the ones its mayor counts. */
export function seenStrongly(D: DevelopDef, d: Design): string[] {
  const v = D.zone.views[0];

  if (!v) return [];

  const m = modelOf(D, d),
    far = D.zone.rings_km[1] * viewReach(d.hub + m.D / 2);

  return d.turbines.filter((t) => Math.hypot(t.x - v.x, t.z - v.z) / 1000 < far).map((t) => t.id);
}

/** How many turbines each town sees, strongly and at all, and the nearest. */
function viewsOf(B: Basis, turbines: TurbineReport[], tip: number): Ledger['env']['seen'] {
  const { D } = B.I,
    seen: Ledger['env']['seen'] = {},
    reach = viewReach(tip);

  for (const v of D.zone.views) {
    let strong = 0,
      far = 0,
      nearest = Infinity;

    for (const t of turbines) {
      const km = Math.hypot(t.x - v.x, t.z - v.z) / 1000;
      nearest = Math.min(nearest, km);

      if (km < D.zone.rings_km[1] * reach) strong++;

      if (km < D.zone.rings_km[2] * reach) far++;
    }

    seen[v.id] = { strong, seen: far, nearestKm: nearest };
  }

  return seen;
}

/** The trawlers lose the farm's whole footprint (towed gear can't work inside); pots mostly can. (by the
 *  zone and the design alone, so an advisor can try a layout without its whole ledger.) */
export function fishingLoss(zone: Zone, d: Design) {
  const n = d.turbines.length,
    h = hull(d.turbines);

  let trawlAll = 0,
    trawlLost = 0,
    potsAll = 0,
    potsLost = 0;

  for (let c = 0; c < zone.cols * zone.rows; c++) {
    const p = cellCentre(zone, c),
      tv = trawlAt(zone, p),
      pv = potsAt(zone, p);

    trawlAll += tv;
    potsAll += pv;

    if (!n || !nearHull(h, p, 600)) continue;
    const corridor = d.giveBack.some((g) => g.kind === 'fishing' && segDistance(p, g.a, g.b) < g.half_w);

    if (!corridor) trawlLost += tv;
    potsLost += pv * (corridor ? 0 : 0.2);
  }

  const grounds = Math.max(1e-9, trawlAll + potsAll);

  return { fishing: (trawlLost + potsLost) / grounds, trawlShare: trawlLost / grounds, potsShare: potsLost / grounds };
}

/** A count's concern, 0 to 3, by its thresholds: below the first is none. */
const level = (x: number, [a, b, c]: readonly [number, number, number]): number =>
  x < a ? 0 : x < b ? 1 : x < c ? 2 : 3;

/** The porpoises' concern while piling (any farm piles): two, one if relaxed; a loud clearance adds one. */
const PORPOISE_BASE: Record<Stakes, number> = { relaxed: 1, standard: 2, demanding: 2 };

/** The concerns the design raises (each 0 to 3, after what is answered), Harmony and its causes. */
function concernsOf(
  B: Basis,
  env: { fishing: number; strong: number; collisions: number; uxo: number; lane: number; radar: number },
) {
  const { zone, terms: R } = B.I,
    { d, n } = B;

  const stakes = R.stakes ?? 'standard',
    at = CONCERN_STEPS[stakes];

  const raw: Record<ConcernId, number> = {
    fishing: level(env.fishing, at.fishing),
    view: level(env.strong, at.view),
    kittiwake: level(env.collisions, at.kittiwake),
    porpoise: n ? PORPOISE_BASE[stakes] + (R.uxoLoud && env.uxo ? 1 : 0) : 0,
    shipping: level(env.lane, at.shipping),
    radar: level(env.radar, at.radar),
  };

  const concerns = { ...raw };

  // (a wide envelope's worst case adds to a concern, but none goes past three)
  for (const k of CONCERN_IDS) concerns[k] = Math.max(0, Math.min(3, raw[k] - R.mitigation.answered[k]));

  const weights: Record<ConcernId, number> = { fishing: 6, view: 6, kittiwake: 7, porpoise: 4, shipping: 4, radar: 3 };

  // (a corridor counts where it is given back: in the lease, not drawn in open sea)
  const given = (kind: GiveBackKind) =>
      d.giveBack.some((g) => g.kind === kind && inZone(zone, { x: (g.a.x + g.b.x) / 2, z: (g.a.z + g.b.z) / 2 })),
    corridorBonus = given('fishing') ? 4 : 0,
    birdsBonus = given('birds') ? 3 : 0;

  const harmonyCauses: Cause[] = CONCERN_IDS.flatMap((k) =>
    concerns[k] > 0 ? [{ label: `${k}: ${concerns[k]} of 3`, value: -weights[k] * concerns[k] }] : [],
  );

  if (R.mitigation.harmony) harmonyCauses.push({ label: 'promises made', value: R.mitigation.harmony });

  if (corridorBonus) harmonyCauses.push({ label: 'a fishing corridor', value: corridorBonus });

  if (birdsBonus) harmonyCauses.push({ label: 'a bird hotspot kept clear', value: birdsBonus });

  return { concerns, harmony: clamp(72 + harmonyCauses.reduce((a, c) => a + c.value, 0)), harmonyCauses };
}

export function ledger(I: LedgerInput, d: Design): Ledger {
  const { D, known: K, terms: R, hindsight } = I,
    C = D.costs,
    m = modelOf(D, d),
    T = turbineModel(m, d.hub),
    n = d.turbines.length,
    B: Basis = { I, d, m, T, n };

  // ---- each turbine, the cables, the energy, the capex ----
  const wy = wakeYear(d.turbines, T, I.rose),
    btruth = birdTruth(K, hindsight),
    near = contactFinder(I),
    hits: ContactHit[] = [];

  const { turbines, foundSd2, jackets, knownGround } = turbineReports(B, wy, near, hits),
    cab = cableWork(B, near, hits),
    { arrayKm, exportKm, rings, faultLoss, waveKm, habitat } = cab,
    { wf, free, elec, avail, p50, spacingD, sdWind, sdTight, sd, p90 } = energyOf(B, wy, cab),
    { lines, total, contingency, uxoItems, riskClusters } = capexOf(B, turbines, cab, hits, foundSd2);

  // ---- opex, the bank ----
  const mw = n * m.rated,
    opex = (C.opex_per_mw * mw + C.opex_per_turbine * n) * (m.proven ? 1 : 1.05) + R.mitigation.opex;

  const fcase = {
    capex: total,
    contingency,
    sunk: R.sunk,
    p50,
    p90,
    opex,
    rate: R.rate,
    cfdYears: R.cfdYears,
    gearingAdj: R.gearingAdj,
  };

  const floor = n ? strikeFloor(D.bank, fcase) : 999,
    sheet = termSheet(D.bank, { ...fcase, strike: floor }),
    cost = lcoe(D.bank, total, opex, p50);

  // ---- the sea and the people ----
  const tip = d.hub + m.D / 2,
    airgap = d.hub - m.D / 2,
    rot = (m.D / 236) * Math.exp(-(airgap - 32) / 25);

  const collisions = turbines.reduce((a, t) => a + t.birds * rot, 0) / 0.9,
    seen = viewsOf(B, turbines, tip),
    { fishing, trawlShare, potsShare } = fishingLoss(B.I.zone, d);

  const laneN = turbines.filter((t) => t.inLane).length,
    radarN = turbines.filter((t) => t.inRadar).length;

  const st = seen[D.zone.views[0].id] ?? { strong: 0, seen: 0, nearestKm: 99 };

  const { concerns, harmony, harmonyCauses } = concernsOf(B, {
    fishing,
    strong: st.strong,
    collisions,
    uxo: uxoItems.size,
    lane: laneN,
    radar: radarN,
  });

  // ---- the compass ----
  const cf = mw > 0 ? p50 / (mw * 8766) : 0,
    ringShare = d.strings.length ? (2 * rings) / d.strings.length : 0;

  const compass = {
    yield: n ? scale01(cf, 0.4, 0.56) : 0,
    value: n ? scale01(130 - floor, 0, 45) : 0,
    resilience: n
      ? clamp(
          0.4 * scale01(p90 / p50, 0.86, 0.95) +
            0.25 * clamp(ringShare * 100) +
            0.2 * scale01(0.16 - contingency / Math.max(1, total), 0, 0.12) +
            0.15 * ((knownGround / n) * 100),
        )
      : 0,
    harmony,
  };

  // ---- why ----
  const sens = n ? (strikeFloor(D.bank, { ...fcase, capex: total + 1e8 }) - floor) / 1e8 : 0,
    perE = n ? (strikeFloor(D.bank, { ...fcase, p50: p50 * 1.01, p90: p90 * 1.01 }) - floor) / 0.01 : 0,
    perOpex = n ? (strikeFloor(D.bank, { ...fcase, opex: opex + 1e6 }) - floor) / 1e6 : 0;

  const lineLabel: Record<CapexLine, string> = {
    turbines: `${n} × ${m.name}${d.hub > m.hub ? ` (hub +${d.hub - m.hub} m)` : ''}`,
    foundations: `foundations (${jackets} jackets, ${n - knownGround} on ground not yet known)`,
    installation: 'installation vessels',
    array: `array cables ${arrayKm.toFixed(1)} km${rings ? ` (${rings} rings)` : ''}${waveKm ? `, ${waveKm.toFixed(1)} km over sand waves` : ''}`,
    substation: 'the substations',
    export: `export cable ${exportKm.toFixed(1)} km`,
    mitigation: 'mitigations, munitions, the radar',
  };

  const lineCauses = (f: (v: number) => number): Cause[] =>
    CAPEX_LINES.flatMap((k) => (lines[k] > 0 ? [{ label: lineLabel[k], value: f(lines[k]) }] : []));

  const crf = (D.bank.wacc * (1 + D.bank.wacc) ** D.bank.life) / ((1 + D.bank.wacc) ** D.bank.life - 1);

  const lidarWords = hindsight
    ? 'hindsight'
    : ['the desk study', '12 months of lidar', '24 months of lidar'][lidarLevel(K)];

  const why: Record<WhyKey, Cause[]> = {
    p50: [
      { label: `${n} turbines in the free stream (GWh)`, value: free / 1000 },
      {
        label: `wake loss ${(wy.loss * 100).toFixed(1)}% (spacing ${spacingD.toFixed(1)} D)`,
        value: (-free * wy.loss) / 1000,
      },
      { label: `electrical losses ${(elec * 100).toFixed(1)}%`, value: (-free * (1 - wy.loss) * elec) / 1000 },
      {
        label: `availability ${(avail * 100).toFixed(1)}%${faultLoss > 0.0005 ? ` (cable faults ${(faultLoss * 100).toFixed(2)}%)` : ''}`,
        value: (-free * (1 - wy.loss) * (1 - elec) * (1 - avail)) / 1000,
      },
      ...(R.mitigation.yield ? [{ label: 'curtailment promised', value: (p50 * R.mitigation.yield) / 1000 }] : []),
      ...(wf !== 1 ? [{ label: `the lidar's wind (${((wf - 1) * 100).toFixed(1)}% on the desk's)`, value: 0 }] : []),
    ],
    p90: [
      { label: `the wind's band (${lidarWords})`, value: sdWind * 100 },
      ...(sdTight ? [{ label: `tight spacing (${spacingD.toFixed(1)} D)`, value: sdTight * 100 }] : []),
      ...(m.proven ? [] : [{ label: 'an unproven model', value: 1.2 }]),
      ...(rings ? [] : [{ label: 'no rings (the availability case)', value: 0.4 }]),
    ],
    capex: [...lineCauses((v) => v / 1e6), { label: 'contingency (P90 - P50)', value: contingency / 1e6 }],
    floor: floorWhy(
      [
        ...lineCauses((v) => v * sens),
        { label: 'contingency the bank funds', value: contingency * sens },
        { label: `spent before FID (€${(R.sunk / 1e6).toFixed(0)}M)`, value: R.sunk * sens * 0.9 },
        { label: `opex €${(opex / 1e6).toFixed(0)}M a year`, value: opex * perOpex },
      ],
      floor,
      // (perE is the floor's change for the energy's whole: the wake's share of it, as a fraction)
      -perE * wy.loss,
      wy.loss,
    ),
    lcoe: [...lineCauses((v) => (v * crf) / Math.max(1, p50)), { label: 'opex', value: opex / Math.max(1, p50) }],
    harmony: harmonyCauses,
    collisions: [
      { label: `${n} rotors of ${m.D} m`, value: collisions },
      { label: `air gap ${airgap.toFixed(0)} m (hub ${d.hub} m)`, value: 0 },
      {
        label: btruth < 1 ? `the desk's birds (counts ${Math.round(btruth * 24)} of 24 months)` : 'the counts',
        value: 0,
      },
    ],
    fishing: [
      { label: 'trawl grounds inside the farm', value: trawlShare * 100 },
      { label: 'pot grounds (pots still work inside)', value: potsShare * 100 },
    ],
  };

  return {
    n,
    mw,
    model: m,
    hub: d.hub,
    tip,
    spacingD,
    arrayKm,
    exportKm,
    rings,
    energy: { free, wake: wy.loss, elec, avail, p50, p90, sd, cf },
    capex: { lines, total, contingency },
    opex,
    lcoe: cost,
    floor,
    sheet,
    env: {
      collisions,
      habitat,
      fishing,
      seen,
      lane: laneN,
      radar: radarN,
      uxo: uxoItems.size,
      contacts: riskClusters.size,
    },
    concerns,
    harmony,
    compass,
    why,
    turbines,
    issues: issues(D, d),
  };
}

export {
  CapexLine,
  Cause,
  ConcernId,
  ContactHit,
  Ledger,
  LedgerTerms,
  PackageId,
  CONCERN_STEPS,
  STAKES,
  Stakes,
  TurbineReport,
  WhyKey,
} from './ledger-types';
