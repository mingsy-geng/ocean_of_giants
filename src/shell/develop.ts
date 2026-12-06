// The early phases' app: the Chart Room over the development game. It owns the game (a
// DevGame, saved in local storage every month and on leaving), the undo stack of designs, the ledger (solved once
// per change and kept), and the handoffs to the 3D game: the 3D check (the draft built and turning, seen from the
// island) and, after FID, the construction campaign of the player's own farm.
import type { Content } from '../game/owf/content';
import { conforms, fromJSON, toJSON } from '../kernel';
import {
  autoDraft,
  buildPack,
  isReady,
  ledgerOf,
  DevCommand,
  type DevSession,
  type DevGame,
  type DevResult,
  DevState,
  STAKES,
  type Design,
  type Ledger,
  type Stakes,
} from '../game/owf/develop';
import { ChartRoom, type RoomHost } from '../game/owf/ui';
import { Tour, loadTour, offerTour } from '../present/director/tour/tour';
import { Jukebox } from '../present/audio/jukebox';
import { applyTheme } from '../present/theme/theme';
import { SoundPanel } from '../present/ui/sound-panel';
import { modsTail, toMenu } from '../game/owf/ui/address';
import type { Loading } from './loading';
import { PREFIX, webStorage } from './persistence';
import { exposeChartRoom } from './oog';
import { playerSettings, skinName, switchSkin, wearChosen } from './skins';
import { COPILOT_SETTING, COPILOT_TARGETS_SETTING, copilotOn } from './player-options';
import { SkinPanel } from '../present/ui/skin-panel';
import { watchPalette } from '../present/theme/palette';
import { frames } from '../present/lifecycle';
import { go } from '../present/ui/dom';
import { OwfSession } from '../game/owf/session/session';
import { readSessionSave, restoreSession, snapshotSession } from '../game/owf/session/session-save';
import type { StartMod } from './mod-manager';

declare global {
  interface Window {
    /** The Chart Room's app: a dev handle for the tests and the capture tools. */
    oogChartRoom?: DevelopApp;
  }
}

export const SAVE_KEY = `${PREFIX}:develop`;

export const PACK_KEY = `${PREFIX}:pack`;

/** What moved the ledger, for its delta line. */
const DELTA_LABEL: Partial<Record<DevCommand['type'], string>> = {
  next: 'the months passed',
  package: 'a package',
  mitigate: 'a mitigation',
  contest: 'a contest',
  survey: 'a survey',
  contract: 'the contract style',
  envelope: 'the envelope',
  fid: 'the FID board',
  ppa: 'a PPA',
  cfdBid: 'the CfD round',
  uxo: 'the munitions',
  partner: 'a partner',
  apply: 'the application',
  blueprint: 'a blueprint',
  slot: 'a jack-up summer',
  grid: 'the grid',
};

/** A stakes setting by its name (an unknown one: none). */
const stakesIn = (v: string | null): Stakes | undefined => STAKES.find((s) => s === v);

/** Set once the player has taken or declined the tour (so it is offered once). */
const TOUR_KEY = `${PREFIX}:tour-seen`;

export class DevelopApp implements RoomHost {
  G!: DevGame;
  room!: ChartRoom;
  private L: Ledger | null = null;
  private kept = new Map<string, Ledger>();
  /** The log's entries the page has followed (a command that came another way, an agent's, is past them). */
  private heard = 0;
  /** A command given since the page opened: the game is under way (the tour's offer goes, unanswered). */
  private moved = false;
  /** Take the tour's offer back, if it is up (it stayed over the cards for as long as no one clicked it). */
  private withdrawOffer: (() => void) | null = null;
  /** The game's commands on their bus, and the log every one goes into. */
  session!: DevSession;
  /** The session the game belongs to: the shell carries it to the 3D world at FID. */
  owf!: OwfSession;
  /** This activity's life: its listeners and its frames go when it aborts. */
  readonly life = new AbortController();
  /** The log's entries a stroke (or a redo) set the design at, the last on top; and those undone. */
  private undoStack: number[] = [];
  private redoStack: number[] = [];
  /** The design when this session began (before any logged stroke). */
  private startDesign!: Design;
  private store = webStorage(() => localStorage);
  private music = new Jukebox('chartroom', this.life.signal);
  private tour: Tour | null = null;
  private soundPanel: SoundPanel | null = null;
  private skinPanel: SkinPanel | null = null;
  private settings = playerSettings();
  /** The skin worn (the top bar's Skin switches it). */
  skin = 'paper';

  constructor(
    readonly content: Content,
    private params: URLSearchParams,
    private loading: Loading,
    /** The mods the address names, their code imported: their Chart Room hooks run as it opens. */
    private readonly started: readonly StartMod[] = [],
  ) {}

