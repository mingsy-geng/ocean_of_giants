// The air's moisture over the sea, and when it makes a turbine's wake visible. The weather has no humidity of its
// own, so this makes one that goes with it: the air's relative humidity near the sea and how much warmer the air is
// than the sea, each a season's mean and a slow anomaly of its own (the seed's, so a session replays the same),
// and the wind, the rain and the hour acting on them.
//
// A wake shows when the rotor lifts moist air off a colder sea and it condenses (Hasager et al. 2013 and 2017, the
// Horns Rev photographs: warm humid air over a cold sea in moderate winds; Emeis 2010):
//   cloud base  a parcel lifted from the sea condenses at the lifting condensation level, ~125 m per degree of
//               dew-point depression, ~2500 m x (1 - RH); a wake shows where that is under the hub (the wake's
//               mixing lifts air off the sea to about there), all of it a radius lower
//   stability   in stable air (warmer than the sea) the air round the wake stays clear and the wake stands out;
//               neutral or unstable air with a cloud base that low is a low cloud deck, which hides it
//   tips        the tip vortices condense first: the pressure in their cores is lower (their swirl, ~1 kPa, cools
//               the air ~0.8 K, ~6% of humidity), so they show as a helix from ~93% even in neutral air
//   rain, wind  rain hides both; a strong wind mixes the stable layer out (the air's excess over the sea falls as
//               the wind rises) and blows the wake out
// Ballparks, over years of the operations climate: a wake's mist shows one hour in thirty, one in eleven in June
// and rarely in winter; the tip vortices twice as often (tools/wake-splats/moisture-year.ts).
import { gaussian, mulberry32, smoothstep } from '../../../kernel';
import { monthlyAt } from './climate';

/** The air's excess over the sea (K), month by month (a North Sea climatology's shape): stable in spring and early
 *  summer, when the air warms faster than the sea; unstable in autumn and winter. */
const AIR_SEA = [-1.2, -0.6, 0.2, 1.0, 1.4, 1.2, 0.8, 0.2, -0.6, -1.4, -1.6, -1.5];

/** The relative humidity's mean near the sea, its anomaly's spread, and how much a degree of warm air over the sea
 *  adds (cooled from below). */
const RH_MEAN = 0.845,
  RH_SD = 0.055,
  RH_PER_K = 0.022;

/** The anomalies' time scales (h): air masses for the air's excess over the sea, a day for the humidity. */
const T_PERIOD = 30,
  RH_PERIOD = 20,
  T_SD = 1.8;

/** The construction's summer day (the sun of 21 June): its day of the year. */
export const SUMMER_DOY = 172;

/** The moisture now. */
export interface Moisture {
  /** Relative humidity near the sea (0..1). */
  rh: number;
  /** The air's excess over the sea's temperature (K): positive is stable. */
  dT: number;
  /** The cloud base (m): where air lifted off the sea condenses. */
  base: number;
  /** Rain (0..1), from the weather. */
  rain: number;
  /** The 10 m wind (m/s). */
  u10: number;
}

/** A turbine's wake in the moisture: how much its tip vortices and the wake's mist condense (0..1 each). */
export interface WakeVisibility {
  tips: number;
  mist: number;
}

/** A hash of three integers (32-bit). */
function hash3(a: number, b: number, c: number): number {
  const h = Math.imul(a ^ Math.imul(b, 0x85ebca6b), 0x9e3779b1) ^ Math.imul(c, 0xc2b2ae35);

  return (h ^ (h >>> 15)) >>> 0;
}

/** A smooth unit-variance noise in time (h): Gaussian knots every `period` hours, blended as the weather's are. */
export function slowNoise(seed: number, salt: number, t: number, period: number): number {
  const x = t / period,
    i = Math.floor(x),
    f = x - i,
    w1 = 0.5 - 0.5 * Math.cos(Math.PI * f),
    w0 = 1 - w1;

  const k0 = gaussian(mulberry32(hash3(seed, salt, i))),
    k1 = gaussian(mulberry32(hash3(seed, salt, i + 1)));

  return (w0 * k0 + w1 * k1) / Math.sqrt(w0 * w0 + w1 * w1);
}

/**
 * The moisture at game time t (h) on a day of the year (1-365) at an hour of the day, in the weather w (10 m wind,
 * m/s) with rain (0..1, conditions.ts rainIntensity). seed: the session's.
 */
export function moisture(seed: number, t: number, doy: number, hour: number, u10: number, rain: number): Moisture {
  // the air's excess over the sea: the season's and the air mass's, mixed out by the wind
  const dT = (monthlyAt(AIR_SEA, doy - 1) + T_SD * slowNoise(seed, 1, t, T_PERIOD)) / (1 + (u10 / 11) ** 2);

  // humid air: the air mass's, more so where warm air is cooled from below, at dawn, and in rain
  const rh = Math.min(
    1,
    Math.max(
      0.4,
      RH_MEAN +
        RH_SD * slowNoise(seed, 2, t, RH_PERIOD) +
        RH_PER_K * Math.max(0, dT) +
        0.012 * Math.cos((2 * Math.PI * (hour - 5)) / 24) +
        0.1 * rain,
    ),
  );

  return { rh, dT, base: 2500 * (1 - rh), rain, u10 };
}

/** How visible a rotor's wake is in the moisture: hub height and rotor radius (m). */
export function wakeVisibility(m: Moisture, hub: number, radius: number): WakeVisibility {
  const clear = (1 - smoothstep(0.05, 0.3, m.rain)) * (1 - smoothstep(13, 20, m.u10)),
    stable = smoothstep(0, 1.5, m.dT),
    fog = 1 - 0.5 * smoothstep(0.99, 1, m.rh); // (sea fog swallows it: the air round it is as white)

  const lifted = Math.min(1, Math.max(0, (hub - m.base) / radius));

  return {
    tips: clear * fog * smoothstep(0.93, 0.97, m.rh) * (0.5 + 0.5 * stable),
    mist: clear * fog * stable * smoothstep(0, 1, lifted),
  };
}

/** The moisture in words, for the settings: "RH 96%, air 1.2 °C warmer than the sea, cloud base 100 m". */
export function moistureText(m: Moisture): string {
  const air =
    Math.abs(m.dT) < 0.05
      ? 'air as warm as the sea'
      : `air ${Math.abs(m.dT).toFixed(1)} °C ${m.dT > 0 ? 'warmer' : 'colder'} than the sea`;

  return `RH ${Math.round(100 * m.rh)}%, ${air}, cloud base ${Math.round(m.base / 10) * 10} m`;
}
