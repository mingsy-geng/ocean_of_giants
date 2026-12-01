// Operations: the calendar and the sun, the year's climate against ERA5 (the climate test), the
// market against GB's negative hours (the price test), the farm built at the start, the books' arithmetic, and a
// year's month that is deterministic by seed and survives a save. Construction is untouched (its campaign tests).
import { describe, expect, it } from 'vitest';
import { toJSON } from '../../../src/kernel';
import { createSim } from '../../../src/game/owf/session/create';
import { Calendar, sunOn } from '../../../src/libs/maritime/env/calendar';
import { yearOfWeather } from '../../../src/libs/maritime/env/climate';
import { SUMMER_SUN, daylight, sunElev } from '../../../src/libs/maritime/env/conditions';
import { marketOf } from '../../../src/game/owf/operate/market';
import { ops } from '../../../src/game/owf/operate/books';
import { opsNow, reportCard, accessStrip, priceStrip, farmStrip } from '../../../src/game/owf/operate/queries';
import { restoreGame, snapshotGame } from '../../../src/game/owf/session/save';
import { CABLE, CREW, SITE, VESSEL } from '../../../src/libs/maritime/components';
import { GRID } from '../../../src/game/owf/components';
import { books } from '../../../src/game/owf/construct/helpers';
import { coreContent } from '../../helpers/content';
import { saveOf } from '../../helpers/save';

const operate = (seed = 7) => createSim({ content: coreContent(), scenario: 'operate-year', seed });

/** ERA5's days with a 10 h daylight window (07-17 UTC) at Hs 1.5 and 3.0, by month. */
const ERA5_15 = [0.12, 0.1, 0.22, 0.45, 0.53, 0.6, 0.61, 0.52, 0.45, 0.25, 0.17, 0.14];

const ERA5_30 = [0.54, 0.58, 0.72, 0.9, 0.92, 0.95, 0.97, 0.94, 0.89, 0.8, 0.62, 0.54];

describe('the calendar and the sun', () => {
  const cal = new Calendar({ month: 10, day: 1, weekday: 2, lat: 50.9, lon: -5.4 }, 6);

  it('dates the game: 06:00 on Wednesday 1 October, Year 1', () => {
    expect(cal.date(0)).toMatchObject({ year: 1, month: 10, day: 1, weekday: 2, hour: 6, doy: 274 });
    expect(cal.label(0)).toBe('Wed 1 Oct');
    expect(cal.date(18)).toMatchObject({ month: 10, day: 2, hour: 0 });
    expect(cal.date(cal.timeOf(1, 1, 2))).toMatchObject({ year: 2, month: 1, day: 1, hour: 0 });
    expect(cal.date(365 * 24)).toMatchObject({ year: 2, month: 10, day: 1 });
  });

  it("gives Cornwall's days: ~16.4 h in June, ~7.9 h in December", () => {
    const june = sunOn(172, 50.9, -5.4),
      dec = sunOn(355, 50.9, -5.4);

    expect(june.set - june.rise).toBeCloseTo(16.4, 0);
    expect(dec.set - dec.rise).toBeCloseTo(7.9, 0);
    expect((june.rise + june.set) / 2).toBeCloseTo(12.4, 0); // solar noon at 5.4 W, UTC
    expect(daylight(9, dec)).toBeLessThan(daylight(9, june));
  });

  it("leaves construction's summer sun as it was", () => {
    for (const h of [0, 3, 4.6, 6, 12, 21.7, 23]) expect(sunElev(h)).toBe(sunElev(h, SUMMER_SUN));
    expect(createSim({ content: coreContent(), seed: 7, rings: 1 }).sun()).toBe(SUMMER_SUN);
  });
});

describe("the year's climate (the climate test)", () => {
  it("matches ERA5's days with a window by month to within 0.05, at Hs 1.5 and 3.0", () => {
    const C = coreContent().operations.climate,
      cal = new Calendar({ month: 1, day: 1, weekday: 0, lat: 50.9, lon: -5.4 }, 0);

    const zeros = () => Array.from({ length: 12 }, () => 0);

    const win = { 1.5: zeros(), 3: zeros() },
      days = zeros();

    for (let seed = 1; seed <= 200; seed++) {
      const { hs } = yearOfWeather(C, seed, 365 * 24, 0, 0);

      for (let d = 0; d < 365; d++) {
        const m = cal.date(d * 24).month - 1;
        let worst = 0;

        for (let h = 7; h < 17; h++) worst = Math.max(worst, hs[d * 24 + h]);
        days[m]++;

        if (worst <= 1.5) win[1.5][m]++;

        if (worst <= 3) win[3][m]++;
      }
    }

    for (let m = 0; m < 12; m++) {
      expect(Math.abs(win[1.5][m] / days[m] - ERA5_15[m]), `month ${m + 1} at Hs 1.5`).toBeLessThan(0.05);
      expect(Math.abs(win[3][m] / days[m] - ERA5_30[m]), `month ${m + 1} at Hs 3.0`).toBeLessThan(0.05);
    }
  });

  it('is the same year for the same seed, another for another', () => {
    const C = coreContent().operations.climate;

    const a = yearOfWeather(C, 3, 2000, 273, 6),
      b = yearOfWeather(C, 3, 2000, 273, 6),
      c = yearOfWeather(C, 4, 2000, 273, 6);

    expect(Array.from(a.hs)).toEqual(Array.from(b.hs));
    expect(Array.from(a.u10)).not.toEqual(Array.from(c.u10));
  });
});

