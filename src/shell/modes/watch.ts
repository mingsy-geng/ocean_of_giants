// The Watch: you are the marine coordinator and play by the 12-hour watch. At each handover
// (06:00 and 18:00) the clock is stopped and you plan the next watch for every crew: work or stand down, from when,
// and the confidence a call must reach for her to GO. Signing turns the plan into her standing orders for those 12
// hours (the job engine's own, so the plan never bypasses a limit), and the sea plays it out. Only a storm call stops
// a watch. At its end the handover report sets what you planned against what she did and the sea against its forecast,
// and the plan carries forward to the next watch. Every vessel is yours but the Ops desk's crew boats.
import { CREW, type Crew } from '../../libs/maritime/components';
import type { SimContext } from '../../libs/maritime/context';
import { JOBS, crews, inPlay, vesselOf, weatherRows, when, type Bar } from '../../game/owf/queries';
import type { UiWatch, WatchOrder, WatchReport, WatchSegment } from '../../game/owf/ui';
import {
  WATCH_DEFAULT as DEFAULT,
  WATCH_H,
  crewStatus,
  plannedBars,
  plannedWorkHours,
  watchOrder,
  workedHours,
} from '../../game/owf/ui';
import type { App } from '../app';

interface Start {
  cost: number;
  wow: number;
  aborts: number;
  holds: number;
}

export class WatchControl implements UiWatch {
  phase: 'plan' | 'run' | 'report' = 'plan';
  n = 1;
  start = 0;
  end = WATCH_H;
  plan: Record<string, WatchOrder> = {};
  report: WatchReport | null = null;
  private planned: Record<string, Bar[]> = {};
  private actual: Record<string, WatchSegment[]> = {};
  private blocked: Record<string, number> = {};
  /** Who had a GO in hand at signing (her task goes on whatever the plan). */
  private committed: Record<string, boolean> = {};
  private at: Record<string, Start> = {};
  private fan: WatchReport['fan'] = [];
  private lastT = 0;
  /** The GOs given before the watch (the report counts those after). */
  private gosAt = 0;

  constructor(private readonly app: App) {}

  private get g(): SimContext {
    return this.app.game;
  }

  /** A fresh game: every vessel is yours but the Ops desk's. Then the first watch's planning, and the keys. */
  setup(fresh: boolean): void {
    const g = this.g;

    if (fresh)
      for (const c of crews(g))
        if (!c.manual && c.group !== 'ops') g.commands.dispatch('setManual', { crew: c.id, manual: true });

    // a loaded game: her orders for the watch it was saved in are where the plan picks up
    if (!fresh)
      for (const c of crews(g))
        if (c.manual && c.order?.until != null)
          this.plan[c.id] = {
            ...DEFAULT,
            work: c.order.goAt < 1,
            goAt: c.order.goAt < 1 ? c.order.goAt : DEFAULT.goAt,
          };

    this.n = Math.floor(g.t / WATCH_H) + 1;
    this.toPlan(g.t);
    const time = this.app.time;
    time.adaptive = false;

    addEventListener(
      'keydown',
      (e) => {
        if (e.target instanceof Element && e.target.closest('input,select,textarea')) return;

        if (this.app.hud.get('help')?.shown) return;

        if (e.key !== 'Enter' && !(e.key === ' ' && this.phase !== 'run')) return;
        e.preventDefault();
        e.stopImmediatePropagation();

        if (this.phase === 'report') this.next();
        else if (e.key === 'Enter') this.sign();
        else this.app.toast('The clock waits for your plan: Enter signs it');
      },
      { capture: true, signal: this.app.life.signal },
    );
  }

  crews(): string[] {
    return crews(this.g)
      .filter((c) => c.manual && !c.finished)
      .map((c) => c.id);
  }

  set(crew: string, change: Partial<WatchOrder>): void {
    if (this.phase !== 'plan') return;
    const o = { ...(this.plan[crew] ?? DEFAULT), ...change };
    o.goAt = Math.round(Math.max(0.3, Math.min(0.95, o.goAt)) * 100) / 100;
    o.from = Math.max(0, Math.min(WATCH_H - 3, o.from));
    this.plan[crew] = o;
  }

