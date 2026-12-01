// The Control Room (read only: the Ops desk beside it is where you act), in the board's place:
//   the farm strip     the 36 turbines in the farm's layout, coloured by their state (running by their output; tripped
//                      and being reset; down, waiting; a team on its way, or at work; waiting for the jack-up; stopped
//                      for the price), a dot where a team is, a small one on a running turbine with minors to do,
//                      an amber ring where the monitoring warns of a part (dashed: derated); hover for what and why
//   the access strip   72 h of the sea forecast (Hs, its P10-P90 band, the crew boats' 1.5 m and Beacon's 3 m), night
//                      shaded, and each class's windows: solid where the forecast gives 70% or more
//   the price strip    48 h of price: the day-ahead auction's where published, the wind forecast's after; below zero
//                      in red (the farm stops then, and it costs nothing); the strike marked
//   the books          this month and the year so far: revenue, O&M, availability, what faults cost, negative hours
import './controlroom.css';
import {
  accessStrip,
  farmStrip,
  MONTHS,
  opsNow,
  opsRevision,
  priceStrip,
  reportCard,
  siteReq,
  turbineRated,
  vesselOf,
  type AccessHour,
  type PriceHour,
  type StripTurbine,
} from '../../queries';
import type { SimContext } from '../../../../libs/maritime/context';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { payer, stretch } from './opsreport';
import { byId, closest, eur, eurHour, mount, setText } from '../../../../present/ui/dom';
import { draw, html, icon, nothing, svg, type View } from '../../../../present/ui/kit';
import { calendarOf } from '../../../../libs/maritime/env/calendar';

const HEX = 13;

const COLOURS: Record<Exclude<StripTurbine['state'], 'run'>, string> = {
  reset: 'var(--x-e8b04a)',
  fault: 'var(--bad)',
  planned: 'var(--x-e98d63)',
  work: 'var(--x-5b8fc7)',
  jackup: 'var(--x-8f6fb5)',
  price: 'var(--x-8fa3b5)',
  birds: 'var(--x-b9a6d6)',
  cable: 'var(--x-5d6b7a)',
  stopped: 'var(--x-c9b48a)',
};

/** A running turbine's green by its output (a fraction of rated). */
function runColour(f: number): string {
  const k = Math.max(0, Math.min(1, f));

  // between the skin's two greens, in hsl
  return `color-mix(in hsl, var(--run-lo), var(--run-hi) ${(k * 100).toFixed(1)}%)`;
}

function hexPath(cx: number, cy: number, r: number): string {
  const pts: string[] = [];

  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }

  return `M${pts.join('L')}Z`;
}

/** A schematic cell's radius: a hex cell's on the reference farm (neighbours a cell apart), smaller where the player
 *  drew turbines closer (so no two overlap). */
function cellRadius(ps: readonly { x: number; y: number }[]): number {
  let near = Infinity;

  for (const [i, a] of ps.entries())
    for (const b of ps.slice(i + 1)) near = Math.min(near, Math.hypot(a.x - b.x, a.y - b.y));

  return Math.max(3, Math.min(HEX, near / Math.sqrt(3)) - 1.2);
}

