// The calendar of a scenario that runs for months (operations): the date of a game time, the day of the week
// and the sun of that day at the farm's latitude. Game time 0 is the scenario's start date at its start hour. The
// clock is UTC all year (no summer time), the year 365 days. Construction has no calendar: it plays one summer day's
// sun, over and over (conditions.ts SUMMER_SUN).
import type { CalendarDef } from '../schemas';
import type { SunPath } from './conditions';
import { found } from '../../../kernel';

const DAYS_IN = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** The day of the year (1-365) of a month (1-12) and day. */
export function dayOfYear(month: number, day: number): number {
  return DAYS_IN.slice(0, month - 1).reduce((a, b) => a + b, 0) + day;
}

/** A date on the calendar. */
export interface GameDate {
  /** From 1. */
  year: number;
  /** 1-12. */
  month: number;
  day: number;
  /** 1-365. */
  doy: number;
  /** 0 Monday .. 6 Sunday. */
  weekday: number;
  /** Days since the start (0 on the first). */
  dayIndex: number;
  /** Hour of the day (UTC). */
  hour: number;
}

const rad = Math.PI / 180;

/**
 * The sun of a day of the year at a latitude and longitude, in UTC hours: sunrise and sunset with the refraction's
 * 0.833 degrees (NOAA's approximation, the equation of time included), the noon elevation and the midnight depression.
 */
export function sunOn(doy: number, lat: number, lon: number): SunPath {
  const decl = 23.44 * Math.sin((2 * Math.PI * (284 + doy)) / 365);
  const B = (2 * Math.PI * (doy - 81)) / 364;
  const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B); // minutes
  const noon = 12 - lon / 15 - eot / 60;

  const cosH =
    (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(decl * rad)) /
    (Math.cos(lat * rad) * Math.cos(decl * rad));

  const half = Math.acos(Math.max(-1, Math.min(1, cosH))) / rad / 15;

  return { rise: noon - half, set: noon + half, peak: 90 - lat + decl, low: 90 - lat - decl };
}

export class Calendar {
  readonly startDoy: number;
  private suns: SunPath[] = [];

  constructor(
    readonly def: CalendarDef,
    readonly startHour: number,
  ) {
    this.startDoy = dayOfYear(def.month, def.day);

    for (let d = 1; d <= 365; d++) this.suns.push(sunOn(d, def.lat, def.lon));
  }

  date(t: number): GameDate {
    const abs = t + this.startHour,
      dayIndex = Math.floor(abs / 24),
      k = this.startDoy - 1 + dayIndex,
      doy = (((k % 365) + 365) % 365) + 1;

    let month = 1,
      day = doy;

    while (day > DAYS_IN[month - 1]) day -= DAYS_IN[month++ - 1];

    return {
      year: 1 + Math.floor(k / 365),
      month,
      day,
      doy,
      weekday: (((this.def.weekday + dayIndex) % 7) + 7) % 7,
      dayIndex,
      hour: ((abs % 24) + 24) % 24,
    };
  }

  /** The game time of a date's midnight (the start's year unless given). */
  timeOf(month: number, day: number, year = 1): number {
    const k = dayOfYear(month, day) - this.startDoy + (year - 1) * 365;

    return k * 24 - this.startHour;
  }

  sun(t: number): SunPath {
    return this.suns[this.date(t).doy - 1];
  }

  /** "Wed 1 Oct": a date for people. */
  label(t: number): string {
    const d = this.date(t);

    return `${WEEKDAYS[d.weekday]} ${d.day} ${MONTHS[d.month - 1]}`;
  }
}

/** The calendar of a scenario that runs for months (operations): there, it is always there. */
export const calendarOf = (ctx: { readonly calendar: Calendar | null }): Calendar =>
  found(ctx.calendar, 'the calendar (operations runs on one)');
