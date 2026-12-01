// Weather: an hourly "truth" built from summer North Sea statistics, and forecasts of it whose error shrinks as the
// valid time approaches (the player never sees the truth ahead of time). The truth is derived from the seed (never
// saved); the forecast's issue time is game state, read through `state`.
import { mulberry32, gaussian, SmoothNoise, phi } from '../../../kernel';
import type { Climate, ForecastSkill, Limit } from '../schemas';

const H_PER_DAY = 24;

export interface WeatherSample {
  u10: number;
  hook: number;
  hs: number;
}

export interface Forecast extends WeatherSample {
  sdU: number;
  sdHook: number;
  sdLnH: number;
  observed: boolean;
}

export interface Front {
  peak: number;
  amp: number;
}

export class Weather {
  readonly c: Climate;
  readonly f: ForecastSkill;
  readonly seed: number;
  readonly hours: number;
  readonly u10: Float32Array;
  readonly hs: Float32Array;
  readonly fronts: Front[] = [];
  private levelsU: SmoothNoise[] = [];
  private levelsH: SmoothNoise[] = [];

  /**
   * state: where the last forecast's issue time lives (a store resource). truth: an hourly truth made elsewhere
   * (a year's climate, climate.ts), used instead of the summer's fronts; the climate then gives only the shear.
   */
  constructor(
    climate: Climate,
    skill: ForecastSkill,
    seed: number,
    days: number,
    private readonly state: () => { issued: number },
    truth?: (hours: number) => { u10: Float32Array; hs: Float32Array },
  ) {
    this.c = climate;
    this.f = skill;
    this.seed = seed;
    this.hours = (days + this.f.horizon_days + 2) * H_PER_DAY;

    if (truth) {
      const T = truth(this.hours);
      this.u10 = T.u10;
      this.hs = T.hs;
    } else {
      this.u10 = new Float32Array(this.hours);
      this.hs = new Float32Array(this.hours);
      this.generate();
    }

    this.buildForecastNoise();
  }

  get issued(): number {
    return this.state().issued;
  }

  private generate(): void {
    const c = this.c;
    const rand = mulberry32(this.seed);
    // fronts: Poisson arrivals, but none in the first 36 h (the campaign opens on a calm day) and one guaranteed
    // around day 3-4, so every seed has a storm to read and plan around
    let t = 36 + rand() * 24;
    this.fronts.push({ peak: 70 + rand() * 20, amp: 7 + rand() * 2 });

    while (t < this.hours) {
      t += -Math.log(1 - rand()) * c.front_interval_days * H_PER_DAY;
      const [lo, hi] = c.front_peak_extra_ms;

      if (Math.abs(t - this.fronts[0].peak) > 30) this.fronts.push({ peak: t, amp: lo + rand() * (hi - lo) });
    }

    // the stated mean includes the fronts: take their average contribution off the base
    const avgFront =
      (((c.front_peak_extra_ms[0] + c.front_peak_extra_ms[1]) / 2) * (c.front_rise_h + c.front_fall_h) * 0.886) /
      (c.front_interval_days * H_PER_DAY);

    const base = c.u10_mean_ms - avgFront;
    const tau = c.synoptic_time_h;
    const sig = c.u10_std_synoptic_ms * Math.sqrt(2 / tau);

    const swTau = 48,
      swSig = c.swell_std_m * Math.sqrt(2 / swTau);

    let x = -1.2; // start below the mean: calm seas
    let sw = 0;
    let hsWind = 0.4;

    for (let h = 0; h < this.hours; h++) {
      x += -x / tau + sig * gaussian(rand);
      let front = 0;

      for (const fr of this.fronts) {
        const d = h - fr.peak;

        if (Math.abs(d) < 80) front += fr.amp * Math.exp(-((d / (d < 0 ? c.front_rise_h : c.front_fall_h)) ** 2));
      }

      const diurnal = c.diurnal_amp_ms * Math.sin((2 * Math.PI * (((h + 6) % 24) - 9)) / 24); // h=0 is 06:00
      const u = Math.max(0.3, base + x + front + diurnal + 0.35 * gaussian(rand));
      const heq = c.hs_windsea_coeff * u * u;
      hsWind += (heq - hsWind) / (heq > hsWind ? c.hs_build_time_h : c.hs_decay_time_h);
      sw += -sw / swTau + swSig * gaussian(rand);
      const swell = Math.max(0.15, c.swell_mean_m + sw);
      this.u10[h] = u;
      this.hs[h] = Math.sqrt(hsWind * hsWind + swell * swell);
    }
  }

