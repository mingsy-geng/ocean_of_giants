// How often the weather makes a turbine's wake visible (libs/maritime/env/moisture.ts), month by month, over four
// years of the operations climate: the hours whose tip vortices and whose mist show at 0.3 or more, and the hours
// over 95% humidity. `npx tsx tools/wake-splats/moisture-year.ts`
import { readFileSync } from 'node:fs';
import { yearOfWeather } from '../../src/libs/maritime/env/climate';
import { moisture, wakeVisibility } from '../../src/libs/maritime/env/moisture';
import { rainIntensity } from '../../src/libs/maritime/env/conditions';
import { YearClimate } from '../../src/libs/maritime/schemas';
import { expectSchema, fromJSON, objectOf } from '../../src/kernel';

const ops = objectOf(fromJSON(readFileSync('public/data/core/operations.json', 'utf8')));

const C = expectSchema(YearClimate, ops.climate, 'the operations climate'),
  hours = 365 * 24,
  DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31],
  ends = DAYS.map((_, k) => DAYS.slice(0, k + 1).reduce((x, y) => x + y, 0));

const zeros = (): number[] => Array.from({ length: 12 }, () => 0);

const n = zeros(),
  tips = zeros(),
  mist = zeros(),
  humid = zeros();

for (const seed of [1, 2, 3, 4]) {
  const T = yearOfWeather(C, seed, hours, 0, 0);

  for (let h = 0; h < hours; h++) {
    const doy = Math.floor(h / 24) + 1,
      k = ends.findIndex((e) => doy - 1 < e);

    const m = moisture(seed, h, doy, h % 24, T.u10[h], rainIntensity(T.u10[h], T.hs[h])),
      v = wakeVisibility(m, 150, 120);

    n[k]++;
    tips[k] += v.tips > 0.3 ? 1 : 0;
    mist[k] += v.mist > 0.3 ? 1 : 0;
    humid[k] += m.rh > 0.95 ? 1 : 0;
  }
}

const pct = (a: number[]) => a.map((x, k) => ((100 * x) / n[k]).toFixed(1).padStart(5)).join(' ');

const year = (a: number[]) => ((100 * a.reduce((x, y) => x + y)) / n.reduce((x, y) => x + y)).toFixed(1);

const rows: [string, number[]][] = [
  ['tips', tips],
  ['mist', mist],
  ['RH > 95%', humid],
];

console.log('%         ', [...'JFMAMJJASOND'].map((c) => c.padStart(5)).join(' '), '  year');

for (const [name, a] of rows) console.log(name.padEnd(10), pct(a), year(a).padStart(6));
