// The Wakes panel (from the Settings): how the turbines' 3D wakes are drawn. Under the wake lens (K): the style
// (Shift+K: condensation, or coloured by how the wake slows the wind), its colours and its opacity, and whether the
// 2D wake field at hub height shows under the 3D wakes (off unless asked for). In the weather:
// whether the wakes the moisture makes visible show without the lens (white, as strong as the moisture makes them,
// times their own opacity), with what the air is doing now. Each change shows at once and is kept between games.
import './wakes.css';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { closest, mount } from '../../../../present/ui/dom';
import { draw, html, type View } from '../../../../present/ui/kit';
import { WAKE_PREFS, type WakePrefs } from '../../../../present/theme/wakes';
import { moistureText, type Moisture, type WakeVisibility } from '../../../../libs/maritime/env/moisture';

const pct = (v: number) => `${Math.round(100 * v)}%`;

/** What the air is doing now, and what it shows of the wakes, in words. */
export function airNow(m: Moisture | null, seen: WakeVisibility, natural: boolean): string {
  if (!m) return 'Under the sea: no air to read.';

  const now = `Now: ${moistureText(m)}.`;

  if (!natural) return now;

  if (Math.max(seen.tips, seen.mist) < 0.02) {
    const why = m.rain > 0.1 ? 'rain hides them' : m.u10 > 13 ? 'too windy' : m.dT < 0 ? 'unstable air' : 'too dry';

    return `${now} No wakes show (${why}).`;
  }

  return `${now} Wakes show: the tip vortices ${pct(seen.tips)}, the mist ${pct(seen.mist)}.`;
}

/** An opacity slider (0-200%) for a setting. */
const opacity = (k: 'opacity' | 'naturalOpacity', v: number): View =>
  html`<label>Opacity <input type="range" data-wake="${k}" min="0" max="200" step="5" .value=${String(Math.round(100 * v))}> <span>${pct(v)}</span></label>`;

const colour = (k: 'color' | 'pale' | 'deep', label: string, v: string): View =>
  html`<label>${label} <input type="color" data-wake="${k}" .value=${v}></label>`;

export function makeWakeMenu(hud: Hud): Panel & { open(): void } {
  const view = hud.ctx.view;
  const el = mount(hud.root, 'div', 'wakeMenu', 'paper pop hidden');
  let since = 0;

  function fill(): void {
    const p = view.wakePrefs,
      air = view.wakeAir;

    draw(
      el,
      html`<h3>Wakes</h3>
      <h4>Under the wake lens (K)</h4>
      <div class="row">Style ${(['smoke', 'flow'] as const).map((s) => html`<button data-wakestyle="${s}" class="${p.style === s ? 'on' : ''}">${s === 'smoke' ? 'Smoke' : 'Flow'}</button>`)} <small>Shift+K</small></div>
      ${p.style === 'smoke' ? colour('color', 'Colour', p.color) : html`<div class="row">${colour('pale', 'Little slowed', p.pale)} ${colour('deep', 'Much slowed', p.deep)}</div>`}
      ${opacity('opacity', p.opacity)}
      <label><input type="checkbox" data-wake="sheet" ?checked=${p.sheet} .checked=${p.sheet}> Show the 2D wake field at hub height</label>
      <small>Every turbine's wake, and a stopped one's (the wind past its still blades); click a turbine to see its wake alone.</small>
      <h4>In the weather</h4>
      <label><input type="checkbox" data-wake="natural" ?checked=${p.natural} .checked=${p.natural}> Show the wakes the weather makes visible</label>
      <small>Moist air lifted off a colder sea condenses in a turbine's wake: white, without the lens, as strong as the moisture makes it.</small>
      ${p.natural ? opacity('naturalOpacity', p.naturalOpacity) : ''}
      <small class="air">${airNow(air.moisture, air.seen, p.natural)}</small>
      <div class="row"><button data-wakereset>Defaults</button></div>`,
    );
  }

  const set = (q: Partial<WakePrefs>) => {
    view.wakePrefs = { ...view.wakePrefs, ...q };
    fill();
  };

  // (input: the colours and the sliders as they move; change: the box)
  el.addEventListener('input', (e) => {
    const inp = e.target;

    if (!(inp instanceof HTMLInputElement)) return;
    const k = inp.dataset.wake;

    if (k === 'color' || k === 'pale' || k === 'deep') set({ [k]: inp.value });

    if (k === 'opacity' || k === 'naturalOpacity') set({ [k]: +inp.value / 100 });
  });
  el.addEventListener('change', (e) => {
    const inp = e.target;

    if (!(inp instanceof HTMLInputElement)) return;

    if (inp.dataset.wake === 'natural') set({ natural: inp.checked });

    if (inp.dataset.wake === 'sheet') set({ sheet: inp.checked });
  });
  el.addEventListener('click', (e) => {
    const ws = closest(e, '[data-wakestyle]')?.dataset.wakestyle;

    if (ws === 'smoke' || ws === 'flow') set({ style: ws });

    if (closest(e, '[data-wakereset]')) set({ ...WAKE_PREFS });
  });

  return {
    open: () => hud.toggle('wakeMenu', fill),
    // the air's reading, twice a second while the panel is open
    update(dt) {
      since += dt;

      if (since < 0.5 || el.classList.contains('hidden')) return;
      since = 0;
      fill();
    },
  };
}
