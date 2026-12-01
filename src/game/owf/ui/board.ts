// The board: weather and fleet on one time axis.
//   - the weather rows: wind at hook height and Hs, the value now in the gutter with the selected vessel's limit
//     (and a tick or a cross), the forecast's P10-P90 band and median to the right, her limit as a dashed red line,
//     night shaded, rain on the wave row, the storm named once;
//   - a row per vessel in play, grouped Yours / Contractors / Ops: a state chip (CALL, WORK, WAIT, STBY), the name,
//     what she is doing now, a progress bar, the step left in hours; to the right her plan as bars coloured by her
//     own limits against the forecast and as long as night and weather make them;
//   - the Joining lane: flags for vessels not yet in play or away, and the legend;
//   - focus plus context at 7 d (the next 24 hours take 46% of the width); Now and 48 h are linear; Fold (B).
import './panels/board.css';
import {
  crewOf,
  crews,
  inPlay,
  joining,
  limitOf,
  nextStorm,
  nights,
  pending,
  projectCrew,
  rainIntensity,
  tideState,
  visibilityKm,
  weatherRows,
  when,
  wx,
  WIND,
  type Bar,
  type WeatherNow,
} from '../queries';
import type { Crew } from '../../../libs/maritime/components';
import type { SimContext } from '../../../libs/maritime/context';
import type { Limit } from '../content';
import type { StepSpec } from '../../../libs/maritime/jobs/spec';
import type { Hud, Panel } from '../../../present/ui/hud';
import { closest, dataOf, hrs, mount, word } from '../../../present/ui/dom';
import { draw, html, icon, nothing, svg, type View } from '../../../present/ui/kit';
import { crewStatus, nameOf } from './status';
import { BOARD_HELP } from './board-help';
import { lookup } from '../../../kernel';

const G = 400; // the gutter

const SCALES = ['now', '48h', '7d'] as const;

type Scale = (typeof SCALES)[number];

interface Axis {
  a: number;
  end: number;
  X: (h: number) => number;
  TW: number;
  focus: boolean;
  s: number;
  now: number;
}

export interface Board extends Panel {
  readonly el: HTMLElement;
  folded(): boolean;
  toggleFold(): void;
  /** null: by the view (folded underwater); true / false: by the player. */
  fold: boolean | null;
}

const arrow = (from: number) => ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][Math.round(((from + 180) % 360) / 45) % 8];

const visKm = (w: WeatherNow) => visibilityKm(rainIntensity(w.u10, w.hs));

/** The tide: level and direction; the next high or low water, springs or neaps. */
function tideWord(t: number): string {
  const s = tideState(t);

  return `${s.level >= 0 ? '+' : '−'}${Math.abs(s.level).toFixed(1)} m ${s.rising ? '↑' : '↓'}`;
}

function tideNote(g: SimContext): string {
  const s = tideState(g.t),
    hw = s.rising;

  return `tide ${tideWord(g.t)} · ${hw ? 'HW' : 'LW'} ${when(g, hw ? s.nextHW : s.nextLW).split(' ')[1]}${s.springs ? ' · springs' : ''}`;
}