  async boot(): Promise<void> {
    this.loading.set(0.3, 'Unrolling the charts of the East Front…');
    await this.loading.paint();

    const flag = (k: string) => this.params.has(k) && !/^(0|false|no)$/i.test(this.params.get(k) ?? ''),
      fresh = flag('new') || this.params.has('seed'),
      saved = fresh ? null : this.store.get(SAVE_KEY),
      asked = Math.floor(Number(this.params.get('seed') ?? 7)),
      seed = Number.isFinite(asked) && asked >= 1 ? asked : 7;

    // the game is a session's (one store, one log, one save); older saves (a DevState) migrate
    let owf: OwfSession | null = null;

    if (saved)
      try {
        const r = readSessionSave(fromJSON(saved), this.content);
        const s = r.ok ? restoreSession(this.content, r.save) : null;

        if (s?.dev) {
          // (a save with fields missing fails here, as a fresh game, rather than in the room)
          ledgerOf(s.dev.G);
          isReady(s.dev.G);
          owf = s;
        }
      } catch (e) {
        console.warn('the saved development game would not load', e);
      }

    // a new game's stakes, as the menu chose them (an address without them: standard)
    this.owf = owf ?? OwfSession.develop(this.content, seed, [], stakesIn(this.params.get('stakes')));

    if (!this.owf.dev) throw new Error('the session has no development game');
    this.session = this.owf.dev;
    this.heard = this.session.log.entries.length;
    this.G = this.session.G;
    this.startDesign = this.G.s.design;
    exposeChartRoom(this);

    // the address no longer says "new": a reload continues this game (and saves over the old one only from here)
    if (fresh) {
      this.save();
      history.replaceState(history.state, '', `?mode=develop${this.mods()}`);
    }

    this.loading.set(0.7, 'Solving the wakes of the draft…');
    await this.loading.paint();
    document.getElementById('view')?.remove();
    this.skin = await wearChosen(this.params); // the player's skin
    applyTheme(this.content.extra.theme); // a mod's theme over the skin
    const root = document.getElementById('hud') ?? document.body;
    this.room = new ChartRoom(root, this);

    for (const m of this.started) m.plugin?.chartroom?.(this.room.reg); // a mod's lens, tool or card
    watchPalette(() => this.room.refresh(false), this.life.signal); // the chart's canvas redraws in a new skin
    window.oogChartRoom = this;
    addEventListener('pagehide', () => this.save(), { signal: this.life.signal });
    frames.add((t) => {
      this.followLog();
      this.room.frame(t);
    }, this.life.signal);
    this.loading.done();
    this.music.start();
    this.soundPanel = new SoundPanel(
      this.music,
      'right:12px;top:96px',
      '[data-music]',
      () => this.room.refresh(false),
      this.life.signal,
    ); // (M and J from the start)
    this.skinPanel = new SkinPanel(
      this,
      'right:12px;top:96px',
      '[data-skins]',
      () => this.room.refresh(false),
      this.life.signal,
    );

    // the tour: asked for from the menu, or offered on a first visit (neither once the page
    // has moved on)
    if (flag('tutorial')) this.later(() => this.tutorial(), 700);
    else if (!this.store.get(TOUR_KEY))
      this.later(() => {
        // (a game already under way, by the player or an agent's commands, is past the offer)
        if (this.moved) return;
        this.withdrawOffer = offerTour(
          () => this.tutorial(),
          () => this.store.set(TOUR_KEY, '1'),
          document.getElementById('cr-main'),
        );
      }, 900);
  }

  /** Run something soon, unless this page has gone by then. */
  private later(fn: () => void, ms: number): void {
    const t = setTimeout(() => {
      if (!this.life.signal.aborted) fn();
    }, ms);

    this.life.signal.addEventListener('abort', () => clearTimeout(t), { once: true });
  }

  get musicOn(): boolean {
    return this.music.musicOn;
  }

  toggleMusic(): boolean {
    return this.music.toggle();
  }

  /** The sound panel (the levels, mute), under the top bar's ♪. */
  sound(): void {
    this.soundPanel?.toggle();
  }

  /** The skin chooser, under the top bar's Skin. */
  skins(): void {
    this.skinPanel?.toggle();
  }

  /** The copilot: on if the player chose it (the menu, the Chart Room's top bar) or the address asks. */
  get copilotOn(): boolean {
    return copilotOn(this.settings) || this.params.get('copilot') === '1';
  }

  setCopilot(on: boolean): void {
    this.settings.set(COPILOT_SETTING, on ? '1' : '0');
  }

  get copilotTargets(): string | null {
    return this.settings.get(COPILOT_TARGETS_SETTING);
  }

