// The season board: weeks across, turbines
// down, from 1 April to 1 October (S, or the Control Room's button). Above the grid, the summer's settings:
//   the annual service   when it starts, its order (row by row, the cheapest to stop first, the warned first), whether
//                        it waits for cheap hours; its pace and when it would end at it ("9 turbines miss the window")
//   the blades           when the drones fly (or not), the category to repair at, erosion-safe mode; what erosion cost
//   the technicians      on shift, and the contractors to book (dearer the later); the migration nights called
//   the array cables     their record from the build; the subsea survey, and rock over the shallow
//   the fleet            Beacon and Petrel chartered by the season, each change after her notice
// The grid: each turbine's service (the week done, or under way), its blades (the drone's category, a repair due or
// done), each week's workable days for the crew boats and Beacon, the hours each campaign got, the migration nights.
import './season.css';
import {
  REPAIR_AT,
  cablesView,
  fleetView,
  seasonView,
  siteReq,
  type CablesView,
  type FleetView,
  type SeasonView,
  type ServiceOrder,
} from '../../queries';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { closest, eur, hrs, mount } from '../../../../present/ui/dom';
import { draw, html, nothing, svg, type View } from '../../../../present/ui/kit';

export interface SeasonBoard extends Panel {
  toggle(): void;
}

const ORDER_TEXT: Record<ServiceOrder, string> = {
  rows: 'row by row (a service train: the least sailing)',
  cheap: 'the cheapest to stop now first',
  warned: 'the turbines with a warning first',
};

const ORDERS: readonly ServiceOrder[] = ['rows', 'cheap', 'warned'];

const CELL = 21,
  ROW = 11,
  LEFT = 44,
  HEAD = 46;

/** The grid: weeks across (the workable days and the campaigns' hours on top), turbines down. */
function gridSvg(V: SeasonView): View {
  const W = LEFT + V.weeks.length * CELL + 4,
    H = HEAD + V.rows.length * ROW + 4,
    x = (w: number) => LEFT + w * CELL;

  const head = V.weeks.map((w, i) => {
    const cx = x(i),
      ctv = (w.ctvDays / 7) * 14,
      sov = (w.sovDays / 7) * 14,
      work = Math.min(1, (w.serviceH + w.bladeH) / 300) * 14;

    return svg`<g><title>Week of ${w.label}: ${w.past ? `crew boats could work ${w.ctvDays} days, Beacon ${w.sovDays}` : 'ahead'}; the service ${w.serviceH.toFixed(0)} h, the blades ${w.bladeH.toFixed(0)} h${w.birds ? `; ${w.birds} migration night${w.birds > 1 ? 's' : ''}` : ''}</title>
        ${i % 2 === 0 ? svg`<text x="${cx + 1}" y="9" class="wk">${w.label.slice(4)}</text>` : nothing}
        ${w.past ? svg`<rect x="${cx + 2}" y="${28 - ctv}" width="5" height="${ctv}" class="ctv"/><rect x="${cx + 8}" y="${28 - sov}" width="5" height="${sov}" class="sov"/>` : nothing}
        <rect x="${cx + 14}" y="${28 - work}" width="5" height="${work}" class="work"/>
        ${w.birds ? svg`<text x="${cx + 10}" y="40" class="bird" text-anchor="middle">✦</text>` : nothing}</g>`;
  });

  const rows = V.rows.map((r, j) => {
    const y = HEAD + j * ROW;

    const cells: View[] = [
      svg`<text x="${LEFT - 4}" y="${y + 9}" class="lab" text-anchor="end" data-site="${r.id}">${r.name}</text>`,
    ];

    if (r.serviced != null)
      cells.push(
        svg`<rect x="${x(r.serviced) + 1}" y="${y + 1}" width="${CELL - 2}" height="${ROW - 2}" class="svc"><title>serviced</title></rect>`,
      );
    else if (r.inService && V.now >= 0)
      cells.push(
        svg`<rect x="${x(V.now) + 1}" y="${y + 1}" width="${CELL - 2}" height="${ROW - 2}" class="inSvc"><title>its service under way</title></rect>`,
      );

    if (r.seenWeek != null)
      cells.push(
        svg`<circle cx="${x(r.seenWeek) + CELL / 2}" cy="${y + ROW / 2}" r="3.2" class="cat c${Math.floor(r.blades ?? 0)}"><title>blades category ${r.blades}</title></circle>`,
      );

    if (r.repairedWeek != null)
      cells.push(
        svg`<path d="M${x(r.repairedWeek) + 4},${y + 2}l6,7l6,-7" class="rep"><title>blades repaired</title></path>`,
      );

    return svg`<g>${cells}${r.repair === 'due' ? svg`<text x="${W - 2}" y="${y + 9}" class="due" text-anchor="end">repair</text>` : nothing}</g>`;
  });

  const now =
    V.now >= 0 && V.now < V.weeks.length
      ? svg`<rect x="${x(V.now)}" y="${HEAD - 4}" width="${CELL}" height="${V.rows.length * ROW + 6}" class="now"/>`
      : nothing;

  return html`<svg viewBox="0 0 ${W + 30} ${H}" class="grid">${now}${head}
    <text x="${LEFT - 4}" y="27" class="lab" text-anchor="end">days</text>${rows}</svg>`;
}

