// The turbine card: a turbine clicked in the 3D view opens its SCADA reading (queries/scada.ts), docked where a
// vessel's card goes - its state and why, its power against its rating, the wind at its hub against the free stream,
// the rotor, the blades' pitch, its thrust and turbulence, its yaw against the wind, its alarms - read twice a second
// while open. Under the wake lens (K) the selected turbine's wake is drawn alone; Esc, the close mark or a click on
// open water lets it go.
import './turbinecard.css';
import { scadaOf, type ScadaReading, type ScadaState } from '../../queries';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { closest, eurHour, mount } from '../../../../present/ui/dom';
import { draw, html, nothing } from '../../../../present/ui/kit';

export interface TurbineCard extends Panel {
  readonly id: string | null;
  /** Open (or keep) a turbine's card; null closes it. */
  select(id: string | null): void;
  hide(): void;
}

const LIGHT: Record<ScadaState, string> = {
  running: 'run',
  idle: 'idle',
  parked: 'idle',
  commissioning: 'idle',
  stopped: 'stop',
  fault: 'fault',
};

const pct = (v: number) => `${Math.round(100 * v)}%`;

/** A reading's rows: what SCADA shows of the turbine, in the words a control room uses. */
export function scadaRows(r: ScadaReading): [string, string][] {
  return [
    ['Power', `${r.power.toFixed(1)} MW of ${r.rated} (${pct(r.load)})`],
    [
      'Wind at hub',
      `${r.wind.toFixed(1)} m/s · free stream ${r.free.toFixed(1)}${r.wakeLoss >= 0.01 ? ` (wakes −${pct(r.wakeLoss)})` : ''}`,
    ],
    ['Rotor', r.turning ? `${r.rpm.toFixed(1)} rpm · thrust C_T ${r.ct.toFixed(2)}` : 'still'],
    ['Pitch', r.pitch],
    [
      'Yaw',
      `into the wind from ${Math.round(((r.windFrom % 360) + 360) % 360)}°${Math.abs(r.yawError) >= 1 ? ` (${r.yawError.toFixed(0)}° off)` : ''}`,
    ],
    ['Turbulence', pct(r.ti)],
  ];
}

export function makeTurbineCard(hud: Hud): TurbineCard {
  const { ctx } = hud;
  const el = mount(hud.root, 'aside', 'tcard', 'paper hidden');

  let id: string | null = null,
    since = 0;

  function fill(): void {
    if (!id) return;

    let r: ScadaReading;

    try {
      r = scadaOf(ctx.game(), id);
    } catch {
      card.hide();

      return;
    }

    const wake = ctx.app.lens.wake
      ? html`Its wake alone under the wake lens (K): ${r.turning ? 'the turning rotor’s' : 'the wind past its still blades'}.`
      : html`The wake lens (K) shows its wake alone.`;

    draw(
      el,
      html`<div class="head"><h3><span class="light ${LIGHT[r.state]}"></span>${r.name}<span class="x" data-t="close" title="Close (Esc)">×</span></h3>
        <div class="sub">${r.model} · ${r.rated} MW · SCADA</div></div>
      <div class="state ${LIGHT[r.state]}">${r.status}${r.lostPerHour ? html` · losing <b>${eurHour(r.lostPerHour)}</b>` : nothing}</div>
      <table>${scadaRows(r).map(([k, v]) => html`<tr><th>${k}</th><td>${v}</td></tr>`)}</table>
      <div class="alarms">${r.alarms.length ? r.alarms.map((a) => html`<div>⚠ ${a}</div>`) : html`<div class="ok">No alarms</div>`}</div>
      <small class="wake">${wake}</small>`,
    );
  }

  el.addEventListener('click', (e) => {
    if (closest(e, '[data-t="close"]')) ctx.view.selectedSite = null;
  });

  const card: TurbineCard = {
    get id() {
      return id;
    },
    select(next) {
      id = next;
      el.classList.toggle('hidden', !id);
      since = 0;
      fill();
    },
    hide() {
      id = null;
      el.classList.add('hidden');
    },
    update(dt) {
      // (a vessel selected lets the turbine go: one card at a time)
      if (id && ctx.app.sel) ctx.view.selectedSite = null;
      since += dt;

      if (!id || since < 0.5) return;
      since = 0;
      fill();
    },
    close() {
      if (!id) return false;
      ctx.view.selectedSite = null;

      return true;
    },
  };

  return card;
}
