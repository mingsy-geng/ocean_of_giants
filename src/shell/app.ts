// The browser app: it loads the content packs, builds the game from the built-in plugins (and any
// mod's), and assembles the adapters round it: the 3D view (render), the HUD (ui), the sound (audio), the clock and
// the input. It is the one place that knows all of them; each adapter sees only its own narrow handles.
import { packSeason } from '../game/owf/develop';
import * as THREE from 'three';
import type { CommandResult, Json } from '../kernel';
import { objectOf } from '../kernel';
import { autopilot } from '../game/owf/session/autopilot';
import type { SimPlugin, Game } from '../game/owf/session/game';
import { createSim } from '../game/owf/session/create';
import { saveSummary, saveToJSON } from '../game/owf/session/save';
import {
  parseAnySave,
  restoreSession,
  type AnySave,
  type AnySaveRead,
  type SessionSaveFile,
} from '../game/owf/session/session-save';
import { appSnapshot, asSession } from './app-save';
import { VESSEL, books, pending, summary, vesselOf } from '../game/owf/queries';
import type { CaptainDef, Content } from '../game/owf/content';
import { useMap } from '../present/render/map';
import { Presenter } from '../present/render/presenter';
import { Chart } from '../present/render/chart';
import { loadModels, type ModelSet } from '../present/render/views/models';
import { audioData, modelAssets } from './assets';
import { setRamp } from '../present/render/npr/materials';
import { DioramaCamera } from '../present/render/camera';
import { Pipeline } from '../present/render/pipeline';
import { ISLE_SAND } from '../present/render/views/shore';
import { AudioEngine } from '../present/audio/engine';
import type { Listener } from '../present/audio/soundscape';
import {
  Hud,
  applyTheme,
  cameraViews,
  LENS_NAMES,
  PLAY_MODES,
  type ArtStyle,
  type PlayMode,
  type LensName,
  type Lenses,
  type UiApp,
  type UiContext,
  type UiSlotInfo,
  type UnitCard,
} from '../game/owf/ui';
import type { makeHelp } from '../game/owf/ui/panels/help';
import { TimeController } from './time';
import { makeUiContext } from './ui-context';
import { Director } from './director';
import { bindInput } from './input';
import { SaveSlots, Settings, downloadText, pickSave, webStorage } from './persistence';
import type { Loading } from './loading';
import { appStateOf, readAppState, restoreAppState, type AppState } from './app-state';
import { AppPlugins } from './app-plugins';
import type { FrameState } from './capture/frames';
import type { FleetControl } from './modes/fleet';
import { SEASONS, jumpAhead, loadingFor, modeInUrl, packBanner, scenarioFor, takeUpMode } from './modes/setup';
import type { WatchControl } from './modes/watch';
import type { MorningControl } from './modes/morning';
import { expose3d } from './oog';
import { switchSkin, wearChosen } from './skins';
import { frames, nextFrame } from '../present/lifecycle';
import { whooshOf } from './whoosh';
import { unmount3d } from './unmount';
import { go } from '../present/ui/dom';
import { useWindowLayout } from '../present/ui/drag';
import type { OwfSession } from '../game/owf/session/session';
import { ModManager, modsParam, type StartMod } from './mod-manager';
import { pluginLenses, toggleLens } from './lenses';
import { askedWay, waysOf, type WayText } from './modes/ways';

type Help = ReturnType<typeof makeHelp>;

export interface AppOptions {
  content: Content;
  params: URLSearchParams;
  loading: Loading;
  /** Sim plugins beyond the built-in ones (mods). */
  plugins?: SimPlugin[];
  pluginIds?: string[];
  started?: StartMod[]; // the mods the address named, their code imported
  /** The build pack this game's farm comes from (none for the reference farm): saves carry it. */
  pack?: Json | null;
  /** The session this world is a phase of. */
  owf?: OwfSession | null;
}

