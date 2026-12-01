// The example mod loads like a player's would (?mods=example): its pack patches the core rules and adds a theme, its
// sim plugin adds a system with its own saved state, and a save records the mod so a load can bring it back.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPacksSync } from '../../../src/game/owf/content';
import { fromJSON, isJsonObject, resource } from '../../../src/kernel';
import { createSim } from '../../../src/game/owf/session/create';
import { restoreGame, snapshotGame } from '../../../src/game/owf/session/save';
import exampleFactory, { type GoodWeather } from '../../../mods/example/index';
import { oogApi } from '../../../src/shell/mod-api';

// the mod's code is a factory given the API; its resource is found by its key
const exampleSimPlugin = exampleFactory(oogApi).sim?.[0] ?? { id: 'none', register: () => undefined };
const GOOD_WEATHER = resource<GoodWeather>('example.goodWeather');

import { coreContent } from '../../helpers/content';

const PUBLIC = new URL('../../../public/', import.meta.url);

const read = (p: string) => fromJSON(readFileSync(new URL(p, PUBLIC), 'utf8'));

const withMod = () => loadPacksSync(read, '', ['data/core', 'mods/example']);

describe('the example mod', () => {
  it('patches the tow limit, keeps the rest of the rules, and brings a theme', () => {
    const core = coreContent(),
      c = withMod();

    expect(core.rules.limits.tow.hs).toBe(2.5);
    expect(c.rules.limits.tow.hs).toBe(3);
    expect(c.rules.limits.lift_blade).toEqual(core.rules.limits.lift_blade);
    expect(c.packs.map((p) => p.id)).toEqual(['core', 'example']);
    const theme = c.extra.theme;

    expect(isJsonObject(theme) && theme.paper).toMatch(/^#/);
  });

  it('adds a system whose state is saved and comes back on load', () => {
    const g = createSim({ content: withMod(), seed: 7, rings: 1, plugins: [exampleSimPlugin] });
    g.advance(48);
    const r = g.store.resource(GOOD_WEATHER);
    expect(r.hours).toBeCloseTo(48, 6);
    expect(r.good).toBeGreaterThan(0);
    expect(r.good).toBeLessThanOrEqual(r.hours);
    const save = snapshotGame(g, {}, '', ['example']);
    expect(save.plugins).toEqual(['example']);
    const h = restoreGame(withMod(), save, [exampleSimPlugin]);
    expect(h.store.resource(GOOD_WEATHER)).toEqual(r);
    g.advance(12);
    h.advance(12);
    expect(h.store.resource(GOOD_WEATHER)).toEqual(g.store.resource(GOOD_WEATHER));
  });
});
