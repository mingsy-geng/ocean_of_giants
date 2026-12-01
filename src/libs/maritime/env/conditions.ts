// The conditions work runs in: the sun (the same path over a North Sea summer day as the renderer's light),
// rain and visibility, and each activity's working efficiency. Work slows before it stops: a step runs at eta between
// 0 and 1 and its hours stretch to hours / eta, where
//   eta = eta_light x eta_weather x eta_visibility
//   light       1 by day, the activity's night value after dark, blended through twilight (sun -6 to +8 degrees)
//   weather     1 while the step's worst limited variable is under 60% of its limit, then down smoothly to the
//               activity's value at the limit
//   visibility  down to the activity's heavy-rain value as rain closes visibility under ~1 km
// The values are the game's ballparks (data/core/east-front.json).
import type { Limit } from '../schemas';
import { found, smoothstep } from '../../../kernel';

/** The weather an activity sees: Hs (m), wind at hook height and at 10 m (m/s). */
export interface WeatherNow {
  hs: number;
  hook: number;
  u10: number;
}

export const SUNRISE = 4.6,
  SUNSET = 21.7;

/** A day's sun: when it rises and sets (hours) and how high it climbs at noon (deg), and how deep it sinks. */
export interface SunPath {
  rise: number;
  set: number;
  peak: number;
  low: number;
}

/** The North Sea summer day every construction game plays under. */
export const SUMMER_SUN: SunPath = { rise: SUNRISE, set: SUNSET, peak: 58, low: 12 };

/** The sun's elevation (deg) at an hour of the day. */
export function sunElev(hour: number, sun: SunPath = SUMMER_SUN): number {
  if (hour > sun.rise && hour < sun.set)
    return sun.peak * Math.sin((Math.PI * (hour - sun.rise)) / (sun.set - sun.rise));

  return -sun.low * Math.sin(Math.PI * (((hour - sun.set + 24) % 24) / (24 - (sun.set - sun.rise))));
}

export const daylight = (hour: number, sun: SunPath = SUMMER_SUN): number => smoothstep(-6, 8, sunElev(hour, sun));

/** Rain, 0 (dry) .. 1 (the worst), from the 10 m wind (m/s) and Hs (m), as the renderer's rain draws it. */
export function rainIntensity(u10: number, hs: number): number {
  return Math.max(smoothstep(11, 24, u10), 0.8 * smoothstep(2.5, 7, hs)) ** 1.3;
}

/** Visibility (km): 10 km in the dry, under 1 km in heavy rain. */
export function visibilityKm(rain: number): number {
  return Math.max(0.3, 10 * (1 - rain) ** 2.2);
}

/** How close the weather is to a limit: the larger of each limited variable over its limit (0 if none). */
export function limitRatio(limit: Limit | null | undefined, w: WeatherNow): number {
  if (!limit) return 0;
  let r = 0;

  if (limit.hs != null) r = Math.max(r, w.hs / limit.hs);

  if (limit.wind != null) r = Math.max(r, w.hook / limit.wind);

  if (limit.wind10 != null) r = Math.max(r, w.u10 / limit.wind10);

  return r;
}

/** A limit's wave height (the transfer and walk-to-work limits always give one). */
export const limitHs = (limit: Limit, name: string): number => found(limit.hs, `the ${name} limit's Hs`);

export function within(limit: Limit | null | undefined, w: WeatherNow): boolean {
  if (!limit) return true;

  return (
    (limit.hs == null || w.hs <= limit.hs) &&
    (limit.wind == null || w.hook <= limit.wind) &&
    (limit.wind10 == null || w.u10 <= limit.wind10)
  );
}

/** The weather that broke a limit, in words ("wind 12.4 m/s over 10"). */
export function whyNot(limit: Limit | null | undefined, w: WeatherNow): string {
  if (limit?.wind != null && w.hook > limit.wind) return `wind ${w.hook.toFixed(1)} m/s over ${limit.wind}`;

  if (limit?.wind10 != null && w.u10 > limit.wind10) return `wind ${w.u10.toFixed(1)} m/s over Beaufort 4`;

  return `Hs ${w.hs.toFixed(1)} m over ${limit?.hs}`;
}

export interface Efficiency {
  eta: number;
  light: number;
  weather: number;
  vis: number;
  day: number;
  rain: number;
  why: string;
}

/** Efficiency of an activity now. table: the rules' efficiency; hour: of the day; sun: the day's. */
export function efficiency(
  table: Record<string, [number, number, number]>,
  act: string,
  limit: Limit | null | undefined,
  w: WeatherNow,
  hour: number,
  sun: SunPath = SUMMER_SUN,
): Efficiency {
  const [night, atLimit, wet] = table[act] ?? table.work;

  const day = daylight(hour, sun),
    rain = rainIntensity(w.u10, w.hs),
    r = limitRatio(limit, w);

  const light = night + (1 - night) * day;
  const weather = 1 - (1 - atLimit) * smoothstep(0.6, 1, r);
  const vis = 1 - (1 - wet) * smoothstep(0.3, 0.8, rain);
  const eta = light * weather * vis;
  const why: string[] = [];

  if (light < 0.995) why.push(day < 0.5 ? 'night' : 'twilight');

  if (weather < 0.995 && limit) {
    if (limit.wind != null && w.hook / limit.wind >= (limit.hs != null ? w.hs / limit.hs : 0))
      why.push(`wind ${w.hook.toFixed(1)} of ${limit.wind}`);
    else if (limit.hs != null) why.push(`Hs ${w.hs.toFixed(1)} of ${limit.hs}`);
  }

  if (vis < 0.995) why.push('rain');

  return { eta, light, weather, vis, day, rain, why: why.join(', ') };
}

/**
 * The tide (m about mean sea level) at t hours from the start: semidiurnal (M2, 12.42 h) under a spring-neap cycle
 * (14.77 days) of 1.4 m to 3.2 m range, springs on Day 2. A ballpark for a North Sea coast; nothing is tide-limited
 * offshore, the beach and the landfall show it.
 */
export const TIDE = { m2: 12.42, sn: 354.4, mean: 1.15, swing: 0.45, hw0: 3.0, spring0: 30 };

const tideAmp = (t: number) => TIDE.mean + TIDE.swing * Math.cos((2 * Math.PI * (t - TIDE.spring0)) / TIDE.sn);

export function tide(t: number): number {
  return tideAmp(t) * Math.cos((2 * Math.PI * (t - TIDE.hw0)) / TIDE.m2);
}

export interface TideState {
  level: number;
  rising: boolean;
  lastHW: number;
  hwLevel: number;
  nextHW: number;
  nextLW: number;
  range: number;
  springs: boolean;
}

/** The tide in words for the board: level, rising or falling, the last high water and the next high and low. */
export function tideState(t: number): TideState {
  const k = Math.floor((t - TIDE.hw0) / TIDE.m2),
    lastHW = TIDE.hw0 + k * TIDE.m2,
    nextHW = lastHW + TIDE.m2;

  const nextLW = lastHW + TIDE.m2 / 2 > t ? lastHW + TIDE.m2 / 2 : nextHW + TIDE.m2 / 2;
  const range = 2 * tideAmp(t);

  return {
    level: tide(t),
    rising: nextHW < nextLW,
    lastHW,
    hwLevel: tide(lastHW),
    nextHW,
    nextLW,
    range,
    springs: range > 2 * TIDE.mean + TIDE.swing,
  };
}
