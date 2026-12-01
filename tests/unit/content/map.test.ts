import { entry } from '../../../src/kernel';
import { describe, expect, it } from 'vitest';
import { MapGeometry, mapOf } from '../../../src/game/owf/content';
import { coreContent } from '../../helpers/content';
import leaf from '../../fixtures/model-baseline.json';

const r = (x: number) => +x.toPrecision(12);

const pt = (p: { x: number; z: number }) => ({ x: r(p.x), z: r(p.z) });

const G = leaf.geo;

describe('the North Sea East map, from data', () => {
  const m = new MapGeometry(mapOf(coreContent(), 'north-sea-east'));

  it('turns the port to face the farm as the baseline did', () => {
    expect(m.quay).toEqual(G.QUAY);
    expect(r(m.quayYaw)).toBe(G.QUAY_YAW);
    expect(
      [
        [0, 0],
        [100, 200],
        [-1400, 2600],
      ].map(([a, b]) => pt(m.portToWorld(a, b))),
    ).toEqual(G.portToWorld);
  });

  it('puts the coast, berths, moorings and landfall where the baseline had them', () => {
    expect(m.coast.map(pt)).toEqual(G.COAST);

    const byVessel = {
      wtiv: 'A',
      fiv: 'B',
      barge: 'C',
      clv: 'D',
      sov: 'E',
      ahts: 'F',
      survey: 'G',
      ctv1: 'H',
      ctv2: 'I',
    } satisfies Record<string, string>;

    for (const [vessel, b] of Object.entries(G.BERTHS)) {
      const mine = m.berths[entry(byVessel, vessel, 'berth for')];
      expect({ id: mine.id, lx: mine.lx, lz: mine.lz, ...pt(mine), heading: r(mine.heading) }).toEqual(b);
    }

    expect(m.moorings.map((x) => ({ lx: x.lx, lz: x.lz, r: x.r, ...pt(x) }))).toEqual(G.MOORINGS);
    expect({ ...pt(m.landfall), yaw: r(m.landfall.yaw) }).toEqual(G.LANDFALL);
    expect(pt(m.hddExit)).toEqual(G.HDD_EXIT);
    expect(pt(m.rcs)).toEqual(G.RCS);
    expect(m.oss).toEqual(G.OSS);
    expect(m.bounds).toEqual(G.BOUNDS);
    expect(m.farmFrame).toEqual(G.FARM_FRAME);
    expect(m.island).toEqual(G.ISLAND);
  });

  it('answers land and coast questions as the baseline did', () => {
    expect(
      [
        [0, 0],
        [-11000, 12000],
        [-900, -2500],
        [3000, 3000],
      ].map(([x, z]) => m.onLand(x, z)),
    ).toEqual(G.onLand);
    expect(
      [
        [0, 0],
        [-8000, 9000],
        [2000, 5000],
      ].map(([x, z]) => r(m.coastDistance(x, z))),
    ).toEqual(G.coastDistance);
  });

  it('places the off-map places and anchorages', () => {
    expect(m.factory).toEqual({ x: G.BOUNDS.x0 + 250, z: 1000 });
    expect(m.yard).toEqual({ x: G.BOUNDS.x1 - 250, z: -2600 });
    expect(m.quarry).toEqual({ x: 6600, z: -6600 });
    expect(pt(m.anchorage('fpv'))).toEqual(pt(m.portToWorld(-1400, 2600)));
    expect(m.anchorage('nobody')).toEqual(m.anchorages.default);
    expect(m.inHarbour(m.portToWorld(0, 300))).toBe(true);
    expect(m.inHarbour(m.portToWorld(0, 1500))).toBe(false);
  });
});
