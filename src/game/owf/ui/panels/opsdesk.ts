// The Ops desk, on the left above the Control
// Room, in three pages:
//   Desk     the standing orders, click to change each: the resets before a team, repeat trips (a team, or reset
//            blind), the minors (bundle them, or send at once), below zero (stop the farm, or run on), the storyteller;
//            each with what it did this year (RollerCoaster Tycoon's lesson: policy plus visible consequence); the work
//            orders, the most at stake first (click one to look at its turbine); the boats' runs and the jack-up
//   Health   the condition monitoring (fitted or not, its sensitivity) and what it caught; the warnings
//            open, each with what you can do: inspect, plan the exchange, derate, watch; the last ones closed
//   Stores   the jack-up: when the desk books her, the large jobs waiting; the spares on the shelf, on
//            order, and how many to keep
import './opsdesk.css';
import {
  STORIES,
  crisesReport,
  safetyReport,
  type SafetyReport,
  crisisLines,
  deskView,
  healthView,
  opsRevision,
  siteReq,
  storesView,
  storyOf,
  type CrisesReport,
  type DeskView,
  type HealthView,
  type OrderRow,
  type StoresView,
  type WarningAct,
  type WarningRow,
} from '../../queries';
import type { DeskOrders, StoryName } from '../../content';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { byId, closest, eur, eurHour, hrs, mount, setText } from '../../../../present/ui/dom';
import { draw, html, icon, nothing, type View } from '../../../../present/ui/kit';
import { stretch } from '../../operate/books';

/** Each standing order's choices, in the order a click cycles them. */
type Setting = [keyof DeskOrders, number | boolean];

const CHOICES: { key: keyof DeskOrders; label: string; values: { v: Setting[]; text: string }[] }[] = [
  {
    key: 'resets',
    label: 'Trips',
    values: [
      { v: [['resets', 2]], text: 'reset from shore twice, then a team' },
      { v: [['resets', 3]], text: 'reset three times, then a team' },
      { v: [['resets', 1]], text: 'reset once, then a team' },
    ],
  },
  {
    key: 'blind',
    label: 'Repeat trips',
    values: [
      { v: [['blind', false]], text: 'the third in a day: send a team' },
      { v: [['blind', true]], text: 'the third in a day: reset it blind' },
    ],
  },
  {
    key: 'bundleCount',
    label: 'Minors',
    values: [
      {
        v: [
          ['bundleCount', 3],
          ['bundleDays', 7],
        ],
        text: 'bundle: three on a turbine, or a week',
      },
      {
        v: [
          ['bundleCount', 5],
          ['bundleDays', 14],
        ],
        text: 'bundle: five, or two weeks',
      },
      {
        v: [
          ['bundleCount', 1],
          ['bundleDays', 0],
        ],
        text: 'send a team for each at once',
      },
    ],
  },
  {
    key: 'curtail',
    label: 'Below zero',
    values: [
      { v: [['curtail', true]], text: 'stop the farm (the contract pays nothing then)' },
      { v: [['curtail', false]], text: 'run on, and pay to export' },
    ],
  },
  // the crises
  {
    key: 'strikeInspect',
    label: 'Lightning',
    values: [
      { v: [['strikeInspect', true]], text: 'a struck turbine waits for a team to look' },
      { v: [['strikeInspect', false]], text: 'restart a struck turbine blind' },
    ],
  },
  {
    key: 'stormRide',
    label: 'Storms',
    values: [
      { v: [['stormRide', true]], text: 'Beacon rides them out to 6 m' },
      { v: [['stormRide', false]], text: 'Beacon goes in at 4.5 m' },
    ],
  },
  {
    key: 'cableOwn',
    label: 'Cable faults',
    values: [
      { v: [['cableOwn', true]], text: 'our own spread: ten days, dear' },
      { v: [['cableOwn', false]], text: 'the insurer’s: a month, the deductible' },
    ],
  },
  {
    key: 'margin',
    label: 'Transfers',
    values: [
      { v: [['margin', false]], text: 'to the boat’s limit' },
      { v: [['margin', true]], text: 'to 90% of it: a margin' },
    ],
  },
  {
    key: 'ladders',
    label: 'Ladders',
    values: [
      { v: [['ladders', false]], text: 'teams go straight to work' },
      { v: [['ladders', true]], text: 'clean a fouled one first (~90 min)' },
    ],
  },
];

