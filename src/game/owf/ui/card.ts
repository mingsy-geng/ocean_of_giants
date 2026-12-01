// The compact unit card: 350 px, docked top right, one at a time.
//   head  the captain's portrait in its brass rim, with its rolling wheelhouse window (the horizon rolls with the
//         ship, the sky follows the hour and the weather) and the on-air light; name, yours or a contractor's, class,
//         captain, where she is; the captain's last radio line
//   body  by state: a call (what she commits to, its hours, the confidence dial, the limits now, the weakest step,
//         side effects; GO, Wait, Per lift, Look); working (the step, its progress, hours left, efficiency and why,
//         what comes next); waiting (why). The piling vessels add this pile's mitigation package, the noise at 750 m
//         against the consent's cap, the porpoises' zone and the animals near the pile.
//   foot  day rate, cargo, waiting on weather, and her standing orders (auto-go threshold, standby, night rule)
// Every change goes through a command (setManual, setThreshold, setPackage...): the card never writes the game.
import './panels/card.css';
import {
  JOBS,
  NOTICES,
  books,
  callKey,
  callPrice,
  crewDays,
  crewOf,
  crewOverdue,
  limitOf,
  needsGo,
  sequenceConfidence,
  site,
  turbineSites,
  usingPam,
  vesselOf,
  when,
  whyNot,
  within,
  wx,
  HEARING,
  MITIGATION,
  PILE,
  radiusFor,
  targetName,
} from '../queries';
import type { Crew, CurtainKind, Package, Site, Vessel } from '../../../libs/maritime/components';
import type { SimContext } from '../../../libs/maritime/context';
import type { WeatherNow } from '../../../libs/maritime/env/conditions';
import type { Standby } from '../content';
import type { Hud, Panel } from '../../../present/ui/hud';
import { closest, dataOf, eur, hrs, mount, word } from '../../../present/ui/dom';
import { draw, html, icon, join, nothing, type View } from '../../../present/ui/kit';
import { nameOf, roleOf, taskName } from './status';
import { drawWheelhouse } from './wheelhouse';
import { towCard } from './card-tow';
import { found, lookup, lower } from '../../../kernel';

const THRESHOLDS = [0.5, 0.6, 0.7, 0.8, 0.9];

const CURTAINS: readonly CurtainKind[] = ['none', 'bbc', 'dbbc'];

const STANDBY = { alongside: 'alongside', anchor: 'at anchor', dp: 'on DP', onshore: 'ashore' } satisfies Record<
  Standby,
  string
>;

export interface UnitCard extends Panel {
  readonly el: HTMLElement;
  readonly id: string | null;
  /** Open (or keep) a vessel's card; her captain answers; four quick clicks and they get short with you. */
  select(id: string, voice?: boolean): void;
  hide(): void;
}

/** A plan's step. */
type Step = Crew['plan'][number];

/** Where she is, in a few words. */
function whereText(sp: Crew, st: Step | undefined, a: Vessel): string {
  if (sp.onshore) return 'at the landfall';

  if (a.hidden) return sp.away ? 'away' : 'not on the map';

  if (a.alongside) return `alongside ${a.alongside}`;

  if (a.anchor) return 'at anchor';

  if (a.stationary) return 'jacked up';

  return sp.state === 'working' && st?.kind === 'sail' ? 'under way' : 'on DP';
}