export function makeBoard(hud: Hud): Board {
  const { ctx } = hud;
  const el = mount(hud.root, 'section', 'board', 'paper');
  const foldEl = mount(hud.root, 'section', 'fold', 'paper hidden');

  let scale: Scale = '7d',
    opsOpen = false,
    last = 0,
    lastKey = '';

  const board: Board = {
    el,
    fold: null,
    folded: () => board.fold ?? ctx.app.lens.under,
    toggleFold() {
      board.fold = !board.folded();
      last = 0;
    },
    update() {
      const g = ctx.game(),
        folded = board.folded();

      el.classList.toggle('hidden', folded);
      foldEl.classList.toggle('hidden', !folded);
      const key = `${g.t.toFixed(2)}:${ctx.app.sel}:${scale}:${opsOpen}:${folded}:${ctx.time.paused}`;
      const now = performance.now();

      if (key === lastKey || now - last < 200) return;
      lastKey = key;
      last = now;

      if (folded) renderFold(g);
      else render(g);
    },
  };

  el.addEventListener('click', (e) => {
    const sc = closest(e, '[data-scale]');

    if (sc) {
      scale = word(sc.dataset.scale, SCALES) ?? scale;
      last = 0;

      return;
    }

    if (closest(e, '.foldb')) {
      board.toggleFold();

      return;
    }

    if (closest(e, '.bhelp')) {
      toggleHelp();

      return;
    }

    if (closest(e, '[data-ops]')) {
      opsOpen = !opsOpen;
      last = 0;

      return;
    }

    const r = closest(e, '[data-sp]');

    if (r) ctx.app.select(dataOf(r, 'sp'));
  });
  el.addEventListener('dblclick', (e) => {
    const r = closest(e, '[data-sp]');

    if (r) ctx.app.lookAt(r.dataset.sp);
  });
  el.addEventListener('pointermove', (e) => {
    const s = closest(e, '[data-seg]');

    if (!s) hud.tip(null);
    else hud.tip(dataOf(s, 'seg'), e.clientX, e.clientY);
  });
  el.addEventListener('pointerleave', () => hud.tip(null));
  foldEl.addEventListener('click', (e) => {
    if (closest(e, 'button')) board.toggleFold();
  });

  // The time axis: hours from the campaign's start (t) to x in the timeline.
  function axis(g: SimContext, W: number): Axis {
    const now = g.t,
      TW = W - G - 28;

    let a: number,
      end: number,
      focus = false;

    // the axis moves with the clock: now stays put near the left and the bars, hours and days flow left past it
    if (scale === 'now') {
      a = now - 1;
      end = now + 11;
    } else {
      a = now - 6;
      end = scale === '48h' ? a + 48 : a + 156;
      focus = scale === '7d';
    }

    const s = now + 24,
      f = 0.46;

    const X = (h: number) => {
      h = Math.max(a, Math.min(end, h));

      if (!focus) return ((h - a) / (end - a)) * TW;

      return h <= s ? ((h - a) / (s - a)) * f * TW : f * TW + ((h - s) / (end - s)) * (1 - f) * TW;
    };

    return { a, end, X, TW, focus, s, now };
  }

  // The vessel whose limits the weather rows show: the selected one, else the first with a call, else Sea Giant.
  function limitVessel(g: SimContext): Crew | undefined {
    const id = ctx.app.sel,
      sel = id && id !== 'tow' ? crewOf(g, id) : undefined;

    return sel && inPlay(g, sel) ? sel : (pending(g)[0] ?? crews(g).find((c) => c.id === 'wtiv'));
  }

  function limitFor(g: SimContext, c: Crew | undefined): { lim: Limit; st: StepSpec } | null {
    if (!c) return null;

    for (let i = c.i; i < c.plan.length; i++) {
      const st = c.plan[i],
        lim = st.kind === 'work' ? limitOf(g, c, st) : null;

      if (lim) return { lim, st };
    }

    const st = c.plan[c.i],
      lim = st?.kind === 'sail' ? limitOf(g, c, st) : null;

    return st && lim ? { lim, st } : null;
  }

  function render(g: SimContext): void {
    const Wd = el.offsetWidth || 1340,
      ax = axis(g, Wd),
      { X, TW, a, end, now } = ax;

    const w = wx(g),
      lv = limitVessel(g),
      lo = limitFor(g, lv),
      lim = lo?.lim;

    const rows = weatherRows(g, a, end);

    const series = (k: 'wind' | 'hs', lo10: 'w10' | 'h10', hi90: 'w90' | 'h90', max: number) => {
      const y = (v: number) => (27 - (Math.min(v, max) / max) * 25).toFixed(1);

      const top = rows.map((r) => `${X(r.t).toFixed(1)},${y(r[hi90])}`),
        bot = rows.map((r) => `${X(r.t).toFixed(1)},${y(Math.max(0, r[lo10]))}`).reverse();

      return {
        band: `M${top.join('L')}L${bot.join('L')}Z`,
        med: `M${rows.map((r) => `${X(r.t).toFixed(1)},${y(r[k])}`).join('L')}`,
      };
    };

    const ws = series('wind', 'w10', 'w90', 20),
      hs = series('hs', 'h10', 'h90', 4);

    const limY = (v: number, max: number) => (27 - (Math.min(v, max) / max) * 25).toFixed(1);

    const storm = nextStorm(g, end),
      dir = g.store.resource(WIND).from;

    const vis = visKm(w);
    const part = lo?.st.part;

    const what = part
      ? lookup({ tower: 'tower', nacelle: 'nacelle', blade: 'blades', tp: 'TP', jacket: 'jacket' }, part)
      : lo?.st.short || lo?.st.id;

    const gutL = (v: number, l: number | undefined) =>
      l == null
        ? ''
        : html`<span class="gl"><i></i>${what} ≤ ${l} <b style="color:${v <= l ? 'var(--good-2)' : 'var(--x-c4453b)'}">${v <= l ? '✓' : '✗'}</b></span>`;

    const top = html`<div class="bh"><h3>Board</h3><span class="lim">limits shown for <b style="color:var(--x-22343a)">${lv ? nameOf(g, lv) : ''}</b></span>
      <div class="scale">${(
        [
          ['now', 'Now'],
          ['48h', '48 h'],
          ['7d', '7 d'],
        ] as const
      ).map(([k, l]) => html`<span data-scale="${k}" class="${scale === k ? 'on' : ''}">${l}</span>`)}</div>
      <button class="bhelp" title="How to read the board">${icon('help')} How to read it</button>
      <button class="foldb" title="Fold the board (B)">${icon('fold')} Fold <span class="k">B</span></button></div>`;

    // ticks
    const ticks: View[] = [],
      dayX: number[] = [];

    for (let d = Math.ceil((a + 6) / 24); d * 24 - 6 <= end; d++) {
      const x = X(d * 24 - 6) + 3;

      // (a tick too near the right edge to print its "Day N" is left out, as at a strip's end)
      if (x > X(end) - 46) break;
      dayX.push(x);
      ticks.push(html`<span class="d" style="left:${x.toFixed(0)}px">Day ${d + 1}</span>`);
    }

    if (!dayX.some((x) => x < 70)) {
      dayX.push(3);
      ticks.push(html`<span class="d" style="left:3px">Day ${Math.floor((a + 6) / 24) + 1}</span>`);
    }

    const step = scale === 'now' ? 1 : scale === '48h' ? 6 : 3,
      hEnd = scale === '7d' ? ax.s : end;

    for (let t = Math.ceil((a + 6) / step) * step - 6; t <= hEnd; t += step) {
      const x = X(t) - 6;

      if ((t + 6) % 24 && !dayX.some((d) => x > d - 22 && x < d + 46))
        ticks.push(
          html`<span class="h" style="left:${x.toFixed(0)}px">${String((t + 6) % 24).padStart(2, '0')}</span>`,
        );
    }

    const tickRow = html`<div style="display:flex"><div style="width:${G}px;flex:none"></div><div class="ticks" style="width:${TW}px">${ticks}</div></div>`;
    // night shading and day lines over everything
    const shades: View[] = [];

    for (const [t0, t1] of nights(g, a, end))
      shades.push(
        html`<div class="shade" style="left:${X(t0).toFixed(1)}px;width:${(X(t1) - X(t0)).toFixed(1)}px;background:color-mix(in srgb, var(--x-5f5546) 13%, transparent)"></div>`,
      );

    for (let d = Math.ceil((a + 6) / 24); d * 24 - 6 < end; d++)
      shades.push(
        html`<div class="shade" style="left:${X(d * 24 - 6).toFixed(1)}px;width:1px;background:color-mix(in srgb, var(--line) 12%, transparent)"></div>`,
      );

    if (ax.focus)
      shades.push(
        html`<div class="shade" style="left:${X(ax.s).toFixed(1)}px;width:1px;background:color-mix(in srgb, var(--line) 45%, transparent)"></div>`,
      );
    // weather rows
    const rain = rows.filter((r) => r.rain > 0.5);

    const windRow = html`<div class="wx"><div class="gut"><span class="nm">Wind</span><span class="val">${w.hook.toFixed(1)}</span><span>m/s</span><span class="note">${arrow(dir)} ${Math.round(dir)}° · hook</span>${gutL(w.hook, lim?.wind)}</div>
      <svg width="${TW}" height="28"><path d="${ws.band}" fill="color-mix(in srgb, var(--x-46969b) 32%, transparent)"/><path d="${ws.med}" fill="none" stroke="var(--x-22343a)" stroke-width="1.5"/>
      ${lim?.wind != null ? svg`<line x1="0" x2="${TW}" y1="${limY(lim.wind, 20)}" y2="${limY(lim.wind, 20)}" stroke="var(--x-c4453b)" stroke-dasharray="4 3"/>` : ''}</svg>
      ${storm ? html`<span class="storm" style="left:${(G + X(storm.start) + 2).toFixed(0)}px">storm ${when(g, storm.start)} – ${when(g, storm.end)} · Hs ${storm.peak.toFixed(1)} m · no-go for the whole fleet</span>` : ''}</div>`;

    const waveRow = html`<div class="wx"><div class="gut"><span class="nm">Waves</span><span class="val">${w.hs.toFixed(1)}</span><span>m Hs</span><span class="note">vis ${vis >= 9.5 ? '10' : vis.toFixed(1)} km · ${tideNote(g)}</span>${gutL(w.hs, lim?.hs)}</div>
      <svg width="${TW}" height="28">${rain.map((r) => svg`<rect x="${X(r.t).toFixed(1)}" y="2" width="${Math.max(1, X(r.t + 1) - X(r.t)).toFixed(1)}" height="24" fill="color-mix(in srgb, var(--x-507896) 18%, transparent)"/>`)}
      <path d="${hs.band}" fill="color-mix(in srgb, var(--x-46969b) 32%, transparent)"/><path d="${hs.med}" fill="none" stroke="var(--x-22343a)" stroke-width="1.5"/>
      ${lim?.hs != null ? svg`<line x1="0" x2="${TW}" y1="${limY(lim.hs, 4)}" y2="${limY(lim.hs, 4)}" stroke="var(--x-c4453b)" stroke-dasharray="4 3"/>` : ''}</svg></div>`;

    const heads = html`<div class="heads"><div style="width:${G}px;display:flex;gap:6px"><span style="width:22px"></span><span style="width:32px">state</span><span style="width:64px">vessel</span><span style="width:182px">doing now</span><span style="width:26px"></span><span style="width:40px;text-align:right">step left</span></div></div>`;
    // the fleet, grouped (a contractor taken over counts as yours)
    const live = crews(g).filter((c) => inPlay(g, c));

    const groups: [string, Crew[], string][] = [
      ['Yours', live.filter((c) => c.group === 'yours'), 'color-mix(in srgb, var(--highlight) 28%, transparent)'],
      [
        'Contractors',
        live.filter((c) => c.group === 'contractors' && !c.manual),
        'color-mix(in srgb, var(--line) 6%, transparent)',
      ],
      ['Ops', live.filter((c) => c.group === 'ops' && !c.manual), 'color-mix(in srgb, var(--line) 6%, transparent)'],
    ];

    groups[0][1].push(...live.filter((c) => c.group !== 'yours' && c.manual));

    const grps = groups.flatMap(([label, list, tint]) => {
      if (!list.length) return [];
      const ops = label === 'Ops' && !opsOpen;
      const rowsH = ops ? opsRow(g, list, ax) : list.map((c) => row(g, c, ax));

      return [
        html`<div class="grp"><div class="gl8" style="background:${tint}" data-ops=${label === 'Ops' ? '1' : nothing} title=${label === 'Ops' ? 'Unfold the Ops desk' : nothing}><span>${label}</span></div><div class="rows">${rowsH}</div></div>`,
      ];
    });

    // the Joining lane, with the legend
    const flags = joining(g)
      .filter((f) => f.t <= end)
      .sort((p, q) => p.t - q.t)
      .map((f) => ({ ...f, x: 0 }));

    let fx = -1e9;

    for (const f of flags) {
      f.x = Math.max(ax.X(f.t), fx + 8);
      fx = f.x + f.text.length * 5.3 + 14;
    }

    // (a flag pushed past the lane's end is counted, not clipped)
    const shown = flags.filter((f) => f.x + f.text.length * 5.3 + 14 <= TW - 30),
      more = flags.length - shown.length;

    const joinLane = html`<div class="join"><div class="gut"><span style="width:18px;text-align:center">⚑</span><b style="color:var(--x-22343a)">Joining</b>
      <span class="legend"><span><i style="background:var(--good);border:1px solid var(--x-2f5d34)"></i>go</span><span><i style="background:repeating-linear-gradient(135deg,var(--highlight) 0 3px,var(--on-art) 3px 6px);border:1px solid var(--x-8a6a1a)"></i>marginal</span><span><i style="background:repeating-linear-gradient(135deg,var(--bad) 0 2px,var(--on-art) 2px 5px);border:1px solid var(--bad-2)"></i>no-go</span><span><i style="height:0;border-top:2px dotted var(--ink-muted);border-radius:0"></i>standby</span><span><i style="background:color-mix(in srgb, var(--x-5f5546) 25%, transparent)"></i>night</span></span></div>
      <div class="lane" style="width:${TW}px;height:18px">${shown.map((f) => html`<span class="flag" style="left:${f.x.toFixed(0)}px" data-sp=${f.id || nothing}><b>⚑</b>${f.text}</span>`)}${
        more
          ? html`<span class="flag" style="right:0;left:auto" title="${flags
              .slice(shown.length)
              .map((f) => f.text)
              .join(', ')}"><b>⚑</b>+${more}</span>`
          : ''
      }</div></div>`;

    draw(
      el,
      html`${top}${tickRow}<div class="grid"><div style="position:absolute;left:${G}px;top:0;bottom:0;width:${TW}px;pointer-events:none">${shades}</div>${windRow}${waveRow}${heads}${grps}${joinLane}<div class="nowl" style="left:${(G + X(now)).toFixed(1)}px"></div></div>`,
    );
  }

  function row(g: SimContext, c: Crew, ax: Axis): View {
    const s = crewStatus(g, c),
      bars = projectCrew(g, c, ax.end);

    return html`<div class="row ${s.chip === 'call' ? 'call' : ''} ${ctx.app.sel === c.id ? 'sel' : ''}" data-sp="${c.id}">
      <div class="g2"><span class="chip ${s.chip}">${s.chip.toUpperCase()}</span><span class="nmv">${nameOf(g, c)}</span><span class="act" title="${s.act}">${s.act}</span>
      <span class="prog" style="${s.prog == null ? '' : `border:1px solid var(--accent);background:linear-gradient(90deg,var(--accent) ${Math.round(s.prog * 100)}%,var(--surface-hi) ${Math.round(s.prog * 100)}%)`}"></span><span class="left">${s.left}</span></div>
      <div class="lane" style="width:${ax.TW}px">${segs(g, bars, ax)}${s.chip === 'call' ? html`<span class="calldot" style="left:${(ax.X(ax.now) - 6).toFixed(0)}px"></span>` : ''}</div></div>`;
  }

  // The Ops desk folded into one row: the crew boats and Beacon, their work on one lane.
  function opsRow(g: SimContext, list: Crew[], ax: Axis): View {
    const sts = list.map((c) => ({ c, s: crewStatus(g, c) })),
      working = sts.filter((x) => x.s.chip === 'work');

    const act = working.length
      ? working.map((x) => `${nameOf(g, x.c)}: ${x.s.act}`).join(' · ')
      : `${list.length} on call`;

    const bars = list.flatMap((c) =>
      projectCrew(g, c, ax.end)
        .filter((b) => b.type !== 'standby')
        .map((b) => ({ ...b, label: b.label && `${nameOf(g, c)}: ${b.label}` })),
    );

    const left = working[0]?.s.left ?? '';

    return html`<div class="row" data-ops="1" title="Unfold the Ops desk"><div class="g2"><span class="chip ${working.length ? 'work' : 'stby'}">${working.length ? 'WORK' : 'STBY'}</span><span class="nmv">Ops desk</span>
      <span class="act" title="${act}">${act}</span><span class="prog"></span><span class="left">${left}</span></div><div class="lane" style="width:${ax.TW}px">${segs(g, bars, ax)}</div></div>`;
  }

  function segs(g: SimContext, bars: Bar[], ax: Axis): View[] {
    return bars.map((b) => {
      const l = ax.X(b.t0),
        wd = Math.max(2, ax.X(b.t1) - l);

      const textLike = b.type === 'transit' || b.type === 'standby';
      let lab = b.type === 'nogo' ? '' : b.label || '';

      if (lab && lab.length * 5 + 8 > wd && !textLike) lab = '';
      const tip = `${b.step?.label ?? b.label ?? ''} · ${hrs(b.t1 - b.t0)} · ${when(g, b.t0)} – ${when(g, b.t1)}${b.p < 1 ? ` · ${Math.round(b.p * 100)}% in limits` : ''}`;

      const txt =
        textLike && lab && wd > lab.length * 5 + 10
          ? html`<span class="txt" style="left:${(l + 3).toFixed(0)}px">${lab}</span>`
          : '';

      return html`<div class="seg ${b.type}" style="left:${l.toFixed(1)}px;width:${wd.toFixed(1)}px" data-seg="${tip}">${textLike ? '' : lab}</div>${txt}`;
    });
  }

  // How to read the board: a card over it.
  function toggleHelp(): void {
    let help = document.getElementById('boardHelp');

    if (help && !help.classList.contains('hidden')) {
      help.classList.add('hidden');

      return;
    }

    if (!help) {
      const panel = (help = mount(hud.root, 'div', 'boardHelp', 'paper'));
      panel.addEventListener('click', (e) => {
        if (closest(e, '[data-close]')) panel.classList.add('hidden');
      });
    }

    help.classList.remove('hidden');
    draw(help, BOARD_HELP);
  }

  // Folded: a strip of the weather now, the fleet's counts and the next call.
  function renderFold(g: SimContext): void {
    const w = wx(g),
      list = crews(g)
        .filter((c) => inPlay(g, c))
        .map((c) => crewStatus(g, c).chip);

    const n = (c: string) => list.filter((x) => x === c).length,
      storm = nextStorm(g, g.t + 156),
      calls = pending(g),
      from = g.store.resource(WIND).from;

    const day = ctx.view.night < 0.5;
    draw(
      foldEl,
      html`<div class="nb"><small>Wind</small><b>${w.hook.toFixed(1)} m/s</b><small>${arrow(from)} from ${Math.round(from)}° · at hook</small></div>
      <div class="nb"><small>Waves</small><b>Hs ${w.hs.toFixed(1)} m</b><small>${storm ? `storm ${when(g, storm.start)}: ${storm.peak.toFixed(1)} m` : 'no storm in the week'}</small></div>
      <div class="nb"><small>Light</small><b>${day ? 'Day' : 'Night'}</b><small>vis ${visKm(w).toFixed(0)} km</small></div>
      <div class="nb"><small>Tide</small><b>${tideWord(g.t)}</b><small>${tideNote(g)}</small></div><i class="sep"></i>
      <div class="nb"><small>Fleet</small><b>${list.length} in play</b><small><span class="dot g"></span> ${n('work')} working · <span class="dot a"></span> ${n('wait') + n('call')} waiting · <span class="dot s"></span> ${n('stby')} standing by</small></div>
      <div class="nb"><small>Calls</small><b>${calls.length ? calls.map((c) => nameOf(g, c)).join(', ') : 'none'}</b><small>${calls.length ? 'waiting for you' : ''}</small></div>
      <button>${icon('unfold-up')} Board <span class="k">B</span></button>`,
    );
  }

  return board;
}
