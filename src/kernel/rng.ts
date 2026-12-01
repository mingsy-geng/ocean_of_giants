// Seeded randomness: reproducible per seed, and saved with the game (its whole state is one 32-bit number).
// mulberry32, as the baselines used, so the same seed draws the same numbers.

export type RandFn = () => number;

export class Rng {
  private a: number;

  constructor(seed: number) {
    this.a = seed >>> 0;
  }

  /** The next number in [0, 1). A bound function: pass `rng.next` where a `() => number` is wanted. */
  readonly next: RandFn = () => {
    this.a = (this.a + 0x6d2b79f5) >>> 0;
    let t = this.a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  /** Uniform in [a, b). */
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }

  get state(): number {
    return this.a;
  }

  set state(s: number) {
    this.a = s >>> 0;
  }
}

/** `mulberry32(seed)`: a bare generator function. */
export function mulberry32(seed: number): RandFn {
  return new Rng(seed).next;
}

/** A standard normal draw (Box-Muller). */
export function gaussian(rand: RandFn): number {
  let u = 0;

  while (u === 0) u = rand();

  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/**
 * Smooth unit-variance noise over time: normal values at knots every `period` hours, blended with a cosine weight and
 * renormalised (w0*a + w1*b) / sqrt(w0^2 + w1^2), so the variance stays 1 everywhere.
 */
export class SmoothNoise {
  readonly period: number;
  private knots: Float32Array;

  constructor(seed: number, period: number, length: number) {
    const rand = mulberry32(seed);
    this.period = period;
    this.knots = new Float32Array(Math.ceil(length / period) + 2).map(() => gaussian(rand));
  }

  at(t: number): number {
    const x = Math.max(0, t / this.period);
    const i = Math.min(Math.floor(x), this.knots.length - 2);
    const f = x - i;
    const w1 = 0.5 - 0.5 * Math.cos(Math.PI * f);
    const w0 = 1 - w1;

    return (w0 * this.knots[i] + w1 * this.knots[i + 1]) / Math.sqrt(w0 * w0 + w1 * w1);
  }
}