  /** Sign the plan: her standing orders for the watch, what was planned kept for the report, and the sea plays it. */
  sign(): void {
    if (this.phase !== 'plan') return;

    const g = this.g,
      J = g.store.resource(JOBS);

    this.planned = {};
    this.actual = {};
    this.blocked = {};
    this.at = {};

    for (const id of this.crews()) {
      const c = g.store.req(id, CREW),
        o = (this.plan[id] ??= { ...DEFAULT });

      g.commands.dispatch('setOrder', { crew: id, order: watchOrder(o, this.start, this.end) });
      this.planned[id] = inPlay(g, c) ? plannedBars(g, c, o, this.start, this.end) : [];
      this.actual[id] = [];
      this.blocked[id] = 0;
      this.committed[id] = c.committed;
      this.at[id] = { cost: c.stats.cost, wow: c.stats.wow, aborts: c.stats.aborts, holds: c.stats.holds };
    }

    this.gosAt = J.gos.length;
    this.fan = weatherRows(g, this.start, this.end).map((r) => ({ t: r.t, hs: r.hs, h10: r.h10, h90: r.h90 }));
    this.phase = 'run';
    this.lastT = g.t;
    this.app.time.acknowledge();
    this.app.time.stopAt = this.end;
    this.app.time.setSpeed(this.app.time.speed);
    this.app.toast(`Watch ${this.n} signed: ${when(this.g, this.start)} to ${when(this.g, this.end)}`);
  }

  /** Each frame: while the watch runs, what each crew is doing; at its end, the handover report. */
  frame(): void {
    if (this.phase === 'plan' && Math.abs(this.g.t - this.start) > 0.02) {
      // the clock moved under the plan (a jump ahead at boot): plan from where it is
      this.n = Math.floor(this.g.t / WATCH_H) + 1;
      this.toPlan(this.g.t);
    }

    if (this.phase !== 'run') return;

    const g = this.g,
      t0 = this.lastT,
      t1 = g.t;

    if (t1 > t0)
      for (const id of Object.keys(this.actual)) {
        const c = g.store.get(id, CREW);

        if (!c) continue;

        const seg = this.segmentOf(g, c),
          list = this.actual[id],
          last = list.at(-1);

        if (c.state === 'blocked') this.blocked[id] += t1 - t0;

        if (last && last.chip === seg.chip && last.label === seg.label && Math.abs(last.t1 - t0) < 1e-6) last.t1 = t1;
        else list.push({ t0, t1, ...seg });
      }

    this.lastT = t1;

    if (t1 >= this.end - 1e-6) this.handover();
  }

  private segmentOf(g: SimContext, c: Crew): Pick<WatchSegment, 'chip' | 'label'> {
    if (!inPlay(g, c)) return { chip: 'stby', label: c.onHire ? 'off the map' : 'off hire' };

    const st = c.plan[c.i],
      s = crewStatus(g, c);

    if (s.chip === 'work' && st?.kind === 'sail') return { chip: 'transit', label: st.short || 'transit' };

    if (s.chip === 'work' && st?.kind === 'away') return { chip: 'away', label: st.label };

    return { chip: s.chip, label: s.chip === 'work' ? st?.short || s.act : s.act };
  }

  private handover(): void {
    const g = this.g,
      J = g.store.resource(JOBS),
      gos = J.gos.slice(this.gosAt);

    const rows = Object.keys(this.actual).flatMap((id) => {
      const c = g.store.get(id, CREW),
        a = this.at[id];

      if (!c || !a) return [];

      return [
        {
          id,
          name: vesselOf(g, c).name,
          order: this.plan[id] ?? DEFAULT,
          planned: this.planned[id],
          actual: this.actual[id],
          cost: c.stats.cost - a.cost,
          plannedWorkH: plannedWorkHours(
            this.planned[id],
            this.plan[id] ?? DEFAULT,
            this.start,
            this.end,
            this.committed[id],
          ),
          workH: workedHours(this.actual[id], this.start, this.end),
          wowH: c.stats.wow - a.wow,
          blockedH: this.blocked[id],
          aborts: c.stats.aborts - a.aborts,
          holds: c.stats.holds - a.holds,
          gos: gos.filter((x) => x.crew === id).length,
        },
      ];
    });

    const real: { t: number; hs: number }[] = [];

    for (let T = Math.ceil(this.start); T <= this.end; T += 1) real.push({ t: T, hs: g.weather.at(T).hs });
    this.report = {
      n: this.n,
      start: this.start,
      end: this.end,
      crews: rows,
      cost: rows.reduce((s, r) => s + r.cost, 0),
      fan: this.fan,
      real,
    };
    this.phase = 'report';
    this.app.audio.decision();
  }

  /** From the handover to planning the next watch (the plan carried forward). */
  next(): void {
    if (this.phase !== 'report') return;
    this.n += 1;
    this.toPlan(this.end);
  }

  private toPlan(from: number): void {
    this.start = Math.round(from * 60) / 60; // (on the minute: a jump ahead can leave the clock a hair short)
    this.end = (Math.floor(from / WATCH_H + 1e-6) + 1) * WATCH_H;

    if (this.end - this.start < 3) this.end += WATCH_H;
    this.phase = 'plan';
    this.report = null;
    this.app.time.stopAt = from;

    for (const id of this.crews()) this.plan[id] = { ...(this.plan[id] ?? DEFAULT), from: 0 };
  }
}
