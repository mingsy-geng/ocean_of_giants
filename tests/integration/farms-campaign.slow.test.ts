// The main menu's tightest farm, built to the end: the Tight Grid's turbines stand 265 drawn metres apart (the
// map's own are 420), so the vessels sail it with a smaller clearance (the scenario's navClearance) and the jack-up
// still finds its way between the built turbines. Before that, Sea Giant was walled in at 20 of 36.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { freshContent } from '../helpers/content';
import { playOut } from '../helpers/campaign';
import { createSim } from '../../src/game/owf/session/create';
import { books } from '../../src/game/owf/construct/helpers';
import { turbineSites } from '../../src/game/owf/queries';
import { PACK_SCENARIOS, addPackScenarios, type BuildPack } from '../../src/game/owf/develop';

describe('the Tight Grid’s campaign', () => {
  it('builds every turbine', () => {
    // SAFETY: tools/farms.ts writes buildPack()'s result as it is (tests/unit/sim/farms.test.ts checks it builds)
    const pack = JSON.parse(
        readFileSync(new URL('../../public/data/farms/tight.json', import.meta.url), 'utf8'),
      ) as BuildPack,
      content = freshContent();

    addPackScenarios(content, pack);
    expect(content.scenarios[PACK_SCENARIOS.build].navClearance).toBeLessThan(1);
    const g = createSim({ content, scenario: PACK_SCENARIOS.build, seed: 7 });

    while (g.t < 300 * 24 && !books(g).done) playOut(g, g.t / 24 + 5);

    expect(books(g).done).toBe(true);
    expect(turbineSites(g).filter((s) => s.live).length).toBe(pack.turbines.length);
  }, 900_000);
});
