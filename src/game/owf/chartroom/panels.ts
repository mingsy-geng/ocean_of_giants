// The Chart Room's frame: the calendar strip across the top (the months, the
// summers, the clocks, the auctions), the toolbox down the left, and the ledger and the Farm Rating Compass on the
// right, with the five bands and the fee meter above them. Every number shows its delta when the pencil moves, and
// "?" gives its cause chain (Why?).
import { html, icon, nothing, svg, type View } from '../../../present/ui/kit';
import {
  CONCERN_IDS,
  SUMMER,
  calendarOf,
  monthLabel,
  optionEnds,
  devSpent,
  lidarLevel,
  type DevGame,
  type Ledger,
  type WhyKey,
} from '../develop';
import type { BuiltinLens, ChartRoomRegistries, RoomState } from './model';
import { lookup } from '../../../kernel';

const M = (x: number) => `€${(x / 1e6).toFixed(x >= 1e8 ? 0 : 1)}M`;

/** The calendar strip: 36 months from a little before now, the summers shaded, the clocks as bars. */
export function strip(G: DevGame): View {
  const s = G.s,
    start = Math.max(0, s.month - 3),
    n = 36,
    cells: View[] = [];

  for (let m = start; m < start + n; m++) {
    const c = calendarOf(G.D, m),
      summer = SUMMER.includes(c.month),
      cfd = c.month === G.D.cfd.month,
      now = m === s.month;

    cells.push(
      html`<i class="${summer ? 'su' : ''} ${now ? 'now' : ''} ${c.month === 1 ? 'yr' : ''}" title="${monthLabel(G.D, m)}${summer ? ' · survey season' : ''}${cfd ? ' · the CfD round' : ''}">${c.month === 1 ? html`<b>Y${c.year}</b>` : nothing}${cfd ? html`<em>CfD</em>` : nothing}</i>`,
    );
  }

  const bar = (label: string, from: number, to: number, cls: string) => {
    const a = Math.max(from, start),
      b = Math.min(to, start + n);

    return b > a
      ? html`<span class="clock ${cls}" style="left:${((a - start) / n) * 100}%;width:${((b - a) / n) * 100}%">${label}</span>`
      : nothing;
  };

  const clocks: View[] = [];

  const lidar = s.campaigns.findLast((c) => c.kind === 'lidar'),
    birds = s.campaigns.find((c) => c.kind === 'birds');

  if (lidar)
    clocks.push(
      bar(
        `lidar ${s.known.lidar}/${s.known.lidar + lidar.months - lidar.done}`,
        lidar.started,
        lidar.started + lidar.months,
        'lidar',
      ),
    );

  if (birds) clocks.push(bar(`birds ${s.known.birds}/24`, birds.started, birds.started + birds.months, 'birds'));
  const c = s.consent;

  // (decided, the consent's clock stops at the decision: a variation's runs on after it, in the same lane, not over
  // it)
  const decided = c.stage === 'consented' || c.stage === 'refused';

  if (c.applied != null)
    clocks.push(
      bar(`consent: ${c.stage}`, c.applied, decided ? c.decision : Math.max(c.decision, s.month + 1), 'consent'),
    );

  if (c.variation != null) clocks.push(bar('variation', c.variationFrom ?? s.month, c.variation, 'consent'));

  return html`<div class="months">${cells}</div><div class="clocks">${clocks}</div>`;
}

/** The top bar: where and when, the stage, the fee, the budget. */
export function head(G: DevGame): View {
  const s = G.s,
    fee = (s.lease.fee * G.D.zone.capacity_mw) / 1e6;

  const stage = {
    lease: 'The lease round',
    develop: 'Development',
    fid: 'The FID board',
    built: 'FID: built',
    walked: 'Walked away',
    lost: 'The zone lost',
    lapsed: 'The option ran out',
  }[s.stage];

  // the option on the seabed, while it runs: the lease signed at FID by then, or the seabed goes back
  const until = s.stage === 'develop' || s.stage === 'fid' ? monthLabel(G.D, optionEnds(G)) : null;

  const devex = devSpent(s);

  // the game's stakes, when not standard
  const stakes = s.stakes && s.stakes !== 'standard' ? (s.stakes === 'relaxed' ? 'relaxed' : 'demanding') : null;

  return html`<h1>${G.D.zone.name}</h1><span class="when"><b>${monthLabel(G.D, s.month)}</b> · ${stage}${stakes ? html` · <span title="How much the sea’s other users ask of your layout, chosen with the game">stakeholders ${stakes}</span>` : nothing}</span>
    <span class="meter" title="The option fee, paid every year until the lease is signed at FID: by the option's end, or the seabed goes back">fee <b>${fee ? `€${fee.toFixed(1)}M/yr` : '—'}</b> · paid ${M(s.spent.fee)}${until ? ` · option to ${until}` : ''}</span>
    <span class="meter ${devex > s.budget ? 'no' : ''}" title="The development budget: the team, the surveys, the consent">budget ${M(devex)} of ${M(s.budget)}</span>`;
}

