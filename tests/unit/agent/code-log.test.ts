// Code loaded mid-session is in the session's log: a mod loaded, reloaded and unloaded, and a script that
// writes the store directly, each logged by its hash with its body; the session replays the same with them, and its
// log as plain data comes back whole.
import { describe, expect, it } from 'vitest';
import { EngineHost } from '../../../src/agent/protocol';
import { addCalls } from '../../../src/agent/calls';
import { GameCode } from '../../../src/agent/code';
import { HeadlessWorld, gameOf, type InlinePack } from '../../../src/agent/world';
import { SessionLog, hashText, isJsonObject, isString, type Json } from '../../../src/kernel';
import { replayGame } from '../../../src/game/owf/session/replay';
import { freshContent } from '../../helpers/content';

const importText = async (code: string): Promise<{ default?: unknown }> =>
  // SAFETY: the test's own modules, below; their default exports are checked by GameCode
  (await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)) as { default?: unknown };

/** A mod's built code: a system counting the hours (by `per` an hour) in its own resource. */
const counter = (per: number): string => `export default (api) => {
  const R = api.resource('counter.state', api.Type.Object({ hours: api.Type.Number() }), () => ({ hours: 0 }));
  return { sim: [{ id: 'counter', register({ schedule }) {
    schedule.add({ id: 'counter.count', order: 300, run(ctx, dtH) { ctx.store.resource(R).hours += ${per} * dtH; } });
  } }] };
};`;

const pack = (per: number): Json => ({
  manifest: {
    id: 'counter',
    version: '0.1.0',
    name: 'Counter',
    api: '^1.0',
    kind: 'code',
    dependsOn: { core: '^1.0' },
    files: { rules: 'rules.json' },
    code: 'code/index.js',
  },
  files: { 'rules.json': { limits: { tow: { hs: 3 } } } },
  code: counter(per),
});

// (a script that writes the store itself, not by a command: a replay runs it again)
const SCRIPT = `export default ({ api, game }) => {
  const R = api.resource('counter.state', api.Type.Object({ hours: api.Type.Number() }), () => ({ hours: 0 }));
  game.store.resource(R).hours += 100;
  return game.store.resource(R).hours;
};`;

function world() {
  const w = new HeadlessWorld(() => freshContent()),
    code = new GameCode(importText),
    g = () => {
      const game = gameOf(w);

      if (!game) throw new Error('no 3D world');

      return game;
    };

  w.mods = {
    list: () => code.list(),
    load: (p) => code.load(g(), p),
    unload: (id) => code.unload(g(), id),
    logs: (id) => code.logs.get(id) ?? [],
    exec: (src) => code.exec(gameOf(w), src),
  };
  w.importer = importText;
  const h = new EngineHost('author');
  addCalls(h, w);

  return { h, w, code };
}

describe('code in the session log', () => {
  it('hashes text stably and keeps a log whole as plain data', () => {
    expect(hashText('abc')).toBe(hashText('abc'));
    expect(hashText('abc')).not.toBe(hashText('abd'));
    expect(hashText('abc')).toMatch(/^[0-9a-f]{16}$/);

    const log = new SessionLog();
    log.step(0.1);
    const hash = log.code('load', 'm', { code: 'x' });
    log.code('load', 'm', { code: 'x' });
    expect(log.bodies.size).toBe(1);
    expect(SessionLog.from(fromFile(log)).file()).toEqual(log.file());
    expect(log.body(hash)).toEqual({ code: 'x' });
    expect(log.hasCode()).toBe(true);
  });

  it('logs a mod loaded, reloaded and unloaded and a script, and replays the same with them', async () => {
    const { h, w, code } = world();
    await h.call('session.new', { scenario: 'whole-farm', seed: 7, rings: 1 });
    await h.call('time.advance', { hours: 2, auto: 0.6 });

    await h.call('mods.load', pack(1));
    await h.call('time.advance', { hours: 2, auto: 0.6 });
    expect(await h.call('script.exec', { code: SCRIPT })).toBeGreaterThan(100);
    await h.call('time.advance', { hours: 1, auto: 0.6 });

    const g = gameOf(w);
    expect(g?.content.rules.limits.tow.hs).toBe(3);

    // (reloaded: its code swapped, its count kept, now two an hour)
    if (g) await code.reload(g, packFrom(pack(2)));
    await h.call('time.advance', { hours: 1, auto: 0.6 });
    await h.call('mods.unload', { id: 'counter' });
    await h.call('time.advance', { hours: 1, auto: 0.6 });

    const ops = (g?.log.entries ?? []).flatMap((e) => (e.k === 'code' ? [`${e.op}:${e.id}`] : []));
    expect(ops).toEqual(['load:counter', 'script:script', 'reload:counter', 'unload:counter']);
    expect(g?.content.rules.limits.tow.hs).toBe(2.5);

    const r = await h.call('session.replay');
    expect(r).toMatchObject({ same: true, differs: [] });

    // (and a replay without the code says where it needs it)
    if (g)
      expect(() =>
        replayGame({ content: freshContent(), scenario: 'whole-farm', seed: 7, rings: 1 }, g.log.entries),
      ).toThrow(/loads counter at entry/);
  }, 120_000);
});

function fromFile(log: SessionLog): ReturnType<SessionLog['file']> {
  return structuredClone(log.file());
}

function packFrom(j: Json): InlinePack {
  if (!isJsonObject(j) || !isJsonObject(j.files)) throw new Error('not a pack');

  return { manifest: j.manifest ?? null, files: j.files, code: isString(j.code) ? j.code : null };
}
