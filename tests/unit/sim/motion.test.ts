// A vessel on her route: she passes each waypoint and keeps on, even when the leg after it has come too close to
// something since it was drawn (a vessel parked beside it): she must not overshoot it and come back round for it.
import { describe, expect, it } from 'vitest';
import { Game } from '../../../src/game/owf/session/game';
import { VESSEL } from '../../../src/libs/maritime/components';
import { coreContent } from '../../helpers/content';

describe('a vessel on her route', () => {
  it('passes a waypoint whose next leg a parked vessel has come beside, and arrives', () => {
    const g = new Game({ content: coreContent(), seed: 7, rings: 3 }),
      a = g.store.req('fpv', VESSEL); // (Rockfall: her hull, 88 m, wider than the route's 80 m margin)

    // a corner in open water between the harbour and the farm, and a vessel parked 60 m off the second leg
    const p0 = { x: -6000, z: 7600 },
      wp = { x: -5000, z: 6800 },
      p1 = { x: -4000, z: 7400 };

    const mid = { x: (wp.x + p1.x) / 2, z: (wp.z + p1.z) / 2 },
      L = Math.hypot(p1.x - wp.x, p1.z - wp.z),
      n = { x: -(p1.z - wp.z) / L, z: (p1.x - wp.x) / L },
      r = 40;

    g.nav.setStructures([...g.nav.structures, { x: mid.x + n.x * (r + 60), z: mid.z + n.z * (r + 60), r }]);
    expect(g.nav.lineFree(wp, p1, { draft: 0, clearance: 80 })).toBe(false);

    Object.assign(a, {
      hidden: false,
      alongside: null,
      dockTo: null,
      pos: { ...p0 },
      heading: Math.atan2(-(wp.z - p0.z), wp.x - p0.x),
      v: 0,
      hold: 0,
      path: [p0, wp, p1],
      wp: 1,
      goal: { ...p1 },
      state: 'underway',
    });

    // (the corner turns her about 70°: one that overshoots it and comes back for the waypoint turns far more)
    let turned = 0,
      h = a.heading;

    for (let k = 0; k < 120 && a.path; k++) {
      g.advance(1 / 60);
      turned += Math.abs(Math.atan2(Math.sin(a.heading - h), Math.cos(a.heading - h)));
      h = a.heading;
    }

    expect(a.path).toBeNull();
    expect(Math.hypot(a.pos.x - p1.x, a.pos.z - p1.z)).toBeLessThan(60);
    expect(turned).toBeLessThan((100 * Math.PI) / 180);
  });
});
