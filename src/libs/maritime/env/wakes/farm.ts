// The farm solver: every turbine's inflow, thrust, power and turbulence for one wind, upstream first. A turbine's
// inflow is the average over points on its rotor of the wind after the wakes of everything upwind of it; wakes
// combine by one of four rules:
//   sos     root sum of squares of the deficits (Katic et al. 1986; TurbOPark's and PyWake's default)
//   linear  their sum (pessimistic deep in an array)
//   lls     local linear: each wake's deficit relative to the wind that reached its own rotor, then summed
//   max     the strongest alone (optimistic)
// Deficits are relative to each waking turbine's own inflow (m/s), as PyWake does. Real farms also see the wind
// swing: `dirSigma` (deg) averages the solution over a Gaussian spread of directions (Gaumond et al. 2014).
// Positions are in any units times `scale` real metres per unit (the diorama draws the farm at 420 m for 1900 m).
import { IEA15, thrust, power, rpm, yawed, derated, type TurbineModel } from './turbine';
import {
  MODELS,
  section,
  profile,
  addedTI,
  ambientTI,
  deflection,
  effectiveTI,
  type Superposition,
  type WakeModel,
} from './models';
import type { P2 } from '../../../../kernel';
import { found } from '../../../../kernel';

export interface WakeOptions {
  model: WakeModel;
  superposition: Superposition | null;
  rotorPoints: number;
  stability: string;
  ti: number | null;
  scale: number;
  turbine: TurbineModel;
  dirSigma: number;
}

export const DEFAULTS: WakeOptions = {
  model: 'turbogauss',
  superposition: null,
  rotorPoints: 9,
  stability: 'neutral',
  ti: null,
  scale: 1,
  turbine: IEA15,
  dirSigma: 0,
};

/** A turbine as the solver sees it: in, its place and state; out, its inflow, thrust, power and turbulence. */
export interface WakeTurbine {
  x: number;
  z: number;
  live: boolean;
  yawOffset?: number;
  derate?: number;
  u?: number;
  ct?: number;
  p?: number;
  ti?: number;
  tiEff?: number;
  rpm?: number;
}

export interface WakeWind {
  from: number;
  u: number;
  ti?: number;
}

export interface FarmSolution {
  total: number;
  free: number;
  loss: number;
  ti: number;
}

type Opts = WakeOptions & { superposition: Superposition };

function options(opts: Partial<WakeOptions>): Opts {
  const o = { ...DEFAULTS, ...opts };

  return { ...o, superposition: o.superposition ?? MODELS[o.model].superposition };
}

/** Where the wind blows TO, as a unit vector (x east, z south), from the direction it comes FROM (deg). */
export function flowDir(fromDeg: number): P2 {
  const a = (fromDeg * Math.PI) / 180;

  return { x: -Math.sin(a), z: Math.cos(a) };
}

/** Points on the rotor disc (crosswind y, vertical z, in rotor radii): the centre and a ring. */
function rotorPoints(n: number): [number, number][] {
  if (n <= 1) return [[0, 0]];

  const pts: [number, number][] = [[0, 0]],
    ring = n - 1;

  for (let k = 0; k < ring; k++) {
    const a = (k / ring) * Math.PI * 2;
    pts.push([0.62 * Math.cos(a), 0.62 * Math.sin(a)]);
  }

  return pts;
}

/** A live rotor in the solve: its turbine, along (s) and across (c) the wind, and its wake's inflow, thrust and
 *  turbulence once solved (upwind rotors are solved first). */
interface Rotor {
  t: WakeTurbine;
  s: number;
  c: number;
  u: number;
  ct: number;
  ti: number;
}

/** What the solver wrote on a turbine: its inflow, thrust, power, turbulence and rotor speed. */
export interface WakeOutputs {
  u: number;
  ct: number;
  p: number;
  ti: number;
  tiEff: number;
  rpm: number;
}

/** A solved turbine's outputs (solveOnce and solve write all of them onto every turbine). */
export function outputsOf(t: WakeTurbine): WakeOutputs {
  const out = (v: number | undefined, what: string) => found(v, `the wake solve's ${what}`);

  return {
    u: out(t.u, 'inflow'),
    ct: out(t.ct, 'thrust'),
    p: out(t.p, 'power'),
    ti: out(t.ti, 'turbulence'),
    tiEff: out(t.tiEff, 'effective turbulence'),
    rpm: out(t.rpm, 'rotor speed'),
  };
}

