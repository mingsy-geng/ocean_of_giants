// The main menu's pre-designed farms (public/data/farms, written by tools/farms.ts): each is a build pack the
// 3D game can build (its turbines and strings as sites and cables) and then run, and the menu's index names them all.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { freshContent } from '../../helpers/content';
import { createSim } from '../../../src/game/owf/session/create';
import { CABLE, SITE } from '../../../src/libs/maritime/components';
import { addPackScenarios, PACK_SCENARIOS, type BuildPack } from '../../../src/game/owf/develop';

const FARMS = new URL('../../../public/data/farms/', import.meta.url);

const read = (name: string): string => readFileSync(new URL(name, FARMS), 'utf8');

interface FarmIndex {
  farms: { id: string; name: string; facts: string }[];
}

// SAFETY: tools/farms.ts writes the index in this shape; the tests below read every field they use
const index = JSON.parse(read('index.json')) as FarmIndex;

describe('the pre-designed farms', () => {
  it('lists three farms, each with a pack', () => {
    expect(index.farms.map((f) => f.id)).toEqual(['tight', 'windward', 'harmony']);
  });

  for (const f of index.farms)
    it(`${f.name} builds and runs its own layout`, () => {
      // SAFETY: tools/farms.ts writes buildPack()'s result as it is; the scenarios built from it are checked below
      const pack = JSON.parse(read(`${f.id}.json`)) as BuildPack,
        content = freshContent();

      expect(pack.v).toBe(1);
      expect(pack.strike).toBeGreaterThan(0);
      expect(f.facts).toContain(`${pack.turbines.length} × ${pack.model.rated} MW`);
      addPackScenarios(content, pack);

      for (const id of Object.values(PACK_SCENARIOS)) {
        const g = createSim({ content, scenario: id, seed: 7 }),
          sites = g.store.all(SITE).filter((s) => !s.station),
          cables = g.store.all(CABLE).filter((c) => !c.export);

        expect(sites.length).toBe(pack.turbines.length);
        expect(cables.length).toBe(pack.turbines.length);
      }
    });
});