export class App implements UiApp {
  readonly content: Content;
  game!: Game;
  /** The way to play (?mode=, or the save's), and the fleet mode's controls. */
  mode: PlayMode = 'classic';
  fleet: FleetControl | null = null;
  watch: WatchControl | null = null;
  morning: MorningControl | null = null; // the morning plan, operating
  /** The way to play is taken up (its panels, controls and set-up): at boot for a saved or dev game, else at the start. */
  private modeSet = false;
  private fresh = true;
  seed = 7;
  style: ArtStyle = 'B';
  skin = 'paper';
  /** This activity's life: its listeners and its frames go when it aborts. */
  readonly life = new AbortController();
  readonly setSkin = (id: string): Promise<void> =>
    switchSkin(id, this.settings, this.content).then(() => {
      this.skin = id;
    });
  /** Leave the page (the shell swaps the activity): see shell/unmount.ts. */
  readonly unmount = (): void => unmount3d(this);
  readonly keepOnLeaving = (): void => this.autosave(true);
  /** The mods loaded into this running game. */
  readonly mods = new ModManager(this);
  /** The session this world is a phase of (from the Chart Room's FID), if any. */
  owf: OwfSession | undefined;
  rings = 3;
  readonly captains: Record<string, CaptainDef>;
  renderer!: THREE.WebGLRenderer;
  camera!: DioramaCamera;
  models!: ModelSet;
  presenter!: Presenter;
  chart!: Chart;
  pipeline!: Pipeline;
  time!: TimeController;
  audio!: AudioEngine;
  hud!: Hud;
  director!: Director;
  ui!: UiContext;
  lens: Lenses = { under: false, wake: false, noise: false, survey: false };
  sel: string | null = null;
  lastLine: Record<string, string> = {};
  lastSaid: { who: string; text: string; when: string; t: number } | null = null;
  ready = false;
  /** (video capture) The camera's target height, instead of the sea's or the seabed's. */
  camFloor: number | null = null;
  private capture: { frame(): FrameState } | null = null;
  /** dev: answer the calls by a rule (GO at this confidence or more). */
  auto: number | null = null;
  private autosaveFlag = true;
  private lastAutoDay = 0;
  private lastAutoReal = -1e9;
  private last = 0;
  private whoosh = { near: 0, rpm: 0 };
  readonly slots = new SaveSlots(webStorage(() => localStorage));
  private readonly pack: Json | null;
  private staging = new SaveSlots(webStorage(() => sessionStorage));
  readonly settings = new Settings(webStorage(() => localStorage));
  /** The app's plugins and the registries they fill. */
  readonly present = new AppPlugins();
  readonly params: URLSearchParams;
  private loading: Loading;
  private plugins: SimPlugin[];
  private pluginIds: string[];

  constructor(o: AppOptions) {
    this.content = o.content;
    this.params = o.params;
    this.loading = o.loading;
    this.plugins = o.plugins ?? [];
    this.pluginIds = o.pluginIds ?? [];
    this.mods.adopt(o.started ?? []);
    this.pack = o.pack ?? null;
    this.owf = o.owf ?? undefined;
    this.captains = o.content.captains;
  }

  get autosaveOn(): boolean {
    return this.autosaveFlag;
  }
  set autosaveOn(on: boolean) {
    this.autosaveFlag = on;
    this.settings.set('autosave', on ? 'on' : 'off');
  }
  /** The chart's hex grid shows (the player's setting, kept between games). */
  get hexGrid(): boolean {
    return this.settings.get('hexGrid') !== 'off';
  }
  toggleHexGrid(): void {
    const on = !this.hexGrid;

    this.settings.set('hexGrid', on ? 'on' : 'off');
    this.chart.showGrid(on);
    this.toast(on ? 'Hex grid on' : 'Hex grid off');
  }
  get night(): number {
    return this.presenter.night;
  }

