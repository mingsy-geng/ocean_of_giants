// The demo playthrough for video capture (?capture=<id>; tools/capture.mjs takes one frame per call): its
// script is data (public/data/capture/<id>.json, platform/content/capture.ts): the beats of one campaign, in the order
// things happen, with fast-forwards (cuts) between them. The director owns the clock, the camera, the lenses and the
// HUD, and plays the beats one fixed 1/30 s frame at a time. Deterministic: same seed, same frames. Besides the beats
// it logs, for the edit (video/): the weather every 10 frames (the music, by the game's rule) and the captains' lines
// (the radio, with their portraits).
import type { App } from '../app';
import { cameraViews, type LensName } from '../../game/owf/ui';
import { VESSEL, type Site } from '../../libs/maritime/components';
import type { Game } from '../../game/owf/session/game';
import { books, clock, crewOf, pending, site, summary } from '../../game/owf/queries';
import { restoreGame, snapshotGame } from '../../game/owf/session/save';
import { conditionMet, type StepClock } from '../../game/owf/session/conditions';
import { expectSchema, found, fromJSON, lookup } from '../../kernel';
import {
  CaptureScript,
  captureUrl,
  type CaptureAction,
  type CaptureBeat,
  type CaptureCondition,
  type CaptureCut,
  type CaptureShot,
} from '../../platform/content';
import { LENS_NAMES } from '../../present/ui/context';
import { virtualClock, type VirtualClock } from './clock';
import { answer, working } from './rules';
import type { FrameState, Marker, VoiceMark } from './frames';

/** A capture script (public/data/capture/<id>.json), checked. */
export async function captureScript(id: string): Promise<CaptureScript> {
  const r = await fetch(captureUrl(id));

  if (!r.ok) throw new Error(`there is no capture script called “${id}”`);

  return expectSchema(CaptureScript, fromJSON(await r.text()), `capture ${id}`);
}

interface Shot {
  x: number;
  z: number;
  /** The camera's target height (default: the sea's, or the seabed's under water). */
  y?: number;
  dist?: number;
  yaw?: number;
  pitch?: number;
}

export class Demo {
  private f = 0;
  private i = -1;
  private pf = 0;
  private readonly beats: readonly CaptureBeat[];
  private readonly fps: number;
  private readonly markers: Marker[] = [];
  private readonly wx: number[][] = [];
  private readonly voices: VoiceMark[] = [];
  private readonly said: Record<string, number> = {};
  /** In a frame (not fast-forwarding): the radio is logged. */
  private live = false;
  private readonly hold = new Set<string>();
  private holdStorm = false;
  private hudMode: 'full' | 'play' | 'clean' = 'play';
  private firstPower: string | null = null;
  /** The events seen since the capture began (a cut's or a beat's end can wait on one). */
  private readonly seen = new Set<string>();
  private readonly clk: VirtualClock;
  /** The beat playing: its frame's clock rate and camera turn now, and whether it is skipped (at night). */
  private now = { run: 0, orbit: 0, skip: false };
  /** The turbine a beat remembered (Sea Giant's site), for the shots after. */
  private turbine: Site | null = null;

  constructor(
    private readonly app: App,
    script: CaptureScript,
  ) {
    this.clk = virtualClock();
    this.fps = script.fps;
    const E = app.game.events;

    const radio = (event: string) => (e: { crew: string }) => {
      if (this.live) this.voice(e.crew, event, 'radio');
    };

    E.on('step.abort', radio('stop'));
    E.on('step.hold', radio('stop'));
    E.on('step.resume', radio('resume'));
    E.on('firstPower', (e) => (this.firstPower ??= e.site));
    E.onAny((type) => this.seen.add(type));
    const style = document.createElement('style');
    style.textContent = 'body.cap-clean #hud{display:none}';
    document.head.append(style);
    app.time.paused = true;
    this.beats = script.beats;
    this.next();
  }

  private get g(): Game {
    return this.app.game;
  }

