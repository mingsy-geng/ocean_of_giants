// Experiences in the page (docs/architecture.md section 11): `?experience=<id>` opens the manifest's
// activity and runs its entry. A demo is played by the director: its beats are data (the experience's `beats`), each
// a cut (the clock run, unseen, to a moment), a camera, lenses, a caption and its narration (as the tour's),
// and how long it plays and how fast the clock runs meanwhile. Kiosk mode adds no game interface, an attract loop (it
// starts again at its end) and a reset when idle (a visitor's touch pauses it; left alone, it starts again). A
// sandbox opens the world with the editors and the clock held. A study runs headless (`oog study`), not here.
import { expectSchema, fromJSON, isString, toJSON, type Json } from '../kernel';
import { Type } from '@sinclair/typebox';
import { Beat as BeatSchema, Experience, experienceUrl, inFolder, type Beat } from '../platform/content';
import { cameraViews, type LensName } from '../game/owf/ui';

import { crewOf, site } from '../game/owf/queries';
import { autopilot } from '../game/owf/session/autopilot';
import { conditionMet, type StepClock } from '../game/owf/session/conditions';
import { VESSEL } from '../libs/maritime/components';
import { frames } from '../present/lifecycle';
import { App } from './app';
import type { Shell } from './shell';
import './experience.css';

const LENSES: readonly LensName[] = ['under', 'wake', 'noise', 'survey'];

/** Let the page go on (draw, play) for a moment: a message to itself (a timer would be throttled when hidden). */
const breath = (): Promise<void> =>
  new Promise((ok) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => ok();
    c.port2.postMessage(0);
  });

/** The demo's director: its beats in order, in real time, over the 3D world. */
export class Director {
  private i = -1;
  private t = 0;
  private cutting = false;
  private held = false;

  /** Paused (a kiosk touched): the frames, a cut's run and the narration all wait. */
  get paused(): boolean {
    return this.held;
  }

  set paused(on: boolean) {
    this.held = on;

    if (on) this.voice?.pause();
    else if (this.voice && !this.voice.ended) void this.voice.play().catch(() => undefined);
  }
  private readonly caption = document.createElement('div');
  private readonly title = document.createElement('div');
  private voice: HTMLAudioElement | null = null;
  /** The last place the camera was cut to ('here' stays there). */
  private here: { x: number; z: number } | null = null;

  constructor(
    private readonly app: App,
    private readonly beats: readonly Beat[],
    private readonly o: { auto: number; kiosk: boolean; title?: string; onEnd: () => void },
  ) {
    this.caption.id = 'exp-caption';
    this.title.id = 'exp-title';
    this.title.textContent = o.title ?? '';
    document.body.append(this.caption, this.title);
    document.body.classList.add('exp-on'); // (the interface hidden unless a beat shows it: experience.css)
    app.life.signal.addEventListener('abort', () => this.stop(), { once: true });
    frames.add((now) => this.frame(now), app.life.signal);
    void this.next();
  }

  private last = 0;

  private frame(now: number): void {
    // (the world and the camera step at most 0.1 s a frame; the beat's own clock keeps to the wall's, so a slow frame
    // doesn't leave the pictures behind the narration; a page come back from hiding, 1 s)
    const real = this.last ? Math.min(1, (now - this.last) / 1000) : 0,
      dt = Math.min(0.1, real);

    this.last = now;
    const b = this.beats[this.i];

    if (!b || this.cutting || this.paused) return;

    const g = this.app.game,
      c = this.app.camera;

    if (b.rate) {
      autopilot(g, this.o.auto);
      g.advance(b.rate * dt);
    }

    if (b.orbit) c.goal.yaw += b.orbit * dt;

    if (b.zoom) c.goal.dist = Math.max(120, c.goal.dist + b.zoom * dt);
    this.t += real;

    if (this.t >= b.seconds) void this.next();
  }