  async boot(): Promise<void> {
    const P = this.params,
      L = this.loading;

    const snap = P.has('load') ? this.staging.staged() : null; // a saved game handed over by loadGame()
    const app = snap ? readAppState(snap.app) : {};

    this.readAddress(snap, app);
    L.set(0.1, snap ? `Opening the saved game: day ${snap.summary?.day ?? '?'}…` : loadingFor(this));
    await L.paint();
    L.set(0.2, 'Charting the seabed, the farm and the fleet…');
    await L.paint();
    await this.makeWorld(snap);
    const canvas = this.makeRenderer();
    await this.makePresentation(canvas, app);
    this.fresh = !snap;

    if (snap || P.has('play') || P.has('at') || this.mode === 'operate') this.applyMode();

    for (const ev of ['pointerdown', 'keydown'])
      addEventListener(ev, () => void this.audio.init().then(() => this.audio.warm()), {
        once: true,
        signal: this.life.signal,
      });
    const v = cameraViews(this.game.map).farm;
    this.camera.jumpTo(v.x, v.z, v);
    await this.followAddress(snap);

    if (snap) restoreAppState(this, snap);
    // autosave: every game day (at most once a real minute) and when the page is left
    this.autosaveFlag = this.settings.get('autosave') !== 'off';
    this.lastAutoDay = Math.floor(this.game.t / 24);
    addEventListener('pagehide', () => this.keepOnLeaving(), { signal: this.life.signal });
    expose3d(this); // window.oogGame and window.oog
    packBanner(this.game.scenario.farm.layout === 'custom'); // the way back to the Chart Room or the menu
    await this.warmShaders();
    this.last = performance.now();

    if (P.has('capture')) {
      // video capture: a director drives fixed 1/30 s frames, no frame loop
      const { Demo, captureScript } = await import('./capture/demo');
      this.capture = new Demo(this, await captureScript(P.get('capture') || 'demo'));
    } else frames.add((t) => this.frame(t), this.life.signal);
    this.ready = true;
    void this.mods.restore(snap?.mods ?? []); // the save's mods, each checked by its hash
    void nextFrame()
      .then(() => nextFrame())
      .then(() => L.done());
  }

  /** The game's seed, look, way to play and size: a save's, else the address's (?seed=, ?style=, ?mode=, ?rings=). */
  private readAddress(snap: AnySave | null, app: Partial<AppState>): void {
    const P = this.params;
    const num = (k: string, d: number) => (Number.isFinite(Number(P.get(k))) && P.get(k) ? Number(P.get(k)) : d); // (?rings=abc: the default)

    this.seed = snap?.seed ?? Math.max(1, Math.floor(num('seed', 7)));
    this.style = app.style ?? (['A', 'B', 'C'] as const).find((s) => s === P.get('style')) ?? 'B';
    this.mode = app.mode ?? PLAY_MODES.find((m) => m === P.get('mode')) ?? 'classic';
    this.rings = snap?.rings ?? Math.max(1, Math.min(3, Math.round(num('rings', 3)))); // 1, 2 or 3 rings (6, 18, 36 turbines)
  }

  /** The world: the session's (handed over), a save's, or a new one. */
  private async makeWorld(snap: AnySave | null): Promise<void> {
    if (this.owf?.game)
      this.game = this.owf.game; // the session's world, handed over in its store
    else if (snap) {
      this.loading.set(0.26, `Putting the fleet back where it was: ${snap.summary?.clock ?? ''}…`);
      await this.loading.paint();
      // every save, v3 or v2, back as a session: the world in it, handing over as a session does
      this.owf = restoreSession(this.content, asSession(snap, this.content), this.plugins);
      this.game = this.owf.game ?? createSim({ content: this.content, ...scenarioFor(this), seed: this.seed });
    } else
      this.game = createSim({ content: this.content, ...scenarioFor(this), seed: this.seed, plugins: this.plugins });
    useMap(this.game.map);
  }

  /** The renderer on the page's canvas, and the camera. */
  private makeRenderer(): HTMLCanvasElement {
    const canvas = document.getElementById('view');

    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('the page has no <canvas id="view">');
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: this.params.has('shot'),
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new DioramaCamera(canvas, this.life.signal);

    return canvas;
  }

