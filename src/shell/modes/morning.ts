// The morning plan: operating, you plan the
// days. The sim's desk holds the boats at each morning (sim/operate/day.ts), and the clock is held there as by a call
// (time.ts halt). A quiet morning (nothing to decide) the desk signs for you and the clock runs on, unless you asked to
// see every morning; one worth your plan opens the morning card (ui/panels/morning.ts), and signing it runs the clock on
// to the next that needs you.
import type { SimContext } from '../../libs/maritime/context';
import { desk, deskPlan, morningView, proposeDay, type BoatPlan, type MorningView } from '../../game/owf/queries';
import type { UiMorning } from '../../game/owf/ui';
import type { App } from '../app';

export class MorningControl implements UiMorning {
  open: MorningView | null = null;
  /** The morning the open card is for (the desk's day log starts there). */
  private openFor: number | null = null;
  skipped = 0;
  private skip = true;

  constructor(private readonly app: App) {}

  private get g(): SimContext {
    return this.app.game;
  }

  /** Every morning stops for you, or only those worth it (kept in the settings). */
  get skipQuiet(): boolean {
    return this.skip;
  }
  set skipQuiet(on: boolean) {
    this.skip = on;
    this.app.settings.set('skipQuiet', on ? 'on' : 'off');
  }

  /** A morning waiting for its plan holds the clock there; the keys (Enter signs). */
  setup(): void {
    this.skip = this.app.settings.get('skipQuiet') !== 'off';
    this.g.commands.dispatch('setDayPlanning', { on: true });
    this.app.time.halt = () => desk(this.g).awaiting;

    addEventListener(
      'keydown',
      (e) => {
        if (!this.open || e.key !== 'Enter') return;

        if (e.target instanceof Element && e.target.closest('input,select,textarea')) return;

        if (this.app.hud.get('help')?.shown) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.app.hud.get('morning')?.signDraft();
      },
      { capture: true, signal: this.app.life.signal },
    );
  }

  /** Each frame: a morning come (the clock held there) is signed by the desk (quiet), or opened for you. */
  frame(): void {
    const g = this.g,
      T = this.app.time,
      D = desk(g);

    // (a card for a morning gone by, the clock moved on by a call or a jump, goes: the next is opened afresh)
    if (this.open && (!D.awaiting || this.openFor !== D.log.t0)) this.open = null;

    if (!D.awaiting || this.open) return;
    T.pending = 0; // (a turn stops at the morning too)
    const M = proposeDay(g);

    if (M.quiet && this.skip) {
      g.commands.dispatch('signDay', { ...deskPlan(g, M), by: 'desk' });
      this.skipped++;
      this.app.toast(`${g.calendar?.label(g.t) ?? ''}: a quiet morning (${M.reasons[0]}). The desk planned it.`, 2000);
      T.settle(); // (the clock runs on if it was running into the morning)

      return;
    }

    this.open = morningView(g, M);
    this.openFor = D.log.t0;
    this.app.audio.decision();
  }

  /** The clock is held at a morning (the only hold operating): its card says so. */
  held(): true {
    if (this.open) this.app.toast('The morning plan is waiting: sign it (Enter)');

    return true;
  }

  /** A morning on a jump ahead: the desk signs it. */
  deskSigns(): void {
    if (desk(this.g).awaiting) this.g.commands.dispatch('signDay', { ...deskPlan(this.g), by: 'desk' });
  }

  sign(plan: { boats: Record<string, BoatPlan>; skip: string[] }): void {
    if (!this.open) return;
    this.g.commands.dispatch('signDay', { ...plan, by: 'you' });
    this.open = null;
    this.skipped = 0;
    const T = this.app.time;
    T.setSpeed(T.speed);
    this.app.toast('The day is planned: the boats go by it');
  }
}
