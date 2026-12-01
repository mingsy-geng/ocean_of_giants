// The engine host's protocol over a headless world: calls checked against their schemas and levels; the
// clock advanced until a condition; commands, edits and state writes as logged commands; and the session's log
// replays it all.
import { describe, expect, it } from 'vitest';
import { EngineHost, HostError } from '../../../src/agent/protocol';
import { addCalls } from '../../../src/agent/calls';
import { HeadlessWorld } from '../../../src/agent/world';
import { isJsonObject, isNumber, type Json } from '../../../src/kernel';
import { freshContent } from '../../helpers/content';

const field = (j: Json, k: string): Json | undefined => (isJsonObject(j) ? j[k] : undefined);

function host(level: 'observe' | 'play' | 'direct' = 'direct'): EngineHost {
  const h = new EngineHost(level);
  addCalls(h, new HeadlessWorld(() => freshContent()));

  return h;
}

describe('the engine host (headless)', () => {
  it('checks arguments and levels, and lists itself', async () => {
    const h = host('play');
    const m = await h.call('inspect.manifest');

    expect(field(m, 'where')).toBe('headless');
    expect(JSON.stringify(m)).toContain('time.advance');
    await expect(h.call('nope')).rejects.toMatchObject({ code: 'unknown-call' });
    await expect(h.call('session.new', { scenario: 'whole-farm' })).rejects.toMatchObject({ code: 'bad-args' });
    await h.call('session.new', { scenario: 'whole-farm', seed: 7, rings: 1 });
    await expect(h.call('state.patch', { ops: [] })).rejects.toBeInstanceOf(HostError); // (direct, not granted)
    await expect(h.call('view.screenshot')).rejects.toMatchObject({ code: 'not-here' });
  });

  it('plays a 3D scenario: commands, the clock until a condition, edits and writes, and a replay that matches', async () => {
    const h = host();
    await h.call('session.new', { scenario: 'whole-farm', seed: 7, rings: 1 });

    const r = await h.call('time.advance', {
      until: { query: 'time', pointer: '/day', test: { gte: 2 } },
      auto: 0.6,
      budget: 60,
    });

    expect(field(r, 'why')).toBe('until');
    const clock = await h.call('query.run', { name: 'time' });
    expect(field(clock, 'day')).toBe(2);

    // an edit (the designer's history, marked as the agent's), a state write, a system switched off and on
    const ed = await h.call(
      'editor.apply',
      {
        target: 'maps/north-sea-east',
        ops: [{ op: 'replace', path: '/island/r', value: 700 }],
        label: 'a bigger island',
      },
      { by: 'claude' },
    );

    expect(field(ed, 'ok')).toBe(true);
    expect(await h.call('editor.history')).toEqual([
      { label: 'a bigger island', by: 'claude', target: 'maps/north-sea-east', done: true },
    ]);
    const w = await h.call('state.patch', { ops: [{ op: 'replace', path: '/resources/wind/fixed', value: 9 }] });
    expect(field(w, 'ok')).toBe(true);
    expect(await h.call('store.get', { resource: 'wind', path: '/fixed' })).toBe(9);
    const bad = await h.call('state.patch', { ops: [{ op: 'replace', path: '/resources/wind/fixed', value: 'gale' }] });
    expect(field(bad, 'ok')).toBe(false);
    const systems = await h.call('systems.list');
    expect(Array.isArray(systems) && systems.length).toBeGreaterThan(3);
    await h.call('time.advance', { hours: 6, auto: 0.6 });

    expect(await h.call('session.replay')).toMatchObject({ same: true });
  });

  it('plays the Chart Room by its commands and queries, a month at a time', async () => {
    const h = host();
    await h.call('session.new', { scenario: 'develop', seed: 7 });

    // (the Chart Room tells its time as the 3D game does: the MCP server's oog://clock reads it)
    expect(await h.call('query.run', { name: 'time' })).toMatchObject({
      month: 0,
      clock: 'Mar Year 1',
      stage: 'lease',
    });
    expect(await h.call('command.dispatch', { type: 'desk' })).toMatchObject({ ok: true });
    const L = await h.call('query.run', { name: 'state' });
    const est = field(field(L, 'lease') ?? null, 'estimate');

    if (est === undefined || !isNumber(est)) throw new Error('no estimate');
    expect(await h.call('command.dispatch', { type: 'leaseBid', payload: { fee: est * 1.3 } })).toMatchObject({
      ok: true,
    });
    const r = await h.call('time.advance', { turns: 3 });
    expect(field(r, 'month')).toBeGreaterThan(0);
    expect(await h.call('session.replay')).toMatchObject({ same: true });
  });
});
