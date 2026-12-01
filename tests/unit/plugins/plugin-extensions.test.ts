// What plugins add beyond the sim's registries: a command of their own (`plugin.command`, its arguments
// checked, logged and replayed), views and lenses in the 3D world (kept in step with their registries as plugins
// come and go), a skin from a mod (`mod:<id>`) and an experience from one (`<mod>:<id>`).
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Type } from '@sinclair/typebox';
import { Owners, fromJSON, resource, type Json } from '../../../src/kernel';
import { createSim } from '../../../src/game/owf/session/create';
import { replayGame } from '../../../src/game/owf/session/replay';
import { experienceUrl } from '../../../src/platform/content';
import { PluginViews, renderRegistries, type ViewDef } from '../../../src/present/render/registries';
import { loadSkin } from '../../../src/present/theme/skin';
import type { SimContext } from '../../../src/libs/maritime/context';
import type { SimPlugin } from '../../../src/game/owf/session/game';
import { freshContent } from '../../helpers/content';

const COUNT = resource('test.count', () => ({ n: 0 }));

const counter: SimPlugin = {
  id: 'test.counter',
  register({ reg }) {
    reg.commands.add('test.add', {
      args: Type.Object({ by: Type.Number() }),
      doc: 'Add to the count.',
      run(ctx, args) {
        // SAFETY: plugin.command checked the arguments against this command's schema ({ by: number }) before it ran
        const by = (args as { by: number }).by;
        ctx.store.resource(COUNT).n += by;

        return { ok: true };
      },
    });
  },
};

describe("plugins' own commands", () => {
  it('runs one by name, checks its arguments, and replays it', () => {
    const opts = { content: freshContent(), scenario: 'whole-farm', seed: 7, rings: 1, plugins: [counter] };
    const g = createSim(opts);

    expect(g.dispatchJson('plugin.command', { name: 'test.add', args: { by: 3 } })).toMatchObject({ ok: true });
    expect(g.dispatchJson('plugin.command', { name: 'test.add', args: { by: 'x' } })).toMatchObject({ ok: false });
    expect(g.dispatchJson('plugin.command', { name: 'nope' })).toMatchObject({ ok: false });
    g.advance(1);
    expect(g.store.resource(COUNT).n).toBe(3);

    const r = replayGame({ ...opts, content: freshContent(), plugins: [counter] }, g.log.entries);
    expect(r.store.resource(COUNT).n).toBe(3);
  });
});

describe('views and lenses from plugins', () => {
  it('makes, swaps and disposes them as their registries change, and shows a lens only while it is on', () => {
    const R = renderRegistries(new Owners()),
      scene = new THREE.Object3D(),
      views = new PluginViews(R, scene),
      made: string[] = [],
      gone: string[] = [];

    const def = (name: string): ViewDef => ({
      make(s) {
        const o = new THREE.Object3D();
        o.name = name;
        s.add(o);
        made.push(name);

        return {
          update: () => undefined,
          dispose: () => {
            s.remove(o);
            gone.push(name);
          },
        };
      },
    });

    // SAFETY: the test's views read nothing of the sim's context
    const ctx = {} as SimContext;

    R.views.add('buoys', def('buoys'));
    R.lenses.add('rings', { label: 'Rings', view: def('rings') });
    views.update(0.1, ctx);
    expect(scene.children.map((c) => c.name)).toEqual(['buoys']);

    views.lenses.add('rings');
    views.update(0.1, ctx);
    expect(scene.children.map((c) => c.name)).toEqual(['buoys', 'rings']);

    R.views.override('buoys', def('buoys2'));
    views.update(0.1, ctx);
    expect(made).toEqual(['buoys', 'rings', 'buoys2']);
    expect(gone).toEqual(['buoys']);

    views.lenses.delete('rings');
    views.dispose();
    expect(scene.children).toEqual([]);
  });
});

describe('skins and experiences from mods', () => {
  it("wears a mod's skin over the one it extends", async () => {
    const files = new Map<string, Json>([
      [
        'mods/dusk/pack.json',
        {
          id: 'dusk',
          version: '0.1.0',
          name: 'Dusk',
          api: '^1.0',
          kind: 'skin',
          dependsOn: { core: '^1.0' },
          files: { skin: 'skin.json' },
        },
      ],
      ['mods/dusk/skin.json', { extends: 'paper', tokens: { ink: '#101010' } }],
    ]);

    const read = (url: string): Promise<Json> =>
      Promise.resolve(
        files.get(url) ?? fromJSON(readFileSync(new URL(`../../../public/${url}`, import.meta.url), 'utf8')),
      );

    const skin = await loadSkin(read, 'data/skins', 'mod:dusk');
    expect(skin.id).toBe('dusk');
    expect(skin.tokens.ink).toBe('#101010');
  });

  it("finds a mod's experience by <mod>:<id>", () => {
    expect(experienceUrl('turbine-demo')).toBe('data/experiences/turbine-demo.json');
    expect(experienceUrl('tour-pack:night')).toBe('mods/tour-pack/experiences/night.json');
    expect(() => experienceUrl('../x')).toThrow();
  });
});