describe('the market (the price test)', () => {
  it('has 140-250 negative hours a year, most of them from April to September', () => {
    let neg = 0,
      summer = 0,
      mean = 0;

    const seeds = [1, 2, 3, 4, 5, 6];

    for (const seed of seeds) {
      const g = operate(seed),
        M = marketOf(g);

      for (let h = 0; h < 365 * 24; h++) {
        const p = M.at(h);
        mean += p / (365 * 24 * seeds.length);

        if (p >= 0) continue;
        neg++;
        const m = g.calendar!.date(h).month;

        if (m >= 4 && m <= 9) summer++;
      }
    }

    const perYear = neg / seeds.length;
    expect(perYear).toBeGreaterThan(140);
    expect(perYear).toBeLessThan(250);
    expect(summer / neg).toBeGreaterThan(0.7);
    expect(mean / 1.15).toBeGreaterThan(65); // £71-80 in 2024-25
    expect(mean / 1.15).toBeLessThan(85);
  });

  it("knows today's prices, and tomorrow's from the auction at 11:00", () => {
    const g = operate(),
      M = marketOf(g);

    // 06:00: today's are known, tomorrow's expected
    expect(M.seen(10, 0).known).toBe(true);
    expect(M.seen(20, 0).known).toBe(false);
    expect(M.seen(20, 0).price).not.toBe(M.at(20));
    // 12:00: tomorrow's too
    expect(M.seen(20, 6).known).toBe(true);
    expect(M.seen(20, 6).price).toBe(M.at(20));
    expect(M.seen(43, 6).known).toBe(false);
  });
});

describe('operating the farm', () => {
  it('starts with the farm built and exporting, the O&M fleet on charter, the rest gone', () => {
    const g = operate();

    expect(g.store.all(SITE).every((s) => (s.station ? s.hooked : s.live && s.stage === 6))).toBe(true);
    expect(g.store.all(CABLE).every((c) => c.state === 'buried' && c.live)).toBe(true);
    expect(g.store.resource(GRID).exportLive).toBe(true);
    expect(books(g).done).toBe(true);
    // (and the summer's crew boat and Petrel, off hire at their berths until a charter)
    expect(g.store.all(CREW).map((c) => c.id)).toEqual(['sov', 'ctv1', 'ctv2', 'ctv3', 'swath']);
    expect(g.store.all(CREW).map((c) => c.onHire)).toEqual([true, true, true, false, false]);
    expect(
      g.store
        .all(VESSEL)
        .filter((v) => !v.hidden)
        .map((v) => v.id),
    ).toEqual(['sov', 'ctv1', 'ctv2']);
    expect(opsNow(g)).toMatchObject({ date: 'Wed 1 Oct', turbines: 36, ratedMW: 540, day: 1 });
  });

  it('keeps books that add up: the wind’s potential is every loss plus what was sold', () => {
    const g = operate();
    g.advance(24 * 10);

    const E = ops(g).energy,
      R = reportCard(g);

    expect(E.gross).toBeGreaterThan(0);
    expect(
      E.wake + E.faults + E.stops + E.derate + E.erosion + E.birds + E.grid + E.price + E.electrical + E.exported,
    ).toBeCloseTo(E.gross, 3);
    expect(R.waterfall.reduce((a, s) => a + (s.key === 'exported' ? 0 : s.mwh), 0)).toBeCloseTo(E.exported, 3);
    // nothing sold below zero (the farm stops then), so the revenue is the strike on everything sold
    expect(ops(g).money.revenue).toBeCloseTo(E.exported * 105, 0);
    expect(R.availability.time).toBeGreaterThan(0.85);
    expect(R.availability.time).toBeLessThanOrEqual(1);
    expect(R.cost).toBeGreaterThan(0);
    expect(R.months[0]).toMatchObject({ key: 'Y1-10', month: 10 });
  });

  it('stops the farm while the price is below zero, and counts it as costing nothing', () => {
    const g = operate(),
      M = marketOf(g);

    const h = Array.from({ length: 2000 }, (_, i) => i).find((i) => M.at(i) < 0)!;
    g.advance(h + 0.5);

    expect(
      g.store
        .all(SITE)
        .filter((s) => !s.station && s.live)
        .every((s) => !s.run),
    ).toBe(true);
    expect(opsNow(g)).toMatchObject({ negative: true, lostPerHour: 0, mw: 0 });
    expect(ops(g).energy.price).toBeGreaterThan(0);
    expect(farmStrip(g).every((t) => t.state !== 'run')).toBe(true);
  });

  it('shows 72 h of access and 48 h of prices', () => {
    const g = operate(),
      A = accessStrip(g),
      P = priceStrip(g);

    expect(A).toHaveLength(72);
    expect(A.every((a) => a.h10 <= a.hs && a.hs <= a.h90 && a.ctv >= 0 && a.ctv <= 1)).toBe(true);
    expect(A.every((a) => a.sov >= a.ctv - 1e-9 || !a.day)).toBe(true);
    expect(P).toHaveLength(48);
    expect(P[0].known).toBe(true);
    expect(P[47].known).toBe(false);
  });

  it('is the same month for the same seed, and a saved game goes on exactly', () => {
    const a = operate(5),
      b = operate(5);

    a.advance(24 * 6);
    b.advance(24 * 6);
    expect(toJSON(a.store.snapshot())).toBe(toJSON(b.store.snapshot()));

    const c = restoreGame(coreContent(), saveOf(toJSON(snapshotGame(a))));
    a.advance(24 * 4);
    c.advance(24 * 4);
    expect(toJSON(c.store.snapshot())).toBe(toJSON(a.store.snapshot()));
    expect(c.calendar?.label(c.t)).toBe('Sat 11 Oct');
  });
});
