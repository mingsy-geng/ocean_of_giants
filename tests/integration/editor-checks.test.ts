// The game holds an edit to what it can sail: a map edit that makes a new error (the coast run back on itself,
// the bounds inside out, a seabed it can't build, two berths of one name) or takes away a berth a vessel is named to,
// a fleet edit that takes away a class a vessel sails as, is refused whole, before anything changes; and a vessel
// under way on a route a new breakwater closes is routed again.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/game/owf/session/create';
import { EditHistory, type Edit, type EditResult } from '../../src/editor/history';
import { MapGeometry } from '../../src/libs/maritime/map';
import { VESSEL } from '../../src/libs/maritime/components';
import { freshContent } from '../helpers/content';
import type { PatchOp } from '../../src/platform/content';
import type { Json } from '../../src/kernel';

type Game = ReturnType<typeof createSim>;

const T = 'maps/north-sea-east';

const apply = (g: Game, ops: PatchOp[], target = T) =>
  g.commands.dispatch('edit.apply', { target, ops, label: 'an edit', by: 'test' });

const historyOf = (g: Game): EditHistory =>
  new EditHistory((e: Edit): EditResult => {
    const r = g.commands.dispatch('edit.apply', { target: e.target, ops: e.ops, label: e.label, by: e.by });

    return r.ok && r.inverse && r.revision !== undefined
      ? { ok: true, inverse: r.inverse, revision: r.revision }
      : { ok: false, why: r.why ?? '' };
  });

describe('a map edit the game cannot sail', () => {
  it('is refused before anything changes: the content, the seabed and the history as they were', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 }),
      before = JSON.stringify(g.content.maps['north-sea-east']),
      { bathy, nav } = g;

    const refused: [string, PatchOp[]][] = [
      ['a seabed cell of nothing', [{ op: 'replace', path: '/bathymetry/cell', value: 0 }]],
      ['a seabed cell below nothing', [{ op: 'replace', path: '/bathymetry/cell', value: -100 }]],
      ['a seabed grid too fine to hold', [{ op: 'replace', path: '/bathymetry/cell', value: 1 }]],
      ['the bounds inside out', [{ op: 'replace', path: '/bounds/x0', value: 999_999 }]],
      ['no coast', [{ op: 'replace', path: '/coastLocal', value: [] }]],
      ['a coast closed by more points than it has', [{ op: 'replace', path: '/coastClosure', value: 999 }]],
      ['a coast run back on itself', [{ op: 'replace', path: '/coastLocal/3/0', value: -999_999 }]],
      ['two berths of one name', [{ op: 'replace', path: '/berths/1/id', value: 'A' }]],
      ['an island of no size', [{ op: 'replace', path: '/island/r', value: -50 }]],
      ['a harbour above the sea', [{ op: 'replace', path: '/harbour/depth', value: -5 }]],
      ['a pointer with an empty index', [{ op: 'replace', path: '/berths//lx', value: 5 }]],
      ['a pointer from no /', [{ op: 'replace', path: 'berths/0/lx', value: 5 }]],
    ];

    for (const [what, ops] of refused) {
      const r = apply(g, ops);

      expect(r.ok, what).toBe(false);
      expect(JSON.stringify(g.content.maps['north-sea-east']), what).toBe(before);
    }

    expect(g.bathy).toBe(bathy);
    expect(g.nav).toBe(nav);
    // (and a good edit after them goes through, and rebuilds)
    expect(apply(g, [{ op: 'replace', path: '/island/r', value: 600 }]).ok).toBe(true);
    expect(g.map.island.r).toBe(600);
  });

  it("won't take away a berth a vessel is named to (where she starts, where she lies), or a class one sails as", () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 }),
      i = g.map.def.berths.findIndex((b) => b.id === 'A');

    const r = apply(g, [{ op: 'remove', path: `/berths/${i}` }]);

    expect(r.ok).toBe(false);
    expect(r.why).toMatch(/berth A/);
    expect(g.map.berths.A).toBeDefined();
    expect(apply(g, [{ op: 'replace', path: `/berths/${i}/id`, value: 'Q' }]).ok).toBe(false);
    // (the roster naming a berth the map has not, nor)
    expect(apply(g, [{ op: 'replace', path: '/roster/0/start', value: { berth: 'nowhere' } }], 'fleet').ok).toBe(false);
    // a class: the one Atlas sails as stays; a speed below nothing is no speed
    const atlas = g.content.fleet.roster.find((v) => v.id === 'wtiv')?.class ?? '';

    expect(apply(g, [{ op: 'remove', path: `/classes/${atlas}` }], 'fleet').ok).toBe(false);
    expect(apply(g, [{ op: 'replace', path: `/classes/${atlas}/speed`, value: -50 }], 'fleet').ok).toBe(false);
    expect(g.cls(g.store.req('wtiv', VESSEL)).speed).toBeGreaterThan(0);
  });

  it("refuses the editor's undo after the same place was changed past its history (content.patch)", () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 }),
      H = historyOf(g),
      was = g.map.def.berths[0];

    H.edit({
      target: T,
      ops: [{ op: 'replace', path: '/berths/0/lx', value: was.lx + 111 }],
      label: 'move',
      by: 'designer',
    });
    const berth: Json = { ...was, id: 'Z', lx: was.lx - 40 };

    expect(
      g.commands.dispatch('content.patch', {
        key: 'maps',
        ops: [{ op: 'add', path: '/north-sea-east/berths/0', value: berth }],
      }).ok,
    ).toBe(true);
    expect(H.undo()?.ok).toBe(false);
    expect(g.map.def.berths[0]).toMatchObject({ id: 'Z', lx: was.lx - 40 });
    expect(g.map.def.berths[1]).toMatchObject({ id: was.id, lx: was.lx + 111 });
  });
});

