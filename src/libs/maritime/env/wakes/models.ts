import { entry } from '../../../../kernel';
// Single-wake models: the velocity deficit (a fraction of the wind reaching the waking turbine) at a point x metres
// downwind of a rotor and r metres off its wake's centre, for thrust coefficient ct and ambient turbulence intensity
// ti (0.05 = 5%); the turbulence a wake adds, and how far a yawed rotor pushes its wake aside. Real metres.
//   jensen      Jensen/Park (Katic et al. 1986): a top-hat wake growing linearly, k = 0.04 offshore
//   gauss       Bastankhah & Porte-Agel (2014) Gaussian deficit; its width grows at k* = 0.3837 I + 0.003678, I the
//               turbulence where the wake starts (Niayifar & Porte-Agel 2016)
//   turbogauss  the same Gaussian, with the width growing as TurbOPark's (Nygaard et al. 2020): d sigma/dx = A I(x),
//               I(x) = sqrt(I0^2 + (1 / (c1 + c2 x/(D sqrt Ct)))^2): wakes widen fast behind the rotor and slowly far
//               downwind. A = 0.12 is our own fit to Horns Rev 1's rows (tests/unit/sim/wakes.test.ts).

export const WAKE_MODELS = ['jensen', 'gauss', 'turbogauss'] as const;

export type WakeModel = (typeof WAKE_MODELS)[number];

export type Superposition = 'sos' | 'linear' | 'lls' | 'max';

/** A wake model: its name, how its wakes combine by default, and its own constants. */
interface ModelDef {
  label: string;
  superposition: Superposition;
  /** Jensen's wake expansion; TurbOPark's A, c1 and c2. */
  k?: number;
  A?: number;
  c1?: number;
  c2?: number;
}

export const MODELS = {
  jensen: { label: 'Jensen / Park (top-hat)', k: 0.04, superposition: 'sos' },
  gauss: { label: 'Gaussian, Bastankhah & Porte-Agel + Niayifar k*(I)', superposition: 'lls' },
  turbogauss: {
    label: 'TurbOPark expansion, Gaussian profile',
    A: 0.12,
    c1: 1.5,
    c2: 0.8,
    superposition: 'sos',
  },
} satisfies Record<WakeModel, ModelDef>;

/** One wake's cross-section: its centreline deficit c and width s (Gaussian sigma or top-hat radius, m). */
export interface WakeSection {
  c: number;
  s: number;
  hat?: boolean;
}

const clampCt = (ct: number) => Math.min(Math.max(ct, 0), 0.999);

// Bastankhah & Porte-Agel's beta and initial width eps (sigma0 / D)
const beta = (ct: number) => (0.5 * (1 + Math.sqrt(1 - ct))) / Math.sqrt(1 - ct);

const eps = (ct: number) => 0.2 * Math.sqrt(beta(ct));

/** The Gaussian's centreline deficit for width s (m), capped at the far wake's momentum limit. */
function gaussC(ct: number, s: number, D: number): number {
  const q = ct / (8 * (s / D) ** 2);

  return q >= 1 ? 1 - Math.sqrt(1 - ct) : Math.min(1 - Math.sqrt(1 - q), 1 - Math.sqrt(1 - ct));
}

/** TurbOPark's wake growth integral (Nygaard et al. 2020): A times the turbulence integrated from the rotor to x (m). */
export function turboGrowth(x: number, ct: number, ti: number, D: number, P = MODELS.turbogauss): number {
  const I0 = Math.max(ti, 1e-3),
    a = P.c1 * I0,
    b = (P.c2 * I0) / Math.sqrt(ct),
    u = a + (b * x) / D;

  const F = (v: number) => Math.sqrt(v * v + 1) - Math.log((Math.sqrt(v * v + 1) + 1) / v);

  return ((P.A * I0 * D) / b) * (F(u) - F(a));
}