/** The jack-up's booking order (the Stores page). */
const BOOKING: { v: Setting[]; text: string }[] = [
  {
    v: [
      ['jackupBatch', 1],
      ['jackupDays', 0],
    ],
    text: 'book her at once for each',
  },
  {
    v: [
      ['jackupBatch', 2],
      ['jackupDays', 21],
    ],
    text: 'when two wait, or the first three weeks',
  },
  {
    v: [
      ['jackupBatch', 3],
      ['jackupDays', 42],
    ],
    text: 'when three wait, or the first six weeks',
  },
];

const STORY_TEXT: Record<StoryName, string> = {
  gentle: 'gentle: fewer faults, spaced out',
  steady: 'steady: the real rates',
  hard: 'hard: an unlucky farm',
};

const matches = (o: DeskOrders, v: Setting[]) => v.every(([k, x]) => o[k] === x);

/** What each order did, in a line. */
function did(V: DeskView, key: keyof DeskOrders, C: CrisesReport, Z: SafetyReport, span: string): string {
  const S = V.stats,
    pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '—');

  if (key === 'resets')
    return `${S.resetsOk} of ${S.trips} reset from shore (${pct(S.resetsOk, S.trips)}); ${S.toTeam} needed a team`;

  if (key === 'blind')
    return `${count(S.repeats, 'repeat trip')}${S.blind || S.blindDamage ? `; ${S.blind} reset blind, ${S.blindDamage} did damage` : ''}`;

  if (key === 'bundleCount')
    return `${S.bundled} done on another's visit; ${S.minorsStopped} stopped their turbine waiting`;

  if (key === 'strikeInspect')
    return `${count(C.strikes, 'strike')}, ${C.strikeDamage} damaged a blade${C.worse ? `; ${C.worse} grew into an exchange` : ''}`;

  if (key === 'stormRide')
    // (in port or ridden out, as the order and each storm went)
    return `${count(C.storms, 'storm')}: ${count(Math.round(C.shelterH / 24), 'day')} in port, ${C.roughH.toFixed(0)} h ridden out`;

  if (key === 'margin')
    return `${count(Z.near, 'near miss', 'near misses')} (${Z.by.transfer} at a transfer, ${Z.by.late} a late pick-up); ${Z.incidents.length} incident${Z.incidents.length === 1 ? '' : 's'}`;

  if (key === 'ladders')
    return `${Z.cleaned} ladders cleaned; ${Z.fouled} of ${Z.ladders} fouled now; ${count(Z.by.ladder, 'near miss', 'near misses')} on one`;

  if (key === 'cableOwn')
    return `${count(C.cableFaults, 'cable fault')} (€${(C.repairCost / 1e6).toFixed(1)}M); ${C.exportFaults} on the export (the OFTO's)`;

  return `${V.curtailedH.toFixed(0)} h below zero this ${span}`;
}

/** "1 storm", "3 storms". */
/** A count and its noun, singular or plural. */
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

const STAGE_CLASS: Record<OrderRow['stage'], string> = {
  reset: 'reset',
  waiting: 'wait',
  planned: 'plan',
  work: 'work',
  jackup: 'jack',
};

function rowView(r: OrderRow): View {
  const loss =
    r.lostPerHour > 0 ? html`<b class="loss">${eurHour(r.lostPerHour)}</b>` : r.stops ? '' : html`<i>runs</i>`;

  return html`<tr data-site="${r.site}" class="${STAGE_CLASS[r.stage]}"><td class="t">${r.name}</td><td><b>${r.label}</b> · ${r.kind}<div class="st">${r.state}</div></td><td class="n">${r.cls === 'reset' ? '' : hrs(r.left)}</td><td class="n">${loss}</td></tr>`;
}

