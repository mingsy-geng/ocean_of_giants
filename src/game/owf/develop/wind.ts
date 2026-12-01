// The wind a design meets in a year, and the energy it makes. The rose comes from operations' climate off Cornwall
// (operations.json, fitted to ERA5): the direction chain's long-run share of each 30-degree sector and the 100 m
// wind's Weibull, averaged over the months. A design's gross energy integrates the turbine's power curve over the
// Weibull at its hub (the shear's power law lifts a taller hub's wind); its wake loss is the wake model (libs/maritime/env/wakes)
// solved at every sector and five speeds, each turbine's share kept for the Wind lens. Solutions are kept by the
// layout's key, so the ledger can be asked again and again as the player draws.
import type { ChartPoint, Content, TurbineDef } from '../content';
import { power, scaledTurbine, solve, type TurbineModel, type WakeTurbine } from '../../../libs/maritime/env/wakes';

export interface RoseSector {
  /** Where the wind comes from (deg) and the share of the year it does. */
  from: number;
  share: number;
}

export interface Rose {
  sectors: RoseSector[];
  /** The 100 m wind's Weibull (scale m/s, shape). */
  scale: number;
  k: number;
  shear: number;
}

/** The long-run share of each state of a Markov chain (rows: from; columns: to). */
function stationary(P: readonly (readonly number[])[]): number[] {
  const n = P.length;
  let v = Array.from({ length: n }, () => 1 / n);

  for (let it = 0; it < 400; it++) {
    const w = Array.from({ length: n }, () => 0);

    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) w[j] += v[i] * P[i][j];
    const s = w.reduce((a, b) => a + b, 0);
    v = w.map((x) => x / s);
  }

  return v;
}

export function windRose(content: Content): Rose {
  const C = content.operations.climate,
    seasons = C.dir.chain.map(stationary),
    n = seasons[0].length;

  const sectors = Array.from({ length: n }, (_, i) => ({
    from: i * C.dir.sector_deg,
    share: seasons.reduce((a, s) => a + s[i], 0) / seasons.length,
  }));

  const mean = (a: readonly number[]) => a.reduce((x, y) => x + y, 0) / a.length;

  return { sectors, scale: mean(C.w100_scale), k: mean(C.w100_k), shear: content.develop.wind.shear };
}

/** The turbine as the wake model sees it: the reference's curves, scaled to its rotor, rating and hub. */
export function turbineModel(t: TurbineDef, hub: number): TurbineModel {
  return scaledTurbine(t.name, t.rated, t.D, hub);
}

const weibullCdf = (u: number, c: number, k: number) => 1 - Math.exp(-((u / c) ** k));

/** One turbine's energy in a free stream (MWh a year): its curve over the Weibull at its hub. */
export function freeEnergy(T: TurbineModel, rose: Rose, windFactor: number): number {
  const c = rose.scale * (T.hub / 100) ** rose.shear * windFactor;
  let e = 0;

  for (let u = 0.25; u < 30; u += 0.5)
    e += power(T, u) * (weibullCdf(u + 0.25, c, rose.k) - weibullCdf(u - 0.25, c, rose.k));

  return e * 8766;
}

export interface WakeYear {
  /** The farm's wake loss (a share of its free energy). */
  loss: number;
  /** Each turbine's loss, in the order given. */
  each: number[];
}

const SPEEDS = [5, 7, 9, 11, 13];

const memo = new Map<string, WakeYear>();

/** The wake loss of a layout over the year (real metres). Kept by the layout's key. */
export function wakeYear(pts: readonly ChartPoint[], T: TurbineModel, rose: Rose): WakeYear {
  if (pts.length < 2) return { loss: 0, each: pts.map(() => 0) };

  const key = `${T.D}:${T.hub}:${pts.map((p) => `${Math.round(p.x)},${Math.round(p.z)}`).join(';')}`,
    kept = memo.get(key);

  if (kept) return kept;
  const c = rose.scale * (T.hub / 100) ** rose.shear;

  const net = Array.from({ length: pts.length }, () => 0),
    free = Array.from({ length: pts.length }, () => 0);

  for (const s of rose.sectors)
    for (let k = 0; k < SPEEDS.length; k++) {
      const lo = k ? (SPEEDS[k - 1] + SPEEDS[k]) / 2 : 3,
        hi = k < SPEEDS.length - 1 ? (SPEEDS[k] + SPEEDS[k + 1]) / 2 : 25,
        w = s.share * (weibullCdf(hi, c, rose.k) - weibullCdf(lo, c, rose.k));

      const ts: WakeTurbine[] = pts.map((p) => ({ x: p.x, z: p.z, live: true }));
      solve(ts, { from: s.from, u: SPEEDS[k] }, { turbine: T, rotorPoints: 5 });
      const p0 = power(T, SPEEDS[k]);

      ts.forEach((t, i) => {
        net[i] += w * (t.p ?? 0);
        free[i] += w * p0;
      });
    }

  const F = free.reduce((a, b) => a + b, 0),
    N = net.reduce((a, b) => a + b, 0);

  const out = { loss: F > 0 ? 1 - N / F : 0, each: net.map((n, i) => (free[i] > 0 ? 1 - n / free[i] : 0)) };

  if (memo.size > 400) memo.clear();
  memo.set(key, out);

  return out;
}
