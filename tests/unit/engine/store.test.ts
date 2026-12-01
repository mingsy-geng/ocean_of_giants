import { describe, expect, it } from 'vitest';
import { Store, component, isString, resource, rle, unrle } from '../../../src/kernel';

interface Pos {
  x: number;
  z: number;
}

const POS = component<Pos>('pos');

const TAG = component<{ name: string }>('tag');

const CLOCK = resource<{ t: number }>('clock', () => ({ t: 0 }));

const GRID = resource<Uint8Array>('grid', () => new Uint8Array(1000), {
  codec: { encode: (g) => rle(g), decode: (d) => unrle(isString(d) ? d : '', new Uint8Array(1000)) },
});

const CACHE = resource<{ n: number }>('cache', () => ({ n: 1 }), { transient: true });

describe('Store', () => {
  it('iterates components in spawn order, whatever order they were set in', () => {
    const s = new Store();

    for (const id of ['c', 'a', 'b']) s.spawn(id);
    s.set('b', POS, { x: 2, z: 0 });
    s.set('c', POS, { x: 3, z: 0 });
    s.set('a', POS, { x: 1, z: 0 });
    expect(s.ids(POS)).toEqual(['c', 'a', 'b']);
    expect(s.all(POS).map((p) => p.x)).toEqual([3, 1, 2]);
  });

  it('gets, requires, removes and despawns', () => {
    const s = new Store();
    s.spawn('a');
    s.set('a', TAG, { name: 'A' });
    expect(s.get('a', TAG)?.name).toBe('A');
    expect(() => s.req('a', POS)).toThrow(/no 'pos'/);
    s.remove('a', TAG);
    expect(s.has('a', TAG)).toBe(false);
    s.set('a', POS, { x: 0, z: 0 });
    s.despawn('a');
    expect(s.exists('a')).toBe(false);
    expect(s.all(POS)).toEqual([]);
    expect(() => s.set('zz', POS, { x: 0, z: 0 })).toThrow(/no entity/);
  });

  it('refuses duplicate entities', () => {
    const s = new Store();
    s.spawn('a');
    expect(() => s.spawn('a')).toThrow(/already exists/);
  });

  it('creates resources from their init, and snapshots and restores everything exactly', () => {
    const s = new Store();
    s.resource(CLOCK).t = 12.5;
    const g = s.resource(GRID);
    g.fill(255, 100, 400);
    s.resource(CACHE).n = 99;

    for (const id of ['x', 'y']) s.spawn(id);
    s.set('y', POS, { x: 5, z: 6 });
    s.set('x', POS, { x: 7, z: 8 });
    s.set('x', TAG, { name: 'X' });
    // SAFETY: a snapshot is plain data, so it comes back through JSON as it went (this test checks it does).
    const snap = JSON.parse(JSON.stringify(s.snapshot())) as ReturnType<Store['snapshot']>;
    expect(snap.resources).not.toHaveProperty('cache');

    const r = new Store();
    r.resource(CACHE).n = 2;
    r.setResource(GRID, new Uint8Array(1000));
    r.restore(snap, [GRID]);
    expect(r.resource(CLOCK).t).toBe(12.5);
    expect(Array.from(r.resource(GRID))).toEqual(Array.from(g));
    expect(r.resource(CACHE).n).toBe(2);
    expect(r.ids(POS)).toEqual(['x', 'y']);
    expect(r.req('x', TAG).name).toBe('X');
    // the copy is deep: changing the original does not reach it
    s.req('x', POS).x = -1;
    expect(r.req('x', POS).x).toBe(7);
  });

  it('drops resources the snapshot does not have', () => {
    const s = new Store();
    s.resource(CLOCK);
    const snap = s.snapshot();
    const r = new Store();
    r.setResource(resource<number>('stale'), 3);
    r.restore(snap);
    expect(r.hasResource(resource<number>('stale'))).toBe(false);
  });
});
