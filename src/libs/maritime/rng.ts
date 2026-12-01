// Random streams kept in the store (the RNG resource), so a save carries them and a load continues exactly. Each
// subsystem draws from its own stream, seeded as the baselines were (the campaign: seed x 7919 + 3; marine life:
// seed x 977 + 13), so the order of draws in one never disturbs another.
import type { RandFn, Store } from '../../kernel';
import { RNG } from './components';

export class StoreRng {
  constructor(
    private readonly store: Store,
    readonly name: string,
  ) {}

  /** Start the stream at a seed (a new game). */
  seed(seed: number): this {
    this.store.resource(RNG)[this.name] = seed >>> 0;

    return this;
  }

  /** mulberry32, its state in the store. A bound function: pass `rng.next` where a `() => number` is wanted. */
  readonly next: RandFn = () => {
    const S = this.store.resource(RNG);
    let a = S[this.name];
    a = (a + 0x6d2b79f5) >>> 0;
    S[this.name] = a;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  /** Uniform in [a, b). */
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
}
