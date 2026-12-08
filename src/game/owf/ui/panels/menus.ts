// The ribbon's pop-ups: settings (the art style, how calls work, tags, full screen; developer: the wind, the whole
// seabed), save and load (the autosave, a quick save and three slots in this browser; files to keep or share), and the
// sound menu (a volume per channel, mute, music).
import './saves.css';
import { JOBS, WIND } from '../../queries';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { closest, dataOf, eur, mount, word } from '../../../../present/ui/dom';
import { draw, html, icon, nothing, type View } from '../../../../present/ui/kit';
import { ART_STYLES } from '../../../../present/ui/context';
import { lookup } from '../../../../kernel';
import { skinChoices } from '../../../../present/ui/skin-panel';
import { pageFullScreen } from '../../../../present/ui/fullscreen';

/** A settings checkbox: its key (data-set), ticked or not (the attribute for the markup, the property for a redraw
 *  after the player has clicked it). */
const check = (k: string, on: boolean): View =>
  html`<input type="checkbox" data-set="${k}" ?checked=${on} .checked=${on}>`;

/** The tags panel's switch (I). */
export interface TagsSwitch extends Panel {
  on: boolean;
}

export function makeSettings(hud: Hud): Panel & { open(): void } {
  const { ctx } = hud,
    app = ctx.app;

  const el = mount(hud.root, 'div', 'settings', 'paper pop hidden');

  function fill(): void {
    const g = ctx.game(),
      t = ctx.time,
      wind = g.store.resource(WIND).from,
      tags = hud.get('tags'),
      fs = pageFullScreen();

    draw(
      el,
      html`<h3>Settings</h3>
      <div class="row">Art style ${(['A', 'B', 'C'] as const).map((s) => html`<button data-style="${s}" class="${app.style === s ? 'on' : ''}">${s}</button>`)}</div>
      <div class="row">Skin ${skinChoices(app.skin)}</div>
      <label>${check('lift', g.store.resource(JOBS).granularity === 'lift')} Decide per lift (a GO for each step)</label>
      <label>${check('hold', t.autoPause)} A call holds the clock</label>
      <label>${check('tempo', t.adaptive)} Adaptive tempo (slow for your lifts)</label>
      <label>${check('tags', !!tags?.on)} Tags on the sea (I)</label>
      <div class="row">Wakes in 3D (Shift+K) ${(['smoke', 'flow'] as const).map((s) => html`<button data-wakestyle="${s}" class="${ctx.view.wakeStyle === s ? 'on' : ''}">${s === 'smoke' ? 'Smoke' : 'Flow'}</button>`)}</div>
      ${fs.available ? html`<label>${check('fullscreen', fs.on)} Full screen (F11)</label>` : nothing}
      <h3 style="margin-top:8px">Developer</h3>
      <label>Wind from <input type="range" data-set="wind" min="0" max="359" value="${wind}" .value=${String(wind)}> <span>${wind}°</span></label>
      <label>${check('reveal', ctx.view.revealAll)} Reveal the whole seabed</label>
      <small>Seed ${app.seed} · <button data-newseed title="The same farm and way to play, new weather">new seed</button></small>`,
    );
  }

  el.addEventListener('change', (e) => {
    const inp = e.target;

    if (!(inp instanceof HTMLInputElement)) return;
    const k = inp.dataset.set;

    if (k === 'lift') ctx.dispatch('setGranularity', { granularity: inp.checked ? 'lift' : 'task' });

    if (k === 'hold') ctx.time.autoPause = inp.checked;

    if (k === 'tempo') ctx.time.adaptive = inp.checked;

    if (k === 'tags') {
      const tags = hud.get('tags');

      if (tags) tags.on = inp.checked;
    }

    if (k === 'wind') {
      ctx.dispatch('setWind', { from: +inp.value });
      fill(); // (the readout is the template's: written by hand, the next draw would lose it)
    }

    if (k === 'reveal') ctx.view.revealAll = inp.checked;

    // (the box then shows what the screen did: a browser may refuse, or the window was already full screen)
    if (k === 'fullscreen') void pageFullScreen().toggle().finally(fill);
  });
  el.addEventListener('click', (e) => {
    if (closest(e, '[data-newseed]')) {
      app.restart(app.seed + 1, app.rings, false);

      return;
    }

    const ws = closest(e, '[data-wakestyle]')?.dataset.wakestyle;

    if (ws === 'smoke' || ws === 'flow') {
      ctx.view.wakeStyle = ws;
      fill();
    }

    const sk = closest(e, '[data-skin]')?.dataset.skin;

    // every panel, the canvases and the 3D chart follow; the row marks it once it is on
    if (sk) void app.setSkin(sk).then(fill);

    const b = closest(e, '[data-style]');

    if (b) {
      const style = word(b.dataset.style, ART_STYLES);

      if (style) app.setStyle(style);
      fill();
    }
  });

  return { open: () => hud.toggle('settings', fill) };
}

const SLOT_NAMES = {
  auto: 'Autosave',
  quick: 'Quick save',
  1: 'Slot 1',
  2: 'Slot 2',
  3: 'Slot 3',
} satisfies Record<string, string>;