const PAGES = ['desk', 'health', 'stores'] as const;

type Page = (typeof PAGES)[number];

const WARNING_ACTS: readonly WarningAct[] = ['inspect', 'exchange', 'derate', 'undoDerate', 'watch'];

function warningView(w: WarningRow): View {
  const tag = `${w.source === 'cms' ? 'monitoring' : w.source === 'service' ? 'the service' : 'SCADA'}, ${w.ageDays < 1 ? 'today' : `${Math.floor(w.ageDays)} d ago`}`,
    open = w.state === 'open' || w.state === 'confirmed by an inspection',
    b = (act: string, label: string, title: string, on = false) =>
      html`<button data-act="warn" data-w="${w.id}" data-do="${act}" class="${on ? 'on' : ''}" title="${title}">${label}</button>`;

  return html`<div class="warn ${w.confirmed ? 'conf' : ''}" data-site="${w.site}"><b>${w.name}</b> ${w.part} <small>${tag}</small>
    <div class="fc">${w.forecast}${w.confirmed ? html` · <b>confirmed</b>` : ''}${w.derated ? ' · derated' : ''}${w.watch ? ' · watching' : ''}</div>
    ${open ? '' : html`<div class="st">${w.state}</div>`}
    <div class="acts">${open ? html`${w.confirmed ? '' : b('inspect', 'Inspect', 'A team looks: it finds the truth')}${b('exchange', 'Exchange', w.large ? 'Change it before it fails: a jack-up job, the turbine running until she comes' : 'Change it before it fails: a team, the turbine running until then')}` : ''}${b(w.derated ? 'undoDerate' : 'derate', w.derated ? 'Full power' : 'Derate', 'Cap its power to slow the wear (and lose output)', w.derated)}${w.watch ? '' : b('watch', 'Watch', 'Run it and watch: no more reminders')}</div></div>`;
}

function healthPage(H: HealthView, span: string): View {
  const S = H.stats;

  return html`<div class="sec">The monitoring</div>
    <div class="ord"><button data-act="cms" title="Click to change"><b>Condition monitoring</b> ${H.cms ? `fitted (${eur(H.costYear)} a year)` : 'not fitted: SCADA only'}</button></div>
    ${H.cms ? html`<div class="ord"><button data-act="sens" title="Click to change"><b>Sensitivity</b> ${H.label}</button></div>` : ''}
    <div class="did">this ${span}: ${S.right} right, ${S.false} false, ${S.missed} missed; ${S.inspections} inspected, ${S.exchanges} exchanged before failing, ${S.secondary} with secondary damage${H.derated ? `; ${H.derated} derated now` : ''}</div>
    <div class="sec">Warnings <small>${H.open.length} open</small></div>
    ${H.open.length ? H.open.map(warningView) : html`<div class="more">None: nothing the monitoring can see.</div>`}
    ${H.closed.length ? html`<div class="sec">Closed</div>${H.closed.map((w) => html`<div class="closed" data-site="${w.site}"><b>${w.name}</b> ${w.part}: ${w.end} <span class="${w.outcome === 'right' ? 'ok' : 'no'}">${w.outcome === 'right' ? 'right' : 'false'}</span></div>`)}` : ''}`;
}