function serviceBox(V: SeasonView): View {
  const S = V.service,
    start = S.opened
      ? html`<b>began ${S.startLabel}</b>`
      : html`<select data-act="start">${V.starts.map((x) => html`<option value="${x.t}" ?selected=${Math.abs(x.t - S.start) < 1} .selected=${Math.abs(x.t - S.start) < 1}>${x.label}</option>`)}${V.starts.some((x) => Math.abs(x.t - S.start) < 1) ? nothing : html`<option selected .selected=${true}>${S.startLabel}</option>`}</select>`;

  const pace = S.closed
    ? html`done: ${S.done} of ${S.total}${S.missed ? html`, <b class="no">${S.missed} missed</b>` : nothing}`
    : html`${S.done} of ${S.total} done · ${hrs(S.left)} of work left${S.pace ? ` · ${S.pace.toFixed(0)} h a day` : ''}${S.endLabel ? html` · at this pace done <b>${S.endLabel}</b>` : nothing}${S.late ? html` · <b class="no">${S.late} turbine${S.late > 1 ? 's' : ''} would miss ${S.deadlineLabel}</b>` : nothing}`;

  return html`<div class="box"><h3>The annual service</h3>
    <div class="set">Starts ${start} · done by <b>${S.deadlineLabel}</b> (the warranty's)</div>
    <div class="set"><button data-act="order" title="Click to change">Order: ${ORDER_TEXT[S.order]}</button></div>
    <div class="set"><label><input type="checkbox" data-act="cheap" ?checked=${S.cheap} .checked=${S.cheap}> only in cheap hours (a low wind, a price below zero) while on schedule</label></div>
    <div class="pace">${pace}</div></div>`;
}

function bladesBox(V: SeasonView): View {
  const B = V.blades,
    drones = B.opened
      ? html`<b>flown from ${B.dronesLabel}</b>`
      : html`from <b>${B.dronesLabel}</b> <label><input type="checkbox" data-act="fly" ?checked=${B.fly} .checked=${B.fly}> fly them</label>`;

  return html`<div class="box"><h3>The blades</h3>
    <div class="set">Drones ${drones}</div>
    <div class="set">Repair at category <select data-act="repairAt">${REPAIR_AT.map((c) => html`<option value="${c}" ?selected=${c === B.repairAt} .selected=${c === B.repairAt}>${c ? `${c} or worse` : 'none'}</option>`)}</select> <small>(by rope access: by day, wind ≤ 10 m/s, dry, 15 °C or more)</small></div>
    <div class="set"><label><input type="checkbox" data-act="safe" ?checked=${B.safe} .checked=${B.safe}> erosion-safe mode: slow the rotors in heavy rain</label></div>
    <div class="pace">${B.inspected} inspected · ${B.due} repairs due · ${B.repaired} done · erosion has cost ${(B.lostMWh / 1000).toFixed(1)} GWh (${eur(B.lostEur)})</div></div>`;
}