/** The toolbox down the left. */
export function toolbox(G: DevGame, st: RoomState, reg: ChartRoomRegistries): View {
  const m = G.D.turbines.find((t) => t.id === G.s.design.model);

  return html`${reg.tools
    .entries()
    .map(
      ([id, t]) =>
        html`<button data-tool="${id}" class="${st.tool === id ? 'on' : ''}" title="${t.tip}">${t.icon ? html`${icon(t.icon)} ` : nothing}${t.label}<span class="k">${t.key}</span></button>`,
    )}
    <label title="Spacing for Row and Fill, in rotor diameters">Spacing <b>${st.spacingD.toFixed(1)} D</b><input type="range" min="4" max="10" step="0.5" value="${st.spacingD}" .value=${String(st.spacingD)} data-spacing></label>
    ${st.tool === 'giveback' ? html`<div class="seg">${(['fishing', 'shipping', 'birds'] as const).map((k) => html`<button data-give="${k}" class="${st.give === k ? 'on' : ''}">${k}</button>`)}</div>` : nothing}
    <div class="sep-h"></div>
    <button data-card="model" title="The turbine and its hub height">${icon('tool-turbine')} Model: <b>${m?.name ?? ''}</b> · hub ${G.s.design.hub} m</button>
    <button data-card="auto" title="The Chief Engineer drafts a layout, the strings or the export for you">${icon('auto')} Auto…</button>
    <button data-card="blueprints" title="Save a design, compare two, roll back">${icon('blueprints')} Blueprints (${G.s.blueprints.length})</button>
    <button data-undo title="Ctrl+Z">${icon('undo')} Undo</button>
    <button data-fit title="The whole lease in view">${icon('fit')} Fit the chart</button>
    <button data-clear title="Every turbine, string and corridor off the chart (Undo brings them back)">${icon('clear')} Clear the draft</button>
    <button data-check3d title="Open the design in the 3D sea: the wakes, the view from St Ives">${icon('check-3d')} 3D check</button>`;
}

/** Each lens's key: its colours and marks, as the chart paints them (paint.ts). */
const LENS_KEYS: Record<BuiltinLens, [string, string][]> = {
  wind: [
    [
      'background:conic-gradient(var(--accent) 0 25%,var(--accent-2) 0 50%,var(--accent) 0 75%,var(--accent-2) 0)',
      'the wind rose: where it blows from',
    ],
    [
      'background:linear-gradient(90deg,color-mix(in srgb, var(--accent) 50%, transparent),transparent)',
      'each turbine’s wake',
    ],
  ],
  ground: [
    ['background:var(--x-9fd08a)', 'sand'],
    ['background:var(--x-e7d27a)', 'soft clay'],
    ['background:var(--x-c9b86a)', 'dense sand'],
    ['background:var(--x-eb9a4a)', 'boulders'],
    ['background:var(--x-d0574a)', 'rock'],
    ['background:color-mix(in srgb, var(--x-9fd08a) 55%, transparent)', 'mapped: what lies under, a CPT tells'],
    ['background:color-mix(in srgb, var(--x-a0a0a0) 50%, transparent)', 'fog: not surveyed'],
  ],
  depth: [
    ['background:color-mix(in srgb, var(--x-3c6ea0) 20%, transparent)', 'shallower'],
    ['background:color-mix(in srgb, var(--x-3c6ea0) 60%, transparent)', 'deeper'],
    ['background:color-mix(in srgb, var(--x-283c78) 85%, transparent)', 'past the monopile line: a jacket'],
  ],
  birds: [
    [
      'background:linear-gradient(90deg,color-mix(in srgb, var(--x-c8503c) 15%, transparent),color-mix(in srgb, var(--x-c8503c) 75%, transparent))',
      'kittiwakes at sea: few to many',
    ],
  ],
  sealife: [
    ['background:color-mix(in srgb, var(--accent-2) 50%, transparent);border-radius:50%', 'the reef'],
    [
      'background:color-mix(in srgb, var(--bad) 25%, transparent);border-radius:50%',
      'the piling’s noise round each foundation (halved by a curtain)',
    ],
  ],
  fishing: [
    ['background:color-mix(in srgb, var(--warn) 70%, transparent)', 'trawl grounds (the Mackerel Bank)'],
    ['background:color-mix(in srgb, var(--x-7846a0) 60%, transparent)', 'pots (they still work inside a farm)'],
  ],
  shipping: [
    ['background:color-mix(in srgb, var(--accent) 35%, transparent)', 'the shipping lane'],
    ['background:color-mix(in srgb, var(--x-7846a0) 30%, transparent)', 'the air base radar’s view'],
  ],
  view: [
    ['border-top:2px solid color-mix(in srgb, var(--x-c84a40) 90%, transparent);height:0', '15 km: dominant'],
    ['border-top:2px solid color-mix(in srgb, var(--warn) 80%, transparent);height:0', '20 km: prominent'],
    ['border-top:2px dashed color-mix(in srgb, var(--ink) 45%, transparent);height:0', '30 km: visible'],
  ],
  cables: [
    ['background:color-mix(in srgb, var(--highlight-2) 55%, transparent)', 'sand waves: bury deep'],
    ['background:color-mix(in srgb, var(--ink) 70%, transparent)', 'contacts, not investigated'],
    ['background:var(--bad)', 'munitions (UXO)'],
  ],
};