  /** One frame of 1/30 s: the beat moves the sim and the camera, then the app draws. */
  frame(): FrameState {
    this.clk.tick(1000 / this.fps);
    const beat = this.beats[this.i];
    this.live = true;
    const over = this.play(beat, this.pf);
    this.live = false;

    if (this.f % 10 === 0) {
      const w = this.g.windNow();
      this.wx.push([this.f, +w.hs.toFixed(2), +w.u10.toFixed(1), +w.hook.toFixed(1), +this.app.night.toFixed(2)]);
    }

    this.app.step(1 / this.fps, this.f / this.fps);
    this.f += 1;
    this.pf += 1;

    if (over && !this.next())
      return {
        frame: this.f,
        done: true,
        beat: beat.id,
        markers: { beats: this.markers, wx: this.wx, voices: this.voices },
      };

    return { frame: this.f, done: false, beat: this.beats[this.i].id };
  }

  private next(): boolean {
    const b = this.beats[++this.i];

    if (!b) return false;
    const t0 = Date.now();
    this.enter(b);
    this.pf = 0;
    const m = this.mark(b.id);
    console.info(
      `[capture] ${b.id} at frame ${this.f}, ${m.time} D${m.day}`,
      `${((Date.now() - t0) / 1000).toFixed(1)} s`,
    );

    return true;
  }
  private mark(beat: string): Marker {
    const c = clock(this.g),
      m = { beat, frame: this.f, t: +this.g.t.toFixed(2), day: c.day, time: `${c.hh}:${c.mm}` };

    this.markers.push(m);

    return m;
  }
  /** A captain's line at this frame (the edit plays it through the radio, with the portrait). */
  private voice(id: string, event: string, why = 'beat', pick?: number): void {
    const n = this.app.captains[id]?.lines[event]?.length;

    if (!n) return;
    const k = `${id}_${event}`;
    this.said[k] = (this.said[k] ?? -1) + 1;
    this.voices.push({
      frame: this.f,
      id,
      event,
      n: pick ?? this.said[k] % n,
      why,
      beat: this.beats[this.i]?.id ?? '',
    });
  }

  // ---- the clock ----
  /** Run the clock h game hours this frame (0: stopped), answering calls as the auto-pilot would. */
  private run(h: number): void {
    const tc = this.app.time;
    tc.paused = h <= 0;
    tc.rateNow = h * this.fps;

    for (let left = h; left > 1e-9 && !books(this.g).done; left -= 0.25) {
      answer(this.g, this.hold, this.holdStorm);
      this.g.advance(Math.min(0.25, left));
    }
  }
  /** Fast-forward (a cut) until cond, at most maxH hours. */
  private until(cond: () => boolean, maxH = 24 * 40): void {
    const g = this.g,
      t0 = g.t;

    while (!cond() && !books(g).done && g.t - t0 < maxH) {
      answer(g, this.hold, this.holdStorm);
      g.advance(0.1);
    }
  }
  private day(): boolean {
    const h = clock(this.g).hour;

    return h >= 6.5 && h <= 19;
  }
  /** Fast-forward to a crew's step, then h hours into it (or to its end). */
  private into(id: string, step: string, h = 0): void {
    this.until(() => working(this.g, id, step));
    this.until(() => !working(this.g, id, step), h);
  }
  /** Hold a crew's call this many hours so that her first blade goes up by day: tried on copies of the game. */
  private dayLift(id: string): number {
    const snap = snapshotGame(this.g);

    for (let d = 0; d <= 30; d += 2) {
      const t = restoreGame(this.app.content, snap),
        t0 = t.t;

      while (t.t - t0 < d) {
        answer(t, this.hold);
        t.advance(0.25);
      }

      t.commands.dispatch('go', { crew: id });
      const t1 = t.t;

      while (!working(t, id, 'blade1') && t.t - t1 < 120) {
        answer(t, new Set());
        t.advance(0.25);
      }

      const c = clock(t);
      console.info(`[capture] ${id} held ${d} h: blade 1 at D${c.day} ${c.hh}:${c.mm}`);

      if (working(t, id, 'blade1') && c.hour >= 6.5 && c.hour <= 15) return d;
    }

    return 0;
  }