/** Not yet on hire: yours wait for you; contractors are called up. */
function hireBody(g: SimContext, sp: Crew): View {
  if (!sp.offHire)
    return html`<div class="sec"><b>${sp.joinAt != null ? `Called up: on hire ${when(g, sp.joinAt)}` : sp.onCall ? 'On call: on hire when you order a survey' : 'Not yet on hire'}</b><br><small>${sp.joinAt != null ? 'mobilising' : 'called up when her work is near'}</small></div>`;

  const n = g.store.resource(NOTICES).find((x) => x.key === `mob:${sp.id}`),
    B = books(g);

  const ready = turbineSites(g).filter((x) => x.found === 2 && x.stage === 0).length;

  return html`<div class="sec"><b>Off hire, waiting alongside</b><br><small>${n ? n.text : sp.id === 'fiv' ? `Her work: the monopiles. ${B.stock} on the quay now.` : `Her work: the turbines. ${B.sets} sets on the quay, ${ready} foundations ready.`}</small>
          <div class="btns"><button class="go" data-c="mobilise" title="On hire from now">Mobilise</button><span class="sp"></span><small>${eur(sp.dayRate)} a day once on hire</small></div></div>`;
}

/** Your GO given, before she starts: what she waits on, and the GO to take back. */
function goGivenBody(g: SimContext, sp: Crew, st: Step, w: WeatherNow): View {
  const lim = limitOf(g, sp, st);

  return html`<div class="sec"><b>GO given: ${lower(st.label)}</b><br><small>${sp.state === 'blocked' ? sp.why : lim && !within(lim, w) ? `waits on weather: ${whyNot(lim, w)}` : 'starting'}</small>
        <div class="btns"><button data-c="cancelgo" title="Take the GO back: she waits for your call again">Withdraw GO</button></div></div>`;
}

/** At work: the step, how far, how fast, what is next. */
function workBody(sp: Crew, st: Step): View {
  const eta = sp.eta,
    left = st.kind === 'work' ? (st.hours - sp.progress) / Math.max(0.3, eta?.eta ?? 1) : null;

  const next = sp.plan[sp.i + 1];
  const f = st.kind === 'work' || st.kind === 'away' ? Math.min(1, sp.progress / st.hours) : null;

  return html`<div class="sec"><b>${st.label}</b>${left != null ? html` <small>· ${hrs(left)} left</small>` : ''}
        ${f != null ? html`<div class="bar" style="--v:${Math.round(f * 100)}%"><i></i></div>` : ''}
        ${eta && st.kind === 'work' ? html`<small>${Math.round(eta.eta * 100)}%${eta.why ? `: ${eta.why}` : ' efficiency'}</small><br>` : ''}
        ${next ? html`<small>Next: ${lower(next.label)}</small>` : ''}</div>`;
}

/** Waiting: why, and her next step. */
function idleBody(g: SimContext, sp: Crew, st: Step | undefined, w: WeatherNow): View {
  const lim = st && limitOf(g, sp, st);

  const why =
    sp.state === 'blocked'
      ? sp.why
      : st && lim && !within(lim, w)
        ? `waits on weather: ${whyNot(lim, w)}`
        : sp.why || (st ? `ready: ${lower(st.label)}` : 'standing by');

  return html`<div class="sec"><b>${why[0].toUpperCase() + why.slice(1)}</b>${st ? html`<br><small>Next: ${lower(st.label)} · ${hrs(st.hours)}</small>` : ''}</div>`;
}

/** What she carries, for the vessels that carry. */
const cargoText = (sp: Crew, a: Vessel): string =>
  lookup(
    {
      wtiv: `${sp.cargo} sets aboard`,
      fiv: `${sp.cargo} piles aboard`,
      tpj: `${sp.cargo} TPs aboard`,
      fpv: `${Math.round((a.rock ?? 0) / 1000)} kt of rock`,
      barge: `${sp.cargo} piles`,
      clv: `${sp.cargo} cable lengths`,
      eclv: `${sp.cargo} export lengths aboard`,
    },
    sp.id,
  ) ?? '';

/** Her standing orders: nights (yours) or the auto-go threshold (a contractor's), and her standby. */
const ordersOf = (sp: Crew): View[] =>
  sp.onshore
    ? []
    : [
        sp.group === 'yours' || sp.manual
          ? html`<a data-c="night" title="At night: work on (slower) or stand by until dawn">${sp.nightRule === 'work' ? 'works nights' : 'waits for dawn'}</a>`
          : html`<a data-c="thr" title="The contractor's auto-go threshold">auto ≥ ${Math.round(sp.threshold * 100)}%</a>`,
        html`<a data-c="stby" title="Standby when idle">standby ${STANDBY[sp.standby]}</a>`,
      ];