export function lenses(st: RoomState, reg: ChartRoomRegistries): View {
  const key = (lookup(LENS_KEYS, st.lens) ?? reg.lenses.get(st.lens)?.key ?? []).map(
    ([css, label]) => html`<span><i style="${css}"></i>${label}</span>`,
  );

  return html`${reg.lenses
    .entries()
    .map(
      ([id, l]) =>
        html`<button data-lens="${id}" class="${st.lens === id ? 'on' : ''}" title="${l.tip}">${l.label}</button>`,
    )}<div class="lkey">${key}</div>`;
}

/** A delta badge: green if it helps, red if it hurts (`up` says which way helps). */
function delta(now: number, before: number | undefined, up: boolean, fmt: (x: number) => string): View {
  if (before == null) return nothing;
  const d = now - before;

  if (Math.abs(d) < 1e-9 || !Number.isFinite(d)) return nothing;
  const good = up ? d > 0 : d < 0;

  return html`<em class="${good ? 'ok' : 'no'}">${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}</em>`;
}

interface Row {
  key: string;
  label: string;
  value: (L: Ledger) => number;
  fmt: (x: number) => string;
  dfmt: (x: number) => string;
  up: boolean;
  why: WhyKey | null;
  big?: boolean;
}

const ROWS: Row[] = [
  {
    key: 'floor',
    label: 'Strike floor',
    value: (L) => L.floor,
    fmt: (x) => `€${x.toFixed(1)}`,
    dfmt: (x) => `€${x.toFixed(2)}`,
    up: false,
    why: 'floor',
    big: true,
  },
  {
    key: 'p50',
    label: 'Energy P50',
    value: (L) => L.energy.p50 / 1000,
    fmt: (x) => `${x.toFixed(0)} GWh`,
    dfmt: (x) => x.toFixed(1),
    up: true,
    why: 'p50',
  },
  {
    key: 'p90',
    label: 'P90 (the bank’s)',
    value: (L) => L.energy.p90 / 1000,
    fmt: (x) => `${x.toFixed(0)} GWh`,
    dfmt: (x) => x.toFixed(1),
    up: true,
    why: 'p90',
  },
  {
    key: 'wake',
    label: 'Wake loss',
    value: (L) => L.energy.wake * 100,
    fmt: (x) => `${x.toFixed(1)}%`,
    dfmt: (x) => `${x.toFixed(2)} pt`,
    up: false,
    why: null,
  },
  {
    key: 'capex',
    label: 'Capex',
    value: (L) => L.capex.total / 1e6,
    fmt: (x) => `€${x.toFixed(0)}M`,
    dfmt: (x) => `€${x.toFixed(1)}M`,
    up: false,
    why: 'capex',
  },
  {
    key: 'cont',
    label: '± contingency',
    value: (L) => L.capex.contingency / 1e6,
    fmt: (x) => `€${x.toFixed(0)}M`,
    dfmt: (x) => `€${x.toFixed(1)}M`,
    up: false,
    why: null,
  },
  {
    key: 'lcoe',
    label: 'LCOE',
    value: (L) => L.lcoe,
    fmt: (x) => `€${x.toFixed(1)}/MWh`,
    dfmt: (x) => `€${x.toFixed(2)}`,
    up: false,
    why: 'lcoe',
  },
  {
    key: 'harmony',
    label: 'Harmony',
    value: (L) => L.harmony,
    fmt: (x) => x.toFixed(0),
    dfmt: (x) => x.toFixed(0),
    up: true,
    why: 'harmony',
    big: true,
  },
  {
    key: 'coll',
    label: 'Collision index',
    value: (L) => L.env.collisions,
    fmt: (x) => x.toFixed(0),
    dfmt: (x) => x.toFixed(1),
    up: false,
    why: 'collisions',
  },
  {
    key: 'fish',
    label: 'Fishing grounds lost',
    value: (L) => L.env.fishing * 100,
    fmt: (x) => `${x.toFixed(0)}%`,
    dfmt: (x) => `${x.toFixed(1)} pt`,
    up: false,
    why: 'fishing',
  },
  {
    key: 'seen',
    label: 'Seen from St Ives (< 20 km)',
    value: (L) => L.env.seen.stives?.strong ?? 0,
    fmt: (x) => x.toFixed(0),
    dfmt: (x) => x.toFixed(0),
    up: false,
    why: null,
  },
  {
    key: 'habitat',
    label: 'Reef lost',
    value: (L) => L.env.habitat,
    fmt: (x) => `${x.toFixed(1)} ha`,
    dfmt: (x) => x.toFixed(1),
    up: false,
    why: null,
  },
];

