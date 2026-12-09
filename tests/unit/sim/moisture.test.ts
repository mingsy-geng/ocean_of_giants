// The air's moisture and the wakes it makes visible (libs/maritime/env/moisture.ts): a pure function of the seed and
// the time, so a session replays the same; a smooth noise of unit variance; humid, stable air shows a wake and dry,
// unstable, rainy or stormy air does not; the tip vortices condense before the mist; spring shows more than autumn.
import { describe, expect, it } from 'vitest';
import {
  moisture,
  moistureText,
  slowNoise,
  wakeVisibility,
  type Moisture,
} from '../../../src/libs/maritime/env/moisture';

/** A moisture, as given (the rest a calm, humid, stable morning). */
const air = (o: Partial<Moisture> = {}): Moisture => {
  const rh = o.rh ?? 0.98;

  return { rh, dT: 1.5, base: 2500 * (1 - rh), rain: 0, u10: 7, ...o };
};

describe('the moisture', () => {
  it('is the same for the same seed and time, and another for another seed', () => {
    const a = moisture(7, 123.4, 120, 6, 8, 0),
      b = moisture(7, 123.4, 120, 6, 8, 0),
      c = moisture(8, 123.4, 120, 6, 8, 0);

    expect(b).toEqual(a);
    expect(c.rh).not.toBe(a.rh);
  });

  it('drifts smoothly with unit variance', () => {
    const xs = Array.from({ length: 20000 }, (_, i) => slowNoise(3, 1, i * 0.7, 30));
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length);

    expect(Math.abs(mean)).toBeLessThan(0.1);
    expect(sd).toBeGreaterThan(0.85);
    expect(sd).toBeLessThan(1.15);
    // an hour apart it barely moves
    expect(Math.abs(slowNoise(3, 1, 100, 30) - slowNoise(3, 1, 101, 30))).toBeLessThan(0.3);
  });

  it('keeps the humidity in bounds and its cloud base where the humidity puts it', () => {
    for (let t = 0; t < 2000; t += 7) {
      const m = moisture(11, t, 1 + (t % 365), t % 24, 3 + (t % 20), (t % 13) / 13);

      expect(m.rh).toBeGreaterThanOrEqual(0.4);
      expect(m.rh).toBeLessThanOrEqual(1);
      expect(m.base).toBeCloseTo(2500 * (1 - m.rh), 9);
    }
  });

  it('mixes the air towards the sea with the wind', () => {
    const calm = moisture(5, 50, 130, 12, 2, 0),
      gale = moisture(5, 50, 130, 12, 20, 0);

    expect(Math.abs(gale.dT)).toBeLessThan(Math.abs(calm.dT));
  });

  it('is warmer over the sea and more humid in spring than in autumn', () => {
    const days = (doy: number) => Array.from({ length: 2000 }, (_, i) => moisture(9, i * 3, doy, 12, 7, 0));
    const mean = (ms: Moisture[], f: (m: Moisture) => number) => ms.reduce((s, m) => s + f(m), 0) / ms.length;

    const may = days(135),
      oct = days(288);

    expect(mean(may, (m) => m.dT)).toBeGreaterThan(mean(oct, (m) => m.dT) + 1.5);
    expect(mean(may, (m) => m.rh)).toBeGreaterThan(mean(oct, (m) => m.rh));
  });

  it('reads in words', () => {
    expect(moistureText(air({ rh: 0.96, dT: 1.24 }))).toBe('RH 96%, air 1.2 °C warmer than the sea, cloud base 100 m');
    expect(moistureText(air({ rh: 0.8, dT: -2 }))).toContain('air 2.0 °C colder than the sea');
  });
});

describe('a wake in the moisture', () => {
  const see = (o: Partial<Moisture>) => wakeVisibility(air(o), 150, 120);

  it('shows in humid, stable air and not in dry air', () => {
    expect(see({}).mist).toBeGreaterThan(0.8);
    expect(see({}).tips).toBeGreaterThan(0.6);
    expect(see({ rh: 0.85 })).toEqual({ tips: 0, mist: 0 });
  });

  it('is hidden by rain and blown out by a gale', () => {
    expect(see({ rain: 0.5 })).toEqual({ tips: 0, mist: 0 });
    expect(see({ u10: 22 })).toEqual({ tips: 0, mist: 0 });
  });

  it('loses its mist in unstable air (a cloud deck, not a wake) but keeps some of its tips', () => {
    const v = see({ dT: -1 });

    expect(v.mist).toBe(0);
    expect(v.tips).toBeGreaterThan(0.3);
  });

  it('condenses at the tips first', () => {
    const v = see({ rh: 0.96 });

    expect(v.tips).toBeGreaterThan(v.mist);
  });

  it('fades into sea fog', () => {
    expect(see({ rh: 1 }).mist).toBeLessThan(see({ rh: 0.985 }).mist);
  });

  it('shows sooner on a taller turbine (the air it lifts goes higher)', () => {
    const m = air({ rh: 0.94 });

    expect(wakeVisibility(m, 180, 125).mist).toBeGreaterThan(wakeVisibility(m, 120, 110).mist);
  });
});
