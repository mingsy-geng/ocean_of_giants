// The wake model against published measurements. Bands are loose on purpose:
// the measurements scatter, and the game needs the right shape and size of losses, not a certified yield.
// Numbers: published farm losses (Horns Rev 1, Lillgrund), single-wake models and wake steering.
import { describe, expect, it } from 'vitest';
import {
  IEA15,
  WAKE_MODELS,
  V80,
  annual,
  section,
  solve,
  type TurbineModel,
  type WakeOptions,
  type WakeTurbine,
} from '../../../src/libs/maritime/env/wakes';
import leaf from '../../fixtures/model-baseline.json';

const models = WAKE_MODELS;

const inBand = (v: number, lo: number, hi: number) => {
  expect(v).toBeGreaterThanOrEqual(lo);
  expect(v).toBeLessThanOrEqual(hi);
};

type GridTurbine = WakeTurbine & { col: number; row: number };

const grid = (T: TurbineModel, cols: number, rows: number, sx: number, sy: number): GridTurbine[] => {
  const out: GridTurbine[] = [];

  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) out.push({ x: c * sx * T.D, z: r * sy * T.D, live: true, col: c, row: r });

  return out;
};

/** Normalised power down the middle row for wind from the west, averaged over a sector of +/- half deg. */
function rowPower(
  T: TurbineModel,
  farm: GridTurbine[],
  u: number,
  ti: number,
  half: number,
  opts: Partial<WakeOptions>,
): number[] {
  const mid = Math.floor(Math.max(...farm.map((t) => t.row)) / 2),
    n = Math.max(1, Math.round(half / 1.25) * 2 + 1);

  const acc = new Float64Array(10);

  for (let k = 0; k < n; k++) {
    const from = 270 + (n > 1 ? -half + (2 * half * k) / (n - 1) : 0);
    solve(farm, { from, u, ti }, { turbine: T, dirSigma: 2.5, ...opts });
    const row = farm.filter((t) => t.row === mid).sort((a, b) => a.col - b.col);
    row.forEach((t, i) => {
      if (i < 10) acc[i] += t.p! / row[0].p!;
    });
  }

  return [...acc].map((v) => v / n);
}

describe('wake model', () => {
  it('single wake: centreline deficit at 5 and 10 D (Ct 0.8, TI 6%)', () => {
    for (const m of models) {
      inBand(section(m, 5 * 240, 0.8, 0.06, 240).c, 0.22, 0.48);
      inBand(section(m, 10 * 240, 0.8, 0.06, 240).c, 0.1, 0.3);
    }
  });

  it('Horns Rev 1 rows (7 D, 8 m/s, TI 7%) within the measured bands', () => {
    const hr = grid(V80, 10, 8, 7, 7);

    for (const m of models) {
      const narrow = rowPower(V80, hr, 8, 0.07, 2.5, { model: m });
      inBand(narrow[1], 0.45, 0.72);
      inBand(narrow[9], 0.4, 0.65);
      const wide = rowPower(V80, hr, 8, 0.07, 15, { model: m });
      inBand(wide[1], 0.72, 0.92);
      inBand(wide[9], 0.58, 0.85);
    }
  });

  it('Lillgrund (3.3 D): the 2nd turbine keeps 15-45%', () => {
    const SWT = { ...V80, name: 'SWT-2.3-93', D: 93, rated: 2.3 };
    const lg = grid(SWT, 8, 3, 3.3, 4.3);

    for (const m of models) inBand(rowPower(SWT, lg, 8, 0.06, 2.5, { model: m })[1], 0.15, 0.45);
  });

  it('superposition: linear <= local linear <= sum of squares <= max deep in a row', () => {
    const hr = grid(V80, 10, 8, 7, 7);

    const deep = Object.fromEntries(
      (['linear', 'lls', 'sos', 'max'] as const).map((s) => [
        s,
        rowPower(V80, hr, 8, 0.07, 2.5, { superposition: s })[9],
      ]),
    );

    expect(deep.linear).toBeLessThanOrEqual(deep.lls + 1e-9);
    expect(deep.lls).toBeLessThanOrEqual(deep.sos + 1e-9);
    expect(deep.sos).toBeLessThanOrEqual(deep.max + 1e-9);
  });

  it('wake steering: the turbine behind gains when the front one yaws 20 deg', () => {
    const pair: WakeTurbine[] = [
      { x: 0, z: 0, live: true },
      { x: 7 * 240, z: 0, live: true },
    ];

    solve(pair, { from: 270, u: 8, ti: 0.06 });
    const behind = pair[1].p!;
    pair[0].yawOffset = (20 * Math.PI) / 180;
    solve(pair, { from: 270, u: 8, ti: 0.06 });
    inBand(pair[1].p! / behind, 1.05, 1.4);
  });

  it('a 36-turbine hex farm loses 5-16% a year over a North Sea rose', () => {
    const hex: WakeTurbine[] = [];

    for (let q = -3; q <= 3; q++)
      for (let r = -3; r <= 3; r++) {
        if (Math.abs(q + r) > 3 || (q === 0 && r === 0)) continue;
        hex.push({
          x: ((1900 * Math.sqrt(3)) / Math.sqrt(3)) * (q + r / 2),
          z: ((1900 * Math.sqrt(3)) / 2) * r,
          live: r < 3 && !(q === 3 && r <= 0),
        });
      }

    const dirs = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330],
      freq = [5, 4, 4, 5, 6, 7, 10, 13, 15, 13, 10, 8];

    const rose: { from: number; u: number; hours: number }[] = [];

    for (let i = 0; i < 12; i++)
      for (const [u, h] of [
        [6, 0.35],
        [9, 0.35],
        [12, 0.2],
        [16, 0.1],
      ] as const)
        rose.push({ from: dirs[i], u, hours: freq[i] * h });

    for (const m of models) inBand(annual(hex, rose, { model: m, dirSigma: 5 }).loss, 0.05, 0.16);
  });

  it('solves the construction farm exactly as the baseline did', () => {
    const ts: WakeTurbine[] = leaf.world.sites.map((s) => ({ x: s.x, z: s.z, live: true, yawOffset: 0 }));

    const farm = solve(
      ts,
      { from: 240, u: 10 },
      { model: 'turbogauss', scale: 1900 / 420, dirSigma: 4, stability: 'neutral', turbine: IEA15 },
    );

    const r = (x: number) => +x.toPrecision(12);
    expect({ total: r(farm.total), free: r(farm.free), loss: r(farm.loss), ti: r(farm.ti) }).toEqual({
      total: leaf.wakes.total,
      free: leaf.wakes.free,
      loss: leaf.wakes.loss,
      ti: leaf.wakes.ti,
    });
    // (the fixture's positions are rounded to 12 digits, so the last digit can differ)
    ts.forEach((t, k) => {
      const want = leaf.wakes.turbines[k];
      expect(t.u!).toBeCloseTo(want.u, 8);
      expect(t.ct!).toBeCloseTo(want.ct, 8);
      expect(t.p!).toBeCloseTo(want.p, 8);
    });
  });
});
