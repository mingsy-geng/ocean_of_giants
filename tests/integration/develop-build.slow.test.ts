// The build pack's campaign, played out: the careful developer's own farm (29 turbines of 18 MW), on its ground
// with nothing seen by a CPT (so the hard ground's refusals come), under the fishers' and the porpoises' conditions.
// The farm is finished; the refusals cost their drilling; no array cable is laid in the fishers' season.
import { describe, expect, it } from 'vitest';
import { freshContent } from '../helpers/content';
import { careful } from '../helpers/develop';
import { playOut } from '../helpers/campaign';
import { createSim } from '../../src/game/owf/session/create';
import { CABLE } from '../../src/libs/maritime/components';
import { LOG } from '../../src/libs/maritime/journal';
import { books } from '../../src/game/owf/construct/helpers';
import { turbineSites } from '../../src/game/owf/queries';
import { CABLE_SEASON, PACK_SCENARIOS, addPackScenarios, buildPack, devCommand } from '../../src/game/owf/develop';

describe('the build pack’s campaign', () => {
  it('builds the player’s farm to the end, through its refusals and its conditions', () => {
    const G = careful(7, 'kindest', 2).G;

    devCommand(G, { type: 'fid', choice: 'go', pkg: null });

    const full = buildPack(G),
      pack = {
        ...full,
        turbines: full.turbines.map((t) => ({ ...t, surveyed: false })),
        curtain: true,
        cableSeason: true,
      },
      content = freshContent();

    addPackScenarios(content, pack);
    const g = createSim({ content, scenario: PACK_SCENARIOS.build, seed: 7 });

    const laidIn = () =>
      g.store
        .all(CABLE)
        .filter((c) => !c.export)
        .reduce((a, c) => a + c.laid, 0);

    let blockedLaying = 0,
      last = laidIn();

    // play it out, watching the array cables through the fishers' season
    while (g.t < 420 * 24 && !books(g).done) {
      playOut(g, g.t / 24 + 1);

      const day = Math.floor((g.t + 6) / 24) + 1,
        now = laidIn();

      if (day > CABLE_SEASON[0] + 1 && day < CABLE_SEASON[1] && now > last + 1e-6) blockedLaying++;
      last = now;
    }

    expect(books(g).done).toBe(true);
    expect(turbineSites(g).filter((s) => s.live).length).toBe(pack.turbines.length);
    expect(blockedLaying).toBe(0);
    const refusals = g.store.resource(LOG).filter((e) => e.text.includes('refused'));

    expect(refusals.length).toBe(turbineSites(g).filter((s) => s.refusal && !s.jacket).length);
  });
});