/** One wind: writes u, ct, p, ti, tiEff, rpm onto each turbine and returns the farm's totals. */
export function solveOnce(turbines: WakeTurbine[], wind: WakeWind, opts: Partial<WakeOptions> = {}): FarmSolution {
  const o = options(opts),
    T = o.turbine,
    D = T.D,
    R = D / 2;

  const f = flowDir(wind.from),
    cx = f.z,
    cz = -f.x; // crosswind: 90 deg to the right of the flow

  const u0 = wind.u,
    I0 = wind.ti ?? o.ti ?? ambientTI(u0, o.stability);

  // each live turbine along (s) and across (c) the wind (real m), and once solved, what its wake carries
  const live: Rotor[] = turbines.flatMap((t) => {
    if (!t.live) return [];

    const X = t.x * o.scale,
      Z = t.z * o.scale;

    return [{ t, s: X * f.x + Z * f.z, c: X * cx + Z * cz, u: 0, ct: 0, ti: 0 }];
  });

  live.sort((a, b) => a.s - b.s);
  const pts = rotorPoints(o.rotorPoints);

  let total = 0,
    free = 0;

  for (let i = 0; i < live.length; i++) {
    const r = live[i],
      t = r.t;

    // the wakes reaching this rotor, and the turbulence they bring
    const sums = new Float64Array(pts.length),
      maxs = new Float64Array(pts.length);

    let tiAdd = 0;
    const adds: number[] = [];

    for (let j = 0; j < i; j++) {
      const up = live[j],
        dx = r.s - up.s;

      if (dx <= 1 || up.ct <= 0) continue;
      const sec = section(o.model, dx, up.ct, up.ti, D);

      if (sec.c < 1e-4) continue;
      const centre = up.c + deflection(dx, up.ct, up.ti, up.t.yawOffset ?? 0, D);
      let hit = 0;

      for (let k = 0; k < pts.length; k++) {
        const dy = r.c + pts[k][0] * R - centre,
          dz = pts[k][1] * R;

        const fr = profile(sec, Math.hypot(dy, dz)); // this wake's deficit here (fraction)

        if (fr < 1e-4) continue;

        if (fr > 0.13 * sec.c) hit++; // inside the wake (~2 sigma): its turbulence too
        const d = fr * (o.superposition === 'linear' ? u0 : up.u); // m/s taken out

        if (o.superposition === 'sos') sums[k] += d * d;
        else if (o.superposition === 'max') maxs[k] = Math.max(maxs[k], d);
        else sums[k] += d;
      }

      if (hit) {
        const a = (addedTI(dx, up.ct, up.ti, D) * hit) / pts.length;
        tiAdd = Math.max(tiAdd, a);
        adds.push(a);
      }
    }

    let us = 0;

    for (let k = 0; k < pts.length; k++) {
      const loss = o.superposition === 'sos' ? Math.sqrt(sums[k]) : o.superposition === 'max' ? maxs[k] : sums[k];
      us += Math.max(0, u0 - loss);
    }

    t.u = r.u = us / pts.length;
    t.ti = r.ti = o.model === 'gauss' ? Math.hypot(I0, tiAdd) : I0; // Niayifar's local turbulence sets k* (gauss only)
    t.tiEff = effectiveTI(I0, adds);

    // as it stands (yawed, derated) in its wake-reduced inflow; `free` is the same turbine in the free stream
    const own = (u: number) => {
      let ct = thrust(T, u),
        p = power(T, u);

      if (t.yawOffset) ({ ct, p } = yawed(ct, p, t.yawOffset));

      if (t.derate != null && t.derate < 1) ({ ct, p } = derated(ct, p, t.derate));

      return { ct, p };
    };

    const { ct, p } = own(r.u);
    t.ct = r.ct = ct;
    t.p = p;
    t.rpm = rpm(T, r.u);
    total += p;
    free += own(u0).p;
  }

  for (const t of turbines) if (!t.live) Object.assign(t, { u: u0, ct: 0, p: 0, ti: I0, tiEff: I0, rpm: 0 });

  return { total, free, loss: free > 0 ? 1 - total / free : 0, ti: I0 };
}

/** The solution averaged over a Gaussian spread of wind directions (dirSigma deg; 0 = one direction). */
export function solve(turbines: WakeTurbine[], wind: WakeWind, opts: Partial<WakeOptions> = {}): FarmSolution {
  const o = options(opts);

  if (!o.dirSigma) return solveOnce(turbines, wind, o);

  const n = 9,
    acc = turbines.map(() => ({ u: 0, p: 0, ti: 0 }));

  let W = 0,
    total = 0,
    free = 0;

  for (let k = 0; k < n; k++) {
    const z = -2 + (4 * k) / (n - 1),
      w = Math.exp((-z * z) / 2);

    const r = solveOnce(turbines, { ...wind, from: wind.from + z * o.dirSigma }, o);

    turbines.forEach((t, i) => {
      const a = acc[i],
        out = outputsOf(t);

      a.u += w * out.u;
      a.p += w * out.p;
      a.ti += w * out.tiEff;
    });

    total += w * r.total;
    free += w * r.free;
    W += w;
  }

  const mean = solveOnce(turbines, wind, o); // for the thrusts the wake field needs

  turbines.forEach((t, i) => {
    const a = acc[i];
    t.u = a.u / W;
    t.p = a.p / W;
    t.tiEff = a.ti / W;
  });

  return { total: total / W, free: free / W, loss: free > 0 ? 1 - total / free : 0, ti: mean.ti };
}

/** A year's energy: net (with wakes) and gross (without), and the wake loss (fraction). */
export interface AnnualEnergy {
  net: number;
  gross: number;
  loss: number;
}

/** Annual energy over a wind rose: [{ from, u, hours }] bins; gross (no wakes) and net, and the wake loss. */
export function annual(
  turbines: WakeTurbine[],
  rose: { from: number; u: number; hours: number }[],
  opts: Partial<WakeOptions> = {},
): AnnualEnergy {
  let net = 0,
    gross = 0;

  for (const b of rose) {
    const r = solve(turbines, { from: b.from, u: b.u }, opts);
    net += r.total * b.hours;
    gross += r.free * b.hours;
  }

  return { net, gross, loss: gross > 0 ? 1 - net / gross : 0 };
}
