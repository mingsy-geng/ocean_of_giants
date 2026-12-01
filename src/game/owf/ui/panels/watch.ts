// The planning table, the watch running, and the handover report.
//   planning  the board's place: the forecast fan (Hs and wind at hook height, nights) over the watch and a day past
//             it; a row per crew with her orders (work or stand down, her GO floor, from when) and her bars as those
//             orders give them, each critical one with its confidence, flagged where it falls under her floor
//   running   a strip under the ribbon: the watch's hours left
//   handover  the report: per crew, her plan over what she did; work planned against done, weather and waiting lost;
//             the sea as forecast at signing against the sea that came
import './watch.css';
import { burnRate, callKey, crewOf, inPlay, nights, vesselOf, weatherRows, when } from '../../queries';
import { plannedBars } from '../watch-plan';
import type { Bar } from '../../queries';
import type { Crew } from '../../../../libs/maritime/components';
import type { SimContext } from '../../../../libs/maritime/context';
import type { WatchOrder, WatchReport } from '../../../../present/ui/context';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { closest, eur, hrs, mount, pct } from '../../../../present/ui/dom';
import { draw, html, icon, join, nothing, svg, type View } from '../../../../present/ui/kit';
import { crewStatus, nameOf } from '../status';
import { found } from '../../../../kernel';

/** The timeline's width (px) and how many hours it shows: the watch and a day past it. */
const TW = 870,
  SPAN = 36;

const BAR_FILL = {
  work: 'var(--green)',
  marg: 'var(--sun)',
  nogo: 'url(#wnogo)',
  transit: 'color-mix(in srgb, var(--ink) 35%, transparent)',
  away: 'color-mix(in srgb, var(--accent-2) 35%, transparent)',
  standby: 'none',
} satisfies Record<Bar['type'], string>;

const SEG_FILL = {
  work: 'var(--green)',
  transit: 'color-mix(in srgb, var(--ink) 35%, transparent)',
  away: 'color-mix(in srgb, var(--accent-2) 35%, transparent)',
  wait: 'color-mix(in srgb, var(--ink-muted) 45%, transparent)',
  stby: 'color-mix(in srgb, var(--accent-2) 25%, transparent)',
  call: 'var(--sun)',
} satisfies Record<string, string>;

/** The SVG pattern for no-go bars, once per document. */
const DEFS = html`<svg width="0" height="0" style="position:absolute"><defs><pattern id="wnogo" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--x-fbe7df)"/><rect width="2.5" height="6" fill="var(--red)"/></pattern><pattern id="wfloor" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="1.6" height="5" fill="var(--ink)" opacity=".45"/></pattern></defs></svg>`;

/** A drawn part kept by the key of what it shows (redrawn only when that changes). */
interface Drawn {
  key: string;
  view: View;
}

/** The planning table folds to its header line (its ▾, or B) to see the sea while planning. */
export interface WatchPanel extends Panel {
  toggleFold(): void;
}