function farmSvg(T: StripTurbine[], rated: number): View {
  // each turbine where it stands (a cell's centre on the reference farm; where the player drew it on theirs),
  // its hex as large as its closest neighbour leaves room for
  const W = 200,
    H = 168,
    pos = (at: { x: number; z: number }) => ({ x: W / 2 + HEX * at.x, y: H / 2 + HEX * at.z }),
    R = cellRadius(T.map((t) => pos(t.at)));

  const cells = T.map((t) => {
    const p = pos(t.at),
      fill = t.state === 'run' ? runColour(t.mw / rated) : COLOURS[t.state];

    const dot = t.crew
      ? svg`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.2" fill="var(--ink)"/>`
      : t.minors && t.state === 'run'
        ? svg`<circle cx="${p.x.toFixed(1)}" cy="${(p.y - 6).toFixed(1)}" r="2" fill="var(--x-b4741f)"/>`
        : nothing;

    const mark =
      t.state === 'fault' && !t.crew
        ? svg`<text x="${p.x.toFixed(1)}" y="${(p.y + 4).toFixed(1)}" text-anchor="middle" class="bang">!</text>`
        : nothing;

    // a warning: an amber ring; derated: dashed
    const ring = t.warning
      ? svg`<path d="${hexPath(p.x, p.y, R - 1.4)}" fill="none" class="warnring${t.derated ? ' der' : ''}"/>`
      : nothing;

    return svg`<g data-site="${t.id}"><path d="${hexPath(p.x, p.y, R)}" fill="${fill}" class="cell ${t.state}"/>${ring}${dot}${mark}</g>`;
  });

  // the substation in the middle
  const oss = pos({ x: 0, z: 0 });

  // (the view fits the farm: a drawn farm reaches past the reference farm's three rings)
  const all = [oss, ...T.map((t) => pos(t.at))],
    x0 = Math.min(0, ...all.map((p) => p.x - HEX)),
    y0 = Math.min(0, ...all.map((p) => p.y - HEX)),
    x1 = Math.max(W, ...all.map((p) => p.x + HEX)),
    y1 = Math.max(H, ...all.map((p) => p.y + HEX));

  return html`<svg viewBox="${x0.toFixed(1)} ${y0.toFixed(1)} ${(x1 - x0).toFixed(1)} ${(y1 - y0).toFixed(1)}" class="farm">${cells}<rect x="${oss.x - 5}" y="${oss.y - 5}" width="10" height="10" fill="var(--ink)" rx="1.5"><title>OSS</title></rect></svg>`;
}

/** Hours to x across a strip. */
const xOf = (i: number, n: number, W: number, L: number) => L + ((W - L - 4) * i) / n;

function dayTicks(ctx: SimContext, hours: { t: number }[], W: number, L: number, H: number): View[] {
  const cal = calendarOf(ctx);

  return hours.map((h, i) => {
    const d = cal.date(h.t),
      x = xOf(i, hours.length, W, L).toFixed(1);

    // (a label that would run off the strip's end is left out)
    if (d.hour === 0)
      return svg`<line x1="${x}" x2="${x}" y1="0" y2="${H}" class="midnight"/>${+x + 60 < W ? svg`<text x="${+x + 3}" y="9" class="tick">${cal.label(h.t)}</text>` : nothing}`;

    return d.hour % 6 === 0 && +x + 14 < W
      ? svg`<text x="${+x + 2}" y="${H - 2}" class="tick h">${String(d.hour).padStart(2, '0')}</text>`
      : nothing;
  });
}

/** The access chart's height: the Hs plot, the crew boats' and Beacon's rows, the hour ticks under them. */
const ACCESS_H = 146;