  /**
   * Forecast error for valid time T at lead L hours: a sum of smooth noise "levels", one per issue interval of lead.
   * Each new issue drops the levels it no longer needs, so the error for an hour only ever shrinks and the forecast
   * converges on the truth instead of jumping around.
   */
  private buildForecastNoise(): void {
    const n = Math.ceil((this.f.horizon_days * H_PER_DAY) / this.f.issue_every_h) + 1;

    for (let k = 0; k < n; k++) {
      this.levelsU.push(new SmoothNoise(this.seed * 97 + k * 13 + 1, 18, this.hours));
      this.levelsH.push(new SmoothNoise(this.seed * 89 + k * 17 + 7, 18, this.hours));
    }
  }
  sdU(leadH: number): number {
    return this.f.u10_error_std_ms.at_0d + (this.f.u10_error_std_ms.per_day * leadH) / 24;
  }
  sdLnH(leadH: number): number {
    return this.f.hs_log_error_std.at_0d + (this.f.hs_log_error_std.per_day * leadH) / 24;
  }
  private zAt(levels: SmoothNoise[], T: number, L: number, sd: (x: number) => number): number {
    const step = this.f.issue_every_h;
    let e = 0;

    for (let k = 0; k < levels.length; k++) {
      const lo = k * step;

      if (L <= lo) break;
      const frac = Math.min(1, (L - lo) / step);
      const a2 = sd(lo + step) ** 2 - (k === 0 ? 0 : sd(lo) ** 2); // variance this level adds
      e += Math.sqrt(a2 * frac) * levels[k].at(T);
    }

    return e;
  }

  // ---- truth (the present and the past are observed) ----
  at(t: number): WeatherSample {
    const h = Math.max(0, Math.min(this.hours - 1.001, t));

    const i = Math.floor(h),
      f = h - i;

    const u10 = this.u10[i] * (1 - f) + this.u10[i + 1] * f;
    const hs = this.hs[i] * (1 - f) + this.hs[i + 1] * f;

    return { u10, hook: u10 * this.c.shear_hook_over_10m, hs };
  }

  // ---- forecasts ----
  /** The issue time a forecast made at `now` would carry. */
  issueAt(now: number): number {
    return Math.floor(now / this.f.issue_every_h) * this.f.issue_every_h;
  }

  forecast(T: number, now: number): Forecast {
    if (T <= now) {
      const o = this.at(T);

      return { ...o, sdU: 0, sdHook: 0, sdLnH: 0, observed: true };
    }

    const L = T - this.issued;
    const truth = this.at(T);
    const eU = this.zAt(this.levelsU, T, L, (x) => this.sdU(x));

    const eH =
      ((0.7 * eU) / Math.max(this.sdU(L), 1e-6)) * this.sdLnH(L) +
      0.714 * this.zAt(this.levelsH, T, L, (x) => this.sdLnH(x));

    const u10 = Math.max(0.2, truth.u10 + eU);
    const k = this.c.shear_hook_over_10m;

    return {
      u10,
      hook: u10 * k,
      hs: truth.hs * Math.exp(eH),
      sdU: this.sdU(L),
      sdHook: this.sdU(L) * k,
      sdLnH: this.sdLnH(L),
      observed: false,
    };
  }

  /** Probability that one hour is inside a step's limit ({hs} or {wind} at hook height). */
  pWithin(T: number, now: number, limit: Limit): number {
    const fc = this.forecast(T, now);
    let p = 1;

    if (limit.wind != null)
      p = Math.min(p, fc.observed ? +(fc.hook <= limit.wind) : phi((limit.wind - fc.hook) / fc.sdHook));

    if (limit.hs != null)
      p = Math.min(p, fc.observed ? +(fc.hs <= limit.hs) : phi((Math.log(limit.hs) - Math.log(fc.hs)) / fc.sdLnH));

    return p;
  }

  /**
   * Confidence that a window of `hours` starting at `start` stays inside the limit: the weakest hour (forecast errors
   * are strongly correlated hour to hour, so a product would be far too pessimistic).
   */
  windowConfidence(start: number, hours: number, now: number, limit: Limit): number {
    let p = 1;

    for (let T = start; T <= start + hours + 1e-6; T += 1) p = Math.min(p, this.pWithin(T, now, limit));

    return p;
  }

  confidenceForDay(dayIndex: number): number {
    const tbl = this.f.confidence_by_day_pct;

    return tbl[Math.min(dayIndex, tbl.length - 1)];
  }
}