  keepCopilotTargets(json: string): void {
    this.settings.set(COPILOT_TARGETS_SETTING, json);
  }

  get skinName(): string {
    return skinName(this.skin);
  }

  /** Wear another skin now, and remember it (the chart's canvas follows: watchPalette). */
  setSkin(id: string): Promise<void> {
    return switchSkin(id, this.settings, this.content).then(() => {
      this.skin = id;
    });
  }

  /** The narrated tour of the Chart Room (src/ui/tutorial). */
  tutorial(): void {
    if (this.tour) return;

    // (the tour walks the Drawing Board: a zone lost, built or walked from has none)
    if (this.G.s.stage !== 'lease' && this.G.s.stage !== 'develop' && this.G.s.stage !== 'fid') {
      this.room.toast('The tour walks a live project: start a new game from the main menu to take it.', 6000);

      return;
    }

    this.store.set(TOUR_KEY, '1');
    document.getElementById('tour-offer')?.remove();
    void loadTour(this.content.extra.tutorial).then((all) => {
      // (the page left while the script loaded: no tour over the next one)
      if (this.life.signal.aborted) return;

      // (the Bid Room's steps in the lease round only; a replay later has its own last words)
      const lease = this.G.s.stage === 'lease',
        steps = all?.filter((x) => !x.only || (x.only === 'lease') === lease);

      if (!steps?.length) {
        this.room.toast('The tour would not load.');

        return;
      }

      let demo: Design | null = null;
      const names = Object.fromEntries(this.content.develop.faces.map((f) => [f.id, f.name]));
      this.room.copilot.hold(true); // (one guide at a time: the copilot waits for the tour)
      this.tour = new Tour(steps, {
        open: (card) => this.room.openCard(card),
        say: (src) => this.music.say(src),
        hush: () => this.music.hush(),
        draft: () => {
          if (!this.G.s.design.turbines.length) {
            this.draw(autoDraft(this.G.D, this.G.zone, 'kindest'), 'the Chief Engineer’s draft');
            demo = this.G.s.design;
          }
        },
        names,
        ended: () => {
          this.tour = null;
          this.room.copilot.hold(false);

          // the tour's draft, untouched: say it is still there, and how to take it away
          if (demo && this.G.s.design === demo)
            this.room.toast(
              'The Chief Engineer’s draft from the tour is still on the chart: Undo (Ctrl+Z) clears it.',
              8000,
            );

          // back where the game stands: the Bid Room in the lease round, the board if it has business
          const g = this.G.s;
          this.room.openCard(g.stage === 'lease' ? 'lease' : g.agenda.length ? 'meeting' : null);
        },
      });
      this.tour.start();
    });
  }

  menu(): void {
    this.save();
    this.music.stop();
    toMenu();
  }

  game(): DevGame {
    return this.G;
  }

  ledger(): Ledger {
    return (this.L ??= ledgerOf(this.G));
  }

  ledgerOf(d: Design): Ledger {
    if (d === this.G.s.design) return this.ledger();
    const key = JSON.stringify(d);
    let L = this.kept.get(key);

    if (!L) {
      L = ledgerOf(this.G, d);

      if (this.kept.size > 40) this.kept.clear();
      this.kept.set(key, L);
    }

    return L;
  }

  dispatch(c: DevCommand): DevResult {
    const month = this.G.s.month,
      // (a design stroke shows its own deltas: draw() and undo() pass them to the room)
      before = c.type === 'design' || !this.room ? null : this.ledger(),
      r = this.session.bus.dispatch(c.type, c);

    this.heard = this.session.log.entries.length;
    this.movedOn();
    this.L = null;
    this.kept.clear();

    if (this.G.s.month !== month || c.type === 'leaseBid' || c.type === 'fid') this.save();

    // anything else that moves the numbers (the months' drift, a package fixed, a mitigation) shows its deltas too
    if (before && r.ok) {
      const after = this.ledger();

      if (Math.abs(after.floor - before.floor) > 0.05 || Math.abs(after.capex.total - before.capex.total) > 5e4)
        this.room.stroke(before, DELTA_LABEL[c.type] ?? c.type);
    }

    return r;
  }

  /** The game under way: the tour's offer, if it is up, goes. */
  private movedOn(): void {
    this.moved = true;
    this.withdrawOffer?.();
    this.withdrawOffer = null;
  }

  /** Commands that came another way (an agent's, over the protocol, straight to the session's bus): the page follows
   *  them as it does its own (the numbers afresh, the card each leads to, the save). */
  private followLog(): void {
    const all = this.session.log.entries,
      fresh = all.slice(Math.min(this.heard, all.length));

    this.heard = all.length;

    if (!fresh.length) return;
    this.movedOn();
    this.L = null;
    this.kept.clear();
    this.save();

    for (const e of fresh) if (e.k === 'cmd' && conforms(DevCommand, e.payload)) this.room.follow(e.payload);
  }

