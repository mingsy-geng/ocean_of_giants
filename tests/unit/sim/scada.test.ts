// A turbine's SCADA reading (queries/scada.ts, the turbine card's and the `scada` query's): a running turbine reads
// its power, its inflow against the free stream, its rotor and its thrust; a tripped one reads down, still and
// feathered, with the fault among its alarms; one stopped for the price reads parked; and a site that is not a
// turbine is refused by name.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../../src/game/owf/session/create';
import { turbineSites } from '../../../src/game/owf/construct/helpers';
import { trip } from '../../../src/game/owf/operate/faults';
import { scadaOf } from '../../../src/game/owf/queries/scada';
import { scadaRows } from '../../../src/game/owf/ui/panels/turbinecard';
import { coreContent } from '../../helpers/content';

const operate = (seed = 7) => createSim({ content: coreContent(), scenario: 'operate-year', seed });

describe("a turbine's SCADA reading", () => {
  it('reads a running turbine: power, the wind at its hub against the free stream, its rotor and thrust', () => {
    const g = operate(),
      s = turbineSites(g).find((x) => x.run && (x.p ?? 0) > 0);

    expect(s).toBeDefined();

    if (!s) return;
    const r = scadaOf(g, s.id);

    expect(r.state).toBe('running');
    expect(r.turning).toBe(true);
    expect(r.power).toBeCloseTo(s.p ?? 0, 6);
    expect(r.wind).toBeCloseTo(s.u ?? 0, 6);
    expect(r.free).toBeGreaterThanOrEqual(r.wind - 1e-9);
    expect(r.wakeLoss).toBeCloseTo(Math.max(0, 1 - r.wind / r.free), 9);
    expect(r.rpm).toBeGreaterThan(0);
    expect(r.ct).toBeGreaterThan(0);
    expect(r.pitch).not.toMatch(/feathered/);
    expect(scadaRows(r).map(([k]) => k)).toEqual(['Power', 'Wind at hub', 'Rotor', 'Pitch', 'Yaw', 'Turbulence']);
    // the query by name answers the same
    expect(g.query('scada', { site: s.id })).toMatchObject({ id: s.id, state: 'running', turning: true });
  });

  it('reads a tripped turbine as down: still, feathered, the fault among its alarms', () => {
    const g = operate(),
      s = turbineSites(g)[5];

    trip(g, s);
    const r = scadaOf(g, s.id);

    expect(r.state).toBe('fault');
    expect(r.turning).toBe(false);
    expect(r.power).toBe(0);
    expect(r.rpm).toBe(0);
    expect(r.pitch).toMatch(/feathered/);
    expect(r.alarms.some((a) => a.startsWith('fault'))).toBe(true);
  });

  it('reads one stopped for the price as parked', () => {
    const g = operate(),
      s = turbineSites(g)[2];

    s.stopped = 'price';
    s.run = false;
    const r = scadaOf(g, s.id);

    expect(r.state).toBe('parked');
    expect(r.status).toMatch(/price/);
  });

  it('refuses a site that is not a turbine', () => {
    expect(() => scadaOf(operate(), 'oss')).toThrow(/no turbine oss/);
  });
});