function techsBox(V: SeasonView): View {
  const T = V.techs,
    H = T.hire;

  const offer = V.periods.length
    ? html`<div class="offers">${V.periods.map(
        (p) =>
          html`<div><small>${p.label}, €${p.rate} a day:</small> ${T.offers.map((n) => html`<button data-act="hire" data-n="${n}" data-from="${p.from}" data-to="${p.to}" title="${n} contractors on Beacon and the crew boats, ~${eur((n * p.rate * (p.to - p.from)) / 24)}">+${n}</button>`)} <button data-act="hire" data-n="0" data-boat="1" data-from="${p.from}" data-to="${p.to}" title="${T.boat.name}, a crew boat, with her team of ${T.boat.techs}: ~${eur(((T.boat.techs * p.rate + T.boat.dayRate) * (p.to - p.from)) / 24)}">${T.boat.name} + ${T.boat.techs}</button></div>`,
      )}</div>`
    : html`<div class="pace">Too late to book for this summer.</div>`;

  return html`<div class="box"><h3>The technicians</h3>
    <div class="set">${T.base} on shift; now ${T.pool}, ${T.out} out on the turbines</div>
    ${H ? html`<div class="set"><b>${H.boat ? `${T.boat.name} and ${T.boat.techs + H.came}` : H.came} contractors</b>${H.came < H.n ? ` (of ${H.n})` : ''}, ${H.fromLabel} to ${H.toLabel}, €${H.rate} a day · ${eur(H.cost)} so far${H.begun ? nothing : html` <button data-act="hire" data-n="0" data-from="${H.from}" data-to="${H.to}">cancel</button>`}</div>` : html`<div class="set">No contractors booked.</div>`}
    ${offer}
    <div class="pace">Migration nights: ${V.birds.nights} idled (${V.birds.hours.toFixed(0)} h, ${(V.birds.lostMWh / 1000).toFixed(1)} GWh)${V.birds.called.length ? ` · called: ${V.birds.called.join(', ')}` : ''}</div></div>`;
}

/** The array cables: their record, the subsea survey, rock over the shallow. */
function cablesBox(V: CablesView): View {
  const S = V.survey,
    done = S.seen === V.total;

  return html`<div class="box"><h3>The array cables</h3>
    <div class="set">${V.total} cables; ${V.marked} with a record from the build (left exposed, laid rough, repaired)</div>
    <div class="set">${done ? html`<b>surveyed</b>` : html`<label><input type="checkbox" data-act="survey" ?checked=${S.on} .checked=${S.on}> survey them</label> <small>(a survey vessel, €${(V.dayRate / 1000).toFixed(0)}k a day, Hs ≤ 2.5 m)</small>`}</div>
    <div class="set"><label><input type="checkbox" data-act="rock" ?checked=${S.rock} .checked=${S.rock}> rock over any found shallow</label> <small>(${eur(V.rockEur)} a cable)</small></div>
    <div class="pace">${S.seen} of ${V.total} seen${S.now ? ` · now the cable to ${S.now}` : ''} · ${S.shallow} shallow · ${S.rocked} rocked · ${eur(S.cost + S.rockCost)}</div></div>`;
}

/** The fleet: Beacon and Petrel by the season; Swift and Tern are the farm's own. (`winterOnly`: the
 *  first winter's game, which has no summer to charter for.) */
function fleetBox(V: FleetView, winterOnly = false): View {
  const box = (r: FleetView['rows'][number], season: 'winter' | 'summer') =>
    html`<label><input type="checkbox" data-act="charter" data-v="${r.id}" data-season="${season}" ?checked=${r.plan[season]} .checked=${r.plan[season]}> ${season}</label>`;

  const rows = V.rows.map(
    (r) =>
      html`<div class="set"><b>${r.name}</b> <small>(Hs ${r.hs} m, €${(r.dayRate / 1000).toFixed(0)}k a day)</small> ${box(r, 'winter')} ${winterOnly ? nothing : box(r, 'summer')}<div class="pace">${r.leaving ? 'going off charter' : r.on ? 'on charter' : 'off charter'} · ${r.days.toFixed(0)} days paid · ${r.from ? `a change takes effect ${r.from}` : `${r.noticeDays} days' notice`}</div></div>`,
  );

  return html`<div class="box"><h3>The fleet</h3>
    <div class="set">Swift and Tern, our own crew boats (Hs 1.5 m by day), go all year. Chartered by the season (winter: October to March):</div>
    ${rows}</div>`;
}

