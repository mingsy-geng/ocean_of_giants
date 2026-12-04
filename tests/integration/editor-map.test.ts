// The map edited in the game, headless: a designer moves the harbour and redraws a coast in the game. The
// sea, the routes and the costs follow at once (the map's geometry, the seabed, the lanes, the sailing hours); undo
// and redo work; the edit is saved as a pack, and a new game plays it; the run with its edits replays from its log.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/game/owf/session/create';
import { replayGame } from '../../src/game/owf/session/replay';
import { autopilot } from '../../src/game/owf/session/autopilot';
import { loadPacksSync } from '../../src/game/owf/content';
import { sailHours } from '../../src/libs/maritime/jobs/steps';
import { EditHistory, type Edit, type EditResult } from '../../src/editor/history';
import { mapHandles, insertCoastPoint, nearestOnCoast } from '../../src/editor/map-handles';
import { mapProblems } from '../../src/editor/validate';
import { workspacePack } from '../../src/editor/workspace';
import { fromJSON, isJsonObject, toJSON, type Json } from '../../src/kernel';
import { freshContent } from '../helpers/content';
import { digest } from '../helpers/recordings';
import { readFileSync } from 'node:fs';
import { VESSEL } from '../../src/libs/maritime/components';
import { NOTICES } from '../../src/libs/maritime/journal';

type Game = ReturnType<typeof createSim>;

const play = (g: Game, hours: number) => {
  const end = g.t + hours;

  while (g.t < end) {
    autopilot(g, 0.6);
    g.advance(0.25);
  }
};

/** A game's state for comparing: its notices made, if nothing had read them yet. */
const settled = (g: Game): string => {
  g.store.resource(NOTICES);

  return digest(g.store.snapshot());
};

/** The editor's history over a game (what the shell's editor host does). */
const historyOf = (g: Game): EditHistory =>
  new EditHistory((e: Edit): EditResult => {
    const r = g.commands.dispatch('edit.apply', { target: e.target, ops: e.ops, label: e.label, by: e.by });

    return r.ok && r.inverse && r.revision !== undefined
      ? { ok: true, inverse: r.inverse, revision: r.revision }
      : { ok: false, why: r.why ?? '' };
  });

const handle = (g: Game, id: string) => {
  const h = mapHandles(g.map).find((x) => x.id === id);

  if (!h) throw new Error(`no handle ${id}`);

  return h;
};

const T = 'maps/north-sea-east';