function storesPage(V: StoresView, o: DeskOrders, span: string): View {
  const cur = BOOKING.find((x) => matches(o, x.v)) ?? BOOKING[0];

  return html`<div class="sec">The jack-up</div>
    <div class="boat jack">${V.jackup ?? 'not on charter'}</div>
    <div class="ord"><button data-act="booking" title="Click to change"><b>Booking</b> ${cur.text}</button></div>
    ${V.waiting.length ? html`<table><tbody>${V.waiting.map((w) => html`<tr data-site="${w.site}"><td class="t">${w.name}</td><td>${w.kind}${w.planned ? ' (planned)' : ''}<div class="st">${w.part ? `its part due ${w.part}` : 'its part in'} · ${Math.floor(w.ageDays)} d waiting</div></td></tr>`)}</tbody></table>` : ''}
    ${V.ready && !V.jackup?.startsWith('Osprey booked') ? html`<button data-act="book" class="bookb" title="Book her now for the jobs whose parts will be in">Book her now (${V.ready})</button>` : ''}
    <div class="sec">Spares <small>${eur(V.holdYear)} a year to keep</small></div>
    <table class="shelf"><tr><th></th><th>shelf</th><th>on order</th><th>keep</th></tr>${V.shelf.map(
      (r) =>
        html`<tr><td>${r.label}<div class="st">${r.leadDays} days to get one · ${eur(r.holdYear)} a year each</div></td><td class="n">${r.stock}</td><td class="n">${r.incoming}${r.next ? html`<div class="st">${r.next}</div>` : ''}</td><td class="n keep"><button data-act="spare" data-part="${r.key}" data-n="${r.target - 1}" ?disabled=${!r.target}>−</button> ${r.target} <button data-act="spare" data-part="${r.key}" data-n="${r.target + 1}">+</button></td></tr>`,
    )}</table>
    <div class="did">${count(Math.round(V.stats.partWaitDays), 'day')} large jobs waited for parts this ${span}; ${count(V.stats.kitWaits, 'small job')} waited for a kit</div>`;
}

export interface OpsDesk extends Panel {
  toggleFold(): void;
}