export function makeSeasonBoard(hud: Hud): SeasonBoard {
  const { ctx } = hud;
  const el = mount(hud.root, 'div', 'seasonBoard', 'paper modal hidden');

  const render = () => {
    const g = ctx.game(),
      V = seasonView(g);

    // (the first winter ends on 1 April: the summer's campaigns are not in it, only the cables and the fleet)
    if (g.scenario.id.endsWith('winter')) {
      draw(
        el,
        html`<div class="hd"><h2>The season board <small>the first winter, 1 October to 1 April: the summer's campaigns come after it</small></h2><span class="sp"></span><button data-act="close">Close (S)</button></div>
      <div class="cols">${cablesBox(cablesView(g))}${fleetBox(fleetView(g), true)}</div>`,
      );

      return;
    }

    draw(
      el,
      html`<div class="hd"><h2>The season board <small>1 April to 30 September · weeks across, turbines down</small></h2><span class="sp"></span><button data-act="close">Close (S)</button></div>
      <div class="cols">${serviceBox(V)}${bladesBox(V)}${techsBox(V)}${cablesBox(cablesView(g))}${fleetBox(fleetView(g))}</div>
      ${gridSvg(V)}
      <div class="key"><i class="k-svc"></i>serviced <i class="k-in"></i>under way <i class="k-cat"></i>blades seen (darker: more eroded) <i class="k-rep"></i>repaired · weeks: <i class="k-ctv"></i>crew-boat days <i class="k-sov"></i>Beacon days <i class="k-work"></i>campaign hours ✦ migration night</div>`,
    );
  };

  const dispatch = (r: { ok: boolean; why?: string }) => {
    if (!r.ok) hud.toast(r.why ?? 'not now');
    render();
  };

  el.addEventListener('change', (e) => {
    const t = closest(e, '[data-act]'),
      act = t?.dataset.act;

    if (!(t instanceof HTMLSelectElement || t instanceof HTMLInputElement)) return;

    if (act === 'start') dispatch(ctx.dispatch('setCampaign', { key: 'serviceStart', value: Number(t.value) }));
    else if (act === 'repairAt') dispatch(ctx.dispatch('setCampaign', { key: 'repairAt', value: Number(t.value) }));
    else if (act === 'charter' && t instanceof HTMLInputElement)
      dispatch(
        ctx.dispatch('setCharter', {
          vessel: t.dataset.v ?? '',
          season: t.dataset.season === 'summer' ? 'summer' : 'winter',
          on: t.checked,
        }),
      );
    else if (
      t instanceof HTMLInputElement &&
      (act === 'cheap' || act === 'fly' || act === 'safe' || act === 'survey' || act === 'rock')
    )
      dispatch(ctx.dispatch('setCampaign', { key: act === 'cheap' ? 'serviceCheap' : act, value: t.checked }));
  });

  el.addEventListener('click', (e) => {
    const t = closest(e, '[data-act]'),
      act = t?.dataset.act;

    if (act === 'close') el.classList.add('hidden');
    else if (act === 'order') {
      const o = seasonView(ctx.game()).service.order;
      dispatch(
        ctx.dispatch('setCampaign', { key: 'serviceOrder', value: ORDERS[(ORDERS.indexOf(o) + 1) % ORDERS.length] }),
      );
    } else if (act === 'hire')
      dispatch(
        ctx.dispatch('hireTechs', {
          n: Number(t?.dataset.n),
          from: Number(t?.dataset.from),
          to: Number(t?.dataset.to),
          boat: t?.dataset.boat === '1',
        }),
      );
    else {
      const id = closest(e, '[data-site]')?.dataset.site;

      if (id) {
        const s = siteReq(ctx.game(), id);
        ctx.camera.jumpTo(s.x, s.z, { dist: 900, pitch: 0.38, to3d: true });
      }
    }
  });

  let last = 0;

  return {
    toggle() {
      const open = el.classList.contains('hidden');
      el.classList.toggle('hidden', !open);

      if (open) render();
    },
    close() {
      if (el.classList.contains('hidden')) return false;
      el.classList.add('hidden');

      return true;
    },
    update() {
      const now = performance.now();

      // (open, it follows the clock now and then: not while you pick from a list)
      if (el.classList.contains('hidden') || now - last < 1500 || el.contains(document.activeElement)) return;
      last = now;
      render();
    },
  };
}