describe('the map edited in the game', () => {
  it('moves the harbour along the coast: the port moves, the coast stays, the routes and costs follow', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 });
    play(g, 6);
    const H = historyOf(g);

    const before = {
      def: structuredClone(g.map.def),
      coast: g.map.coast.map((p) => ({ ...p })),
      berthA: g.map.berths.A,
    };

    const farm = { x: 0, z: 0 },
      lane = (): number => g.nav.plan(g.map.berths.A, g.map.oss, { draft: 6, clearance: 60 })?.length ?? -1;

    const routeBefore = g.map.chartRoute({ x: -2200, z: 2100 }, g.map.berths.A).length,
      hoursBefore = sailHours(g, 12, g.map.berths.A, farm),
      laneBefore = lane();

    expect(mapProblems(g.map, T)).toEqual([]); // (the shipped map is sound)
    const berthed = g.store.ids(VESSEL).find((id) => g.store.req(id, VESSEL).alongside);

    if (!berthed) throw new Error('no vessel alongside');

    const lies = (): number => {
      const v = g.store.req(berthed, VESSEL),
        b = g.map.berths[v.alongside ?? ''];

      return Math.hypot(v.pos.x - b.x, v.pos.z - b.z);
    };

    const offset = lies();

    // drag the harbour 3 km along the shore, to the east
    const along = g.map.portToWorld(3000, 0);
    const r = H.edit({ target: T, ops: handle(g, 'harbour').move(along), label: 'move the harbour', by: 'designer' });
    expect(r.ok).toBe(true);

    const on = nearestOnCoast(g.map, g.map.quay).at;
    expect(Math.hypot(on.x - g.map.quay.x, on.z - g.map.quay.z)).toBeLessThan(2); // (on the shore)
    expect(Math.hypot(g.map.quay.x - before.def.quay.x, g.map.quay.z - before.def.quay.z)).toBeGreaterThan(2000);
    // the coast is where it was (to the metre: points are kept whole)
    g.map.coast.forEach((p, i) => expect(Math.hypot(p.x - before.coast[i].x, p.z - before.coast[i].z)).toBeLessThan(2));
    expect(g.map.quayYaw).toBeCloseTo(
      Math.atan2(before.def.quay.face!.x - before.def.quay.x, before.def.quay.face!.z - before.def.quay.z),
      3,
    );
    // the berths went with the port; the sea route, the lanes and the sailing hours (the costs) follow
    expect(Math.hypot(g.map.berths.A.x - before.berthA.x, g.map.berths.A.z - before.berthA.z)).toBeGreaterThan(2000);
    expect(g.map.chartRoute({ x: -2200, z: 2100 }, g.map.berths.A).length).not.toBeCloseTo(routeBefore, 0);
    expect(sailHours(g, 12, g.map.berths.A, farm)).not.toBeCloseTo(hoursBefore, 3);
    expect(lane()).not.toBe(laneBefore);
    expect(mapProblems(g.map, T).filter((p) => p.level === 'error')).toEqual([]);
    expect(lies()).toBeCloseTo(offset, 3); // (a vessel alongside went with her berth)

    // undo and redo
    H.undo();
    expect(g.map.def).toEqual(before.def);
    H.redo();
    expect(Math.hypot(g.map.quay.x - before.def.quay.x, g.map.quay.z - before.def.quay.z)).toBeGreaterThan(2000);
  });

  it('redraws the coast (a point moved, one added, one taken away): the land follows, and undo puts it back', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 });

    const H = historyOf(g),
      start = structuredClone(g.map.def.coastLocal);

    // pull a seaward point of the coast 600 m out to sea (the sea is the port's +z)
    const [lx, lz] = g.map.coastLocal[5],
      out = g.map.portToWorld(lx, lz + 600),
      mid = g.map.portToWorld(lx, lz + 300);

    expect(g.map.onLand(mid.x, mid.z)).toBe(false);
    H.edit({ target: T, ops: handle(g, 'coast:5').move(out), label: 'move coast point 6', by: 'designer' });
    expect(g.map.onLand(mid.x, mid.z)).toBe(true); // (the new land is land)

    // (a point added halfway along an edge: one on a point already there would make an edge of no length, refused)
    const n = g.map.def.coastLocal.length,
      [c2, c3] = [g.map.coast[2], g.map.coast[3]],
      edge = nearestOnCoast(g.map, { x: (c2.x + c3.x) / 2, z: (c2.z + c3.z) / 2 });

    H.edit({ target: T, ops: insertCoastPoint(g.map, edge.edge, edge.at), label: 'add a coast point', by: 'designer' });
    expect(g.map.def.coastLocal.length).toBe(n + 1);
    const rm = handle(g, 'coast:1').remove;

    if (!rm) throw new Error('a coast point can go');
    H.edit({ target: T, ops: rm(), label: 'remove coast point 2', by: 'designer' });
    expect(g.map.def.coastLocal.length).toBe(n);

    H.jump(0);
    expect(g.map.def.coastLocal).toEqual(start);
  });

  it('saves the edits as a pack, which a new game plays; and the edited run replays from its log', () => {
    const content = freshContent(),
      opts = { content, seed: 7, rings: 1 };

    const g = createSim(opts);
    play(g, 4);
    const H = historyOf(g);
    H.edit({
      target: T,
      ops: handle(g, 'harbour').move(g.map.portToWorld(-2500, 0)),
      label: 'move the harbour',
      by: 'designer',
    });
    H.edit({
      target: T,
      ops: handle(g, 'island').move({ x: g.map.island.x + 900, z: g.map.island.z }),
      label: 'move the island',
      by: 'designer',
    });
    play(g, 12);

    // the workspace pack, read by the loader over the core pack as any mod
    const pack = workspacePack({ id: 'workspace', name: 'W' }, H.targets(), (t) => {
      const [key, id] = t.split('/'),
        v = g.revisions.get(key);

      return id ? (isJsonObject(v) ? v[id] : undefined) : v;
    });

    const files = new Map<string, Json>([['workspace/pack.json', pack.manifest]]);

    for (const [path, v] of Object.entries(pack.files)) files.set(`workspace/${path}`, fromJSON(toJSON(v)));

    const read = (p: string): Json =>
      files.get(p) ?? fromJSON(readFileSync(new URL(`../../public/data/${p}`, import.meta.url), 'utf8'));

    const fresh = createSim({ content: loadPacksSync(read, '', ['core', 'workspace']), seed: 7, rings: 1 });
    expect(fresh.map.def).toEqual(g.map.def);
    expect(fresh.map.quay).toEqual(g.map.quay);
    play(fresh, 2); // (it sails)

    // the run with its edits, replayed from the log
    const r = replayGame({ ...opts, content: freshContent() }, g.log.entries);
    expect(r.map.def).toEqual(g.map.def);
    // (the notices are made empty the first time they are read: the autopilot reads them, a replay needn't have)
    expect(settled(r)).toBe(settled(g));
  });
});
