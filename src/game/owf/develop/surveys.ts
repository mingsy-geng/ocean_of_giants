// Surveys and the fog. Each campaign is an order with a crew,
// a season and a price; each reveals a layer and narrows a band. Geophysics and geotechnics work only in the summer
// (a winter order waits); the lidar and the bird counts are clocks no money shortens. A CPT fixes the ground at the
// draft's turbines (move one and its CPT is lost); geophysics maps the zone row by row as Sounder sails her lines.
import type { ChartPoint, GroundKind, SurveyDef } from '../content';
import { hasCpt, windEstimate } from './know';
import { groundAt, type Zone } from './zone';
import type { Ledger } from './ledger';
import { SUMMER, addItem, calendarOf, ledgerOf, say, type Campaign, type DevGame, type SurveyKind } from './state';

export function surveyDef(G: DevGame, kind: SurveyKind | 'desk'): SurveyDef | undefined {
  return G.D.surveys.find((x) => x.id === kind);
}

export const running = (G: DevGame, kind: SurveyKind): Campaign | undefined =>
  G.s.campaigns.find((c) => c.kind === kind && c.done < c.months);

/** The draft's turbines without a CPT. */
export function cptTargets(G: DevGame): ChartPoint[] {
  return G.s.design.turbines.filter((t) => !hasCpt(G.D, G.s.known, t)).map((t) => ({ x: t.x, z: t.z }));
}

/** Why a campaign can't be ordered now (empty: it can). */
export function surveyBlockers(G: DevGame, kind: SurveyKind, cluster: number): string[] {
  const s = G.s,
    out: string[] = [];

  if (s.stage !== 'develop') out.push('only in development');

  if (running(G, kind) && kind !== 'rov') out.push('already running');

  if (kind === 'geo' && s.known.geo.every((g) => g === 1)) out.push('the zone is mapped');

  if (kind === 'lidar' && s.known.lidar >= 24) out.push('the lidar has its 24 months');

  if (kind === 'birds' && s.known.birds >= 24) out.push('the counts are done');

  if (kind === 'cpt' && !cptTargets(G).length) out.push('every turbine of the draft has its CPT');

  if (kind === 'rov') {
    const c = G.zone.contacts[cluster];

    if (!c) out.push('no such cluster');
    else if (!mappedCluster(G, cluster)) out.push('not mapped yet');
    else if (s.known.investigated.includes(cluster)) out.push('already investigated');
    else if (s.campaigns.some((x) => x.kind === 'rov' && x.cluster === cluster && x.done < x.months))
      out.push('the ROV is on it');
  }

  return out;
}

export function mappedCluster(G: DevGame, i: number): boolean {
  const c = G.zone.contacts[i];

  if (!c) return false;

  const Z = G.zone.def,
    col = Math.floor((c.x + Z.half_w) / Z.cell),
    row = Math.floor((c.z + Z.half_h) / Z.cell);

  return G.s.known.geo[row * G.zone.cols + col] === 1;
}

/** Order a campaign: its fixed price now, its monthly price as it runs. */
export function orderSurvey(G: DevGame, kind: SurveyKind, months: number, cluster: number): string[] {
  const why = surveyBlockers(G, kind, cluster);

  if (why.length) return why;
  const def = surveyDef(G, kind);

  if (!def) return ['unknown survey'];

  const s = G.s,
    pts = kind === 'cpt' ? cptTargets(G) : [];

  // (the lidar's months are the record it ends with: 12, or 24, a second year after a first)
  if (kind === 'lidar' && months !== 12 && months !== 24)
    return [`the lidar records 12 or 24 months (the record it ends with), not ${months}`];

  if (kind === 'lidar' && months <= s.known.lidar)
    return [`the lidar has ${s.known.lidar} months in hand: 24 for a second year`];

  // (a lidar's second year keeps the buoy where it is moored: no mooring again)
  const cost =
      kind === 'cpt' ? def.cost_eur * pts.length + 300_000 : kind === 'lidar' && s.known.lidar > 0 ? 0 : def.cost_eur,
    len = kind === 'lidar' ? months - s.known.lidar : kind === 'birds' ? 24 - s.known.birds : def.months;

  s.campaigns.push({
    id: `C${s.next++}`,
    kind,
    started: s.month,
    months: Math.max(1, len),
    done: 0,
    cluster: kind === 'rov' ? cluster : null,
    pts,
    cost,
  });
  s.spent.surveys += cost;
  say(
    G,
    'chief-engineer',
    `${def.name} ordered (${def.crew})${def.summer && !SUMMER.includes(calendarOf(G.D, s.month).month) ? ': she sails when the summer opens' : ''}.`,
  );

  return [];
}

/** Reveal geophysics row by row (north first) up to a share of the zone. */
function revealRows(G: DevGame, share: number): void {
  const z: Zone = G.zone,
    rows = Math.ceil(z.rows * share);

  for (let j = 0; j < Math.min(z.rows, rows); j++) for (let i = 0; i < z.cols; i++) G.s.known.geo[j * z.cols + i] = 1;
}

