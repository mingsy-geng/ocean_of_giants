// The turbine as the wake model sees it: thrust and power against its inflow, and what yawing it off the wind or
// derating it does. Default: the IEA 15 MW reference turbine (IEA-15-240-RWT, Gaetz et al. 2020): 240 m rotor, 150 m
// hub, rated 15 MW at 10.6 m/s.
import { found } from '../../../../kernel';

export interface TurbineModel {
  name: string;
  /** Rotor diameter (m). */
  D: number;
  hub: number;
  /** Rated power (MW). */
  rated: number;
  cutIn: number;
  ratedWind: number;
  cutOut: number;
  cp: number;
  rpm: [number, number];
  /** Thrust coefficient against hub-height wind: [[u, Ct]...]. */
  ct: [number, number][];
}

export const IEA15: TurbineModel = {
  name: 'IEA-15-240-RWT',
  D: 240,
  hub: 150,
  rated: 15,
  cutIn: 3,
  ratedWind: 10.6,
  cutOut: 25,
  cp: 0.48,
  rpm: [5, 7.56],
  // thrust coefficient against hub-height wind (the reference's steady-state curve, rounded)
  ct: [
    [3, 0.8],
    [5, 0.79],
    [8, 0.78],
    [9, 0.77],
    [10, 0.76],
    [10.6, 0.74],
    [11, 0.58],
    [12, 0.45],
    [13, 0.36],
    [14, 0.29],
    [15, 0.24],
    [16, 0.2],
    [18, 0.15],
    [20, 0.11],
    [22, 0.09],
    [25, 0.07],
  ],
};

/** A turbine of another size on the reference's curves: its rotor, rating and hub (Cp below rated, as the
 *  reference; the rated wind follows from them). The 12 and 18 MW of the development catalogue. */
export function scaledTurbine(name: string, rated: number, D: number, hub: number): TurbineModel {
  const A = Math.PI * (D / 2) ** 2;

  return { ...IEA15, name, D, hub, rated, ratedWind: Math.cbrt((2 * rated * 1e6) / (1.225 * A * IEA15.cp)) };
}

/** Vestas V80-2.0 (Horns Rev 1), for the model's checks against measured farms. */
export const V80: TurbineModel = {
  name: 'Vestas V80-2.0',
  D: 80,
  hub: 70,
  rated: 2,
  cutIn: 4,
  ratedWind: 15,
  cutOut: 25,
  cp: 0.44,
  rpm: [9, 19],
  ct: [
    [4, 0.82],
    [6, 0.8],
    [8, 0.79],
    [10, 0.73],
    [12, 0.55],
    [14, 0.35],
    [16, 0.24],
    [20, 0.12],
    [25, 0.06],
  ],
};

const lerpTable = (t: [number, number][], u: number): number => {
  if (u <= t[0][0]) return t[0][1];

  for (let i = 1; i < t.length; i++)
    if (u <= t[i][0]) {
      const [u0, c0] = t[i - 1],
        [u1, c1] = t[i];

      return c0 + ((c1 - c0) * (u - u0)) / (u1 - u0);
    }

  return found(t.at(-1), 'the curve')[1];
};

export function thrust(T: TurbineModel, u: number): number {
  return u < T.cutIn || u > T.cutOut ? 0 : lerpTable(T.ct, u);
}

/** Electrical power (MW): Cp below rated, capped at rated. */
export function power(T: TurbineModel, u: number): number {
  if (u < T.cutIn || u > T.cutOut) return 0;

  return Math.min(T.rated, (0.5 * 1.225 * Math.PI * (T.D / 2) ** 2 * T.cp * u ** 3) / 1e6);
}

export function rpm(T: TurbineModel, u: number): number {
  if (u < T.cutIn || u > T.cutOut) return 0;

  return T.rpm[0] + (T.rpm[1] - T.rpm[0]) * Math.min(1, (u - T.cutIn) / (T.ratedWind - T.cutIn));
}

/** Axial induction from thrust (momentum theory; Glauert's correction is left out at these thrusts). */
export const induction = (ct: number): number => 0.5 * (1 - Math.sqrt(Math.max(0, 1 - Math.min(ct, 0.9999))));

/**
 * A turbine yawed gamma (rad) off the wind loses power as cos^pP (pP ~1.4-2.5 in the field; FLORIS uses 1.88) and its
 * thrust along the wind falls as cos^2 (Bastankhah & Porte-Agel 2016 use Ct cos gamma in the deficit).
 */
export const YAW_PP = 1.88;

/** A rotor's operating point: its thrust coefficient and its power (as a fraction, or kW: the caller's unit). */
export interface Operating {
  ct: number;
  p: number;
}

export function yawed(ct: number, p: number, gamma: number): Operating {
  const c = Math.cos(gamma);

  return { ct: ct * c * c, p: p * Math.pow(Math.max(c, 0), YAW_PP) };
}

/** Derating (axial induction control): thrust scaled by f (0.7..1); power follows the actuator disc's Cp(a). */
export function derated(ct: number, p: number, f: number): Operating {
  if (f >= 1 || ct <= 0) return { ct, p };

  const a = induction(ct),
    a2 = induction(ct * f),
    cp = (x: number) => 4 * x * (1 - x) * (1 - x);

  return { ct: ct * f, p: (p * cp(a2)) / cp(a) };
}