describe('the coast', () => {
  it('has a place at every x, two of its points in one place or not', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 }),
      def = structuredClone(g.map.def);

    def.coastLocal[1] = [...def.coastLocal[0]];
    def.landfall.lx = def.coastLocal[0][0];
    const m = new MapGeometry(def);

    expect(Number.isFinite(m.coastAt(def.coastLocal[0][0]).lz)).toBe(true);
    expect(Number.isFinite(m.landfall.x) && Number.isFinite(m.landfall.z)).toBe(true);
    expect(Number.isFinite(m.coastDistance(0, 0))).toBe(true);
  });
});

describe('a vessel under way when the map changes', () => {
  it('is routed again round a breakwater put across her route', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 }),
      S = g.store;

    let v = S.req('survey', VESSEL);

    for (let k = 0; k < 400 && !(v.path && v.state === 'underway' && v.v > 1 && !g.map.inHarbour(v.pos)); k++) {
      g.advance(0.05);
      v = S.req('survey', VESSEL);
    }

    const path = v.path;

    if (!path) throw new Error('Sounder under way');

    // a breakwater 600 m long across her next leg, 300 m ahead of her
    const ahead = path[v.wp],
      L = Math.hypot(ahead.x - v.pos.x, ahead.z - v.pos.z),
      u = { x: (ahead.x - v.pos.x) / L, z: (ahead.z - v.pos.z) / L },
      c = { x: v.pos.x + u.x * Math.min(300, L * 0.6), z: v.pos.z + u.z * Math.min(300, L * 0.6) },
      a = g.map.worldToPort(c.x - u.z * 300, c.z + u.x * 300),
      b = g.map.worldToPort(c.x + u.z * 300, c.z - u.x * 300);

    const arm = [
      [Math.round(a.x), Math.round(a.z)],
      [Math.round(b.x), Math.round(b.z)],
    ];

    expect(apply(g, [{ op: 'add', path: '/harbour/arms/-', value: arm }]).ok).toBe(true);
    expect(v.path).not.toBe(path); // (routed again at once)

    let closest = Infinity;

    for (let k = 0; k < 240; k++) {
      g.advance(1 / 60);
      closest = Math.min(closest, g.nav.structDist(v.pos.x, v.pos.z));
    }

    expect(closest).toBeGreaterThan(g.cls(v).clearance * 0.35);
  });
});
