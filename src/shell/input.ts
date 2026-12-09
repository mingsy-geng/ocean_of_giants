// The input: the keys, clicking and hovering on the sea (a vessel, an animal group, a site), the
// site's job menu on a right-click, double-click to follow, and the survey lens's drag on the sea.
import * as THREE from 'three';
import { crewOf, crews, inPlay, pending, siteStatus, surveyed } from '../game/owf/queries';
import { crewStatus, nameOf } from '../game/owf/ui';
import type { App } from './app';
import { lookup } from '../kernel';
import { html } from '../present/ui/kit';

/** Did the event happen in (or on) a form field matching `sel`? Keys typed there are the field's, not the game's. */
const inField = (e: Event, sel: string): boolean => e.target instanceof Element && !!e.target.closest(sel);

/** Where the keys and the pointer are the text's, not the game's (the editors' text boxes). */
const FIELDS = 'input, select, textarea';

/** The key map (data, so keys can be remapped): a key, with 'ctrl+' or 'shift+' for a chord, to an action. */
export const KEYMAP = {
  'ctrl+s': 'quickSave',
  ' ': 'play',
  '1': 'speed1',
  '2': 'speed2',
  '3': 'speed3',
  '4': 'speed4',
  '5': 'speed5',
  '+': 'faster',
  '=': 'faster',
  '-': 'slower',
  t: 'turns',
  g: 'go',
  w: 'wait',
  l: 'look',
  u: 'under',
  k: 'wake',
  'shift+k': 'wakeStyle',
  n: 'noise',
  y: 'survey',
  b: 'board',
  r: 'report',
  s: 'season',
  c: 'desk',
  i: 'tags',
  m: 'mute',
  j: 'music',
  h: 'help',
  tab: 'chart',
  x: 'hexes',
  home: 'farm',
  end: 'quay',
  f: 'follow',
  v: 'nextVessel',
  'shift+v': 'prevVessel',
  'shift+r': 'reveal',
  escape: 'close',
} satisfies Record<string, string>;

