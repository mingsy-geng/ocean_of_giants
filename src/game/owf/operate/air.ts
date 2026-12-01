// The air off the site: the temperature and the rain, hour by hour, and the migration nights. Derived
// from the seed and the weather (never saved, as the weather and the market are), fitted to ERA5 at the site
// (operations.json climate.air):
//   temperature   the month's mean, the day's small swing (offshore: the sea holds it), and an anomaly that lasts
//                 days (an AR(1), ~104 h, its spread by month)
//   rain          wet or dry hour by hour (a two-state chain: a wet hour stays wet ~78% of the time), wetter in the
//                 windiest third of the month's hours (×2-4, from our own wind's rank); some wet hours are heavy
//   direction     a chain over twelve 30° sectors hour by hour, one a season, tilted towards the
//                 south-west and west in the month's windiest third (as ERA5's are); the farm turns with it
//   birds         in spring and autumn the forecast calls a few night-time migration peaks, on calm nights, two
//                 days ahead: the farm idles for some hours under its consent
// The blade repairs need the air: dry, and 15 °C or more for the resin to cure.
import { gaussian, mulberry32 } from '../../../kernel';
import type { SimContext } from '../../../libs/maritime/context';
import { monthlyAt } from '../../../libs/maritime/env/climate';
import { calendarOf } from '../../../libs/maritime/env/calendar';

/** The air in an hour: °C, and the rain (0 dry, 1 wet, 2 heavy). */
export interface AirNow {
  temp: number;
  rain: number;
}

/** A migration night: the idle's start and end (game hours), and when the forecast calls it. */
export interface BirdNight {
  from: number;
  to: number;
  called: number;
}

/**
 * Monthly nodes whose linear interpolation (mid-month to mid-month) has the table's monthly means: interpolated, a
 * month's mean is ~¾ its node and ⅛ each neighbour's, which flattens the peaks (July's warmth) without this.
 */
function nodesFor(means: readonly number[]): number[] {
  let n = [...means];

  for (let it = 0; it < 6; it++)
    n = n.map((x, k) => x + means[k] - (0.75 * x + 0.125 * (n[(k + 11) % 12] + n[(k + 1) % 12])));

  return n;
}

/** The 100 m wind's rank in its month (its Weibull's CDF). */
function windRank(w100: number, scale: number, k: number): number {
  return 1 - Math.exp(-((Math.max(0, w100) / scale) ** k));
}

export class Air {
  readonly hours: number;
  /** °C and the rain (0 dry, 1 wet, 2 heavy), hour by hour from game time 0. */
  readonly temp: Float32Array;
  readonly rain: Uint8Array;
  /** Where the wind comes from (degrees from north), hour by hour. */
  readonly dir: Uint16Array;
  readonly nights: BirdNight[] = [];

  constructor(ctx: SimContext) {
    const cal = ctx.calendar;

    if (!cal) throw new Error('the air runs on a calendar: this scenario has none');

    const OP = ctx.content.operations,
      A = OP.climate.air,
      Cl = OP.climate,
      W = ctx.weather,
      rand = mulberry32(ctx.seed * 6151 + 41),
      rho = Math.exp(-1 / A.t_tau_h),
      sE = Math.sqrt(1 - rho * rho),
      tMean = nodesFor(A.t_mean);

    this.hours = W.hours;
    this.temp = new Float32Array(this.hours);
    this.rain = new Uint8Array(this.hours);
    this.dir = new Uint16Array(this.hours);

    let z = gaussian(rand),
      wet = false;

    for (let h = 0; h < this.hours; h++) {
      const d = cal.date(h),
        day0 = d.doy - 1 + d.hour / 24;

      z = rho * z + sE * gaussian(rand);
      const swing = monthlyAt(A.t_swing, day0) / 2;
      this.temp[h] =
        monthlyAt(tMean, day0) + monthlyAt(A.t_anom_sd, day0) * z + swing * Math.sin((2 * Math.PI * (d.hour - 9)) / 24);

      // the rain: the month's wet share, more in its windiest third (the mean kept), as a chain that persists
      const p = monthlyAt(A.wet, day0),
        r = monthlyAt(A.windy_wet, day0),
        k = d.month - 1,
        windy = windRank(W.u10[h] * Cl.w100_over_u10, Cl.w100_scale[k], Cl.w100_k[k]) >= 2 / 3,
        pe = Math.min(0.9, windy ? (3 * p * r) / (r + 2) : (3 * p) / (r + 2)),
        s = monthlyAt(A.stay_wet, day0),
        start = (pe * (1 - s)) / (1 - pe); // (dry to wet, so that the chain's share is pe)

      wet = rand() < (wet ? s : start);
      this.rain[h] = !wet ? 0 : rand() < monthlyAt(A.heavy, day0) / p ? 2 : 1;
    }

    this.birds(ctx);
    this.directions(ctx);
  }