  /** On to the next beat: its cut (the clock run unseen, a little at a time so the page breathes), then its shot. */
  private async next(): Promise<void> {
    if (this.cutting) return;
    this.i++;
    this.t = 0;
    const b = this.beats[this.i];

    if (!b) {
      this.o.onEnd();

      return;
    }

    this.say(b);
    const g = this.app.game;

    if (b.cut) {
      this.cutting = true;
      document.body.classList.add('exp-cutting');

      const since = g.t,
        seen = new Set<string>(),
        at: StepClock = { t: null },
        off = g.events.onAny((type) => seen.add(type));

      try {
        let slice = performance.now();

        while (!conditionMet(this.app.game, b.cut, since, seen, at) && g.t - since < 24 * 60) {
          // (paused: the cut waits too)
          while (this.paused && !this.app.life.signal.aborted) await breath();

          autopilot(g, this.o.auto);
          g.advance(0.1);

          // (a breath every 20 ms: the page draws and the voice goes on; a message, which no hidden page throttles)
          if (performance.now() - slice > 20) {
            await breath();
            slice = performance.now();
          }

          if (this.app.life.signal.aborted) return;
        }
      } finally {
        off();
        this.cutting = false;
        document.body.classList.remove('exp-cutting');
      }
    }

    this.shot(b);
  }

  private say(b: Beat): void {
    this.caption.textContent = b.caption ?? '';
    this.caption.classList.toggle('on', Boolean(b.caption));
    this.voice?.pause();
    this.voice = null;

    if (b.say) {
      const v = new Audio(inFolder('voice', `demo/${b.id}.mp3`));
      v.volume = 0.9;
      void v.play().catch(() => undefined); // (a page not yet touched may not play sound: the caption says it)
      this.voice = v;
    }
  }

  /** The beat's shot: the camera cut to its place, its lenses, the interface shown or not. */
  private shot(b: Beat): void {
    const app = this.app,
      g = app.game;

    app.setLens('sea');

    for (const l of b.lens ?? []) {
      const lens = LENSES.find((x) => x === l);

      if (lens) app.setLens(lens);
    }

    document.body.classList.toggle('exp-hud', b.hud === 'play' && !this.o.kiosk);

    if (!b.camera) return;

    const C = b.camera,
      V = cameraViews(g.map),
      named = Object.entries(V).find(([k]) => k === C.at)?.[1];

    let p = named ? { x: named.x, z: named.z } : null,
      follow: string | false = false;

    if (C.at === 'here') p = this.here;
    else if (C.at === 'oss') p = { ...g.map.oss };
    else if (C.at.startsWith('vessel:')) {
      const id = C.at.slice('vessel:'.length),
        v = g.store.get(id, VESSEL);

      p = v ? { ...v.pos } : null;
      follow = C.follow ? id : false;
    } else if (C.at === 'turbine') {
      const s = crewOf(g, 'wtiv')?.task?.site,
        at = s ? site(g, s) : null;

      p = at ? { x: at.x, z: at.z } : null;
    }

    if (!p) return;
    this.here = p;
    const c = app.camera;

    if (c.mode === 'chart') c.setMode('3d');
    app.camFloor = C.y ?? null;
    c.floorY = C.y ?? (app.lens.under ? -0.8 * g.bathy.chartDepth(p.x, p.z) : 30);
    c.goal.target.set(p.x + (C.dx ?? 0), c.floorY, p.z + (C.dz ?? 0));
    c.target.copy(c.goal.target);
    c.dist = c.goal.dist = C.dist ?? c.goal.dist;
    c.yaw = c.goal.yaw = C.yaw ?? c.goal.yaw;
    c.pitch = c.goal.pitch = C.pitch ?? c.goal.pitch;
    c.following = follow;
  }

  stop(): void {
    this.i = this.beats.length;
    this.voice?.pause();
    this.caption.remove();
    this.title.remove();
    document.body.classList.remove('exp-on', 'exp-hud', 'exp-cutting');
  }

  /** Where it is (the protocol's view). */
  state(): Json {
    return fromJSON(
      toJSON({ beat: this.beats[this.i]?.id ?? null, of: this.beats.length, at: this.i, paused: this.paused }),
    );
  }
}