export function makeSaves(hud: Hud): Panel & { open(): void } {
  const app = hud.ctx.app;
  const el = mount(hud.root, 'div', 'saves', 'paper pop hidden');

  const whenSaved = (iso: string) => {
    try {
      const d = new Date(iso);

      return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    } catch {
      return '';
    }
  };

  // (a load or a delete asks once: the button it asks on, until a second click or three seconds)
  let asking = '',
    askTimer = 0;

  function fill(): void {
    const rows = (['auto', 'quick', '1', '2', '3'] as const).map((slot) => {
      const i = app.slotInfo(slot);

      const what = i
        ? html`<b>${i.clock}</b> · ${i.revenue === undefined ? html`${i.live}/${i.sites} live · ${eur(i.cost)}` : html`${eur(i.revenue)} earned`}<br><small>${i.sites} turbines, seed ${i.seed} · saved ${whenSaved(i.savedAt)}</small>`
        : html`<small>empty</small>`;

      return html`<div class="slot"><span class="nm">${SLOT_NAMES[slot]}</span><span class="what">${what}</span><span class="b">${slot === 'auto' ? nothing : html`<button data-save="${slot}" title="Save the game here">Save</button>`}${i ? html`<button data-load="${slot}" class=${asking === `load:${slot}` ? 'sure' : nothing} title="Load this game (the one you leave goes to the autosave)">${asking === `load:${slot}` ? 'Sure?' : 'Load'}</button><button data-del="${slot}" class=${asking === `del:${slot}` ? 'sure' : nothing} title="Delete this save">${asking === `del:${slot}` ? 'Delete?' : icon('remove')}</button>` : nothing}</span></div>`;
    });

    draw(
      el,
      html`<h3>Save and load</h3>${rows}
      <label>${check('autosave', app.autosaveOn)} Autosave every game day, and when you leave</label>
      <div class="row"><button data-save="export" title="Download this game as a file">Export to a file</button><button data-save="import" title="Open a saved game from a file">Import a file…</button></div>
      <small>Saves live in this browser. Loading puts the game back exactly as it was saved. <kbd>Ctrl</kbd>+<kbd>S</kbd>: quick save.</small>`,
    );
  }

  el.addEventListener('click', (e) => {
    const b = closest(e, 'button');

    if (!b) return;

    // a second click loads or deletes
    const sure = (k: string) => {
      clearTimeout(askTimer);

      if (asking === k) {
        asking = '';

        return true;
      }

      asking = k;
      fill();
      askTimer = window.setTimeout(() => {
        asking = '';
        fill();
      }, 3000);

      return false;
    };

    if (b.dataset.save === 'export') app.exportGame();
    else if (b.dataset.save === 'import') app.importGame();
    else if (b.dataset.save) app.saveGame(b.dataset.save);
    else if (b.dataset.load) {
      if (sure(`load:${b.dataset.load}`)) app.loadGame(b.dataset.load);

      return;
    } else if (b.dataset.del) {
      if (!sure(`del:${b.dataset.del}`)) return;
      app.deleteSlot(b.dataset.del);
    }

    fill();
  });
  el.addEventListener('change', (e) => {
    const inp = e.target;

    if (inp instanceof HTMLInputElement && inp.dataset.set === 'autosave') app.autosaveOn = inp.checked;
  });

  return { open: () => hud.toggle('saves', fill) };
}

const CHANNEL_NAMES = {
  master: 'Master',
  music: 'Music',
  voice: 'Captains',
  ambience: 'Sea and wind',
  machinery: 'Machinery',
  interface: 'Interface',
} satisfies Record<string, string>;

export function makeSoundMenu(hud: Hud): Panel & { open(): void } {
  const { ctx } = hud;
  const el = mount(hud.root, 'div', 'audioMenu', 'paper pop hidden');

  function fill(): void {
    const a = ctx.audio;
    draw(
      el,
      html`<h3>Sound</h3>${a.channels.map((c) => html`<label>${lookup(CHANNEL_NAMES, c) ?? c}<input type="range" min="0" max="1" step="0.05" value="${a.vol[c]}" .value=${String(a.vol[c])} data-vol="${c}"></label>`)}
      <div class="row"><button data-mute="1" class="${a.muted ? 'on' : ''}">${a.muted ? 'Unmute' : 'Mute'} <span class="k">M</span></button><button data-music="1" class="${a.musicOn ? '' : 'on'}">${a.musicOn ? 'Music off' : 'Music on'} <span class="k">J</span></button></div>`,
    );
  }

  el.addEventListener('input', (e) => {
    const r = closest(e, '[data-vol]');

    if (r instanceof HTMLInputElement) ctx.audio.setVolume(dataOf(r, 'vol'), +r.value);
  });
  el.addEventListener('click', (e) => {
    if (closest(e, '[data-mute]')) {
      ctx.app.toggleMute();
      fill();
    }

    if (closest(e, '[data-music]')) {
      ctx.app.toggleMusic();
      fill();
    }
  });

  return { open: () => hud.toggle('audioMenu', fill) };
}