/** A month of every campaign: progress in its season, its monthly price, its reveal when done. */
export function surveysMonth(G: DevGame): void {
  const s = G.s,
    month = calendarOf(G.D, s.month).month;

  for (const c of s.campaigns) {
    if (c.done >= c.months) continue;
    const def = surveyDef(G, c.kind);

    if (!def) continue;

    if (def.summer && !SUMMER.includes(month)) continue;
    c.done++;
    s.spent.surveys += def.monthly_eur;

    if (c.kind === 'lidar') {
      s.known.lidar++;

      if (s.known.lidar === 12) lidarYear(G);
    }

    if (c.kind === 'birds') s.known.birds++;

    if (c.kind === 'geo') revealRows(G, c.done / c.months);

    if (c.done >= c.months) finish(G, c);
  }
}

function finish(G: DevGame, c: Campaign): void {
  const s = G.s,
    L = ledgerOf(G);

  switch (c.kind) {
    case 'geo': {
      revealRows(G, 1);

      const L2 = ledgerOf(G),
        hard = L2.turbines.filter((t) => t.ground === 'boulders' || t.ground === 'rock').length,
        contacts = G.zone.contacts.reduce((a, k) => a + k.pts.length, 0);

      addItem(G, {
        kind: 'reveal',
        who: 'chief-engineer',
        title: 'Sounder has mapped the zone',
        text: `The seabed is in: ${contacts} magnetic contacts in ${G.zone.contacts.length} clusters, sand waves, and ${hard ? `${hard} of the draft's turbines on boulders or rock` : 'no boulders under the draft'}. The Ground lens shows it. Investigate the clusters near the draft, steer round them, or leave them to the pre-construction survey.`,
        choices: [],
      });
      break;
    }

    case 'rov': {
      if (c.cluster == null) break;
      s.known.investigated.push(c.cluster);
      const k = G.zone.contacts[c.cluster];
      addItem(G, {
        kind: 'reveal',
        who: 'chief-engineer',
        title: `Cluster ${c.cluster + 1} investigated`,
        text: k.uxo.length
          ? `${k.uxo.length} of its ${k.pts.length} contacts are munitions. Clear them (low order is quiet and slow; high order is fast and loud) or keep the turbines and cables 150 m off.`
          : `None of its ${k.pts.length} contacts are munitions: debris and an old anchor chain.`,
        choices: [],
      });
      break;
    }

    case 'cpt': {
      s.known.cpts.push(...c.pts);
      const kinds = new Map<GroundKind, number>();

      for (const p of c.pts) {
        const g = groundAt(G.zone, p);
        kinds.set(g, (kinds.get(g) ?? 0) + 1);
      }

      addItem(G, {
        kind: 'reveal',
        who: 'chief-engineer',
        title: `Corer has pushed ${c.pts.length} CPTs`,
        text: `The ground at each turbine: ${[...kinds.entries()].map(([g, n]) => `${n} on ${G.D.zone.ground[g].label}`).join(', ')}. The foundations' band closes where the CPTs are; move a turbine and its CPT is lost.`,
        choices: [],
      });
      break;
    }

    case 'lidar':
      // (a year's mooring ends with the first year's news, which offers the second)
      if (s.known.lidar >= 24)
        addItem(G, {
          kind: 'reveal',
          who: 'chief-engineer',
          title: 'The lidar has its two years',
          text: `The yield band is as narrow as it gets${bandText(L)}. The buoy comes in.`,
          choices: [],
        });
      break;

    case 'birds': {
      const T = ledgerOf(G);

      const desk = G.zone.def.birds.hot.reduce((a, h) => a + h.w, 0),
        truth = G.zone.def.birds.hot.reduce((a, h, i) => a + h.w * G.zone.birdTruth[i], 0);

      addItem(G, {
        kind: 'reveal',
        who: 'marine-biologist',
        title: 'The bird counts are done',
        text: `Twenty-four months of flights: the kittiwake hotspots are ${Math.round((truth / desk - 1) * 100)}% ${truth >= desk ? 'above' : 'under'} the desk's estimate. The draft's collision index is ${Math.round(T.env.collisions)}. The application can go in.`,
        choices: [],
      });
      break;
    }
  }
}

/** The draft's band, for the lidar's news (none to give without a draft). */
const bandText = (L: Ledger): string =>
  L.energy.p50 > 0 ? `: P90/P50 ${(L.energy.p90 / L.energy.p50).toFixed(3)}` : ' (draw a farm to see its band)';

/** The lidar's first year: the call to keep it out a second, or come in. */
function lidarYear(G: DevGame): void {
  // the lidar's reading (the truth with its own error), as the ledger has it: not the truth, which no survey tells
  const L = ledgerOf(G),
    off = ((windEstimate(G.D, G.zone, G.s.known, false, G.s.seed) - 1) * 100).toFixed(1);

  const c = G.s.campaigns.find((x) => x.kind === 'lidar' && x.done < x.months);

  addItem(G, {
    kind: 'reveal',
    who: 'chief-engineer',
    title: "The lidar's first year",
    text: `Twelve months of the site's own wind: ${Number(off) >= 0 ? `${off}% over` : `${off.slice(1)}% under`} the desk study. The yield band has narrowed${bandText(L)}.${c ? ' It stays out for its second year.' : ''}`,
    choices: c
      ? []
      : [
          {
            id: 'second',
            label: 'Keep it out a second year',
            cost: '€4M',
            worth: 'P90/P50 +0.01: more debt at FID',
            // (`months` is the record's total: a second year takes it to 24)
            cmd: { type: 'survey', kind: 'lidar', months: 24, cluster: -1 },
          },
        ],
  });
}