function accessSvg(ctx: SimContext, A: AccessHour[]): View {
  const W = 640,
    L = 70,
    top = 12,
    ch = 82,
    HMAX = 6,
    n = A.length,
    y = (hs: number) => top + ch * (1 - Math.min(HMAX, hs) / HMAX),
    x = (i: number) => xOf(i, n, W, L);

  const night = A.map((a, i) =>
    a.day
      ? nothing
      : svg`<rect x="${x(i).toFixed(1)}" y="${top}" width="${(x(i + 1) - x(i) + 0.3).toFixed(1)}" height="${ch + 36}" class="night"/>`,
  );

  const band =
    `M${A.map((a, i) => `${x(i + 0.5).toFixed(1)},${y(a.h90).toFixed(1)}`).join('L')}` +
    `L${A.map((a, i) => `${x(i + 0.5).toFixed(1)},${y(a.h10).toFixed(1)}`)
      .reverse()
      .join('L')}Z`;

  const med = `M${A.map((a, i) => `${x(i + 0.5).toFixed(1)},${y(a.hs).toFixed(1)}`).join('L')}`;

  const lim = (hs: number, label: string) =>
    svg`<line x1="${L}" x2="${W - 4}" y1="${y(hs)}" y2="${y(hs)}" class="lim"/><text x="${L - 4}" y="${y(hs) + 3}" class="lab" text-anchor="end">${label}</text>`;

  const row = (k: 'ctv' | 'sov', yy: number, label: string) =>
    svg`<text x="${L - 4}" y="${yy + 9}" class="lab" text-anchor="end">${label}</text>${A.map((a, i) => {
      const p = a[k];

      if (p < 0.3) return nothing;

      return svg`<rect x="${x(i).toFixed(1)}" y="${yy}" width="${(x(i + 1) - x(i) + 0.3).toFixed(1)}" height="11" class="win ${p >= 0.7 ? 'go' : 'maybe'}" opacity="${p >= 0.7 ? 1 : (0.25 + 0.5 * p).toFixed(2)}"/>`;
    })}`;

  // (the hour ticks in a band of their own under the Beacon row, not over it)
  return html`<svg viewBox="0 0 ${W} ${ACCESS_H}" class="access">${night}
    <text x="${L - 4}" y="${top + 8}" class="lab" text-anchor="end">Hs</text>
    <path d="${band}" class="band"/><path d="${med}" class="med"/>
    ${lim(1.5, 'CTV 1.5 m')}${lim(3, 'SOV 3 m')}
    ${row('ctv', top + ch + 8, 'Crew boats')}${row('sov', top + ch + 22, 'Beacon')}
    ${dayTicks(ctx, A, W, L, ACCESS_H)}
    <line x1="${L}" x2="${L}" y1="${top}" y2="${top + ch + 34}" class="now"/></svg>`;
}

function priceSvg(ctx: SimContext, P: PriceHour[], strike: number): View {
  const W = 330,
    L = 34,
    top = 12,
    ch = 100,
    n = P.length,
    hi = Math.max(strike + 30, ...P.map((p) => p.price)),
    lo = Math.min(-30, ...P.map((p) => p.price)),
    y = (v: number) => top + (ch * (hi - v)) / (hi - lo),
    x = (i: number) => xOf(i, n, W, L);

  const bars = P.map((p, i) => {
    const y0 = y(0),
      y1 = y(p.price),
      cls = `${p.price < 0 ? 'neg' : 'pos'} ${p.known ? 'known' : 'exp'}`;

    return svg`<rect x="${(x(i) + 0.4).toFixed(1)}" width="${(x(i + 1) - x(i) - 0.8).toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" height="${Math.max(0.6, Math.abs(y1 - y0)).toFixed(1)}" class="${cls}"><title>${calendarOf(ctx).label(p.t)} ${String(calendarOf(ctx).date(p.t).hour).padStart(2, '0')}:00 · €${p.price.toFixed(0)}/MWh${p.known ? '' : ' (expected)'}</title></rect>`;
  });

  const known = P.findIndex((p) => !p.known);

  return html`<svg viewBox="0 0 ${W} 136" class="price">
    <text x="${L - 4}" y="${y(0) + 3}" class="lab" text-anchor="end">0</text>
    <text x="${L - 4}" y="${y(strike) + 3}" class="lab" text-anchor="end">€${Math.round(strike)}</text>
    <line x1="${L}" x2="${W - 4}" y1="${y(strike)}" y2="${y(strike)}" class="strike"/>
    ${bars}
    <line x1="${L}" x2="${W - 4}" y1="${y(0)}" y2="${y(0)}" class="zero"/>
    ${known > 0 ? svg`<line x1="${x(known)}" x2="${x(known)}" y1="${top}" y2="${top + ch}" class="auction"/><text x="${x(known) + 3}" y="${top + ch + 10}" class="lab">expected →</text>` : nothing}
    ${dayTicks(ctx, P, W, L, 136)}</svg>`;
}