/** The five bands (P50 to P90) and what narrows each. */
function bands(G: DevGame, L: Ledger): View {
  const s = G.s,
    // (no draft yet: the wind's own band, as the lidar has narrowed it)
    ratio = L.n ? L.energy.p90 / L.energy.p50 : 1 - 1.2816 * (G.D.wind.band_sd[lidarLevel(s.known)] ?? 0),
    ground = L.n ? L.turbines.filter((t) => t.known).length / L.n : 0,
    sev = CONCERN_IDS.reduce((a, k) => a + L.concerns[k], 0),
    cost = L.capex.total ? L.capex.contingency / L.capex.total : 0;

  const band = (name: string, w: number, text: string, tip: string) =>
    html`<div class="band" title="${tip}"><span>${name}</span><i><b style="width:${Math.max(3, Math.min(100, w * 100))}%"></b></i><small>${text}</small></div>`;

  return html`${band('Wind', (ratio - 0.85) / 0.1, `P90/P50 ${ratio.toFixed(3)}`, 'The floating lidar narrows it: 12 months, then 24')}
    ${band('Ground', ground, `${Math.round(ground * 100)}% known`, 'Geophysics maps the surface; a CPT at each turbine fixes its ground')}
    ${band('Consent', 1 - sev / 18, `${sev} concern points`, 'The bird counts, the mitigations you promise, what you contest')}
    ${band('Cost', 1 - cost / 0.15, `±${(cost * 100).toFixed(1)}%`, 'Fix a package’s price (at a premium) and its band closes')}
    ${band('Grid', s.grid.year ? 1 : s.grid.applied != null ? 0.4 : 0, s.grid.year ? `Year ${s.grid.year}` : s.grid.applied != null ? 'in the queue' : 'not applied', 'The Gate 2 offer: readiness moves you up')}`;
}

