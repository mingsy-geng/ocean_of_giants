// The quay's transporters (present/render/spmt.ts) and its yard (present/render/views/yard.ts): routes run in straight
// legs along the quay or across it, keep a load's whole footprint clear of everything on the apron, and turn as
// little as they can. The yard is laid out so that, at every count of every kind, the piece a vessel loads next has a
// clear run to the quay's edge, and a pile landed from the barge a clear run to its place.
import { describe, expect, it } from 'vitest';
import { footprint, planRoute, routeAt, routeClear, type P2, type Rect } from '../../../src/present/render/spmt';
import { LANE, SLOTS, slotRect, yardPlan, type StockKind } from '../../../src/present/render/views/yard';

const APRON: Rect = { x0: -620, x1: 660, z0: -300, z1: 0 };
const AREA: Rect = { x0: -618, x1: 658, z0: -298, z1: -4.5 };

/** Each leg runs along x or along z. */
const square = (pts: readonly P2[]) =>
  pts.slice(1).every((p, n) => Math.abs(p.x - pts[n].x) < 1e-6 || Math.abs(p.z - pts[n].z) < 1e-6);

describe('a route', () => {
  it('runs straight when nothing is in the way', () => {
    const r = planRoute({
      from: { x: 0, z: -100 },
      to: { x: 0, z: -12 },
      half: { x: 6, z: 6 },
      obstacles: [],
      area: AREA,
    });

    expect(r).toEqual([
      { x: 0, z: -100 },
      { x: 0, z: -12 },
    ]);
  });

  it('turns once to reach a point off both axes', () => {
    const r = planRoute({
      from: { x: 0, z: -100 },
      to: { x: 80, z: -12 },
      half: { x: 6, z: 6 },
      obstacles: [],
      area: AREA,
    });

    expect(r).toHaveLength(3);
    expect(square(r ?? [])).toBe(true);
  });

  it('goes round what is in the way, its whole footprint clear', () => {
    const wall: Rect = { x0: -60, x1: 60, z0: -60, z1: -40 },
      half = { x: 20, z: 5 },
      from = { x: 0, z: -100 },
      to = { x: 0, z: -12 };

    const r = planRoute({ from, to, half, obstacles: [wall], area: AREA });

    expect(r).not.toBeNull();
    expect(square(r ?? [])).toBe(true);
    expect(routeClear(r ?? [], half, [wall])).toBe(true);
    expect(r?.[0]).toEqual(from);
    expect(r?.at(-1)).toEqual(to);
  });

  it('is refused when there is no way through', () => {
    const fence: Rect = { x0: AREA.x0, x1: AREA.x1, z0: -60, z1: -40 };

    expect(
      planRoute({
        from: { x: 0, z: -100 },
        to: { x: 0, z: -12 },
        half: { x: 6, z: 6 },
        obstacles: [fence],
        area: AREA,
      }),
    ).toBeNull();
  });

  it('is driven leg by leg, stopping at each corner', () => {
    const pts = [
      { x: 0, z: 0 },
      { x: 100, z: 0 },
      { x: 100, z: -100 },
    ];

    expect(routeAt(pts, 0)).toEqual({ x: 0, z: 0 });
    expect(routeAt(pts, 1)).toEqual({ x: 100, z: -100 });
    // the stop at the corner: 14 m's worth of time either side of the middle
    expect(routeAt(pts, 0.5)).toEqual({ x: 100, z: 0 });
    expect(routeAt(pts, 0.25).z).toBe(0);
    expect(routeAt(pts, 0.75).x).toBe(100);
  });
});

describe("the quay's yard", () => {
  // a 15 MW set's pieces: a blade rack, a tower's stand, a nacelle on its frame, a monopile on its saddles
  const plan = yardPlan(
    { rack: { x: 118, z: 9 }, stand: { x: 12, z: 12 }, nacelle: { x: 34, z: 13 }, pile: { x: 96, z: 11 } },
    APRON,
  );

  const kinds: StockKind[] = ['blades', 'towers', 'nacelles', 'piles'];

  // the parked crawler cranes, as obstacles
  const cranes: Rect[] = plan.crawlers.map((c) => footprint(c, { x: 15, z: 10 }));

  // Sea Giant's crane at quay x -572, Anvil's at -360 (as berthed on the North Sea map)
  const crane: Record<StockKind, number> = { blades: -572 + 20, towers: -572, nacelles: -572, piles: -360 };

  it('keeps its places apart, on the apron, behind the load-out lane', () => {
    const all = kinds.flatMap((k) => plan.slots[k].map(slotRect));

    for (const [n, a] of all.entries()) {
      expect(a.z1).toBeLessThanOrEqual(-LANE);
      expect(a.x0).toBeGreaterThanOrEqual(APRON.x0);
      expect(a.z0).toBeGreaterThanOrEqual(APRON.z0);

      for (const b of all.slice(n + 1)) expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.z1 <= b.z0 || b.z1 <= a.z0).toBe(true);
    }

    for (const c of cranes)
      for (const a of all) expect(a.x1 <= c.x0 || c.x1 <= a.x0 || a.z1 <= c.z0 || c.z1 <= a.z0).toBe(true);
  });

  it('gives the next piece of each kind a clear run to the quay edge, however full the yard', () => {
    for (const kind of kinds)
      for (let n = 1; n <= SLOTS; n++) {
        const q = plan.slots[kind][n - 1];

        // every other kind full, this kind's pieces before it in place
        const obstacles = [
          ...cranes,
          ...kinds.flatMap((k) => plan.slots[k].filter((_, i) => (k === kind ? i < n - 1 : true)).map(slotRect)),
        ];

        const to = { x: crane[kind], z: -(4.5 + q.half.z + 1.5) };
        const r = planRoute({ from: q.c, to, half: q.half, obstacles, area: plan.area, lane: plan.lane });

        expect(r, `${kind} ${n - 1}`).not.toBeNull();
        expect(square(r ?? []), `${kind} ${n - 1}`).toBe(true);
        expect(routeClear(r ?? [], q.half, obstacles), `${kind} ${n - 1}`).toBe(true);
      }
  });

  it('keeps a piece in the stock no longer than it must: out to the lane, then along it', () => {
    const q = plan.slots.piles[9],
      to = { x: crane.piles, z: -(4.5 + q.half.z + 1.5) };

    const r = planRoute({ from: q.c, to, half: q.half, obstacles: [], area: plan.area, lane: plan.lane }) ?? [];

    expect(r).toHaveLength(3);
    expect(r[1].x).toBeCloseTo(q.c.x);
    expect(r[1].z).toBeGreaterThan(-LANE);
  });

  it('gives a pile landed from the barge a clear run to the front of the stock', () => {
    for (let n = 0; n < SLOTS; n++) {
      const q = plan.slots.piles[n],
        ashore = { x: -91, z: -(4.5 + q.half.z + 1.5) };

      const obstacles = [
        ...cranes,
        ...kinds.flatMap((k) => plan.slots[k].filter((_, i) => (k === 'piles' ? i < n : true)).map(slotRect)),
      ];

      const r = planRoute({ from: ashore, to: q.c, half: q.half, obstacles, area: plan.area, lane: plan.lane });

      expect(r, `pile ${n}`).not.toBeNull();
      expect(routeClear(r ?? [], q.half, obstacles), `pile ${n}`).toBe(true);
    }
  });
});
