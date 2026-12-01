// Manifest v2, version ranges, `$by` arrays and the packs' assets (src/platform/content).
import { describe, expect, it } from 'vitest';
import type { Json } from '../../../src/kernel';
import { assetsOf, manifestOf, order, patch, resolveIn, satisfies } from '../../../src/platform/content';

describe('pack manifests', () => {
  it('reads v1 (dependsOn as ids) and v2 (ranges, api, kind, assets, code) the same way', () => {
    const v1 = manifestOf({ id: 'a', version: '1.0.0', name: 'A', dependsOn: ['core'], files: {} }, 'a/pack.json');
    expect(v1).toMatchObject({ dependsOn: { core: '*' }, api: '*', kind: 'data', assets: {}, code: null });

    const v2 = manifestOf(
      {
        _about: 'a comment',
        id: 'tug',
        version: '1.0.0',
        name: 'Tug',
        api: '^1.0',
        dependsOn: { core: '^1.0' },
        files: { fleet: 'fleet.json' },
        assets: { models: { tug2: { url: 'models/tug2.glb', parts: ['Hull'] } } },
        code: 'dist/index.js',
      },
      'tug/pack.json',
    );

    expect(v2).toMatchObject({ kind: 'code', dependsOn: { core: '^1.0' }, code: 'dist/index.js' });
  });

  it('refuses a manifest with the path of what is wrong, and a pack for another Mod API', () => {
    expect(() => manifestOf({ id: 'Bad Id', version: '1', name: 'X', files: {} }, 'x/pack.json')).toThrow(
      /x\/pack\.json is not a pack manifest: \/id/,
    );
    expect(() => manifestOf({ id: 'x', version: '1', name: 'X', files: 3 }, 'x/pack.json')).toThrow(/\/files/);
    expect(() => manifestOf({ id: 'x', version: '1', name: 'X', api: '^0.9', files: {} }, 'x/pack.json')).toThrow(
      /needs the Mod API \^0\.9; this game has 1\.0\.0/,
    );
  });

  it('orders packs by dependency and checks the versions they ask for', () => {
    const core = manifestOf({ id: 'core', version: '1.0.0', name: 'Core', files: {} }, 'core');
    const ok = manifestOf({ id: 'm', version: '1', name: 'M', dependsOn: { core: '^1.0' }, files: {} }, 'm');
    const old = manifestOf({ id: 'n', version: '1', name: 'N', dependsOn: { core: '^0.5' }, files: {} }, 'n');
    expect(order([ok, core]).map((m) => m.id)).toEqual(['core', 'm']);
    expect(() => order([old, core])).toThrow(/needs 'core' \^0\.5; 'core' is 1\.0\.0/);
  });
});

describe('versions', () => {
  it('reads *, exact, ^, ~ and >=', () => {
    expect(satisfies('0.8.3', '^0.8')).toBe(true);
    expect(satisfies('0.9.0', '^0.8')).toBe(false);
    expect(satisfies('1.4.0', '^1.2')).toBe(true);
    expect(satisfies('2.0.0', '^1.2')).toBe(false);
    expect(satisfies('1.2.9', '~1.2.3')).toBe(true);
    expect(satisfies('1.3.0', '~1.2.3')).toBe(false);
    expect(satisfies('1.0.0', '>=0.9')).toBe(true);
    expect(satisfies('1.0.0', '1.0.0')).toBe(true);
    expect(satisfies('1.0.1', '1.0.0')).toBe(false);
    expect(satisfies('3.1.4', '*')).toBe(true);
  });
});

describe('patches', () => {
  it('merges an array by id: patches, adds and removes items without copying the array', () => {
    const roster: Json[] = [
      { id: 'wtiv', class: 'wtiv', start: 'hire' },
      { id: 'clv', class: 'clv' },
      { id: 'tow', class: 'tow' },
    ];

    const out = patch(roster, {
      $by: 'id',
      items: [
        { id: 'clv', start: 'call' },
        { id: 'tug2', class: 'tug' },
        { id: 'tow', $delete: true },
      ],
    });

    expect(out).toEqual([
      { id: 'wtiv', class: 'wtiv', start: 'hire' },
      { id: 'clv', class: 'clv', start: 'call' },
      { id: 'tug2', class: 'tug' },
    ]);
    expect(roster).toHaveLength(3); // the base is untouched
    expect(patch({ fleet: { roster } }, { fleet: { roster: { $by: 'id', items: [{ id: 'x' }] } } })).toEqual({
      fleet: { roster: [...roster, { id: 'x' }] },
    });
  });
});

describe('assets', () => {
  it('resolves urls from each pack’s folder, the later pack winning a key', () => {
    expect(resolveIn('data/core', '../../models/turbine-15mw.glb')).toBe('models/turbine-15mw.glb');

    const core = manifestOf(
      { id: 'core', version: '1', name: 'C', files: {}, assets: { models: { tug: { url: '../../models/tug.glb' } } } },
      'c',
    );

    const mod = manifestOf(
      {
        id: 'm',
        version: '1',
        name: 'M',
        dependsOn: ['core'],
        files: {},
        assets: { models: { tug: { url: 'tug-big.glb' }, crane: { url: 'crane.glb' } } },
      },
      'm',
    );

    expect(
      assetsOf([
        { manifest: core, folder: 'data/core' },
        { manifest: mod, folder: 'mods/m' },
      ]),
    ).toEqual({ models: { tug: { url: 'mods/m/tug-big.glb' }, crane: { url: 'mods/m/crane.glb' } } });
  });
});