export function makeCard(hud: Hud): UnitCard {
  const { ctx } = hud;
  const el = mount(hud.root, 'aside', 'card', 'paper hidden');
  const canvas = document.createElement('canvas');
  canvas.width = 168;
  canvas.height = 200; // the wheelhouse window, at the card's size (84 x 100)
  canvas.className = 'portrait';

  let id: string | null = null,
    clicks: { id: string; t: number }[] = [],
    t = 0,
    dataT = 0;

  const toast = (s: string) => hud.toast(s);

  el.addEventListener('click', (e) => {
    const b = closest(e, '[data-c]');

    if (!b || !id) return;

    const c = dataOf(b, 'c'),
      app = ctx.app;

    if (id === 'tow') {
      // Shire: her orders come from Atlas
      if (c === 'close') {
        card.hide();
        app.select(null);
      } else if (c === 'boss') app.select('sscv');
      else if (c === 'look') app.lookAt('tow');

      return;
    }

    const g = ctx.game(),
      sp = crewOf(g, id),
      name = nameOf(g, sp),
      cmd = ctx.dispatch.bind(ctx);

    if (c === 'close') {
      card.hide();
      app.select(null);
    } else if (c === 'go') app.go(sp.id);
    else if (c === 'wait') app.wait(sp.id);
    else if (c === 'perlift') {
      const lift = g.store.resource(JOBS).granularity !== 'lift';
      cmd('setGranularity', { granularity: lift ? 'lift' : 'task' });
      toast(lift ? 'Decisions per lift: a GO for each step' : 'Decisions per task: one GO commits the task');
    } else if (c === 'look') app.lookAt(sp.id);
    else if (c === 'take') {
      cmd('setManual', { crew: sp.id, manual: !sp.manual });
      toast(
        sp.manual
          ? `${name}: your calls now`
          : `${name}: back to the contractor (auto-go at ${Math.round(sp.threshold * 100)}%)`,
      );
    } else if (c === 'thr')
      cmd('setThreshold', {
        crew: sp.id,
        threshold: THRESHOLDS[(THRESHOLDS.indexOf(sp.threshold) + 1) % THRESHOLDS.length],
      });
    else if (c === 'stby') {
      const o: Standby[] = ['alongside', 'anchor', 'dp'],
        next = o[(o.indexOf(sp.standby) + 1) % 3];

      cmd('setStandby', { crew: sp.id, standby: next });
      toast(`${name} stands by ${STANDBY[next]} when idle`);
    } else if (c === 'night') cmd('setNightRule', { crew: sp.id, rule: sp.nightRule === 'work' ? 'dawn' : 'work' });
    else if (c.startsWith('pkg:')) {
      const what = c.slice(4),
        def = !!b.dataset.def,
        pkg = def || !sp.task?.pkg ? sp.pkgDefault : sp.task.pkg;

      if (pkg) {
        const curtain = word(what.split('=')[1], CURTAINS),
          flag = word(what, ['add', 'soft', 'pam'] as const);

        const change: Partial<Package> = curtain ? { curtain } : flag ? { [flag]: !pkg[flag] } : {};

        const r = cmd('setPackage', { crew: sp.id, pkg: change, toDefault: def });

        if (!r.ok && r.why) toast(r.why);
      }
    } else if (c.startsWith('unq:')) {
      const target = c.slice(4);
      cmd('unqueue', { crew: sp.id, target });
      toast(`${name}: ${targetName(g, target)} taken off her list`);
    } else if (c === 'cancelgo') {
      cmd('withdrawGo', { crew: sp.id });
      ctx.time.acknowledge(sp.id);
      toast(`${name}: GO withdrawn; she waits`);
    } else if (c === 'mobilise') {
      const r = cmd('mobilise', { crew: sp.id });
      toast(r.ok ? `${name} is on hire: ${eur(sp.dayRate)} a day from now` : `${name}: ${r.why}`);
    } else if (c === 'pkgdef' && sp.task?.pkg) {
      cmd('packageAsDefault', { crew: sp.id });
      toast(`${name}: this package is the default from the next pile`);
    }

    data();
  });

  const card: UnitCard = {
    el,
    get id() {
      return id;
    },
    select(next, voice = true) {
      const now = performance.now();
      clicks = clicks.filter((c) => c.id === next && now - c.t < 2600);
      clicks.push({ id: next, t: now });
      const opened = id !== next || el.classList.contains('hidden');
      id = next;
      el.classList.remove('hidden');
      dataT = 0;
      data(); // (now: not the last vessel's for a quarter of a second)

      if (opened)
        el.animate(
          [
            { transform: 'translateY(-10px)', opacity: 0 },
            { transform: 'none', opacity: 1 },
          ],
          {
            duration: 200,
            easing: 'ease-out',
          },
        );

      if (voice) ctx.app.say(next, clicks.length >= 4 ? 'annoyed' : 'select');

      if (clicks.length >= 4) clicks = [];
    },
    hide() {
      el.classList.add('hidden');
      id = null;
    },
    update(dt) {
      if (!id || el.classList.contains('hidden')) return;
      t += dt;
      drawWheelhouse(canvas, ctx, id, t);
      dataT += dt;

      if (dataT > 0.25) {
        dataT = 0;
        data();
      }
    },
  };

  // (the wheelhouse's canvas is a value in the card's template: drawn once, kept across redraws)
  function show(view: View): void {
    draw(el, view);
  }

  // ---- the data ----
  function data(): void {
    if (!id) return;
    const g = ctx.game();

    if (id === 'tow') {
      show(towCard(g, ctx.app, canvas));

      return;
    }

    const sp = crewOf(g, id),
      app = ctx.app,
      cap = app.captains[sp.id],
      st = sp.plan[sp.i],
      w = wx(g),
      a = vesselOf(g, sp);

    const yours = sp.manual,
      where = whereText(sp, st, a),
      call = sp.manual && needsGo(g, sp);

    let body: View =
      !sp.onHire && !sp.finished
        ? hireBody(g, sp)
        : sp.finished && !sp.onHire
          ? html`<div class="sec"><b>Off hire: her work is done</b></div>`
          : sp.manual && sp.committed && sp.state !== 'working' && st?.critical
            ? goGivenBody(g, sp, st, w)
            : call
              ? callBody(g, sp)
              : sp.state === 'working' && st
                ? workBody(sp, st)
                : idleBody(g, sp, st, w);

    if (sp.pkgDefault && (sp.task?.pkg || sp.state !== 'done')) body = html`${body}${packageBody(g, sp)}`;

    const cargo = cargoText(sp, a),
      orders = ordersOf(sp);

    show(html`<div class="head">${canvas}<div class="who">
        <h3>${nameOf(g, sp)} <span class="badge ${yours ? '' : 'c'}" data-c="take" title="${yours ? 'Hand back to the contractor' : 'Take over: your calls'}">${yours ? '◆ yours' : sp.group === 'ops' ? '▸ Ops desk' : '◇ contractor'}</span><span class="x" data-c="close" title="Close (Esc)">${icon('close')}</span></h3>
        <div class="sub">${roleOf(g, sp)}${cap ? ` · ${cap.name.replace('Captain', 'Capt.')}` : ''} · ${where}</div>
        <div class="radio">${app.lastLine[sp.id] ? `“${app.lastLine[sp.id]}”` : ''}</div></div></div>
      ${body}${queueBody(g, sp)}
      <div class="nums"><span>${eur(sp.dayRate)}/day${sp.onHire ? '' : ' · off hire'}</span>${enduranceSpan(g, sp)}${cargo ? html`<span>${cargo}</span>` : ''}<span>WOW ${Math.round(sp.stats.wow)} h</span><span>so far ${eur(sp.stats.cost)}</span><span class="r">${join(orders, ' · ')}</span></div>`);
  }

  // Her list: the sites (or cables) you have queued for her, in order; each can be taken off.
  function queueBody(g: SimContext, sp: Crew): View {
    if (!sp.queue.length) return nothing;

    return html`<div class="sec queue"><small style="font-weight:700;letter-spacing:.06em;color:var(--ink)">YOUR LIST</small>
      ${join(
        sp.queue.map(
          (tg, i) =>
            html`<span class="qi">${i ? 'then' : 'next'} <b>${targetName(g, tg)}</b> <a data-c="unq:${tg}" title="Take it off her list">${icon('remove')}</a></span>`,
        ),
        ' ',
      )}
      <br><small>Right-click a site for its jobs: Next, or Queue (shift-right-click queues it for her)</small></div>`;
  }

  // Fuel, stores and how long her crew has been aboard: amber when low or due, red when out or overdue.
  function enduranceSpan(g: SimContext, sp: Crew): View {
    if (sp.onshore || !sp.onHire || sp.role === 'ctv') return nothing;

    const E = g.content.rules.endurance,
      d = crewDays(g, sp),
      st = sp.stores * E.stores_d;

    const cls = (bad: boolean, warn: boolean) => (bad ? 'no' : warn ? 'warnc' : '');

    return html`<span class="${cls(sp.fuel <= E.fuel_reserve * 0.5, sp.fuel <= E.fuel_reserve)}" title="Fuel aboard: she bunkers at ${Math.round(E.fuel_reserve * 100)}%">fuel ${Math.round(sp.fuel * 100)}%</span><span class="${cls(st < 1, st < E.call_ahead_d + 1)}" title="Food and water aboard">stores ${Math.round(st)} d</span><span class="${cls(crewOverdue(g, sp), d >= E.crew_rotation_d - E.call_ahead_d)}" title="Days her crew has been aboard: they change every ${E.crew_rotation_d} days (in port, or by crew boat)">crew ${Math.floor(d)}/${E.crew_rotation_d} d</span>`;
  }

  function callBody(g: SimContext, sp: Crew): View {
    const st = sp.plan[sp.i],
      c = sequenceConfidence(g, sp),
      w = wx(g),
      lim = limitOf(g, sp, st);

    const steps = (g.store.resource(JOBS).granularity === 'lift' ? [st] : sp.plan.slice(sp.i)).filter(
      (x) => x.kind !== 'sail',
    );

    const hours = c.end - g.t,
      task = taskName(g, sp);

    const col = c.p >= 0.7 ? 'var(--x-4e9e57)' : c.p >= 0.4 ? 'var(--highlight-2)' : 'var(--x-b8432c)';

    const r = 21,
      an = 2 * Math.PI * c.p,
      x = Math.sin(an) * r,
      y = -Math.cos(an) * r;

    const dial = html`<svg class="dial" viewBox="-26 -26 52 52"><circle r="21" fill="var(--x-fbf4e8)" stroke="var(--ink)" stroke-width="2"/><path d="M0 -21 A21 21 0 ${c.p > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}" fill="none" stroke="${col}" stroke-width="6"/><text y="5" text-anchor="middle" font-family="var(--font-number)" font-weight="800" font-size="14" fill="var(--ink)">${Math.round(c.p * 100)}%</text></svg>`;

    const now = lim
      ? [
          lim.wind != null ? `wind ${w.hook.toFixed(1)} / ${lim.wind}` : '',
          lim.hs != null ? `Hs ${w.hs.toFixed(1)} / ${lim.hs}` : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : 'no weather limit';

    const wk = c.weakest,
      wfc = wk && g.weather.forecast(wk.start + wk.hours / 2, g.t),
      wst = wk && sp.plan.find((s) => s.label === wk.label),
      wl = wst && limitOf(g, sp, wst);

    const weak =
      wk && wfc && wl
        ? html`Weakest: <b>${wk.short || wk.label}</b>, ${when(g, wk.start)}, ${wl.wind != null ? `wind ${wfc.hook.toFixed(1)} vs ${wl.wind}` : `Hs ${wfc.hs.toFixed(1)} vs ${wl.hs}`} (${Math.round(wk.p * 100)}%)`
        : '';

    const at = st.site ? site(g, st.site) : undefined;
    const stop = steps.some((s) => s.stopsNeighbour) && at ? neighbourNote(g, sp, at) : '';

    const holds = ctx.time.holdsClock ? 'CALL · HOLDS THE CLOCK' : 'CALL · THE CLOCK RUNS ON';

    return html`<div class="sec"><div class="what"><em>${holds}</em>${task[0].toUpperCase() + task.slice(1)} · ${hrs(hours)} <small>${steps
      .map((s) => s.short || s.id)
      .filter((v, i, l) => l.indexOf(v) === i)
      .slice(0, 6)
      .join(', ')}</small></div>
      <div class="dialrow">${dial}<div class="lim">Now <span class="${within(lim, w) ? 'ok' : 'no'}">${within(lim, w) ? '✓' : '✗'}</span> ${now}<br>${weak}<br><small>${stop}</small></div></div>
      ${ctx.app.mode === 'command' ? priceBody(g, sp) : ''}
      <div class="btns"><button class="go" data-c="go" title="GO (G)">GO</button><button data-c="wait" title="Wait (W): the clock runs on">Wait</button>
      <button data-c="perlift" class="${g.store.resource(JOBS).granularity === 'lift' ? 'on' : ''}" title="One GO per step instead of per task">Per lift</button><span class="sp"></span><button data-c="look" title="Look (L)">Look <span class="k">L</span></button></div></div>`;
  }

  /**
   * Both sides of the call priced: GO now and what an abort would cost, against waiting for
   * the next window and what the wait costs, her and those waiting on her. Cached per call and forecast issue.
   */
  let priceKey = '',
    priceView: View = nothing;

  function priceBody(g: SimContext, sp: Crew): View {
    const key = `${sp.id}|${callKey(sp)}|${g.weather.issued}|${Math.floor(g.t)}`;

    if (key === priceKey) return priceView;

    const P = callPrice(g, sp, 0.7),
      k = (x: number) => `€${(x / 1000).toFixed(1)}k`;

    const go = html`<b>GO now</b> at ${Math.round(P.p * 100)}%${P.lostIfAbort > 0 && P.p < 1 ? `: if it aborts, ${hrs(P.lostIfAbort)} lost (risk ~${P.goRisk < 1000 ? 'under €1k' : eur(P.goRisk)})` : ''}`;

    const wait = P.next
      ? html`<b>Wait</b> for 70%: ${when(g, P.next.start)} (in ${hrs(P.next.start - g.t)}, ${Math.round(P.next.p * 100)}%) costs ~<b>${eur(P.waitCost ?? 0)}</b>`
      : P.p >= 0.7
        ? html`<b>Wait</b>: ${k(P.burnAll)} an hour${P.behind.length ? ', with those waiting on her' : ''}`
        : html`<b>Wait</b>: no 70% window in the next 4 days`;

    const behind = P.behind.length
      ? html`<br><small>Waiting on her: ${P.behind.map((b) => `${b.name} (${b.why.replace(/^waits for /, '')})`).join(', ')} · ${k(P.burnAll)}/h in all</small>`
      : html`<br><small>She costs ${k(P.burn)}/h; no one waits on her.</small>`;

    priceKey = key;
    priceView = html`<div class="price">${go}<br>${wait}${behind}</div>`;

    return priceView;
  }

  function neighbourNote(g: SimContext, sp: Crew, s: Site): string {
    const a = vesselOf(g, sp),
      n = turbineSites(g)
        .filter((x) => x !== s && x.live && !x.fault && Math.hypot(x.x - s.x, x.z - s.z) < 480)
        .sort((p, q) => Math.hypot(p.x - a.pos.x, p.z - a.pos.z) - Math.hypot(q.x - a.pos.x, q.z - a.pos.z))[0];

    return n ? `Stops ${n.name} during the lifts (−${(n.p ?? 0).toFixed(1)} MW now)` : '';
  }

  // The mitigation package: this pile's (until the hammer starts) and what it buys.
  function packageBody(g: SimContext, sp: Crew): View {
    const R = g.content.rules,
      task = sp.task,
      pkg = found(task?.pkg ?? sp.pkgDefault, `${sp.id}'s mitigation package`),
      s = task?.site ? site(g, task.site) : undefined,
      def = !task?.pkg;

    const base = sp.id === 'sscv' ? R.jackets.sel750 : PILE.sel750,
      mit = MITIGATION[pkg.curtain].dB,
      at750 = base - mit,
      cap = R.consent.noise_cap_db;

    const zone = radiusFor({ sel750: base, mit }, HEARING.vhf.disturb) / 1000;

    const C = R.costs,
      cost = (C.curtain[pkg.curtain] ?? 0) + (pkg.add ? C.add : 0);

    const chip = (k: string, label: string, on: boolean) =>
      html`<span data-c="pkg:${k}" data-def=${def ? '1' : nothing} class="${on ? 'on' : ''}">${label}</span>`;

    let near = '';

    if (s) {
      const m = g.marine,
        groups = m
          .groups()
          .filter((gr) => g.content.species[gr.sp]?.mammal && Math.hypot(gr.pos.x - s.x, gr.pos.z - s.z) * g.K < 15000)
          .map((gr) => ({ gr, d: (Math.hypot(gr.pos.x - s.x, gr.pos.z - s.z) * g.K) / 1000 }))
          .sort((p, q) => p.d - q.d)
          .slice(0, 2);

      near = groups.length
        ? groups
            .map(
              ({ gr, d }) =>
                `${m.visibleN(gr)} ${g.content.species[gr.sp].label.toLowerCase()} ${d.toFixed(1)} km${gr.fear ? ' (fleeing)' : ''}`,
            )
            .join(' · ')
        : 'no marine mammals within 15 km';
    }

    const pam = usingPam(g, sp) ? ' · PAM on watch' : '';

    return html`<div class="sec"><small style="font-weight:700;letter-spacing:.06em;color:var(--ink)">MITIGATION PACKAGE · ${def ? 'default' : `this ${sp.id === 'sscv' ? 'jacket' : 'pile'}`}</small>
      <div class="chips">${chip('curtain=none', 'no curtain', pkg.curtain === 'none')}${chip('curtain=bbc', 'single', pkg.curtain === 'bbc')}${chip('curtain=dbbc', 'double curtain', pkg.curtain === 'dbbc')}
        ${chip('add', 'deterrent', pkg.add)}${chip('soft', 'soft start', pkg.soft)}${chip('pam', 'PAM (night)', pkg.pam)}</div>
      <div class="lim" style="margin-top:5px">${at750} dB at 750 m · cap ${cap} <span class="${at750 <= cap ? 'ok' : 'no'}">${at750 <= cap ? '✓' : '✗ breach'}</span> · porpoises out to <b>${zone.toFixed(1)} km</b><br>
        ${s ? html`Near ${s.name}: ${near}<br>` : ''}<small>${eur(cost)} a ${sp.id === 'sscv' ? 'jacket' : 'pile'}${pam}${!def ? html` · <a data-c="pkgdef">make it the default</a>` : ''}</small></div></div>`;
  }

  return card;
}