  /** The models, the 3D world, the chart, the clock, the sound, the HUD, the skin, the input. */
  private async makePresentation(canvas: HTMLCanvasElement, app: Partial<AppState>): Promise<void> {
    const L = this.loading;

    L.set(0.3, 'Bringing the fleet and the turbines in…');
    const T = this.game.scenario.turbine; // the build pack's turbine and hub
    this.models = await loadModels(modelAssets(this.content, T), (k, n) =>
      L.set(0.3 + (0.4 * k) / n, `Bringing the fleet and the turbines in… ${k} of ${n}`),
    );
    L.set(0.72, 'Building the sea, the coast and the towns…');
    await L.paint();
    this.present.register(this); // the app's plugins: the panels, the work, the gear, the keys
    this.mode = app.mode ?? askedWay(this.params, this.present.modes, this.mode); // a mod's way too
    this.presenter = new Presenter(this.game, this.models, this.present.render);
    L.set(0.8, 'Drawing the chart…');
    await L.paint();
    this.chart = new Chart(this.game, this.models.models, this.presenter, this.life.signal); // the chart view, when zoomed far out
    this.chart.showGrid(this.hexGrid);
    this.pipeline = new Pipeline(this.renderer, this.presenter, this.camera.camera);
    const host = { onHeld: () => this.onHeld(), onDecision: () => this.onDecision() };
    this.time = new TimeController(() => this.game, host, this.mode === 'operate');
    this.audio = new AudioEngine(audioData(this.content), ISLE_SAND, this.settings);
    this.ui = makeUiContext(this);
    this.hud = new Hud(this.ui, this.present.panels);
    this.present.watch(this); // the mods' code reloads as it changes (development)
    this.skin = await wearChosen(this.params); // the player's skin
    applyTheme(this.content.extra.theme); // a pack's theme over the skin
    // and again as the content changes: a mod loaded or unloaded, a token edited or undone
    this.game.revisions.watch(
      'extra',
      () => applyTheme(objectOf(this.game.revisions.get('extra')).theme),
      this.life.signal,
    );
    useWindowLayout(this.content.extra.layout); // and where it keeps the windows
    this.director = new Director(this);
    this.presenter.piling.onStrike = (src) => this.audio.scape.strike(src, this.listener(), this.game);
    this.presenter.setStyle(setRamp(this.style));
    this.pipeline.style = this.style;

    if (this.params.has('noon')) this.presenter.fixedHour = 12;
    this.resize();
    addEventListener('resize', () => this.resize(), { signal: this.life.signal });
    bindInput(this, canvas);
  }

  /** The address's developer options: ?auto= answers your calls (GO at that or more) and the storm call by itself;
   *  ?at=H jumps H hours ahead; ?select=, ?lens=, ?view=, the camera's ?dist=, ?yaw=, ?pitch=; ?play (?paused). */
  private async followAddress(snap: AnySave | null): Promise<void> {
    const P = this.params;

    this.auto = P.has('auto') ? +(P.get('auto') || 0.6) : null;

    const at = P.get('at');

    if (at != null && !snap) await jumpAhead(this, +at, this.loading);

    if (P.has('select')) this.select(P.get('select'), false);

    for (const l of P.get('lens')?.split(',') ?? []) {
      const lens = LENS_NAMES.find((n) => n === l);

      if (lens) this.setLens(lens);
    }

    const view = P.get('view');

    if (view != null) this.hud.get('chart')?.go(view);

    for (const k of ['dist', 'yaw', 'pitch'] as const) {
      const given = P.get(k);

      if (given != null) this.camera.goal[k] = this.camera[k] = +given;
    }

    if (P.has('play')) {
      this.help?.hide();

      if (!P.has('paused')) this.start();
    }
  }

  /** Warm the shaders (every material of the 3D world and the chart) before the curtain goes up. */
  private async warmShaders(): Promise<void> {
    this.loading.set(0.93, 'Mixing the paints…');
    await this.loading.paint();

    try {
      this.step(0, 0);
      await this.renderer.compileAsync(this.presenter.scene, this.camera.camera);
      await this.renderer.compileAsync(this.chart.scene, this.camera.camera);
    } catch (e) {
      console.warn('shader warm-up', e);
    }
  }

