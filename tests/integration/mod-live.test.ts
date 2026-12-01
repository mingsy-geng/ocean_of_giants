// A mod loaded live, in the sim: with the game running, example-tug (a vessel class, a role, a
// panel and a model) loads; its numbers and its code change while the game keeps its state; unloaded, the game is as
// it was: the same registries, the same run from the same seed. (The page's part, the panel and the model, is checked
// in the browser.)
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fromJSON, isString, type Json } from '../../src/kernel';
import { manifestOf } from '../../src/platform/content';
import { createSim } from '../../src/game/owf/session/create';
import type { Game } from '../../src/game/owf/session/game';
import { oogApi } from '../../src/shell/mod-api';
import { patchInPack, patchOut } from '../../src/shell/mod-manager';
import { autopilot } from '../../src/game/owf/session/autopilot';
import { CREW, VESSEL } from '../../src/libs/maritime/components';
import exampleTug from '../../mods/example-tug';
import { freshContent } from '../helpers/content';
import { digest } from '../helpers/recordings';

const DIR = new URL('../../public/mods/example-tug/', import.meta.url);
const read = (f: string): Json => fromJSON(readFileSync(new URL(f, DIR), 'utf8'));

/** The mod manager's load, in Node: the pack's data as revisions, its code's plugins registered. */
function load(g: Game, factory = exampleTug) {
  const manifest = manifestOf(read('pack.json'), 'example-tug/pack.json');

  const data = new Map(
    Object.entries(manifest.files).flatMap(([k, f]) => (isString(f) ? [[k, read(f)] as const] : [])),
  );

  const before = patchInPack(g.revisions, manifest, data, 'mods/example-tug');
  const sim = factory(oogApi).sim ?? [];

  for (const p of sim) g.plugins.reloadSync(p, g.pluginApi());

  return () => {
    for (const p of sim) g.plugins.unload(p.id);
    patchOut(g.revisions, before, 'example-tug');
  };
}

const play = (g: Game, hours: number) => {
  const end = g.t + hours;

  while (g.t < end) {
    autopilot(g, 0.6);
    g.advance(0.25);
  }
};

describe('example-tug, live', () => {
  it('loads into a running game: her class, her role, her vessel and crew, her model asset', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 });
    play(g, 6);
    load(g);
    expect(g.reg.roles.ownerOf('tug2')).toBe('example-tug');
    expect(g.cls(g.store.req('tug2', VESSEL)).label).toBe('Harbour tug');
    expect(g.content.assets.models?.tug2?.url).toBe('models/vessel-ahts.glb');
    play(g, 12);
    expect(g.store.req('tug2', CREW).plan.map((s) => s.id)).toContain('standby');
  });

  it('takes new numbers and new code while the game keeps its state', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 });
    load(g);
    play(g, 8);

    const t = g.t,
      at = { ...g.store.req('tug2', VESSEL).pos };

    // her numbers: tug.json's stand-by, as the manager's reload would patch it
    g.dispatchJson('content.patch', { key: 'extra', ops: [{ op: 'replace', path: '/tug/standby_h', value: 1 }] });
    // her code: a new version of the factory, swapped in
    g.plugins.reloadSync(
      {
        ...(exampleTug(oogApi).sim?.[0] ?? { id: 'none', register: () => undefined }),
        id: 'example-tug',
      },
      g.pluginApi(),
    );
    expect(g.t).toBe(t);
    expect(g.store.req('tug2', VESSEL).pos).toEqual(at);
    play(g, 16);
    expect(g.store.req('tug2', CREW).plan.some((s) => s.label === 'standing by for 1 h')).toBe(true);
  });

  it('unloaded, leaves the game as it was: the same registries, and the same run from the same seed', () => {
    const fresh = createSim({ content: freshContent(), seed: 7, rings: 1 });
    const before = fresh.owners.describe();
    play(fresh, 24);

    const g = createSim({ content: freshContent(), seed: 7, rings: 1 });
    const unload = load(g);
    expect(g.store.exists('tug2')).toBe(true);
    unload();
    expect(g.store.exists('tug2')).toBe(false);
    expect(g.owners.describe()).toEqual(before);
    play(g, 24);
    expect(digest(g.store.snapshot())).toBe(digest(fresh.store.snapshot()));
  });
});