  /** The wind's direction (its own draws, so the air's stay as they were): the season's chain, each step weighted by
   *  the tilt of the hour's third by speed; within a sector, a few steps either side of its middle. */
  private directions(ctx: SimContext): void {
    const cal = calendarOf(ctx),
      Cl = ctx.content.operations.climate,
      D = Cl.dir,
      W = ctx.weather,
      n = D.chain[0].length,
      half = Math.floor(D.sector_deg / D.step_deg / 2),
      rand = mulberry32(ctx.seed * 4241 + 29);

    let a = Math.round(240 / D.sector_deg) % n,
      off = 0;

    for (let h = 0; h < this.hours; h++) {
      const d = cal.date(h),
        k = d.month - 1,
        s = d.month >= 10 || d.month <= 3 ? 0 : 1,
        r = windRank(W.u10[h] * Cl.w100_over_u10, Cl.w100_scale[k], Cl.w100_k[k]),
        tilt = D.tilt[s][r < 1 / 3 ? 0 : r < 2 / 3 ? 1 : 2],
        row = D.chain[s][a];

      let sum = 0;

      for (let b = 0; b < n; b++) sum += row[b] * tilt[b];

      let x = rand() * sum,
        b = 0;

      for (; b < n - 1; b++) {
        x -= row[b] * tilt[b];

        if (x < 0) break;
      }

      if (b !== a || rand() < 0.1) off = Math.floor(rand() * (2 * half + 1)) - half;
      a = b;
      this.dir[h] = (a * D.sector_deg + off * D.step_deg + 360) % 360;
    }
  }

  /** The year's migration nights: in each season, a few of its calm nights, called two days ahead. */
  private birds(ctx: SimContext): void {
    const cal = calendarOf(ctx),
      B = ctx.content.operations.birds,
      W = ctx.weather,
      ratio = ctx.content.operations.climate.w100_over_u10,
      rand = mulberry32(ctx.seed * 2579 + 7);

    // each night's start (B.from_h on a day), from the scenario's start to its end
    const calm: number[][] = B.seasons.map(() => []);

    for (let t = (B.from_h - cal.date(0).hour + 24) % 24; t + B.hours < this.hours; t += 24) {
      const d = cal.date(t);

      const i = B.seasons.findIndex(([m0, d0, m1, d1]) => {
        const x = d.month * 100 + d.day;

        return x >= m0 * 100 + d0 && x <= m1 * 100 + d1;
      });

      if (i < 0) continue;
      let w = 0;

      for (let h = 0; h < B.hours; h++) w += W.u10[t + h] * ratio;

      if (w / B.hours <= B.calm_ms) calm[i].push(t);
    }

    for (const list of calm) {
      const pick = [...list];

      for (let n = 0; n < B.nights && pick.length; n++) {
        const t = pick.splice(Math.floor(rand() * pick.length), 1)[0];
        this.nights.push({ from: t, to: t + B.hours, called: t - B.notice_h });
      }
    }

    this.nights.sort((a, b) => a.from - b.from);
  }

  /** The hour of game time t's air. */
  at(t: number): AirNow {
    const h = Math.max(0, Math.min(this.hours - 1, Math.floor(t)));

    return { temp: this.temp[h], rain: this.rain[h] };
  }

  /** Where the wind comes from at t (degrees from north). */
  dirAt(t: number): number {
    return this.dir[Math.max(0, Math.min(this.hours - 1, Math.floor(t)))];
  }

  /** Warm (at least `temp` °C) and dry for `hours` from t. */
  warmDry(t: number, hours: number, temp: number): boolean {
    for (let T = t; T < t + hours; T += 1) {
      const a = this.at(T);

      if (a.temp < temp || a.rain) return false;
    }

    return true;
  }

  /** The migration night the farm idles in at t, if any. */
  nightAt(t: number): BirdNight | undefined {
    return this.nights.find((n) => t >= n.from && t < n.to);
  }
}

const airs = new WeakMap<SimContext, Air>();

/** The game's air (made on first use; derived from the seed and the weather, so never saved). */
export function airOf(ctx: SimContext): Air {
  let a = airs.get(ctx);

  if (!a) airs.set(ctx, (a = new Air(ctx)));

  return a;
}
