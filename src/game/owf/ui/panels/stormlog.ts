// The storm's logbook, when it has passed: as it was called, how the storm watch revised it,
// the sea as it came (the sim's own record, now in the past), and what your answers did: who sheltered and what it
// cost, who rode it out and with what to spare. The "proud or sorry" moment (RCT's scenario report,
// SimCity's disaster summary): a call turns into feedback. It opens by itself once per storm; it doesn't hold the clock.
import { books, stormLog, when, type StormLog } from '../../queries';
import type { Hud, Panel } from '../../../../present/ui/hud';
import './stormlog.css';
import { closest, eur, mount } from '../../../../present/ui/dom';
import { draw, html, nothing, svg, type View } from '../../../../present/ui/kit';

export interface StormLogPanel extends Panel {
  show(i: number): void;
}

const W = 560,
  H = 170,
  L = 34,
  R = 10,
  T = 10,
  B = 22;

/** The storm as a chart: the sea as it came, the window and peak as called, the revisions, the riders' limits. */
function chart(g: Parameters<typeof when>[0], s: StormLog): View {
  const h = s.real.hours;

  if (h.length < 2) return nothing;

  const t0 = h[0].t,
    t1 = h[h.length - 1].t,
    limits = [...new Set(s.crews.filter((c) => c.choice === 'ride').map((c) => c.limit))];

  const top = Math.max(
    6,
    Math.ceil(Math.max(s.real.peak, s.called.peak, ...limits, ...s.revisions.map((r) => r.peak)) + 0.5),
  );

  const x = (t: number) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R),
    y = (v: number) => T + (1 - v / top) * (H - T - B);

  const line = h.map((p, k) => `${k ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.hs).toFixed(1)}`).join(' ');
  const ticks: View[] = [];

  for (let v = 0; v <= top; v += 1)
    ticks.push(
      svg`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="color-mix(in srgb, var(--ink) 12%, transparent)"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">${v}</text>`,
    );

  for (let t = Math.ceil(t0 / 24) * 24; t <= t1; t += 24)
    ticks.push(
      svg`<line x1="${x(t)}" x2="${x(t)}" y1="${T}" y2="${H - B}" stroke="color-mix(in srgb, var(--ink) 12%, transparent)"/><text x="${x(t)}" y="${H - 6}" text-anchor="middle">${when(g, t).replace(/ \d\d:\d\d$/, '')}</text>`,
    );

  const win = svg`<rect x="${x(s.called.start)}" y="${T}" width="${Math.max(2, x(s.called.end) - x(s.called.start))}" height="${H - T - B}" fill="color-mix(in srgb, var(--highlight) 35%, transparent)"/>`;
  const called = svg`<line x1="${L}" x2="${W - R}" y1="${y(s.called.peak)}" y2="${y(s.called.peak)}" stroke="var(--teal)" stroke-width="1.5" stroke-dasharray="6 4"/>`;

  const lims = limits.map(
    (v) =>
      svg`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--red-2)" stroke-dasharray="2 3"/><text x="${W - R - 2}" y="${y(v) - 3}" text-anchor="end" fill="var(--red-2)">limit ${v} m</text>`,
  );

  const revs = s.revisions
    .filter((r) => r.t >= t0 && r.t <= t1)
    .map(
      (r) =>
        svg`<circle cx="${x(r.t)}" cy="${y(r.peak)}" r="3.5" fill="var(--teal)"><title>revised ${r.peak.toFixed(1)} m</title></circle>`,
    );

  return html`<svg viewBox="0 0 ${W} ${H}" class="slchart" role="img" aria-label="The storm: the sea as it came against the call">${ticks}${win}${called}${lims}
    <path d="${line}" fill="none" stroke="var(--ink)" stroke-width="2.2"/>${revs}
    <circle cx="${x(s.real.peakT)}" cy="${y(s.real.peak)}" r="4" fill="var(--red-2)"/></svg>`;
}