/** The action a key event asks for: its chord first ('ctrl+s', 'shift+r'), then the key alone. */
export function actionOf(
  e: { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
  map: Readonly<Record<string, string>> = KEYMAP,
): string | undefined {
  const k = e.key.toLowerCase();

  // (the fullest chord first: ctrl+shift+z is Redo, not ctrl+z's Undo)
  const ctrl = e.ctrlKey || e.metaKey,
    chord =
      (ctrl && e.shiftKey && lookup(map, `ctrl+shift+${k}`)) ||
      (ctrl && lookup(map, `ctrl+${k}`)) ||
      (e.shiftKey && lookup(map, `shift+${k}`));

  if (chord) return chord;

  return e.ctrlKey || e.metaKey ? undefined : lookup(map, k);
}

const MODES = {
  roam: 'roaming',
  flee: 'fleeing the piling noise',
  evade: 'keeping clear',
  hunt: 'hunting',
  feed: 'feeding',
  bowride: 'riding a bow wave',
  baitball: 'balled up by predators',
  scatter: 'scattering',
} satisfies Record<string, string>;

export function bindInput(app: App, canvas: HTMLCanvasElement): void {
  const cam = app.camera,
    P = app.presenter,
    hud = app.hud;

  const ndc = (e: MouseEvent) =>
    new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);

  const chartPanel = () => hud.get('chart');
  const siteMenu = () => hud.get('siteMenu');

  // no browser menu or text selection anywhere in the game: right-click is the game's (a site's jobs, the orbit)
  for (const ev of ['selectstart', 'dragstart'])
    document.addEventListener(
      ev,
      (e) => {
        if (!inField(e, FIELDS)) e.preventDefault();
      },
      { signal: app.life.signal },
    );
  document.addEventListener(
    'contextmenu',
    (e) => {
      if (!inField(e, FIELDS)) e.preventDefault();
    },
    { signal: app.life.signal },
  );
  cam.onMode = (m) => {
    if (m === 'chart' && app.lens.under) app.setLens('under');
    hud.toast(m === 'chart' ? 'The chart: wheel in or double-click to go back to the sea' : 'The sea');
  };

  // the survey lens takes a Ctrl+drag: a rectangle on the sea is Sounder's next survey (a plain drag pans, as in
  // every view: the drag standard)
  let areaStart: THREE.Vector3 | null = null;
  cam.leftTool = (phase, e) => {
    if (!app.lens.survey || (phase === 'down' && !e.ctrlKey)) return false;
    const p = cam.groundAt(e.clientX, e.clientY);

    if (phase === 'down') {
      if (!p) return false;
      areaStart = p;

      return true;
    }

    if (!p || !areaStart) return true;

    const s = areaStart,
      rect = { x0: Math.min(s.x, p.x), z0: Math.min(s.z, p.z), x1: Math.max(s.x, p.x), z1: Math.max(s.z, p.z) };

    P.showArea(rect);

    if (phase === 'up') {
      areaStart = null;

      if (rect.x1 - rect.x0 < 60 || rect.z1 - rect.z0 < 60) {
        P.showArea(null);

        return true;
      }

      const r = app.game.commands.dispatch('orderSurvey', rect);
      hud.toast(r.ok ? `Sounder: ${String(r.lines)} survey lines ordered` : (r.why ?? ''));

      if (r.ok) app.select('survey');
      setTimeout(() => P.showArea(null), 2500);
    }

    return true;
  };

  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons) return;

    const g = app.game,
      id = P.pickVessel(ndc(e), cam.active, cam.mode === 'chart' ? app.chart : null);

    canvas.style.cursor = id ? 'pointer' : app.lens.survey && e.ctrlKey ? 'crosshair' : '';
    const c = id && id !== 'tow' ? crewOf(g, id) : undefined;

    if (c) {
      hud.tip(html`<b>${nameOf(g, c)}</b> · ${crewStatus(g, c).act}`, e.clientX, e.clientY);

      return;
    }

    const gp = cam.mode === 'chart' ? null : cam.groundAt(e.clientX, e.clientY);
    const m = gp && P.marine.pick(gp.x, gp.z, Math.max(40, cam.dist * 0.035));

    if (m) {
      const n = g.marine.visibleN(m),
        S = g.content.species[m.sp],
        what = lookup(MODES, m.mode) ?? m.mode;

      const extra = [
        m.fear && m.mode !== 'flee' ? 'keeping away from the piling' : '',
        Number.isFinite(m.rl) ? `hears ${m.rl.toFixed(0)} dB` : '',
        m.harm.pts ? 'permanent hearing damage' : m.harm.tts ? 'temporary hearing loss' : '',
      ].filter(Boolean);

      hud.tip(
        html`<b>${S.label}${n > 1 ? ` ×${n}` : ''}</b> · ${what} · ${m.depth.toFixed(0)} m down${extra.length ? ` · ${extra.join(' · ')}` : ''}`,
        e.clientX,
        e.clientY,
      );

      return;
    }

    const s = P.pickSite(ndc(e), cam.active);

    if (s)
      hud.tip(
        html`<b>${s.name}</b> · ${siteStatus(g, s)} · depth ${s.depth.toFixed(0)} m${surveyed(g, s) ? '' : ' (not yet surveyed)'}${s.build && !s.live ? ' · right-click: its jobs' : ''}`,
        e.clientX,
        e.clientY,
      );
    else hud.tip(null);
  });
  canvas.addEventListener('pointerup', (e) => {
    // (a way to play may take the click first: Fleet's selection and orders mark it handled)
    if (!cam.wasClick() || e.defaultPrevented) return;

    if (e.button === 0) {
      siteMenu()?.close?.();
      const id = P.pickVessel(ndc(e), cam.active, cam.mode === 'chart' ? app.chart : null);

      // a vessel first; else a turbine (its SCADA card, and its wake alone under the lens); else open water lets
      // either go
      if (id) {
        app.select(id, true);

        return;
      }

      const t = cam.mode === 'chart' ? null : P.pickTurbine(ndc(e), cam.active);

      if (!t) app.select(null, false);
      app.ui.view.selectedSite = t;

      return;
    }

    if (e.button === 2) {
      // a site's jobs: the menu; shift queues it for the selected vessel
      const s = P.pickSite(ndc(e), cam.active);

      if (!s) {
        siteMenu()?.close?.();

        return;
      }

      if (e.shiftKey && app.sel) siteMenu()?.queue(s);
      else siteMenu()?.open(s, e.clientX, e.clientY);
    }
  });
  canvas.addEventListener('dblclick', (e) => {
    if (cam.mode === 'chart') return; // (on the chart a double-click drops into the 3D view: camera.ts)
    const id = P.pickVessel(ndc(e), cam.active, null);

    if (id) {
      cam.following = id;
      cam.goal.dist = Math.min(cam.goal.dist, 1200);
    }
  });

  const vessel = (step: number) => {
    const g = app.game,
      ids = crews(g)
        .filter((x) => inPlay(g, x))
        .map((x) => x.id);

    if (ids.length) app.select(ids[(ids.indexOf(app.sel ?? '') + ids.length + step) % ids.length]);
  };

  const lens = (name: 'under' | 'wake' | 'noise' | 'survey') => () => app.setLens(name);

  const ACTIONS = {
    quickSave: () => app.saveGame('quick'),
    play: () => app.time.togglePause(),
    speed1: () => app.time.setSpeed(0), // the speeds: 1m, ⅛, ¼, 1, 4 h per second
    speed2: () => app.time.setSpeed(1),
    speed3: () => app.time.setSpeed(2),
    speed4: () => app.time.setSpeed(3),
    speed5: () => app.time.setSpeed(4),
    faster: () => app.time.setSpeed(app.time.speed + 1),
    slower: () => app.time.setSpeed(app.time.speed - 1),
    turns: () => app.time.toggleMode(),
    go: () => app.go(),
    wait: (e) => {
      if (pending(app.game).length && !e.repeat) app.wait();
    },
    look: () => app.lookAt(),
    under: lens('under'),
    wake: lens('wake'),
    wakeStyle: () => {
      // the wake lens's 3D wakes: condensation, or coloured by how they slow the wind (and the lens on, to see it)
      const v = app.ui.view;
      v.wakePrefs = { ...v.wakePrefs, style: v.wakePrefs.style === 'smoke' ? 'flow' : 'smoke' };

      if (!app.lens.wake) app.setLens('wake');
    },
    noise: lens('noise'),
    survey: lens('survey'),
    // (the Watch's table; operating, the Control Room)
    board: () => (hud.get('watch') ?? hud.get('controlRoom') ?? hud.get('board'))?.toggleFold(),
    report: () => app.report(),
    season: () => hud.get('seasonBoard')?.toggle(), // (the summer's campaigns)
    desk: () => hud.get('desk')?.toggleFold(),
    tags: () => {
      const tags = hud.get('tags');

      if (tags) tags.on = !tags.on;
    },
    mute: () => app.toggleMute(),
    music: () => app.toggleMusic(),
    help: () => hud.get('help')?.open(),
    chart: () => chartPanel()?.go('chart'),
    hexes: () => app.toggleHexGrid(),
    farm: () => chartPanel()?.go('farm'),
    quay: () => chartPanel()?.go('quay'),
    follow: () => (cam.following = cam.following ? false : (app.sel ?? false)),
    nextVessel: () => vessel(1),
    prevVessel: () => vessel(-1),
    mods: () => hud.get('modManager')?.toggle(),
    reveal: () => {
      const u = P.seabed.uniforms.uRevealAll;
      u.value = 1 - u.value;
    },
    close: () => {
      if (!hud.closePops()) app.select(null);
    },
  } satisfies Record<string, (e: KeyboardEvent) => void>;

  addEventListener(
    'keydown',
    (e) => {
      if (inField(e, FIELDS)) return;

      const act = actionOf(e, app.present.keyMap()),
        help = hud.get('help');

      // the start card: Space, Enter or Esc starts the campaign
      if (help?.shown && (act === 'play' || act === 'close' || e.key === 'Enter')) {
        e.preventDefault();
        help.hide();

        if (help.first) app.start(); // (help in the middle of a game: a paused game stays paused)

        return;
      }

      if (!act) return;

      if (act === 'play' || act === 'chart' || act === 'quickSave') e.preventDefault();
      (lookup(ACTIONS, act) ?? app.present.actions.get(act))?.(e);
    },
    { signal: app.life.signal },
  );
}