/** The Farm Rating Compass: four axes, no design maxes them all. */
function compassSvg(L: Ledger): View {
  const c = L.compass,
    R = 48,
    // (wide enough that the side labels clear the diamond's points)
    pt = (v: number, a: number) => `${130 + Math.cos(a) * R * (v / 100)},${74 + Math.sin(a) * R * (v / 100)}`,
    axes: [string, number, number, number, number, string][] = [
      ['Yield', c.yield, -Math.PI / 2, 130, 14, 'middle'],
      ['Value', c.value, 0, 258, 78, 'end'],
      ['Harmony', c.harmony, Math.PI / 2, 130, 142, 'middle'],
      ['Resilience', c.resilience, Math.PI, 2, 78, 'start'],
    ];

  return html`<svg viewBox="0 0 260 148" class="compass">
    <polygon points="${axes.map((x) => pt(100, x[2])).join(' ')}" fill="var(--surface-hi)" stroke="var(--ink)" stroke-width="1.5"/>
    <polygon points="${axes.map((x) => pt(50, x[2])).join(' ')}" fill="none" stroke="color-mix(in srgb, var(--ink) 25%, transparent)"/>
    <polygon points="${axes.map((x) => pt(Math.max(4, x[1]), x[2])).join(' ')}" fill="color-mix(in srgb, var(--accent-2) 55%, transparent)" stroke="var(--accent)" stroke-width="2"/>
    ${axes.map(([n, v, , x, y, anchor]) => svg`<text x="${x}" y="${y}" text-anchor="${anchor}">${n} <tspan font-weight="700">${Math.round(v)}</tspan></text>`)}
  </svg>`;
}

export interface Deltas {
  label: string;
  before: Ledger;
  at: number;
}

/** The ledger: the bands, the numbers with their deltas (the last stroke's, or what letting go would do), the compass. */
export function ledger(G: DevGame, L: Ledger, d: Deltas | null, preview: Ledger | null, now: number): View {
  const fresh = d && now - d.at < 5000 ? d : null;

  if (!L.n && !preview)
    return html`<div class="bands">${bands(G, L)}</div><h3>The ledger</h3><p>The draft is empty. Draw your farm on the chart (Row, Fill, Turbine), string it to the substation, or ask the Chief Engineer for a draft (Auto…). Every stroke is priced here.</p>`;

  const rows = ROWS.map((r) => {
    const was = preview ? L : fresh?.before,
      shown = r.value(preview ?? L),
      // (an empty draft has no numbers to move from: its floor is a placeholder)
      before = was?.n ? r.value(was) : undefined;

    return html`<div class="row ${r.big ? 'big' : ''}"><span>${r.label}${r.why ? html` <button class="why" data-why="${r.why}" title="Why?">${icon('why')}</button>` : nothing}</span><b>${r.fmt(shown)}</b>${delta(shown, before, r.up, r.dfmt)}</div>`;
  });

  const iss = L.issues.length
    ? html`<div class="issues">${L.issues.slice(0, 4).map((i) => html`<div class="no">⚠ ${i.text}</div>`)}${
        L.issues.length > 4
          ? html`<details><summary><small>and ${L.issues.length - 4} more</small></summary>${L.issues
              .slice(4)
              .map((i) => html`<div class="no">⚠ ${i.text}</div>`)}</details>`
          : nothing
      }</div>`
    : nothing;

  const top = preview
    ? html`<small class="pv">If you let go:</small>`
    : fresh
      ? html`<small class="pv">${fresh.label}:</small>`
      : nothing;

  return html`<div class="bands">${bands(G, L)}</div>
    <h3>The ledger <small>${L.n} × ${L.model.rated} MW = ${L.mw} MW · ${L.spacingD.toFixed(1)} D · ${L.arrayKm.toFixed(0)} km array${L.rings ? ` · ${L.rings} rings` : ''}</small></h3>
    ${top}${rows}${iss}${compassSvg(L)}`;
}

/** The cause chain behind a number. */
export function why(L: Ledger, key: WhyKey): View {
  const unit = {
    p50: ' GWh',
    p90: ' pt σ',
    capex: 'M',
    floor: '',
    lcoe: '',
    harmony: '',
    collisions: '',
    fishing: ' pt',
  }[key];

  const pre = key === 'capex' || key === 'floor' || key === 'lcoe' ? '€' : '';

  return html`<h3>Why? <small>${{ p50: 'the P50', p90: 'the P90’s spread', capex: 'the capex', floor: 'the strike floor (€/MWh)', lcoe: 'the LCOE (€/MWh)', harmony: 'Harmony', collisions: 'the collision index', fishing: 'the fishing grounds lost' }[key]}</small></h3>
    ${L.why[key].map((c) => html`<div class="row"><span>${c.label}</span><b>${c.value ? `${c.value < 0 ? '−' : ''}${pre}${Math.abs(c.value).toFixed(key === 'capex' ? 0 : 1)}${unit}` : ''}</b></div>`)}`;
}
