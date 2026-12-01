// A year of weather off north Cornwall: an hourly truth for the wind at 100 m and the significant wave height,
// fitted to 20 years of ERA5 at the farm's position.
//
// The wind and the sea come from one latent Gaussian process, so they go together as they do at sea:
//   fast   an OU process (tf h), smoothed (sf h): the weather systems going by
//   slow   an OU process (ts h): the spells, weeks of westerlies or of calm
//   wind   x = sqrt(1 - ws^2) fast + ws slow                          (unit variance)
//   sea    the wind sea follows the wind (a low pass of tb h), and an independent swell (an OU, tsw h) mixes in:
//          z = a wave + sqrt(1 - a^2) swell, then skewed, z + skew (z^2 - 1), as ln Hs is a little
// The process's autocorrelations match ERA5's (ln Hs and the wind, 1 h to 10 days) and their cross-correlation.
// Each day's level comes from its month: ln Hs = mu + sd z, the wind by a Weibull through the latent's quantile,
// with the monthly nodes interpolated from mid-month to mid-month. The nodes were calibrated so that the days with a
// 10 h daylight window (07-17 h) at Hs 1.5 and 3.0 match ERA5's, month by month (the climate test).
import { gaussian, mulberry32, phi } from '../../../kernel';
import type { YearClimate } from '../schemas';

const DAYS_IN = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Mid-month, in days from 1 January (0-based). */
const MID = DAYS_IN.map((d, k) => DAYS_IN.slice(0, k).reduce((a, b) => a + b, 0) + d / 2);

/** A monthly table's value on a day of the year (0-based), linear between mid-months, round the year's end. */
export function monthlyAt(table: readonly number[], day0: number): number {
  const d = day0 < MID[0] ? day0 + 365 : day0;

  for (let k = 0; k < 12; k++) {
    const a = MID[k],
      b = k < 11 ? MID[k + 1] : MID[0] + 365;

    if (d >= a && d <= b) return table[k] + ((table[(k + 1) % 12] - table[k]) * (d - a)) / (b - a);
  }

  return table[0];
}

/** The variance of an exponential low pass (time constant tau h) of a unit AR(1) process (coefficient alpha). */
function lowPassVar(alpha: number, tau: number): number {
  const b = Math.exp(-1 / tau);

  return (((1 - b) ** 2 / (1 - b * b)) * (1 + alpha * b)) / (1 - alpha * b);
}

/** The stationary variance of the wind sea (the low pass of the wind), from the covariance of the linear system. */
function waveVar(p: YearClimate['process'], fastSd: number): number {
  const a1 = Math.exp(-1 / p.tf),
    s1 = Math.sqrt(1 - a1 * a1),
    bf = Math.exp(-1 / p.sf),
    a2 = Math.exp(-1 / p.ts),
    s2 = Math.sqrt(1 - a2 * a2),
    bb = Math.exp(-1 / p.tb),
    k1 = Math.sqrt(1 - p.ws * p.ws) / fastSd,
    c2 = p.ws;

  // the state [o, f, q, w] and its update s' = A s + G e
  const A = [
    [a1, 0, 0, 0],
    [(1 - bf) * a1, bf, 0, 0],
    [0, 0, a2, 0],
    [(1 - bb) * k1 * (1 - bf) * a1, (1 - bb) * k1 * bf, (1 - bb) * c2 * a2, bb],
  ];

  const G = [
    [s1, 0],
    [(1 - bf) * s1, 0],
    [0, s2],
    [(1 - bb) * k1 * (1 - bf) * s1, (1 - bb) * c2 * s2],
  ];

  let P = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);

  for (let it = 0; it < 4000; it++) {
    const AP = A.map((r) => [0, 1, 2, 3].map((j) => r.reduce((s, v, k) => s + v * P[k][j], 0)));

    P = AP.map((r, i) =>
      [0, 1, 2, 3].map((j) => r.reduce((s, v, k) => s + v * A[j][k], 0) + G[i][0] * G[j][0] + G[i][1] * G[j][1]),
    );
  }

  return P[3][3];
}

/** The hourly truth: the wind at 10 m (from the 100 m wind by the power law) and Hs, for `hours` from the start. */
export interface ClimateTruth {
  u10: Float32Array;
  hs: Float32Array;
}

/**
 * A year's hourly weather from a seed. `startDay0`: the start's day of the year (0-based), `startHour` its hour;
 * the process runs `spinup` hours before the start so that the slow spells are under way at 06:00 on the first day.
 */
export function yearOfWeather(
  C: YearClimate,
  seed: number,
  hours: number,
  startDay0: number,
  startHour: number,
): ClimateTruth {
  const p = C.process,
    rand = mulberry32(seed * 7331 + 17);

  const a1 = Math.exp(-1 / p.tf),
    s1 = Math.sqrt(1 - a1 * a1),
    bf = Math.exp(-1 / p.sf),
    a2 = Math.exp(-1 / p.ts),
    s2 = Math.sqrt(1 - a2 * a2),
    bb = Math.exp(-1 / p.tb),
    a3 = Math.exp(-1 / p.tsw),
    s3 = Math.sqrt(1 - a3 * a3);

  const fastSd = Math.sqrt(lowPassVar(a1, p.sf)),
    waveSd = Math.sqrt(waveVar(p, fastSd)),
    mix = Math.sqrt(1 - p.a * p.a),
    wsK = Math.sqrt(1 - p.ws * p.ws);

  const u10 = new Float32Array(hours),
    hs = new Float32Array(hours);

  let o = gaussian(rand),
    f = o * fastSd,
    q = gaussian(rand),
    w = 0,
    sw = gaussian(rand);

  const spin = C.spinup_h;

  for (let h = -spin; h < hours; h++) {
    o = a1 * o + s1 * gaussian(rand);
    f = bf * f + (1 - bf) * o;
    q = a2 * q + s2 * gaussian(rand);
    const x = (wsK * f) / fastSd + p.ws * q;
    w = bb * w + (1 - bb) * x;
    sw = a3 * sw + s3 * gaussian(rand);

    if (h < 0) continue;

    let z = p.a * (w / waveSd) + mix * sw;
    z += p.skew * (z * z - 1);

    const day0 = (startDay0 + Math.floor((h + startHour) / 24)) % 365;

    hs[h] = Math.exp(monthlyAt(C.hs_ln_mu, day0) + monthlyAt(C.hs_ln_sd, day0) * z);

    // the wind: the Weibull of the day through the latent's quantile
    const u = Math.min(1 - 1e-9, Math.max(1e-9, phi(x)));

    const w100 = monthlyAt(C.w100_scale, day0) * (-Math.log(1 - u)) ** (1 / monthlyAt(C.w100_k, day0));

    u10[h] = Math.max(0.2, w100 / C.w100_over_u10);
  }

  return { u10, hs };
}
