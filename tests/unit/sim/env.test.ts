// The environment models against the baseline's outputs
// (tests/fixtures/model-baseline.json), to 12 significant digits.
import { describe, expect, it } from 'vitest';
import { MapGeometry, mapOf } from '../../../src/game/owf/content';
import { Weather } from '../../../src/libs/maritime/env/weather';
import { daylight, efficiency, sunElev, tide, tideState } from '../../../src/libs/maritime/env/conditions';
import { radiusFor, selAt } from '../../../src/libs/maritime/env/noise';
import { Bathymetry } from '../../../src/libs/maritime/env/bathymetry';
import { Survey, type Coverage } from '../../../src/libs/maritime/env/survey';
import { cellsWithin } from '../../../src/libs/maritime/env/hex';
import { coreContent } from '../../helpers/content';
import leaf from '../../fixtures/model-baseline.json';

const r = (x: number) => (Number.isFinite(x) ? +x.toPrecision(12) : String(x));

const pt = (p: { x: number; z: number }) => ({ x: r(p.x), z: r(p.z) });

const C = coreContent();

const map = new MapGeometry(mapOf(C, 'north-sea-east'));

describe('weather', () => {
  const state = { issued: 0 };
  const wx = new Weather(C.ballpark.climate_summer_north_sea, C.ballpark.forecast, 7, 220, () => state);
  it("generates the baseline's truth and fronts for a seed", () => {
    expect(wx.hours).toBe(leaf.weather.hours);
    expect(wx.fronts.map((f) => ({ peak: r(f.peak), amp: r(f.amp) }))).toEqual(leaf.weather.fronts);
    expect(Array.from(wx.u10.slice(0, 720), r)).toEqual(leaf.weather.u10);
    expect(Array.from(wx.hs.slice(0, 720), r)).toEqual(leaf.weather.hs);
  });
  it('forecasts as the baseline did, issue by issue', () => {
    const got = [];

    for (const now of [0, 6, 30, 100, 250]) {
      state.issued = wx.issueAt(now);

      for (const lead of [0, 3, 12, 30, 72, 140]) {
        const f = wx.forecast(now + lead, now);
        got.push({
          now,
          T: now + lead,
          u10: r(f.u10),
          hook: r(f.hook),
          hs: r(f.hs),
          sdHook: r(f.sdHook),
          sdLnH: r(f.sdLnH),
        });
      }
    }

    expect(got).toEqual(leaf.weather.forecasts);
    state.issued = wx.issueAt(250); // (the baseline left the last issue in force for its window checks)

    for (const w of leaf.weather.windows) expect(r(wx.windowConfidence(w.start, w.hours, 0, w.limit))).toBe(w.p);
  });
});

describe('conditions and the tide', () => {
  it('match the baseline', () => {
    expect(
      leaf.conditions.map((c) => ({ hour: c.hour, sunElev: r(sunElev(c.hour)), daylight: r(daylight(c.hour)) })),
    ).toEqual(leaf.conditions);

    for (const e of leaf.efficiency) {
      const got = efficiency(C.rules.efficiency, e.act, C.rules.limits.lift_blade, e.w, e.hour);
      expect({
        act: e.act,
        w: e.w,
        hour: e.hour,
        eta: r(got.eta),
        light: r(got.light),
        weather: r(got.weather),
        vis: r(got.vis),
        why: got.why,
      }).toEqual(e);
    }

    for (const t of leaf.tides) {
      const s = tideState(t.t);
      expect({
        t: t.t,
        level: r(tide(t.t)),
        nextHW: r(s.nextHW),
        nextLW: r(s.nextLW),
        range: r(s.range),
        rising: s.rising,
        springs: s.springs,
      }).toEqual(t);
    }
  });
});

describe('noise', () => {
  it('matches the baseline', () => {
    expect([100, 750, 2000, 10000].map((d) => r(selAt({ sel750: 178, mit: 15 }, d)))).toEqual(leaf.noise.sel);
    expect([140, 160, 173].map((l) => r(radiusFor({ sel750: 178, mit: 0 }, l)))).toEqual(leaf.noise.radius);
  });
});

describe('bathymetry and survey', () => {
  const bathy = new Bathymetry(map);
  it("builds the baseline's seabed from the map", () => {
    for (const b of leaf.bathy) {
      expect({
        x: b.x,
        z: b.z,
        chart: r(bathy.chartDepth(b.x, b.z)),
        truth: r(bathy.depthAt(b.x, b.z, 1)),
        half: r(bathy.depthAt(b.x, b.z, 0.5)),
        sand: r(bathy.sandWave(b.x, b.z)),
      }).toEqual(b);
    }
  });
  it('plans survey lines as the baseline did', () => {
    let state: Coverage = { cov: new Uint8Array(0), version: 0 };
    const sv = new Survey(map, bathy, C.ballpark.campaign.sim_km_per_visual_km, () => state);
    state = sv.empty();
    expect(
      [
        [0, 0],
        [-3000, 4000],
        [-6000, 9000],
      ].map(([x, z]) => r(sv.swathAt(x, z))),
    ).toEqual(leaf.survey.swath);
    expect(sv.planLines({ x0: -500, z0: -400, x1: 300, z1: 250 }).map(([p, q]) => [pt(p), pt(q)])).toEqual(
      leaf.survey.lines,
    );
    const exportPts = [{ x: map.landfall.x, z: map.landfall.z }, map.hddExit, map.rcs];
    const c = sv.planCorridor(exportPts, 2);
    expect({ half: r(c.half), legs: c.legs.map(([p, q]) => [pt(p), pt(q)]) }).toEqual(leaf.survey.corridor);
    expect(sv.corridorRuns(exportPts, 300 / sv.k)).toBe(leaf.survey.runs);
    // painting and coverage
    expect(sv.coverage({ x0: 0, z0: 0, x1: 200, z1: 200 })).toBe(0);
    expect(sv.paintSegment({ x: 0, z: 100 }, { x: 200, z: 100 }, 150)).toBe(true);
    expect(sv.coverage({ x0: 0, z0: 0, x1: 200, z1: 200 })).toBeGreaterThan(0.9);
    expect(sv.version).toBe(1);
  });
});

describe('hex', () => {
  it('lists cells as the baseline did', () => {
    expect(cellsWithin(2)).toEqual(leaf.hex);
  });
});
