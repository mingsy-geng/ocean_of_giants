// Where a dragged handle snaps: another handle near it, a square grid, the hex grid's centres, or the
// nearest depth contour.
import { describe, expect, it } from 'vitest';
import { snap } from '../../../src/editor/map-handles';
import { axialToWorld, worldToAxial } from '../../../src/libs/maritime/env/hex';

describe('snapping', () => {
  it('goes to a handle near it first, else to the grid', () => {
    expect(snap({ x: 103, z: 48 }, { grid: 50, points: [{ x: 110, z: 50 }], near: 10 })).toEqual({ x: 110, z: 50 });
    expect(snap({ x: 103, z: 48 }, { grid: 50 })).toEqual({ x: 100, z: 50 });
    expect(snap({ x: 103, z: 48 }, {})).toEqual({ x: 103, z: 48 });
  });

  it('goes to the centre of the hex it is in', () => {
    const size = 400,
      at = snap({ x: 910, z: -655 }, { hex: size }),
      a = worldToAxial(910, -655, size);

    expect(at).toEqual(axialToWorld(a.q, a.r, size));
    expect(Math.hypot(at.x - 910, at.z + 655)).toBeLessThan(size);
  });

  it('goes onto the nearest depth contour, along the slope', () => {
    // a sea deepening eastward, 1 m in 40: the 20 m contour is at x = 800
    const depthAt = (x: number): number => x / 40,
      at = snap({ x: 790, z: 120 }, { contour: { step: 5, depthAt } });

    expect(at.x).toBeCloseTo(800, 0);
    expect(at.z).toBeCloseTo(120, 0);

    // (flat: no contour to go to, so it stays)
    expect(snap({ x: 3, z: 4 }, { contour: { step: 5, depthAt: () => 12.3 } })).toEqual({ x: 3, z: 4 });
  });
});