/** A kiosk: no game interface; a touch pauses the demo, and left alone it starts again. */
function kiosk(director: Director, o: { idle_s: number; restart: () => void }, signal: AbortSignal): void {
  document.body.classList.add('kiosk');
  signal.addEventListener('abort', () => document.body.classList.remove('kiosk', 'kiosk-paused'), { once: true });
  let idle: ReturnType<typeof setTimeout> | undefined;

  const touched = (e: Event): void => {
    e.stopPropagation();
    e.preventDefault();
    director.paused = true;
    document.body.classList.add('kiosk-paused');
    clearTimeout(idle);
    idle = setTimeout(o.restart, o.idle_s * 1000);
  };

  for (const ev of ['pointerdown', 'keydown', 'wheel', 'contextmenu'])
    addEventListener(ev, touched, { capture: true, signal, passive: false });
  signal.addEventListener('abort', () => clearTimeout(idle), { once: true });
}

/** The manifest of an experience (public/data/experiences/<id>.json; a mod's, `<mod>:<id>`, in
 *  mods/<mod>/experiences/<id>.json), checked. */
export async function experienceOf(id: string): Promise<Experience> {
  const r = await fetch(experienceUrl(id));

  // a dev server answers a missing file with the page itself: no experience either
  if (!r.ok || (r.headers.get('content-type') ?? '').includes('text/html'))
    throw new Error(`there is no experience called “${id}”`);

  return expectSchema(Experience, fromJSON(await r.text()), `experience ${id}`);
}

/** Run an experience on the page: its activity opened, then its entry (the demo's director, the sandbox's editors). */
export async function launch(shell: Shell, exp: Experience, restart: () => void): Promise<Director | null> {
  if (exp.kind === 'study')
    throw new Error(`“${exp.name}” is a study: it runs headless (node tools/oog.ts study ${exp.id})`);

  // the experience's own skin, else the one the page's address asked for, kept in the address
  const asked = new URLSearchParams(location.search).get('skin'),
    worn = exp.skin ?? asked,
    skin = worn ? `&skin=${encodeURIComponent(worn)}` : '';

  await shell.open(`${exp.address ?? ''}${skin}`, false);
  history.replaceState(
    null,
    '',
    `${location.pathname}?experience=${exp.id}${asked ? `&skin=${encodeURIComponent(asked)}` : ''}`,
  );
  const app = shell.activity;

  if (!(app instanceof App)) return null;

  if (exp.kind === 'sandbox') {
    app.hud.get('editor')?.editor.toggle(true);

    return null;
  }

  if (exp.kind !== 'demo' || !exp.beats?.length) return null;
  app.hud.get('help')?.hide();

  const K = exp.kiosk,
    life = new AbortController();

  app.life.signal.addEventListener('abort', () => life.abort(), { once: true });

  const director = new Director(app, exp.beats, {
    auto: exp.auto ?? 0.6,
    kiosk: Boolean(K),
    title: K?.title,
    onEnd: () => {
      // the attract loop: hold the last shot, then start again
      if (K) setTimeout(() => !life.signal.aborted && restart(), K.pause_s * 1000);
    },
  });

  if (K) kiosk(director, { idle_s: K.idle_s, restart }, life.signal);

  return director;
}

/** `?experience=<id>` as the page boots: the shell opens it (and again, from the top, on a restart). */
export async function bootExperience(shell: Shell, id: string): Promise<void> {
  const exp = await experienceOf(id);
  let current: Director | null = null;

  const restart = (): void => {
    current?.stop();
    void launch(shell, exp, restart).then((d) => (current = d));
  };

  current = await launch(shell, exp, restart);
}

/** Beats from JSON (the protocol's director.play), checked. */
export const directorBeats = (j: Json): Beat[] => expectSchema(Type.Array(BeatSchema), j, 'the beats');

/** An experience's manifest, from JSON (the protocol's experience.launch). */
export const experienceFrom = (j: Json): Experience =>
  expectSchema(Experience, isString(j) ? fromJSON(j) : j, 'the experience');