  /** (video capture) One frame of the director's; its state. */
  captureFrame(): FrameState | undefined {
    return this.capture?.frame();
  }

  private get help(): Help | undefined {
    return this.hud.get('help');
  }
  private get card(): UnitCard | undefined {
    return this.hud.get('card');
  }
  toast(text: string, ms?: number): void {
    this.hud.toast(text, ms);
  }
  report(): void {
    if (this.mode === 'operate') this.hud.get('opsReport')?.show();
    else this.hud.get('report')?.show(summary(this.game));
  }

  resize(): void {
    const pr = Math.min(devicePixelRatio, 1.5);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.pipeline.resize(Math.round(innerWidth * pr), Math.round(innerHeight * pr));
    this.camera.resize(innerWidth, innerHeight);
  }

  private frame(now: number): void {
    const dt = Math.max(0, Math.min(0.1, (now - this.last) / 1000)); // (a frame stamped before boot ended: 0)
    this.last = now;

    if (this.auto != null) autopilot(this.game, this.auto, (id) => this.time.acknowledge(id), false);
    this.time.tick(dt);
    this.fleet?.frame();
    this.watch?.frame();
    this.morning?.frame();
    this.step(dt, now / 1000);
    const day = Math.floor(this.game.t / 24);

    if (day !== this.lastAutoDay) {
      this.lastAutoDay = day;
      this.autosave(); // a new game day: autosave
    }
  }

  step(dt: number, t: number): void {
    if (!this.modeSet && !this.time.paused) this.applyMode(); // (the clock started some other way than the start card)

    const cam = this.camera,
      g = this.game;

    if (cam.following) {
      const a = g.store.get(cam.following, VESSEL);

      if (a && !a.hidden) cam.follow(a.pos);
    }

    cam.floorY = this.camFloor ?? (this.lens.under ? -0.8 * g.bathy.chartDepth(cam.target.x, cam.target.z) : 30);
    cam.update(dt);
    const P = this.presenter;
    P.focus.copy(cam.focus);
    P.selected = this.sel;
    P.cam = cam.camera;
    P.viewH = innerHeight;
    P.piling.showZones = this.lens.noise;
    P.update(dt, cam.reach, this.lens.wake);
    const chart = cam.mode === 'chart';

    if (chart) {
      this.chart.light(P.env);
      this.chart.update(dt, cam);
    }

    this.pipeline.chart = chart ? this.chart : null;
    this.pipeline.cam = cam.active;
    this.pipeline.render(t);
    this.hud.update(dt);
    this.sound(dt);
  }

  /** Where the listener is: the view's centre and reach, the camera's right, the weather. */
  listener(): Listener {
    const cam = this.camera,
      e = cam.active.matrixWorld.elements,
      rl = Math.hypot(e[0], e[2]) || 1,
      wn = this.game.windNow();

    return {
      focus: cam.focus,
      dist: cam.reach,
      right: { x: e[0] / rl, z: e[2] / rl },
      underwater: this.lens.under,
      night: this.presenter.night,
      hs: wn.hs,
      u10: wn.u10,
      rain: this.presenter.rainNow,
    };
  }

  // ---- sound: the soundscape, machinery, the whoosh, the music by the game's state ----
  private sound(dt: number): void {
    this.whoosh = whooshOf(this.camera, this.game, this.lens.under);
    this.audio.update(dt, this.listener(), this.game, this.whoosh);
    this.director.music();
  }

