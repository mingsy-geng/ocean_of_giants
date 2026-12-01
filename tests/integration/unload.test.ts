// `oog check unload`, for every plugin: unload it (its dependents first), load it again, and the game holds
// the same registries, owner for owner and in the same order, and plays the same run as a game never unloaded.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/game/owf/session/create';
import type { Game } from '../../src/game/owf/session/game';
import exampleFactory from '../../mods/example';
import { oogApi } from '../../src/shell/mod-api';

const exampleSimPlugin = exampleFactory(oogApi).sim?.[0];

import { freshContent } from '../helpers/content';
import { playOut } from '../helpers/campaign';
import { digest } from '../helpers/recordings';
import { summary } from '../../src/game/owf/construct/summary';

const make = (): Game =>
  createSim({
    content: freshContent(['core', '../mods/example']),
    seed: 7,
    rings: 1,
    plugins: exampleSimPlugin ? [exampleSimPlugin] : [],
  });

const run = (g: Game) => {
  playOut(g, 6);
  const S = summary(g);

  return { days: S.days, cost: S.cost, aborts: S.aborts, store: digest(g.store.snapshot()) };
};

describe('every plugin unloads clean', () => {
  const plugins = make().plugins.loaded();

  it('the built-in game is plugins', () => {
    expect(plugins).toEqual(['maritime.core', 'owf.construct', 'owf.operate', 'example']);
  });

  const baseline = run(make());

  for (const id of plugins)
    it(id, () => {
      const g = make();
      const r = g.plugins.checkUnload(id, g.pluginApi());
      expect(r.lost).toEqual([]);
      expect(r.gained).toEqual([]);
      expect(r.same).toBe(true);
      expect(r.gone[r.gone.length - 1]).toBe(id);
      expect(run(g)).toEqual(baseline);
    });

  it('unloading drops what a plugin added and restores what it overrode', () => {
    const g = make();
    const barge = g.reg.roles.get('barge');
    g.plugins.reloadSync(
      {
        id: 'test-mod',
        dependsOn: ['owf.construct'],
        register({ reg }) {
          reg.roles.override('barge', { id: 'barge', plan: () => null }, 'Carrier idles');
          reg.roles.add('tug2', { id: 'tug2', plan: () => null });
        },
      },
      g.pluginApi(),
    );
    expect(g.reg.roles.ownerOf('barge')).toBe('test-mod');
    expect(g.reg.roles.describe().find((e) => e.key === 'barge')?.under).toEqual(['owf.construct']);
    expect(g.plugins.unload('test-mod')).toEqual(['test-mod']);
    expect(g.reg.roles.get('barge')).toBe(barge);
    expect(g.reg.roles.has('tug2')).toBe(false);
  });

  it('unloading the core takes its dependents with it, the furthest first', () => {
    const g = make();
    expect(g.plugins.unload('maritime.core')).toEqual(['example', 'owf.operate', 'owf.construct', 'maritime.core']);
    expect(g.owners.owners()).toEqual(['core']); // (only the game's own: the content's edit command)
  });
});