  // ---- the camera, the lenses, the HUD ----
  private pos(id: string): { x: number; z: number } {
    return this.g.store.req(id, VESSEL).pos;
  }
  private at(id: string): Site {
    return found(site(this.g, id), `site '${id}'`);
  }
  private cut(s: Shot, follow: string | false = false): void {
    const app = this.app,
      c = app.camera;

    if (c.mode === 'chart') c.setMode('3d');
    app.camFloor = s.y ?? null;
    c.floorY = s.y ?? (app.lens.under ? -0.8 * this.g.bathy.chartDepth(s.x, s.z) : 30);
    c.goal.target.set(s.x, c.floorY, s.z);
    c.target.copy(c.goal.target);
    c.dist = c.goal.dist = s.dist ?? c.goal.dist;
    c.yaw = c.goal.yaw = s.yaw ?? c.goal.yaw;
    c.pitch = c.goal.pitch = s.pitch ?? c.goal.pitch;
    c.following = follow;
  }
  private orbit(dyaw: number): void {
    this.app.camera.goal.yaw += dyaw;
  }
  private lenses(...on: LensName[]): void {
    this.app.setLens('sea');

    for (const l of on) this.app.setLens(l);
    const board = this.app.hud.get('board');

    if (board) board.fold = this.hudMode !== 'full'; // (a lens change unfolds it)
  }
  /** full: the HUD with the board open; play: the board folded; clean: no HUD. */
  private hud(mode: 'full' | 'play' | 'clean', sel?: string | null): void {
    this.hudMode = mode;
    document.body.classList.toggle('cap-clean', mode === 'clean');
    const board = this.app.hud.get('board');

    if (board) board.fold = mode !== 'full';

    if (sel !== undefined) this.app.select(sel, false);
  }

  // ---- the script (data) ----
  /** Does the game meet a cut's condition now? (`s`: the site a `movedOn` condition began with.) */
  private met(c: CaptureCondition, since: number, at: StepClock, s: string | undefined): boolean {
    const g = this.g;

    if ('call' in c) return pending(g).some((x) => x.id === c.call && x.plan[x.i]?.id !== c.notStep);

    if ('stormCall' in c) return !!books(g).stormCall;

    if ('hsAbove' in c) return g.windNow().hs > c.hsAbove && (!c.byDay || this.day());

    if ('hour' in c) {
      const h = clock(g).hour;

      return h >= c.hour[0] && h < c.hour[1];
    }

    if ('movedOn' in c)
      return (
        (this.at(found(s, 'the site a movedOn condition began with')).stage ?? 0) >= c.stage &&
        crewOf(g, c.movedOn).task?.site !== s
      );

    return conditionMet(g, c, since, this.seen, at);
  }

  /** One step of a beat's cut: the clock run, unseen. */
  private cutTo(step: CaptureCut): void {
    if ('into' in step) {
      this.into(step.into.crew, step.into.step, step.into.hours);

      return;
    }

    if ('dayLift' in step) {
      this.until(() => false, this.dayLift(step.dayLift));

      return;
    }

    const c = step.until,
      since = this.g.t,
      at: StepClock = { t: null },
      s = 'movedOn' in c ? crewOf(this.g, c.movedOn).task?.site : undefined;

    this.until(() => this.met(c, since, at, s), step.max);
  }