export interface ControlRoom extends Panel {
  toggleFold(): void;
}

export function makeControlRoom(hud: Hud): ControlRoom {
  const { ctx } = hud;
  const el = mount(hud.root, 'section', 'controlRoom', 'paper');

  let last = 0,
    lastKey = '',
    folded = false;

  draw(
    el,
    html`<div class="hd"><h3>Control Room <small id="crDate"></small></h3><span class="sp"></span>
    <span class="tot" id="crTot"></span>
    <button data-act="season" title="The summer's campaigns (S)">Season board</button>
    <button data-act="report" title="The report card (R)">Report card</button>
    <button data-act="fold" class="foldb" title="Fold the Control Room (B)">${icon('fold')}</button></div>
    <div class="body"><div class="col farmc"><div class="ch">The farm <small>hover a turbine</small></div><div id="crFarm"></div>
      <div class="key"><span><i style="background:${runColour(0.9)}"></i>running</span> <span><i style="background:${COLOURS.reset}"></i>trip</span> <span><i style="background:${COLOURS.fault}"></i>down</span> <span><i style="background:${COLOURS.work}"></i>team</span> <span><i style="background:${COLOURS.jackup}"></i>jack-up</span> <span><i style="background:${COLOURS.price}"></i>price &lt; 0</span> <span><i style="background:${COLOURS.birds}"></i>birds</span> <span><i style="background:${COLOURS.cable}"></i>cable</span> <span><i class="wr"></i>warning</span></div></div>
    <div class="col accc"><div class="ch">Access, 72 h <small>the sea forecast and each vessel's windows (solid: 70% or more)</small></div><div id="crAccess"></div></div>
    <div class="col pric"><div class="ch">Price, 48 h <small id="crPriceNote"></small></div><div id="crPrice"></div></div>
    <div class="col bookc"><div class="ch">The books</div><div id="crBooks"></div></div></div>`,
  );

  el.addEventListener('click', (e) => {
    const act = closest(e, '[data-act]')?.dataset.act;

    if (act === 'report') ctx.app.report();

    if (act === 'season') hud.get('seasonBoard')?.toggle();

    if (act === 'fold') room.toggleFold();

    const s = closest(e, '[data-site]')?.dataset.site;

    if (s) {
      const site = siteReq(ctx.game(), s);
      ctx.camera.jumpTo(site.x, site.z, { dist: 900, pitch: 0.38, to3d: true });
    }
  });

  el.addEventListener('mousemove', (e) => {
    const id = closest(e, '[data-site]')?.dataset.site;

    if (!id) {
      hud.tip(null);

      return;
    }

    const g = ctx.game(),
      t = farmStrip(g).find((x) => x.id === id);

    if (!t) return;

    const state =
      t.state === 'run'
        ? html`running: <b>${t.mw.toFixed(1)} MW</b>`
        : t.state === 'price'
          ? 'stopped: the price is below zero'
          : t.state === 'birds'
            ? 'idling: a migration night'
            : t.why
              ? html`<b>down</b>: ${t.why}`
              : t.state === 'work'
                ? 'stopped while a team works'
                : 'stopped';

    const crew = t.crew ? html`<br>${vesselOf(g, t.crew).name}'s team on it` : nothing,
      extra = [
        t.minors ? `${t.minors} minor${t.minors > 1 ? 's' : ''} to do` : '',
        t.trips > 1 ? `${t.trips} trips this week` : '',
      ].filter(Boolean);

    const warn = t.warning
        ? html`<br><b class="wn">warning</b>: ${t.warning}${t.derated ? ' · derated' : ''}`
        : nothing,
      summer = [
        t.blades != null ? `blades category ${t.blades}` : t.hint ? `SCADA: ~${t.hint}% under its neighbours` : '',
        t.serviced ? 'serviced this year' : '',
      ].filter(Boolean);

    hud.tip(
      html`<b>${t.name}</b> · ${state}${t.state !== 'run' ? html`<br>would make ${t.potential.toFixed(1)} MW · losing <b>${eurHour(t.lostPerHour)}</b>` : nothing}${crew}${extra.length ? html`<br>${extra.join(' · ')}` : nothing}${warn}${summer.length ? html`<br>${summer.join(' · ')}` : nothing}`,
      e.clientX,
      e.clientY,
    );
  });

  el.addEventListener('mouseleave', () => hud.tip(null));

  const room: ControlRoom = {
    toggleFold() {
      folded = !folded;
      el.classList.toggle('folded', folded);
      last = 0;
    },
    update() {
      const now = performance.now(),
        g = ctx.game(),
        key = `${Math.floor(g.t * 4)}:${folded}:${opsRevision(g)}`;

      if (key === lastKey || now - last < 250) return;
      lastKey = key;
      last = now;

      const N = opsNow(g),
        cal = calendarOf(g),
        d = cal.date(g.t);

      setText('crDate', `${N.date} · ${String(Math.floor(d.hour)).padStart(2, '0')}:00 · day ${N.day} of ${N.days}`);
      draw(
        byId('crTot'),
        html`${N.running} of ${N.turbines} running · ${N.mw.toFixed(0)} MW${N.faulted ? html` · <b class="no">${N.faulted} down, ${eurHour(N.lostPerHour)}</b>` : nothing}${N.gridMW > 0.5 ? html` · <b class="no">export short ${N.gridMW.toFixed(0)} MW, ${eurHour(N.gridPerHour)}</b>` : nothing}${N.curtailed ? html` · <b class="neg">price below zero: stopped</b>` : N.negative ? html` · <b class="neg">price below zero: running on</b>` : nothing}`,
      );

      if (folded) return;

      draw(byId('crFarm'), farmSvg(farmStrip(g), turbineRated(g)));
      draw(byId('crAccess'), accessSvg(g, accessStrip(g)));

      const P = priceStrip(g),
        strike = g.content.operations.contract.strike_eur;

      draw(byId('crPrice'), priceSvg(g, P, strike));
      setText(
        'crPriceNote',
        `the day-ahead auction's to ${cal.label(P.filter((p) => p.known).at(-1)?.t ?? g.t)} 24:00; ${payer(g.content.operations.contract.name)} pays €${strike}, nothing below zero`,
      );

      const R = reportCard(g),
        m = R.months.at(-1);

      const rows: [string, string, string][] = [
        ['Revenue', m ? eur(m.revenue) : '—', eur(R.revenue)],
        ['O&M', m ? eur(m.costs) : '—', eur(R.cost)],
        ['Net', m ? eur(m.revenue - m.costs) : '—', eur(R.net)],
        [
          'Availability',
          m ? `${(m.availability * 100).toFixed(1)}%` : '—',
          `${(R.availability.time * 100).toFixed(1)}%`,
        ],
        [
          'Lost to faults',
          m ? eur(m.lostFaultsEur) : '—',
          eur(-(R.waterfall.find((s) => s.key === 'faults')?.eur ?? 0)),
        ],
        ['Price below zero', m ? `${m.negativeH.toFixed(0)} h` : '—', `${R.negativeHours.toFixed(0)} h`],
        [
          'Capacity factor',
          m ? `${(m.capacityFactor * 100).toFixed(0)}%` : '—',
          `${(R.capacityFactor * 100).toFixed(0)}%`,
        ],
      ];

      draw(
        byId('crBooks'),
        html`<table><tr><th></th><th>${m ? MONTHS[m.month - 1] : ''}</th><th>${{ year: 'Year', summer: 'Summer', winter: 'Winter' }[stretch(g.scenario.id)] ?? 'Year'}</th></tr>${rows.map(([k, a, b]) => html`<tr><td>${k}</td><td class="n">${a}</td><td class="n">${b}</td></tr>`)}</table>`,
      );
    },
  };

  return room;
}