  // ---- what the player does ----
  select(id: string | null, voice = true): void {
    this.sel = id;

    if (!id) {
      this.card?.hide();

      return;
    }

    this.card?.select(id, voice);
    this.audio.blip();
  }
  go(id: string | null = this.sel): void {
    const g = this.game;

    if (books(g).stormCall) {
      this.answerStorm();

      return;
    }

    const calls = pending(g);
    const crew = calls.find((x) => x.id === id)?.id ?? calls[0]?.id;

    if (!crew) {
      this.toast('No call is waiting');

      return;
    }

    const r = g.commands.dispatch('go', { crew });

    if (!r.ok) {
      this.toast(r.why ?? '');
      this.say(crew, 'weather');

      return;
    }

    this.say(crew, 'go');
    this.audio.go();
    this.time.settle();
  }
  wait(id: string | null = this.sel): void {
    const calls = pending(this.game),
      c = calls.find((x) => x.id === id) ?? calls[0];

    if (!c) return;
    this.time.acknowledge(c.id);
    this.toast(`${vesselOf(this.game, c).name} waits: she calls again when the step changes`);
  }
  answerStorm(): void {
    this.game.commands.dispatch('answerStorm', {});
    this.audio.go();
    this.time.settle();
  }
  lookAt(id: string | null = this.sel ?? pending(this.game)[0]?.id ?? null): void {
    if (!id) return;
    const a = this.game.store.get(id, VESSEL);

    if (!a) return;

    if (this.sel !== id) this.select(id, false);

    if (a.hidden) {
      this.toast(`${id === 'tow' ? 'Shire' : a.name} is off the map`);

      return;
    }

    // frame her left of the card, the sea round her clear
    const cam = this.camera;
    cam.jumpTo(a.pos.x + 120, a.pos.z - 60, { dist: Math.min(Math.max(cam.goal.dist, 900), 1800), pitch: 0.42 });
    cam.following = id;
  }
  pluginLenses(): { id: string; label: string; on: boolean }[] {
    return pluginLenses(this);
  }
  /** A lens on or off (`sea`: all off); a plugin's lens (render.lenses) by its name too. */
  setLens(name: LensName | 'sea' | (string & {})): void {
    toggleLens(this, name);

    if (name === 'survey' && this.lens.survey) this.lens.under = true;
    this.presenter.setUnderwater(this.lens.under);
    this.pipeline.underwater = this.lens.under;
    const board = this.hud.get('board');

    if (board) board.fold = null;
  }

  setStyle(s: ArtStyle): void {
    this.style = s;
    this.presenter.setStyle(setRamp(s));
    this.pipeline.setStyle(s);
  }
  start(): void {
    this.applyMode();
    void this.audio.init().then(() => this.audio.warm());
    this.time.resume();
  }
  private onHeld(): void {
    if (this.morning?.held()) return; // (operating, only a morning holds the clock)

    const c = this.time.unanswered()[0];
    this.toast(c ? `${vesselOf(this.game, c).name} is waiting for your call: GO or Wait` : 'The storm call is waiting');
    this.showCall();
  }
  private onDecision(): void {
    if (this.morning) return; // (a morning: its card sounds, if it opens)
    this.audio.decision();
    this.showCall();
  }
  /** A call holds the clock: open its vessel's card (unless you are looking at another vessel's). */
  private showCall(): void {
    const c = this.time.unanswered()[0],
      card = this.card;

    if (c && (!this.sel || card?.el.classList.contains('hidden') || !pending(this.game).some((x) => x.id === this.sel)))
      this.select(c.id, false);
  }
  toggleMute(): void {
    this.audio.setMuted(!this.audio.muted);
    this.toast(this.audio.muted ? 'Sound off' : 'Sound on');
  }
  toggleMusic(): void {
    this.audio.setMusicOn(!this.audio.musicOn);
  }
  restart(seed: number, rings = this.rings, play = true, mode = this.mode): void {
    // the same farm again (a pack, a pre-designed farm), unless the game changes between building and operating
    const farm = (mode === 'operate') === (this.mode === 'operate') ? this.paramsOf(['pack', 'farm', 'built']) : '';

    go(
      `?seed=${seed}&style=${this.style}&rings=${rings}&mode=${mode}${play ? '&play' : ''}${this.paramsOf(['mods', 'season'])}${farm}`,
    );
  }
  ways = (): WayText[] => waysOf(this.present.modes);
  chooseMode(mode: PlayMode): boolean {
    if (this.modeSet || (mode === 'operate') !== (this.mode === 'operate')) return false;

    this.mode = mode;
    modeInUrl(mode);

    return true;
  }
  /** The way to play taken up, once (modes/setup.ts). */
  private applyMode(): void {
    if (this.modeSet) return;

    this.modeSet = true;
    takeUpMode(this, this.fresh);
  }
  private paramsOf(keys: string[]): string {
    return keys.map((k) => (this.params.has(k) ? `&${k}=${this.params.get(k)}` : '')).join('');
  }
  say(id: string, event: string): void {
    void this.director.say(id, event);
  }