  draw(d: Design, label: string): void {
    if (d === this.G.s.design) {
      this.room.toast(`Nothing to draw there (${label}): outside the lease, or nothing in reach.`);

      return;
    }

    const before = this.ledger(),
      r = this.dispatch({ type: 'design', design: d });

    if (!r.ok) {
      if (r.why) this.room.toast(r.why);

      return;
    }

    this.undoStack.push(this.session.log.entries.length - 1);
    this.redoStack = []; // (a new stroke: what was undone stays undone)

    if (this.undoStack.length > 60) this.undoStack.shift();
    this.room.stroke(before, label);
  }

  /** The design a log entry set (a design command's), or null. */
  private designAt(i: number): Design | null {
    const e = this.session.log.entries[i];

    return e?.k === 'cmd' && e.ok && conforms(DevCommand, e.payload) && e.payload.type === 'design'
      ? e.payload.design
      : null;
  }

  /** The design in force just before log entry i: the last design set before it, or the session's first. */
  private designBefore(i: number): Design {
    for (let j = i - 1; j >= 0; j--) {
      const d = this.designAt(j);

      if (d) return d;
    }

    return this.startDesign;
  }

  /** Undo is the log's: the stroke on top is answered by a design command setting what came before it. */
  undo(): void {
    const i = this.undoStack.pop();

    if (i === undefined) return;

    const before = this.ledger(),
      r = this.dispatch({ type: 'design', design: this.designBefore(i) });

    // (a design frozen at FID, or a zone lost: nothing to undo, and the step is kept)
    if (!r.ok) {
      this.undoStack.push(i);

      if (r.why) this.room.toast(r.why);

      return;
    }

    this.redoStack.push(i);
    this.room.stroke(before, 'undone');
  }

  /** Redo sets again the design the undone entry set. */
  redo(): void {
    const i = this.redoStack.pop(),
      d = i === undefined ? null : this.designAt(i);

    if (i === undefined || !d) return;

    const before = this.ledger(),
      r = this.dispatch({ type: 'design', design: d });

    if (!r.ok) {
      this.redoStack.push(i);

      if (r.why) this.room.toast(r.why);

      return;
    }

    this.undoStack.push(this.session.log.entries.length - 1);
    this.room.stroke(before, 'redone');
  }

  /** Leave the page (the shell swaps the activity): save, end the tour, stop the music, abort its life. */
  unmount(): void {
    try {
      this.save();
    } finally {
      this.tour?.end();
      this.music.stop();
      this.life.abort();

      if (window.oogChartRoom === this) window.oogChartRoom = undefined;
      window.oog = undefined;
    }
  }

  save(): void {
    this.store.set(SAVE_KEY, toJSON(snapshotSession(this.owf)));

    // (after FID the build pack is kept too: the main menu's "Your own farm")
    if (this.G.s.stage === 'built') this.store.set(PACK_KEY, JSON.stringify(buildPack(this.G)));
  }

  restart(seed: number): void {
    this.store.remove(SAVE_KEY);
    // (the same stakes as the game lost: a restart is the same game on another sea)
    const stakes = this.G.s.stakes ?? 'standard';

    go(`?mode=develop&seed=${seed}&stakes=${stakes}${this.mods()}`);
  }

  /** The mods this page runs, for the next address. */
  private mods(): string {
    return modsTail(`?${this.params}`);
  }

  /** Hand the draft (or, after FID, the build pack) to the 3D game. */
  private handoff(use: 'check' | 'build'): void {
    if (!this.G.s.design.turbines.length) {
      this.room.toast('Draw a farm first.');

      return;
    }

    this.save();
    this.store.set(PACK_KEY, JSON.stringify(buildPack(this.G)));
    go(
      `${use === 'check' ? '?mode=operate&pack=check&view=island&play&paused' : '?mode=classic&pack=build'}${this.mods()}`,
    );
  }

  check3d(): void {
    this.handoff('check');
  }

  build3d(): void {
    this.handoff('build');
  }
}

/** The Chart Room's saved game, whichever way it was kept (an older DevState, or a session's save): its
 *  development state, or null. */
export function savedDevState(text: string | null, content: Content): DevState | null {
  if (!text) return null;

  try {
    const r = readSessionSave(fromJSON(text), content);
    const d = r.ok ? r.save.state.resources['develop.state'] : undefined;

    return conforms(DevState, d) ? d : null;
  } catch {
    return null;
  }
}