export function makeWatch(hud: Hud): WatchPanel {
  const { ctx } = hud;
  draw(mount(hud.root, 'div', '', 'watchdefs'), DEFS);
  const plan = mount(hud.root, 'div', 'watchplan', 'paper hidden');
  const run = mount(hud.root, 'div', 'watchrun', 'paper hidden');
  const rep = mount(hud.root, 'div', 'watchreport', 'paper modal hidden');
  const rows = new Map<string, Drawn>();
  let head: Drawn = { key: '', view: nothing };

  plan.addEventListener('click', (e) => {
    const W = ctx.app.watch,
      b = closest(e, '[data-w]');

    if (!W || !b) return;

    const id = b.dataset.id ?? '',
      o = W.plan[id];

    switch (b.dataset.w) {
      case 'work':
        W.set(id, { work: true });
        break;
      case 'down':
        W.set(id, { work: false });
        break;
      case 'floor-':
        W.set(id, { goAt: (o?.goAt ?? 0.6) - 0.05 });
        break;
      case 'floor+':
        W.set(id, { goAt: (o?.goAt ?? 0.6) + 0.05 });
        break;
      case 'from-':
        W.set(id, { from: (o?.from ?? 0) - 3 });
        break;
      case 'from+':
        W.set(id, { from: (o?.from ?? 0) + 3 });
        break;
      case 'all':
        for (const c of W.crews()) W.set(c, { work: true });
        break;
      case 'mob': {
        const r = ctx.dispatch('mobilise', { crew: id });
        hud.toast(r.ok ? `${nameOf(ctx.game(), id)}: mobilising` : (r.why ?? ''));
        break;
      }

      case 'look':
        ctx.app.select(id);
        ctx.app.lookAt(id);
        break;
      case 'fold':
        plan.classList.toggle('folded');
        break;
      case 'sign':
        W.sign();
        break;
      default:
        break; // (not a button of the table's)
    }
  });
  rep.addEventListener('click', (e) => {
    if (closest(e, '[data-w="next"]')) ctx.app.watch?.next();
  });

  // ---- drag and drop on the table: her start (and stand her down past the handover), or a later job to the head of
  // her list. The table is not redrawn while a bar is in hand; the drop is applied as the orders or an 'order'.
  const tip = mount(hud.root, 'div', '', 'dragtip hidden');
  const PX_H = TW / SPAN;

  let drag: {
    crew: string;
    kind: 'task' | 'later';
    el: SVGGraphicsElement;
    x0: number;
    from0: number;
    barX: number;
    firstX: number;
    site: string;
    label: string;
    result: (() => void) | null;
  } | null = null;

  const svgEl = (e: Event, sel: string): SVGGraphicsElement | null => {
    const el = e.target instanceof Element ? e.target.closest(sel) : null;

    return el instanceof SVGGraphicsElement ? el : null;
  };

  plan.addEventListener('pointerdown', (e) => {
    const W = ctx.app.watch,
      bar = svgEl(e, '[data-bar]'),
      group = svgEl(e, '[data-crew]');

    if (e.button !== 0 || !W || W.phase !== 'plan' || !bar || !group) return;

    const crew = group.dataset.crew ?? '',
      kind = bar.dataset.bar === 'later' ? 'later' : 'task',
      first = group.querySelector<SVGGraphicsElement>('[data-first]');

    e.preventDefault();

    try {
      plan.setPointerCapture(e.pointerId); // (the drag follows the pointer off the table)
    } catch {
      // (a pointer the browser doesn't track, a synthetic one: the drag still works over the table)
    }

    drag = {
      crew,
      kind,
      el: kind === 'task' ? group : bar,
      x0: e.clientX,
      from0: W.plan[crew]?.from ?? 0,
      barX: +(bar.dataset.x ?? 0),
      firstX: +(first?.dataset.x ?? bar.dataset.x ?? 0),
      site: bar.dataset.site ?? '',
      label: bar.dataset.label ?? '',
      result: null,
    };
    plan.classList.add('dragging');
  });

  plan.addEventListener('pointermove', (e) => {
    const W = ctx.app.watch;

    if (!drag || !W) return;

    const d = drag,
      dx = (e.clientX - d.x0) / hud.k;

    d.el.setAttribute('transform', `translate(${dx.toFixed(1)},0)`);
    let text: string;

    if (d.kind === 'task') {
      const from = Math.round(d.from0 + dx / PX_H),
        span = W.end - W.start;

      if (from >= span) {
        text = 'Stand down: past the handover';
        d.result = () => W.set(d.crew, { work: false });
      } else {
        const f = Math.max(0, Math.min(span - 3, from));
        text = `Work from +${f} h (${when(ctx.game(), W.start + f)})`;
        d.result = () => W.set(d.crew, { work: true, from: f });
      }
    } else if (d.barX + dx < d.firstX - 6 || (d.barX === d.firstX && dx < -24)) {
      text = `Next: ${d.label}`;
      d.result = () => {
        const r = ctx.dispatch('order', { crew: d.crew, site: d.site, mode: 'next' });
        hud.toast(r.ok ? `${nameOf(ctx.game(), d.crew)}: ${d.label} ${r.now ? 'now' : 'next'}` : (r.why ?? ''));
      };
    } else {
      text = 'Further left: her next job';
      d.result = null;
    }

    tip.textContent = text;
    tip.style.transform = `translate(${(e.clientX / hud.k + 14).toFixed(0)}px, ${(e.clientY / hud.k - 26).toFixed(0)}px)`;
    tip.classList.remove('hidden');
  });

  const drop = (apply: boolean) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    d.el.removeAttribute('transform');
    plan.classList.remove('dragging');
    tip.classList.add('hidden');

    if (apply) d.result?.();
  };

  plan.addEventListener('pointerup', () => drop(true));
  plan.addEventListener('pointercancel', () => drop(false));
  addEventListener(
    'keydown',
    (e) => {
      if (drag && e.key === 'Escape') {
        e.stopImmediatePropagation();
        drop(false);
      }
    },
    { capture: true, signal: hud.ctx.app.life.signal },
  );

  /** x on the timeline for a game time. */
  const xOf = (start: number, t: number) => ((t - start) / SPAN) * TW;

  function header(g: SimContext, start: number, end: number): View {
    const rowsW = weatherRows(g, Math.floor(start), Math.ceil(start + SPAN)),
      maxH = Math.max(3, ...rowsW.map((r) => r.h90)),
      maxW = Math.max(15, ...rowsW.map((r) => r.w90));

    const band = (v: (r: (typeof rowsW)[number]) => number, top: number, h: number, max: number) =>
      rowsW.map((r) => `${xOf(start, r.t).toFixed(1)},${(top + h - (v(r) / max) * h).toFixed(1)}`).join(' ');

    const area = (
      lo: (r: (typeof rowsW)[number]) => number,
      hi: (r: (typeof rowsW)[number]) => number,
      top: number,
      h: number,
      max: number,
    ) => `${band(hi, top, h, max)} ${band(lo, top, h, max).split(' ').reverse().join(' ')}`;

    const night = nights(g, start, start + SPAN).map(
      ([a, b]) =>
        svg`<rect x="${xOf(start, a)}" y="0" width="${xOf(start, b) - xOf(start, a)}" height="78" fill="color-mix(in srgb, var(--ink) 10%, transparent)"/>`,
    );

    const ticks: View[] = [];

    for (let t = Math.ceil(start / 3) * 3; t <= start + SPAN; t += 3)
      ticks.push(
        svg`<line x1="${xOf(start, t)}" x2="${xOf(start, t)}" y1="0" y2="78" stroke="color-mix(in srgb, var(--ink) 15%, transparent)"/><text x="${xOf(start, t) + 2}" y="76">${when(g, t).slice(-5, -3)}</text>`,
      );

    const L = g.content.rules.limits;

    return html`<svg class="tl" width="${TW}" height="80" viewBox="0 0 ${TW} 80">${night}
      <rect x="0" y="0" width="${xOf(start, end)}" height="78" fill="color-mix(in srgb, var(--highlight) 16%, transparent)"/>${ticks}
      <polygon points="${area(
        (r) => r.h10,
        (r) => r.h90,
        4,
        30,
        maxH,
      )}" fill="color-mix(in srgb, var(--accent) 25%, transparent)"/><polyline points="${band((r) => r.hs, 4, 30, maxH)}" fill="none" stroke="var(--teal)" stroke-width="1.6"/>
      <line x1="0" x2="${TW}" y1="${4 + 30 - ((L.lift_blade?.hs ?? 2) / maxH) * 30}" y2="${4 + 30 - ((L.lift_blade?.hs ?? 2) / maxH) * 30}" stroke="var(--red-2)" stroke-dasharray="3 3" opacity=".6"/>
      <polygon points="${area(
        (r) => r.w10,
        (r) => r.w90,
        38,
        28,
        maxW,
      )}" fill="color-mix(in srgb, var(--sepia) 22%, transparent)"/><polyline points="${band((r) => r.wind, 38, 28, maxW)}" fill="none" stroke="var(--sepia)" stroke-width="1.6"/>
      <text x="4" y="13" class="lab">Hs ${maxH.toFixed(1)} m</text><text x="4" y="47" class="lab">wind at hook ${maxW.toFixed(0)} m/s</text>
      <line x1="${xOf(start, end)}" x2="${xOf(start, end)}" y1="0" y2="78" stroke="var(--ink)" stroke-width="2"/><text x="${xOf(start, end) + 4}" y="12" class="lab">handover</text></svg>`;
  }

  /**
   * Her bars. A step of her plan now can be dragged (data-bar="task": her start, or past the handover to stand her
   * down) unless she has a GO for it; a later job can be dragged forward (data-bar="later": her next job).
   */
  function bars(
    g: SimContext,
    c: Crew,
    start: number,
    end: number,
    list: readonly Bar[],
    o: WatchOrder | null,
  ): View[] {
    const firstLater = list.find((b) => !b.step && b.site);

    return list.map((b) => {
      const x = xOf(start, b.t0),
        w = Math.max(1.5, xOf(start, b.t1) - x);

      if (x > TW) return nothing;

      if (b.type === 'standby')
        return svg`<line x1="${x}" x2="${x + w}" y1="11" y2="11" stroke="var(--muted)" stroke-dasharray="2 3"/>${w > 70 && b.label ? svg`<text x="${x + 3}" y="9" class="sb">${b.label.slice(0, Math.floor(w / 6))}</text>` : ''}`;

      const crit = !!b.step?.critical,
        inWatch = b.t0 < end,
        under = !!o && o.work && crit && inWatch && b.p < o.goAt;

      const h = b.type === 'transit' ? 6 : 14,
        y = 11 - h / 2;

      const label = `${b.label}${crit || b.type !== 'transit' ? ` ${pct(b.p)}` : ''}`;

      const grip = b.step ? (c.committed ? '' : 'task') : b.site ? 'later' : '';

      // (only a bar that can be dragged carries its grip)
      const site = grip && b.site ? b.site : nothing;

      const hint = grip === 'task' ? ' · drag: her start' : grip === 'later' ? ' · drag left: her next job' : '';

      return svg`<g data-bar=${grip || nothing} data-x=${grip ? x.toFixed(1) : nothing} data-site=${site} data-label=${site === nothing ? nothing : b.label} data-first=${grip && b === firstLater ? '1' : nothing}><title>${b.label} · ${when(g, b.t0)} · ${pct(b.p)}${under ? ' · under her floor: she waits' : ''}${hint}</title><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${BAR_FILL[b.type]}" stroke="${crit ? 'var(--ink)' : 'none'}" stroke-width="${crit ? 1.2 : 0}" opacity="${inWatch ? 1 : 0.55}"/>${
        under ? svg`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#wfloor)"/>` : ''
      }${w > 34 && b.type !== 'transit' ? svg`<text x="${x + 3}" y="15" class="bl">${label.slice(0, Math.floor(w / 5.6))}</text>` : ''}</g>`;
    });
  }

  function row(g: SimContext, c: Crew, start: number, end: number, o: WatchOrder): View {
    const s = crewStatus(g, c),
      a = vesselOf(g, c);

    if (!inPlay(g, c)) return nothing;

    const list = plannedBars(g, c, o, start, end);

    const crit = list.filter((b) => b.step?.critical && b.t0 < end),
      under = o.work && crit.some((b) => b.p < o.goAt);

    return html`<div class="row ${o.work ? '' : 'down'} ${under ? 'under' : ''}">
      <div class="nm"><a data-w="look" data-id="${c.id}"><b>${a.name}</b></a><small class="${c.state === 'blocked' ? 'blk' : ''}">${c.committed ? 'GO given: this task first · ' : ''}${s.act.slice(0, 44)}</small></div>
      <div class="ctl"><span class="seg"><button data-w="work" data-id="${c.id}" class="${o.work ? 'on' : ''}">Work</button><button data-w="down" data-id="${c.id}" class="${o.work ? '' : 'on'}">Stand down</button></span>
        <span class="num" title="Her GO floor: a call GOes by itself at this confidence or more; under it she waits">GO≥ <a data-w="floor-" data-id="${c.id}">−</a><b>${pct(o.goAt)}</b><a data-w="floor+" data-id="${c.id}">+</a></span>
        <span class="num" title="From when in the watch she may start a critical step">from <a data-w="from-" data-id="${c.id}">◀</a><b>+${o.from} h</b><a data-w="from+" data-id="${c.id}">▶</a></span></div>
      <div class="tlc"><svg class="tl" width="${TW}" height="22" viewBox="0 0 ${TW} 22"><rect x="0" y="0" width="${xOf(start, end)}" height="22" fill="color-mix(in srgb, var(--highlight) 10%, transparent)"/><g class="bars" data-crew="${c.id}">${bars(g, c, start, end, list, o)}</g></svg></div></div>`;
  }

  function showPlan(): void {
    const W = found(ctx.app.watch, 'the Watch'),
      g = ctx.game(),
      ids = W.crews();

    const hk = `${W.n}|${g.weather.issued}|${Math.floor(g.t * 4)}`;

    if (hk !== head.key) head = { key: hk, view: header(g, W.start, W.end) };

    let critical = 0,
      underN = 0;

    // not in play yet: one line under the table (yours off hire can be mobilised from it)
    const later = ids
      .map((id) => crewOf(g, id))
      .filter((c) => !inPlay(g, c))
      .map((c): View | string => {
        const name = nameOf(g, c);

        if (c.offHire && !c.onHire) return html`${name} off hire (<a data-w="mob" data-id="${c.id}">mobilise</a>)`;

        return `${name} ${c.joinAt != null ? `joins ${when(g, c.joinAt)}` : c.onCall ? 'on call' : c.onHire ? 'away' : 'called up when her work is near'}`;
      });

    const body = ids.map((id) => {
      const c = crewOf(g, id),
        o = W.plan[id] ?? { work: true, goAt: 0.6, from: 0 };

      const key = `${W.n}|${JSON.stringify(o)}|${callKey(c)}|${c.state}|${c.onHire}|${c.queue.join(',')}|${g.weather.issued}|${Math.floor(g.t * 4)}`;
      let r = rows.get(id);

      if (!r || r.key !== key) {
        r = { key, view: row(g, c, W.start, W.end, o) };
        rows.set(id, r);
      }

      if (inPlay(g, c) && o.work) {
        const list = plannedBars(g, c, o, W.start, W.end).filter((b) => b.step?.critical && b.t0 < W.end);
        critical += list.length;
        underN += list.filter((b) => b.p < o.goAt).length;
      }

      return r.view;
    });

    draw(
      plan,
      html`<div class="hd"><h3><a data-w="fold" class="fold" title="Fold the table to this line (B)">${icon(plan.classList.contains('folded') ? 'unfold' : 'fold')}</a> Watch ${W.n} <small>${when(g, W.start)} to ${when(g, W.end)} · plan it, sign it, watch it</small></h3><span class="sp"></span>
        <span class="tot">on hire ${eur((burnRate(g) * (W.end - W.start)) / 24)} this watch · ${critical} critical step${critical === 1 ? '' : 's'} planned${underN ? html` · <b class="no">${underN} under the floor</b>` : ''}</span>
        <button data-w="all">All work</button><button data-w="sign" class="on">Sign the watch plan <span class="k">⏎</span></button></div>
      <div class="row hdr"><div class="nm"><small>Her orders for the watch</small></div><div class="ctl"><small>Right-click a site on the sea: her job</small></div><div class="tlc">${head.view}</div></div>
      <div class="rows">${body}</div>${later.length ? html`<div class="later">Not in play yet: ${join(later, ' · ')}</div>` : ''}`,
    );
  }

  function showReport(R: WatchReport): void {
    const g = ctx.game(),
      span = R.end - R.start,
      w = 420,
      x = (t: number) => ((t - R.start) / span) * w;

    const planned = R.crews.reduce((s, c) => s + c.plannedWorkH, 0),
      done = R.crews.reduce((s, c) => s + c.workH, 0),
      lostWx = R.crews.reduce((s, c) => s + c.wowH, 0),
      lostWait = R.crews.reduce((s, c) => s + c.blockedH, 0),
      aborts = R.crews.reduce((s, c) => s + c.aborts, 0);

    const lines = R.crews
      .filter((c) => c.planned.length || c.actual.some((s) => s.chip !== 'stby'))
      .map((c) => {
        const pb = c.planned
          .filter((b) => b.t0 < R.end && b.type !== 'standby')
          .map(
            (b) =>
              svg`<rect x="${x(Math.max(R.start, b.t0))}" y="2" width="${Math.max(1, x(Math.min(R.end, b.t1)) - x(Math.max(R.start, b.t0)))}" height="7" fill="${BAR_FILL[b.type]}"/>`,
          );

        const ab = c.actual.map(
          (s) =>
            svg`<rect x="${x(s.t0)}" y="12" width="${Math.max(1, x(s.t1) - x(s.t0))}" height="9" fill="${SEG_FILL[s.chip]}"><title>${s.label}</title></rect>`,
        );

        const eff = c.plannedWorkH > 0.25 ? `${Math.round((100 * c.workH) / c.plannedWorkH)}%` : '';

        return html`<tr><td><b>${c.name}</b><br><small>${c.order.work ? `work · GO≥ ${pct(c.order.goAt)}${c.order.from ? ` · from +${c.order.from} h` : ''}` : 'stood down'}</small></td>
          <td><svg width="${w}" height="23" viewBox="0 0 ${w} 23">${pb}${ab}</svg></td>
          <td class="n">${hrs(c.plannedWorkH)} → <b>${hrs(c.workH)}</b> <small>${eff}</small></td><td class="n">${c.wowH > 0.05 ? hrs(c.wowH) : ''}</td><td class="n">${c.blockedH > 0.05 ? hrs(c.blockedH) : ''}</td>
          <td class="n">${c.aborts ? `${c.aborts} abort${c.aborts === 1 ? '' : 's'}` : ''}${c.holds ? ` ${c.holds} pause${c.holds === 1 ? '' : 's'}` : ''}</td><td class="n">${eur(c.cost)}</td></tr>`;
      });

    const top = Math.max(2, ...R.fan.map((f) => f.h90), ...R.real.map((r) => r.hs)),
      y = (v: number) => 4 + (1 - v / top) * 60;

    const fanPts = `${R.fan.map((f) => `${x(f.t)},${y(f.h90)}`).join(' ')} ${R.fan
      .map((f) => `${x(f.t)},${y(f.h10)}`)
      .reverse()
      .join(' ')}`;

    const sea = html`<svg width="${w}" height="70" viewBox="0 0 ${w} 70"><polygon points="${fanPts}" fill="color-mix(in srgb, var(--accent) 22%, transparent)"/><polyline points="${R.fan.map((f) => `${x(f.t)},${y(f.hs)}`).join(' ')}" fill="none" stroke="var(--teal)" stroke-dasharray="5 3"/><polyline points="${R.real.map((r) => `${x(r.t)},${y(r.hs)}`).join(' ')}" fill="none" stroke="var(--ink)" stroke-width="2"/><text x="2" y="12" class="lab">Hs ${top.toFixed(1)} m</text></svg>`;

    draw(
      rep,
      html`<h2>Handover: watch ${R.n}</h2><p class="story">${when(g, R.start)} to ${when(g, R.end)}. Work planned <b>${hrs(planned)}</b>, done <b>${hrs(done)}</b>${planned > 0.25 ? ` (${Math.round((100 * done) / planned)}%)` : ''}. Lost to the weather ${hrs(lostWx)}, waiting on other crews ${hrs(lostWait)}${aborts ? `, ${aborts} abort${aborts === 1 ? '' : 's'}` : ''}. The watch cost <b>${eur(R.cost)}</b>.</p>
      <div class="sea"><div>${sea}</div><small>The sea: <i class="sw dash"></i>forecast at signing, its band, and <i class="sw ink"></i>as it came.</small></div>
      <table><tr><th>Crew</th><th>Planned <small>(top)</small> and done</th><th class="n">Work h</th><th class="n">Weather</th><th class="n">Waiting</th><th class="n"></th><th class="n">Cost</th></tr>${lines}</table>
      <div style="display:flex;justify-content:flex-end;margin-top:8px"><button data-w="next" class="on">Plan the next watch <span class="k">⏎</span></button></div>`,
    );
  }

  let shownReport: WatchReport | null = null;

  return {
    toggleFold() {
      plan.classList.toggle('folded');
    },
    update() {
      const W = ctx.app.watch;

      if (!W) return;
      plan.classList.toggle('hidden', W.phase !== 'plan');
      run.classList.toggle('hidden', W.phase !== 'run');
      rep.classList.toggle('hidden', W.phase !== 'report');

      if (W.phase === 'plan' && !drag) showPlan(); // (not while a bar is in hand)

      if (W.phase === 'run') {
        const g = ctx.game(),
          f = Math.min(1, (g.t - W.start) / (W.end - W.start));

        draw(
          run,
          html`<b>Watch ${W.n}</b> <span>${when(g, W.start)} → ${when(g, W.end)}</span><i class="bar"><i style="width:${(f * 100).toFixed(1)}%"></i></i><span>${hrs(Math.max(0, W.end - g.t))} left · Space pause · 1–5 speed</span>`,
        );
      }

      if (W.phase === 'report' && W.report && W.report !== shownReport) {
        shownReport = W.report;
        showReport(W.report);
      }
    },
  };
}