export function makeStormLog(hud: Hud): StormLogPanel {
  const { ctx } = hud;
  const el = mount(hud.root, 'div', 'stormlog', 'paper modal hidden');
  const shown = new Set<number>();

  let primed = false,
    hour = -1;

  el.addEventListener('click', (e) => {
    if (closest(e, '[data-close]')) el.classList.add('hidden');
  });

  const panel: StormLogPanel = {
    show(i) {
      const g = ctx.game(),
        s = stormLog(g, i);

      if (!s) return;
      shown.add(i);

      const ins = s.crews.filter((c) => c.choice === 'in'),
        rides = s.crews.filter((c) => c.choice === 'ride');

      const cost = ins.reduce((sum, c) => sum + c.shelterCost, 0),
        nearest = rides.reduce<(typeof rides)[number] | null>((m, c) => (!m || c.margin < m.margin ? c : m), null);

      const last = s.revisions.at(-1);

      const story: View[] = [
        html`Called${s.calledAt != null ? ` ${when(g, s.calledAt)}` : ''}: Hs <b>${s.called.peak.toFixed(1)} m</b>, ${when(g, s.called.start)} to ${when(g, s.called.end)}.`,
      ];

      if (last)
        story.push(
          html`The storm watch revised it ${s.revisions.length} time${s.revisions.length === 1 ? '' : 's'}, last to ${last.end == null ? 'nothing over the threshold' : `Hs ${last.peak.toFixed(1)} m`}.`,
        );
      story.push(
        html`It came at <b>Hs ${s.real.peak.toFixed(1)} m</b> (${when(g, s.real.peakT)}) and was over ${g.content.rules.storm.hs} m for <b>${s.real.over} h</b>.`,
        ins.length
          ? html`${ins.length} went in: <b>${eur(cost)}</b> of day rates while sheltering.`
          : html`No one went in.`,
      );

      if (nearest)
        story.push(
          nearest.margin >= 0
            ? html`${nearest.name} rode it out with <b>${nearest.margin.toFixed(2)} m</b> to spare.`
            : html`${nearest.name} rode it out <b>${(-nearest.margin).toFixed(2)} m past her limit</b>.`,
        );

      const rows = s.crews.map(
        (c) =>
          html`<tr><td>${c.name}</td><td>${c.choice === 'in' ? 'in to port' : 'rode it out'}</td><td class="n">${c.limit} m</td><td class="n">${
            c.choice === 'in'
              ? `${Math.round(c.shelterH)} h · ${eur(c.shelterCost)}`
              : `${c.margin >= 0 ? '+' : ''}${c.margin.toFixed(2)} m`
          }</td><td class="n">${c.drags ? `${c.drags} drag${c.drags === 1 ? '' : 's'}` : ''}</td></tr>`,
      );

      draw(
        el,
        html`<h2>Logbook: storm ${s.i + 1}</h2><p class="story">${story.map((v, k) => html`${k ? ' ' : nothing}${v}`)}</p>${chart(g, s)}
        <div class="legend"><span><i class="sw ink"></i>the sea as it came</span><span><i class="sw dash"></i>peak as called</span><span><i class="sw win"></i>window as called</span><span><i class="sw dot"></i>revised</span></div>
        <table><tr><th>Vessel</th><th>Your call</th><th class="n">Survives</th><th class="n">Cost or margin</th><th></th></tr>${rows}</table>
        <div style="display:flex;justify-content:flex-end;margin-top:8px"><button data-close="1" class="on">Back to the sea</button></div>`,
      );
      el.classList.remove('hidden');
    },
    update() {
      const g = ctx.game(),
        n = books(g).storms.length;

      if (Math.floor(g.t) === hour) return;
      hour = Math.floor(g.t);

      for (let i = 0; i < n; i++) {
        if (shown.has(i)) continue;
        const s = stormLog(g, i);

        if (!s?.over || !s.crews.length) continue;

        if (!primed)
          shown.add(i); // (passed before this session: in the desk's logbook, not popped up)
        else panel.show(i);
      }

      primed = true;
    },
    close() {
      if (el.classList.contains('hidden')) return false;
      el.classList.add('hidden');

      return true;
    },
  };

  return panel;
}