/** Centreline deficit and width of one wake at x (m) behind a rotor of diameter D. */
export function section(model: WakeModel, x: number, ct: number, ti: number, D: number): WakeSection {
  ct = clampCt(ct);

  if (x <= 0 || ct <= 0) return { c: 0, s: D / 2, hat: model === 'jensen' };

  switch (model) {
    case 'jensen': {
      const R = D / 2 + MODELS.jensen.k * x;

      return { c: (1 - Math.sqrt(1 - ct)) * (D / 2 / R) ** 2, s: R, hat: true };
    }

    case 'gauss': {
      const k = 0.3837 * ti + 0.003678,
        s = ((k * x) / D + eps(ct)) * D;

      return { c: gaussC(ct, s, D), s };
    }

    case 'turbogauss':
    default: {
      const s = eps(ct) * D + turboGrowth(x, ct, ti, D);

      return { c: gaussC(ct, s, D), s };
    }
  }
}

/** Deficit at r (m) off the centre, from a section. */
export function profile(sec: WakeSection, r: number): number {
  if (sec.c <= 0) return 0;

  if (sec.hat) return r <= sec.s ? sec.c : 0;

  return sec.c * Math.exp(-(r * r) / (2 * sec.s * sec.s));
}

// ---- turbulence ----
/**
 * Ambient turbulence intensity at hub height against wind speed and stability: a minimum of ~4-6% near 10-12 m/s,
 * higher in light winds (FINO1, Nysted: stable 4.6%, neutral 6.0%, unstable 6.4% at rated winds).
 */
export const STABILITY = { stable: 0.03, neutral: 0.045, unstable: 0.055 } satisfies Record<string, number>;

export function ambientTI(u: number, stability = 'neutral'): number {
  return entry(STABILITY, stability, 'stability') + 0.12 / Math.max(u, 3);
}

/** Turbulence a wake adds x (m) downwind (Crespo & Hernandez 1996), for Niayifar's local turbulence; ~5-15 D. */
export function addedTI(x: number, ct: number, ti: number, D: number): number {
  if (x <= 0) return 0;
  const a = 0.5 * (1 - Math.sqrt(1 - clampCt(ct)));

  return 0.73 * Math.pow(a, 0.8325) * Math.pow(Math.max(ti, 1e-3), 0.0325) * Math.pow(Math.max(x / D, 2), -0.32);
}

/**
 * Effective turbulence for fatigue (Frandsen, IEC 61400-1 annex): ambient plus the nearest wakes' added turbulence,
 * summed with the material's Woehler exponent m (4 steel, 10 composite blades).
 */
export function effectiveTI(ti: number, added: number[], m = 10): number {
  return Math.pow(Math.pow(ti, m) + added.reduce((s, a) => s + Math.pow(a, m), 0), 1 / m);
}

// ---- yawed wakes ----
/**
 * How far (m) a rotor yawed gamma (rad) pushes its wake centre aside x (m) downwind: Bastankhah & Porte-Agel (2016),
 * as in FLORIS's Gaussian deflection (alpha* 2.32, beta* 0.154), with the wake's k* from the turbulence.
 */
export function deflection(x: number, ct: number, ti: number, gamma: number, D: number): number {
  if (!gamma || x <= 0 || ct <= 0) return 0;
  ct = clampCt(ct);

  const cg = Math.cos(gamma),
    sq = Math.sqrt(1 - ct * cg);

  const theta0 = ((0.3 * gamma) / cg) * (1 - sq);
  const x0 = (D * cg * (1 + Math.sqrt(1 - ct))) / (Math.SQRT2 * (2.32 * ti + 0.154 * (1 - Math.sqrt(1 - ct))));

  if (x <= x0) return Math.tan(theta0) * x;
  const k = 0.3837 * ti + 0.003678;

  const sy = k * (x - x0) + (D * cg) / Math.sqrt(8),
    sz = k * (x - x0) + D / Math.sqrt(8);

  const sct = Math.sqrt(ct),
    r = 1.6 * Math.sqrt((8 * sy * sz) / (D * D * cg));

  const lnArg = ((1.6 + sct) * (r - sct)) / ((1.6 - sct) * (r + sct));

  const far =
    (theta0 / 14.7) *
    Math.sqrt(cg / (k * k * ct)) *
    (2.9 + 1.3 * Math.sqrt(1 - ct) - ct) *
    Math.log(Math.max(lnArg, 1e-6)) *
    D;

  return Math.tan(theta0) * x0 + far;
}