export function makeOpsDesk(hud: Hud): OpsDesk {
  const { ctx } = hud;
  const el = mount(hud.root, 'section', 'opsDesk', 'paper');

  let folded = false,
    page: Page = 'desk',
    last = 0,
    lastKey = '';

  draw(
    el,
    html`<h3><a class="fold" data-act="fold" title="Fold the desk">${icon('fold')}</a>Ops desk <small id="odSum"></small></h3>
    <div class="tabs"><button data-act="page" data-page="desk" class="on">Desk</button><button data-act="page" data-page="health">Health <span id="odWarn"></span></button><button data-act="page" data-page="stores">Stores</button></div>
    <div class="body"><div id="odDesk"><div class="sec">Standing orders <small>click to change</small></div><div id="odOrders"></div>
    <div class="sec">Work orders <small id="odCount"></small></div><div id="odRows" class="rows"></div>
    <div class="sec">The boats</div><div id="odBoats"></div></div><div id="odPage"></div></div>`,
  );

  el.addEventListener('click', (e) => {
    const t = closest(e, '[data-act]'),
      act = t?.dataset.act;

    if (act === 'fold') {
      folded = !folded;
      el.classList.toggle('folded', folded);
      lastKey = '';

      return;
    }

    if (act === 'page') {
      page = PAGES.find((p) => p === t?.dataset.page) ?? 'desk';
      el.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b === t));
      lastKey = '';

      return;
    }

    const g = ctx.game();

    if (act === 'story') {
      const i = STORIES.indexOf(storyOf(g).name),
        name = STORIES[(i + 1) % STORIES.length];

      ctx.dispatch('setStoryteller', { name });
      hud.toast(`The storyteller: ${STORY_TEXT[name]}`);
    } else if (act === 'warn') {
      const what = WARNING_ACTS.find((x) => x === t?.dataset.do),
        r = what ? ctx.dispatch('warning', { id: t?.dataset.w ?? '', act: what }) : null;

      if (r && !r.ok) hud.toast(r.why ?? 'not now');
    } else if (act === 'cms') ctx.dispatch('setMonitoring', { cms: !healthView(g).cms });
    else if (act === 'sens')
      ctx.dispatch('setMonitoring', {
        sensitivity: healthView(g).sensitivity === 'calibrated' ? 'sensitive' : 'calibrated',
      });
    else if (act === 'booking') {
      const o = deskView(g).orders,
        i = BOOKING.findIndex((x) => matches(o, x.v)),
        next = BOOKING[(i + 1) % BOOKING.length];

      for (const [key, value] of next.v) ctx.dispatch('setDeskOrder', { key, value });
      hud.toast(`The jack-up: ${next.text}`);
    } else if (act === 'book') {
      const r = ctx.dispatch('bookJackup', {});

      if (!r.ok) hud.toast(r.why ?? 'not now');
    } else if (act === 'spare') ctx.dispatch('setSpares', { part: t?.dataset.part ?? '', n: Number(t?.dataset.n) });

    if (act && act !== 'order') {
      lastKey = '';

      return;
    }

    if (act === 'order') {
      const C = CHOICES.find((c) => c.key === t?.dataset.key);

      if (!C) return;

      const o = deskView(ctx.game()).orders,
        i = C.values.findIndex((x) => matches(o, x.v)),
        next = C.values[(i + 1) % C.values.length];

      for (const [key, value] of next.v) ctx.dispatch('setDeskOrder', { key, value });
      hud.toast(`${C.label}: ${next.text}`);
      lastKey = '';

      return;
    }

    const id = closest(e, '[data-site]')?.dataset.site;

    if (id) {
      const s = siteReq(ctx.game(), id);
      ctx.camera.jumpTo(s.x, s.z, { dist: 900, pitch: 0.38, to3d: true });
    }
  });

  return {
    toggleFold() {
      folded = !folded;
      el.classList.toggle('folded', folded);
    },
    update() {
      const now = performance.now(),
        g = ctx.game(),
        span = stretch(g.scenario.id), // (the year, or a season's scenario's summer or winter)
        key = `${Math.floor(g.t * 4)}:${folded}:${opsRevision(g)}`;

      // (a click cleared lastKey: drawn now, not on the next throttle tick)
      if (key === lastKey || (lastKey && now - last < 300)) return;
      lastKey = key;
      last = now;

      const V = deskView(g),
        down = V.rows.filter((r) => r.stops).length;

      setText('odSum', `${down} down · ${V.rows.length - down} running on`);
      const H = healthView(g);
      draw(byId('odWarn'), H.open.length ? html`<b class="nw">${H.open.length}</b>` : nothing);

      if (folded) return;
      byId('odDesk').style.display = page === 'desk' ? '' : 'none';
      draw(
        byId('odPage'),
        page === 'health'
          ? healthPage(H, span)
          : page === 'stores'
            ? storesPage(storesView(g), V.orders, span)
            : nothing,
      );

      if (page !== 'desk') return;

      const CR = crisesReport(g),
        SR = safetyReport(g);

      draw(
        byId('odOrders'),
        html`${CHOICES.map((C) => {
          const cur = C.values.find((x) => matches(V.orders, x.v)) ?? C.values[0];

          return html`<div class="ord"><button data-act="order" data-key="${C.key}" title="Click to change"><b>${C.label}</b> ${cur.text}</button><div class="did">${did(V, C.key, CR, SR, span)}</div></div>`;
        })}<div class="ord"><button data-act="story" title="The storyteller decides when the faults come (the rates set how many)"><b>Storyteller</b> ${STORY_TEXT[storyOf(g).name]}</button></div>`,
      );

      // (the annual service's orders as one line: the season board has them, turbine by turbine)
      const rows = V.rows.filter((r) => r.cls !== 'service'),
        service = V.rows.length - rows.length,
        svc = service
          ? html`<div class="more">and the annual service: ${service} turbine${service > 1 ? 's' : ''} to go (the season board, S)</div>`
          : '';

      setText('odCount', `${rows.length} open, the most at stake first`);
      draw(
        byId('odRows'),
        rows.length
          ? html`<table><tbody>${rows.slice(0, 12).map(rowView)}</tbody></table>${rows.length > 12 ? html`<div class="more">and ${rows.length - 12} more</div>` : ''}${svc}`
          : html`<div class="more">None: every turbine is running.</div>${svc}`,
      );

      // the crises in hand, above the boats they keep busy
      draw(
        byId('odBoats'),
        html`${crisisLines(g).map(
          (x) => html`<div class="crisis ${x.tone}">${x.text}</div>`,
        )}${V.boats.map((b) => html`<div class="boat"><b>${b.name}</b> ${b.line}</div>`)}${V.jackup ? html`<div class="boat jack"><b>Jack-up</b> ${V.jackup}</div>` : ''}`,
      );
    },
  };
}
