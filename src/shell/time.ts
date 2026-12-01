// The time model: real time with pause and speeds, in game hours per real second; a
// call you haven't answered holds the clock (it can't be run past it); adaptive tempo (at most ½ h/s while your
// vessels lift, faster while they only wait on weather); or turn-based, a day per press, stopping at a call.
import type { Game } from '../game/owf/session/game';
import type { Crew } from '../libs/maritime/components';
import { books, callKey, crews, inPlay, orderAnswers, pending } from '../game/owf/queries';

export const SPEEDS = [1 / 60, 0.125, 0.25, 1, 4]; // keys 1-5

export const SPEED_LABELS = ['1m', '⅛', '¼', '1', '4'];

/** A year's pace: a quarter hour to a day a second. */
export const OPS_SPEEDS = [0.25, 1, 4, 12, 24];

export const OPS_SPEED_LABELS = ['¼', '1', '4', '12', '24'];

/** A new game's pace: ¼ game hour a second (operations' slowest, construction's third). A loaded
 *  save keeps its own (app-state.ts). */
const START_RATE = 0.25;

const LIFT_RATE = 0.5;

export interface TimeHost {
  /** The clock was held by a call (or refused to start): say who. */
  onHeld(): void;
  /** A call came up as the clock ran. */
  onDecision(): void;
}

export class TimeController {
  readonly speeds: readonly number[];
  readonly speedLabels: readonly string[];
  mode: 'real' | 'turn' = 'real';
  paused = true;
  autoPaused = false;
  speed: number;
  adaptive = true;
  autoPause = true;
  /** Hours still to run in a turn. */
  pending = 0;
  /** Crew id -> the call you answered (Wait): it doesn't hold the clock again until it changes. */
  readonly acked = new Map<string, string>();
  rateNow = 0;
  tempoNote = '';
  /** Run on after the campaign is done (look around). */
  afterDone = false;
  /**
   * What holds the clock: every call; only the storm call (the Watch: your plan answers the
   * others); or nothing (the fleet: calls queue as alerts).
   */
  holds: 'all' | 'storm' | 'none' = 'all';
  /** Run no further than this (the watch's end), then pause. */
  stopAt: number | null = null;
  /** Something else that holds the clock while true (a morning waiting for its plan). */
  halt: (() => boolean) | null = null;
  get holdsClock(): boolean {
    return this.holds === 'all';
  }

  constructor(
    private readonly game: () => Game,
    private readonly host: TimeHost,
    /** Operations run at a year's pace. */
    year = false,
  ) {
    this.speeds = year ? OPS_SPEEDS : SPEEDS;
    this.speedLabels = year ? OPS_SPEED_LABELS : SPEED_LABELS;
    this.speed = Math.max(0, this.speeds.indexOf(START_RATE));
  }

  setSpeed(i: number): void {
    this.speed = Math.max(0, Math.min(SPEEDS.length - 1, i));
    this.mode = 'real';
    this.resume();
  }
  resume(): boolean {
    if (this.mode === 'real' && this.autoPause && this.blocking()) {
      this.paused = this.autoPaused = true;
      this.host.onHeld();

      return false;
    }

    this.paused = false;
    this.autoPaused = false;

    return true;
  }
  togglePause(): void {
    if (this.mode === 'turn') {
      this.request(24);

      return;
    }

    if (this.paused) this.resume();
    else {
      this.paused = true;
      this.autoPaused = false;
    }
  }
  setMode(m: 'real' | 'turn'): void {
    if (m === this.mode) return;
    this.mode = m;
    this.pending = 0;
    this.paused = m === 'turn';
  }
  toggleMode(): void {
    this.setMode(this.mode === 'real' ? 'turn' : 'real');
  }
  request(hours: number): void {
    this.mode = 'turn';
    this.pending = hours;
    this.acknowledge();
  }
  /** A crew's call changes with every new task, step, abort or pause. */
  callKey(c: Crew): string {
    return callKey(c);
  }
  /** The calls waiting on you: not answered (Wait), and not answered by a standing order. */
  unanswered(): Crew[] {
    const g = this.game();

    return pending(g).filter((c) => this.acked.get(c.id) !== this.callKey(c) && !orderAnswers(g, c));
  }
  blocking(): boolean {
    if (this.halt?.()) return true;

    if (this.holds === 'none') return false;

    return !!books(this.game()).stormCall || (this.holds === 'all' && this.unanswered().length > 0);
  }
  /** Answer the calls waiting (Wait): one crew's, or all of them. */
  acknowledge(id: string | null = null): void {
    for (const c of pending(this.game())) if (!id || c.id === id) this.acked.set(c.id, this.callKey(c));
    this.settle();
  }
  /** Release a held clock once nothing holds it. */
  settle(): void {
    if (this.mode === 'real' && this.autoPaused && (!this.autoPause || !this.blocking())) {
      this.paused = false;
      this.autoPaused = false;
    }
  }

  tick(dt: number): void {
    const g = this.game();

    if (books(g).done && !this.afterDone) {
      this.rateNow = 0;

      return;
    }

    const stop = () => this.autoPause && this.blocking();

    if (this.mode === 'real') {
      if (this.paused) this.settle();

      if (this.paused) {
        this.rateNow = 0;

        return;
      }

      let rate = this.speeds[this.speed];
      this.tempoNote = '';

      if (this.adaptive) {
        const mine = crews(g).filter((c) => c.manual && inPlay(g, c));

        const lifting = mine.some(
          (c) => c.state === 'working' && ['lift', 'jack', 'pile'].includes(c.plan[c.i]?.act ?? ''),
        );

        const waiting = mine.length && mine.every((c) => c.state !== 'working' && !c.decisionPending);

        if (lifting && rate > LIFT_RATE) {
          rate = LIFT_RATE;
          this.tempoNote = 'slowed for your lift';
        } else if (waiting && rate >= 1) {
          rate = Math.min(rate * 2.5, 10);
          this.tempoNote = 'your vessels are waiting: fast';
        }
      }

      this.rateNow = rate;
      const left = this.stopAt == null ? Infinity : this.stopAt - g.t;
      g.advance(Math.min(rate * dt, Math.max(0, left)), stop);

      if (this.stopAt != null && g.t >= this.stopAt - 1e-9) {
        this.paused = true;
        this.autoPaused = false;
      }

      if (stop()) {
        this.paused = true;
        this.autoPaused = true;
        this.host.onDecision();
      }
    } else if (this.pending > 0) {
      const used = g.advance(Math.min(this.pending, 30 * dt), stop);
      this.pending -= used;

      if (stop()) {
        this.pending = 0;
        this.host.onDecision();
      }

      this.rateNow = used / Math.max(dt, 1e-3);
    } else this.rateNow = 0;
  }
}