  // ---- save and load ----
  /** The game as a save, v3 (app-save.ts). */
  private snapshot(): SessionSaveFile {
    const farm = this.pack ? { address: this.paramsOf(['pack', 'farm', 'built']), pack: this.pack } : undefined;

    return appSnapshot(this.game, this.owf, appStateOf(this), this.pluginIds, farm, this.mods.saved());
  }
  saveGame(slot: string, quiet = false): CommandResult {
    let snap: SessionSaveFile;

    try {
      snap = this.snapshot();
    } catch (e) {
      console.error(e);
      this.toast(`Couldn't save: ${e instanceof Error ? e.message : String(e)}`);

      return { ok: false };
    }

    const r = this.slots.write(slot, snap);

    if (!quiet)
      this.toast(
        r.ok
          ? `Saved${slot === 'quick' ? ' (quick save)' : slot === 'auto' ? '' : ` in slot ${slot}`}: ${snap.summary?.clock ?? ''}`
          : `Couldn't save: ${r.why}`,
      );

    return r;
  }
  autosave(leaving = false): void {
    if (!this.autosaveFlag || !this.ready || this.game.t <= 0) return;
    const now = performance.now();

    if (!leaving && now - this.lastAutoReal < 60000) return;
    this.lastAutoReal = now;
    this.saveGame('auto', true);
  }
  /** Loading builds the world afresh from the save's seed and size: the page reloads with the save handed over. */
  loadGame(slot: string): void {
    this.loadSave(this.slots.read(slot), slot !== 'auto');
  }
  /** Load a save read from a slot or a file (null: nothing there); `keep` keeps the game you leave in the autosave. */
  private loadSave(r: AnySaveRead | null, keep = true): void {
    if (!r) {
      this.toast('Nothing saved there');

      return;
    }

    if (!r.ok) {
      this.toast(`Can't load ${r.why}`);

      return;
    }

    if (keep) this.autosave(true);

    if (!this.staging.stage(r.save)) {
      this.toast('The browser would not hold the save to load it');

      return;
    }

    // (the save's own way to play, mods, season and farm, not the page's it leaves: main.ts makes
    // its scenario from the pack the save carries)
    const mode = readAppState(r.save.app).mode ?? this.mode,
      season = (['summer', 'winter'] as const).find((x) => [SEASONS[x], packSeason(x)].includes(r.save.scenario ?? '')),
      farm = r.save.farm?.address ?? '';

    go(`?load=1&mode=${mode}${modsParam(r.save.plugins)}${season ? `&season=${season}` : ''}${farm}`);
  }
  slotInfo(slot: string): UiSlotInfo | null {
    return this.slots.info(slot);
  }
  deleteSlot(slot: string): void {
    this.slots.remove(slot);
  }
  exportGame(): void {
    const snap = this.snapshot(),
      name = `ocean-of-giants-day${snap.summary?.day ?? 1}-seed${snap.seed}.json`;

    downloadText(name, saveToJSON(snap));
    this.toast(`Exported: ${name}`);
  }
  importGame(): void {
    void pickSave(
      (text) => this.loadSave(parseAnySave(text)),
      (why) => this.toast(`Couldn't read the file: ${why}`),
    );
  }
  /** (dev) The save summary now. */
  summary(): ReturnType<typeof saveSummary> {
    return saveSummary(this.game);
  }
}
