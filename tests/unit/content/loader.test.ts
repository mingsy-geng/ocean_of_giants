import { lookup, type Json } from '../../../src/kernel';
import { describe, expect, it } from 'vitest';
import { loadPacksSync, order, patch } from '../../../src/game/owf/content';
import { manifestOf } from '../../../src/platform/content';
import { coreContent, readData } from '../../helpers/content';

describe('content packs', () => {
  it('loads the core pack: rules, fleet, species, captains, the map and the scenario', () => {
    const c = coreContent();
    expect(c.packs.map((p) => p.id)).toEqual(['core']);
    expect(c.rules.limits.lift_blade).toEqual({ wind: 10 });
    expect(c.fleet.roster.map((v) => v.id)).toEqual([
      'wtiv',
      'fiv',
      'ahts',
      'clv',
      'survey',
      'barge',
      'sov',
      'ctv1',
      'ctv2',
      'tpj',
      'sscv',
      'fpv',
      'tsv',
      'eclv',
      'crew',
      'tow',
    ]);

    for (const v of c.fleet.roster) {
      expect(c.fleet.classes[v.class], v.id).toBeDefined();
      expect(c.fleet.roles[v.role], v.id).toBeDefined();

      if (v.id !== 'tow') expect(c.rules.vessels[v.id], v.id).toBeDefined();
    }

    expect(Object.keys(c.species)).toContain('porpoise');
    expect(c.captains.wtiv?.name).toBe('Captain Ingrid Vos');
    expect(c.scenarios['whole-farm']?.map).toBe('north-sea-east');
  });

  it('patches: objects merge, values replace, $replace and $delete', () => {
    expect(patch({ a: { x: 1, y: 2 }, b: [1, 2], c: 3 }, { a: { y: 5 }, b: [9], c: '$delete' })).toEqual({
      a: { x: 1, y: 5 },
      b: [9],
    });
    expect(patch({ a: { x: 1, y: 2 } }, { a: { $replace: true, z: 1 } })).toEqual({ a: { z: 1 } });
  });

  it('orders packs after their dependencies and applies a mod over the core', () => {
    const mod = {
      'mod/pack.json': {
        id: 'mod',
        version: '1',
        name: 'Mod',
        dependsOn: ['core'],
        files: { rules: 'r.json', maps: { 'north-sea-east': 'm1.json' }, tech: 'tech.json' },
      },
      'mod/r.json': { limits: { lift_blade: { wind: 12 } } },
      'mod/m1.json': { name: 'The East Front, wider' },
      'mod/tech.json': { tree: ['a'] },
    } satisfies Record<string, Json>;

    const c = loadPacksSync((p) => lookup(mod, p) ?? readData(p), '', ['mod', 'core']);
    expect(c.packs.map((p) => p.id)).toEqual(['core', 'mod']);
    expect(c.rules.limits.lift_blade).toEqual({ wind: 12 });
    expect(c.maps['north-sea-east']?.name).toBe('The East Front, wider');
    expect(c.maps['north-sea-east']?.harbour).toEqual(coreContent().maps['north-sea-east']?.harbour);
    expect(c.extra.tech).toEqual({ tree: ['a'] });
    const bad = [manifestOf({ id: 'a', version: '1', name: 'A', dependsOn: ['b'], files: {} }, 'a/pack.json')];
    expect(() => order(bad)).toThrow(/needs 'b'/);
  });

  // Every table is checked against its schema as its pack loads.
  it('refuses a pack whose data is wrong, naming the pack, its file and the path', () => {
    const mod = {
      'mod/pack.json': { id: 'mod', version: '1', name: 'Mod', dependsOn: ['core'], files: { rules: 'r.json' } },
      'mod/r.json': { limits: { lift_blade: { wind: 'strong' } } },
    } satisfies Record<string, Json>;

    expect(() => loadPacksSync((p) => lookup(mod, p) ?? readData(p), '', ['core', 'mod'])).toThrow(
      /content pack mod \(r\.json\): rules \/limits\/lift_blade\/wind: Expected number/,
    );
  });

  // the editors' workspace saves the `extra` table whole (the Look and Narrative tabs edit it)
  it('loads a pack that writes the extra table itself', () => {
    const mod = {
      'mod/pack.json': {
        id: 'mod',
        version: '1',
        name: 'Mod',
        dependsOn: ['core'],
        files: { extra: 'extra.json', tech: 'tech.json' },
      },
      'mod/tech.json': { tree: ['a'] },
      'mod/extra.json': { theme: { ink: '#123456' } },
    } satisfies Record<string, Json>;

    const c = loadPacksSync((p) => lookup(mod, p) ?? readData(p), '', ['core', 'mod']);

    expect(c.extra.theme).toEqual({ ink: '#123456' });
    expect(c.extra.tech).toEqual({ tree: ['a'] });
    expect('extra' in c.extra).toBe(false);
  });
});
