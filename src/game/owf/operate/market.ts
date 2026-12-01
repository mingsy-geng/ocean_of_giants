// The GB market a year long: GB's wind output and the hourly price, from the seed and our own wind (derived,
// never saved, as the weather is). Fitted to Elexon's 2024-2025 data:
//   GB wind   its monthly mean, plus a spread that follows our site's wind (r 0.58) and its own weather (an AR(1))
//   price     the month's mean, the hour's and the weekday's pattern, minus £2.97/MWh per GW of GB wind above the
//             month's mean, plus noise (an AR(1), its spread by month fitted to the negative hours by month)
// The day-ahead auction publishes tomorrow's prices at 11:00 UTC: until then only today's are known, and the strip
// shows what the forecast wind says for the rest.
import { gaussian, mulberry32 } from '../../../kernel';
import type { MarketDef } from '../content';
import type { SimContext } from '../../../libs/maritime/context';
import { calendarOf } from '../../../libs/maritime/env/calendar';

/** Γ(x) for x > 0 (Lanczos, g = 7). */
function gammaFn(x: number): number {
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];

  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gammaFn(1 - x));
  const y = x - 1;
  let a = c[0];
  const t = y + 7.5;

  for (let i = 1; i < 9; i++) a += c[i] / (y + i);

  return Math.sqrt(2 * Math.PI) * t ** (y + 0.5) * Math.exp(-t) * a;
}

/** A Weibull's mean and standard deviation. */
function weibullMoments(scale: number, k: number) {
  const g1 = gammaFn(1 + 1 / k),
    g2 = gammaFn(1 + 2 / k);

  return { mean: scale * g1, sd: scale * Math.sqrt(Math.max(0, g2 - g1 * g1)) };
}

/** The hour's price (£/MWh; the year's mean comes off after): every 2 h from 00 UTC, linear between. */
function hourlyAt(table: readonly number[], hour: number): number {
  const x = hour / 2,
    i = Math.floor(x) % 12,
    f = x - Math.floor(x);

  return table[i] * (1 - f) + table[(i + 1) % 12] * f;
}

/** A price as seen at a moment: the auction's (known) or what the wind forecast says (expected). */
export interface SeenPrice {
  price: number;
  known: boolean;
}

export class Market {
  readonly hours: number;
  /** €/MWh and GW, hour by hour from game time 0. */
  readonly price: Float32Array;
  readonly gbWind: Float32Array;
  private readonly hourlyMean: number;

  constructor(
    private readonly ctx: SimContext,
    private readonly M: MarketDef,
  ) {
    const cal = ctx.calendar;

    if (!cal) throw new Error('the market runs on a calendar: this scenario has none');

    const W = ctx.weather,
      Cl = ctx.content.operations.climate;

    this.hours = W.hours;
    this.price = new Float32Array(this.hours);
    this.gbWind = new Float32Array(this.hours);

    const wk = M.by_hour_weekday_gbp,
      we = M.by_hour_weekend_gbp;

    this.hourlyMean = (5 * wk.reduce((a, b) => a + b, 0) + 2 * we.reduce((a, b) => a + b, 0)) / (7 * 12);

    const rand = mulberry32(ctx.seed * 4409 + 29),
      aG = Math.exp(-1 / M.gb_wind_tau_h),
      sG = Math.sqrt(1 - aG * aG),
      rho = M.noise_rho_h,
      sE = Math.sqrt(1 - rho * rho),
      r = M.site_r,
      rr = Math.sqrt(1 - r * r);

    const site = Cl.w100_scale.map((s, k) => weibullMoments(s, Cl.w100_k[k]));

    let g = gaussian(rand),
      e = gaussian(rand);

    for (let h = 0; h < this.hours; h++) {
      const d = cal.date(h),
        k = d.month - 1;

      g = aG * g + sG * gaussian(rand);
      e = rho * e + sE * gaussian(rand);

      // our wind's anomaly (the 100 m wind against its month)
      const w100 = W.u10[h] * Cl.w100_over_u10,
        zSite = (w100 - site[k].mean) / site[k].sd;

      const mean = M.gb_wind_gw[k],
        sd = Math.max(M.gb_wind_sd_min_gw, M.gb_wind_sd_frac * mean);

      const gb = Math.max(0.3, mean + sd * (r * zSite + rr * g));
      this.gbWind[h] = gb;

      const weekend = d.weekday >= 5;

      const gbp =
        M.base_gbp[k] +
        hourlyAt(weekend ? we : wk, d.hour) -
        this.hourlyMean -
        M.per_gw_gbp * (gb - mean) +
        M.noise_sd_gbp[k] * e;

      this.price[h] = gbp * M.gbp_to_eur;
    }
  }

  /** The price (€/MWh) in the hour of game time t. */
  at(t: number): number {
    return this.price[Math.max(0, Math.min(this.hours - 1, Math.floor(t)))];
  }

  /** The last game hour whose price is known at `now`: today's, and from the auction's hour tomorrow's too. */
  knownUntil(now: number): number {
    const cal = calendarOf(this.ctx),
      d = cal.date(now),
      midnight = now - d.hour;

    return midnight + (d.hour >= this.M.day_ahead_h ? 48 : 24);
  }

  /** The price at T as known at `now`: the auction's if published, else what the wind forecast says (expected). */
  seen(T: number, now: number): SeenPrice {
    if (T < this.knownUntil(now)) return { price: this.at(T), known: true };

    const M = this.M,
      cal = calendarOf(this.ctx),
      d = cal.date(T),
      k = d.month - 1,
      Cl = this.ctx.content.operations.climate;

    const fc = this.ctx.weather.forecast(T, now),
      { mean, sd } = weibullMoments(Cl.w100_scale[k], Cl.w100_k[k]),
      zSite = (fc.u10 * Cl.w100_over_u10 - mean) / sd;

    const gbMean = M.gb_wind_gw[k],
      gbSd = Math.max(M.gb_wind_sd_min_gw, M.gb_wind_sd_frac * gbMean);

    const gbp =
      M.base_gbp[k] +
      hourlyAt(d.weekday >= 5 ? M.by_hour_weekend_gbp : M.by_hour_weekday_gbp, d.hour) -
      this.hourlyMean -
      M.per_gw_gbp * gbSd * M.site_r * zSite;

    return { price: gbp * M.gbp_to_eur, known: false };
  }
}

const markets = new WeakMap<SimContext, Market>();

/** The game's market (made on first use; derived from the seed and the weather, so never saved). */
export function marketOf(ctx: SimContext): Market {
  let m = markets.get(ctx);

  if (!m) markets.set(ctx, (m = new Market(ctx, ctx.content.operations.market)));

  return m;
}