  /** Where a shot looks from, by its `at`. */
  private shot(c: CaptureShot): Shot {
    const g = this.g,
      colon = c.at.indexOf(':'),
      kind = colon < 0 ? c.at : c.at.slice(0, colon),
      id = colon < 0 ? '' : c.at.slice(colon + 1);

    let base: Shot;

    if (kind === 'view') {
      const v = lookup(cameraViews(g.map), id);

      if (!v || !('dist' in v)) throw new Error(`capture: no camera view '${id}'`);
      base = { ...v };
    } else if (kind === 'vessel') base = { ...this.pos(id) };
    else if (kind === 'site') base = { x: this.at(id).x, z: this.at(id).z };
    else if (kind === 'turbine') {
      const t = found(this.turbine, 'the turbine a beat remembered');
      base = { x: t.x, z: t.z };
    } else if (kind === 'firstPower') {
      const t = this.at(found(this.firstPower, 'the first turbine to power'));
      base = { x: t.x, z: t.z };
    } else if (kind === 'landfall-from') {
      // between the vessel and the landfall, far enough back to see both
      const V = cameraViews(g.map),
        p = this.pos(id),
        dx = V.landfall.x - p.x,
        dz = V.landfall.z - p.z,
        d = Math.hypot(dx, dz);

      base = {
        x: p.x + dx * 0.45,
        z: p.z + dz * 0.45,
        dist: Math.max(1000, d * 1.25),
        yaw: Math.atan2(-dx, -dz) + 0.5,
      };
    } else throw new Error(`capture: no place '${c.at}'`);

    const s: Shot = { ...base, x: base.x + (c.dx ?? 0), z: base.z + (c.dz ?? 0) };

    if (c.y !== undefined) s.y = c.y;

    if (c.dist !== undefined) s.dist = c.dist;

    if (c.yaw !== undefined) s.yaw = c.yaw;

    if (c.pitch !== undefined) s.pitch = c.pitch;

    return s;
  }

  private camera(c: CaptureShot): void {
    this.cut(this.shot(c), c.follow && c.at.startsWith('vessel:') ? c.at.slice('vessel:'.length) : false);
  }

  private lensesOf(names: readonly string[]): void {
    this.lenses(...names.flatMap((n) => LENS_NAMES.filter((l) => l === n)));
  }

  /** Into a beat: its holds, its cut, then how it is shown. */
  private enter(b: CaptureBeat): void {
    const app = this.app;

    for (const id of b.hold ?? []) this.hold.add(id);

    if (b.holdStorm) this.holdStorm = true;

    for (const step of b.cut ?? []) this.cutTo(step);

    this.now = { run: b.run, orbit: b.orbit, skip: !!b.skipAtNight && !this.day() };

    if (b.hour !== undefined) app.presenter.fixedHour = b.hour ?? undefined;

    if (b.style) app.setStyle(b.style);

    if (b.lens) this.lensesOf(b.lens);

    if (b.hud) this.hud(b.hud, b.select);

    if (b.chart) found(app.hud.get('chart'), 'the chart panel').go('chart');

    if (b.remember === 'turbine') this.turbine = this.at(found(crewOf(this.g, 'wtiv').task?.site, "the WTIV's site"));

    if (b.voice) this.voice(b.voice.crew, b.voice.event, 'beat', b.voice.n);

    if (b.toast)
      app.toast(b.toast.text.replace('{firstPower}', this.firstPower ? this.at(this.firstPower).name : ''), b.toast.ms);

    if (b.camera && !this.now.skip) this.camera(b.camera);

    if (b.summary) {
      const S = summary(this.g);

      this.markers.push({
        beat: 'summary',
        frame: this.f,
        t: this.g.t,
        day: 0,
        time: '',
        live: S.live,
        days: +S.days.toFixed(1),
        cost: S.cost,
      });
    }
  }

  /** What a frame of a beat does, before the clock runs it. */
  private act(a: CaptureAction): void {
    if (a.run !== undefined) this.now.run = a.run;

    if (a.orbit !== undefined) this.now.orbit = a.orbit;

    if (a.go) {
      this.hold.delete(a.go);
      this.app.go(a.go);
    }

    if (a.voice) this.voice(a.voice.crew, a.voice.event, 'beat', a.voice.n);

    if (a.answerStorm) {
      this.holdStorm = false;
      this.app.answerStorm();
    }

    if (a.lens) this.lensesOf(a.lens);

    if (a.camera) this.camera(a.camera);

    if (a.hud) this.hud(a.hud);

    if (a.style) this.app.setStyle(a.style);
  }

  /** One frame of a beat; true when it is over (its frames played, its event seen, or skipped at night). */
  private play(b: CaptureBeat, pf: number): boolean {
    for (const a of b.at ?? []) if (a.frame === pf) this.act(a);

    this.run(this.now.skip ? 0 : this.now.run);
    this.orbit(this.now.orbit);

    if (b.zoom) this.app.camera.goal.dist += b.zoom;

    return this.now.skip || pf >= b.frames - 1 || (b.endOn !== undefined && this.seen.has(b.endOn));
  }
}
