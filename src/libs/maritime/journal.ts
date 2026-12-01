// The journal: the log (what happened, in words, for the radio line and the log panel) and the notices (non-blocking
// calls shown until answered or gone). Game state, so a load restores them.
import { Type } from '@sinclair/typebox';
import { resource } from '../../kernel';
import type { SimContext } from './context';
import { LogEntry, Notice } from './events';
import { VESSEL } from './components';

export const LOG = resource('log', Type.Array(LogEntry), () => []);

export const NOTICES = resource('notices', Type.Array(Notice), () => []);

const LOG_MAX = 400;

/** "D3 14:30": a game time for people. */
export function when(ctx: SimContext, t: number): string {
  const c = clock(ctx, t);

  return `D${c.day} ${c.hh}:${c.mm}`;
}

/** A time on the game's clock: the day (from 1), the hour of day, and the hour and minute as two digits. */
export interface GameClock {
  day: number;
  hour: number;
  hh: string;
  mm: string;
}

/** Day and hour of game time t (hours since Day 1, 06:00). */
export function clock(ctx: SimContext, t = ctx.t): GameClock {
  const abs = t + ctx.scenario.startHour,
    day = Math.floor(abs / 24) + 1,
    hour = abs % 24;

  return {
    day,
    hour,
    hh: String(Math.floor(hour)).padStart(2, '0'),
    mm: String(Math.floor((hour % 1) * 60)).padStart(2, '0'),
  };
}

/** The hour of the day at game time t. */
export function hourOf(ctx: SimContext, t = ctx.t): number {
  return (t + ctx.scenario.startHour) % 24;
}

/** Write to the log (about a crew, or the game). */
export function note(ctx: SimContext, text: string, kind: LogEntry['kind'] = 'info', crew: string | null = null): void {
  const e: LogEntry = { t: ctx.t, text, kind, crew, who: crew ? (ctx.store.get(crew, VESSEL)?.name ?? null) : null };
  const log = ctx.store.resource(LOG);
  log.push(e);

  if (log.length > LOG_MAX) log.shift();
  ctx.events.emit('log', e);
}

/** Raise a notice, once per key. */
export function notice(ctx: SimContext, n: Omit<Notice, 't'>): void {
  const list = ctx.store.resource(NOTICES);

  if (list.some((x) => x.key === n.key)) return;
  const full: Notice = { t: ctx.t, ...n };
  list.push(full);
  ctx.events.emit('notice', full);
}

export function dropNotice(ctx: SimContext, key: string): void {
  const list = ctx.store.resource(NOTICES);
  const i = list.findIndex((x) => x.key === key);

  if (i < 0) return;
  ctx.store.setResource(
    NOTICES,
    list.filter((x) => x.key !== key),
  );
}
