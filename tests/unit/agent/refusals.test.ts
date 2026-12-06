// What the protocol refuses, and says why, rather than doing something else: a clock's units of the other phase, a
// command's payload as a string, an id that names nothing, a union's member half-written, a report card before there
// is a year, a handover that goes no further, a weather limit below nothing. And what it says besides: the board's
// words with a Chart Room command, a map's warnings with an edit, the value a failed test found, the events of this
// session alone.
import { describe, expect, it } from 'vitest';
import { EngineHost } from '../../../src/agent/protocol';
import { addCalls } from '../../../src/agent/calls';
import { HeadlessWorld, gameOf } from '../../../src/agent/world';
import { PILING } from '../../../src/game/owf/construct/state';
import { isJsonObject, isNumber, isString, valueAt, type Json, type JsonObject } from '../../../src/kernel';
import { freshContent } from '../../helpers/content';

const at = (j: Json, p: string): Json | undefined => valueAt(j, p);

const list = (j: Json | undefined): Json[] => (Array.isArray(j) ? j : []);

async function host(scenario: string): Promise<EngineHost> {
  const h = new EngineHost('direct');
  addCalls(h, new HeadlessWorld(() => freshContent()));
  await h.call('session.new', { scenario, seed: 7, rings: 1 });

  return h;
}

/** A crew of the 3D world, by id. */
async function aCrew(h: EngineHost): Promise<string> {
  const id = at(await h.call('query.run', { name: 'crews' }), '/0/id');

  return isString(id) ? id : '';
}

const why = async (h: EngineHost, type: string, payload: Json): Promise<string> => {
  const r = await h.call('command.dispatch', { type, payload });

  expect(at(r, '/ok')).toBe(false);
  const w = at(r, '/why');

  return isString(w) ? w : '';
};

describe("the clocks refuse the other phase's units", () => {
  it('the Chart Room: no hours, no autopilot, no substeps; turns or months, not both', async () => {
    const h = await host('develop');

    const world: JsonObject[] = [{ hours: 24 }, { auto: 0.6 }, { hours: 1, auto: 0.6 }];

    for (const args of world)
      await expect(h.call('time.advance', args)).rejects.toThrow(/the Chart Room's clock runs in turns.*3D world's/);
    await expect(h.call('time.step', { substeps: 3 })).rejects.toMatchObject({ code: 'refused' });
    await expect(h.call('time.advance', { turns: 1, months: 1 })).rejects.toThrow(/turns or months, not both/);
    expect(at(await h.call('query.run', { name: 'time' }), '/month')).toBe(0);
  });

  it('the 3D world: no months, no turns, and the clock stays', async () => {
    const h = await host('whole-farm');

    const chartRoom: JsonObject[] = [{ months: 1 }, { turns: 1 }];

    for (const args of chartRoom)
      await expect(h.call('time.advance', args)).rejects.toThrow(/the 3D world's clock runs in hours.*Chart Room's/);
    await expect(h.call('time.step', { months: 1 })).rejects.toMatchObject({ code: 'refused' });
    expect(at(await h.call('query.run', { name: 'time' }), '/t')).toBe(0);
  });
});

describe('commands: their payloads, their ids, their unions', () => {
  it('refuses a payload that is a string of JSON, not an object', async () => {
    const h = await host('whole-farm'),
      crew = await aCrew(h);

    await expect(
      h.call('command.dispatch', { type: 'helm', payload: JSON.stringify({ crew, helm: null }) }),
    ).rejects.toThrow(/\/payload Expected object/);
  });

  it('names the id that names nothing', async () => {
    const h = await host('whole-farm'),
      crew = await aCrew(h);

    expect(await why(h, 'go', { crew: 'nobody' })).toBe("no crew 'nobody'");
    expect(await why(h, 'mobilise', { crew: 'nobody' })).toBe("no crew 'nobody'");
    expect(await why(h, 'order', { crew, site: 'T999', mode: 'next' })).toMatch(/^no site 'T999'/);
    expect(await why(h, 'answerNotice', { key: 'nope', action: 'mobilise' })).toMatch(/^no notice 'nope'/);
    expect(await why(h, 'setWind', { stability: 'windy' })).toBe("no stability 'windy' (stable, neutral, unstable)");
  });

  it("says what is wrong against the union's member the payload was meant for", async () => {
    const h = await host('whole-farm'),
      crew = await aCrew(h);

    expect(await why(h, 'helm', { crew, helm: { kind: 'hold', x: 1 } })).toBe('helm: /helm/z Missing (required)');
    expect(await why(h, 'helm', { crew, helm: { kind: 'dock' } })).toBe(
      "helm: /helm/kind Expected one of 'hold', 'port'",
    );
    expect(await why(h, 'helm', { crew, helm: 'port' })).toBe('helm: /helm Expected an object or null');
    expect(await why(h, 'setOrder', { crew, order: { goAt: 0.7 } })).toBe(
      'setOrder: /order/waitBelow Missing (required)',
    );
    expect(await why(h, 'order', { crew, site: 'T1', mode: 'later' })).toBe(
      "order: /mode Expected one of 'next', 'queue'",
    );
    expect(await why(h, 'setCampaign', { key: 'zz', value: 1 })).toMatch(
      /^setCampaign: \/key Expected one of 'serviceStart', 'drones', 'serviceOrder', .*'repairAt'$/,
    );
    expect(await why(h, 'setCampaign', { key: 'fly', value: 1 })).toBe('setCampaign: /value Expected boolean');
  });

  it('names a field not taken, in words a reader knows (not "Expected never")', async () => {
    const h = await host('whole-farm');

    expect(await why(h, 'answerStorm', { x: 1 })).toBe('answerStorm: /x Unexpected property (none is taken here)');
  });

  it('replays the same when a read made a resource the log never touched (a page view reads one in its first frame)', async () => {
    const w = new HeadlessWorld(() => freshContent()),
      h = new EngineHost('direct');

    addCalls(h, w);
    await h.call('session.new', { scenario: 'whole-farm', seed: 7, rings: 1 });

    const store = gameOf(w)?.store;

    expect(store?.hasResource(PILING)).toBe(false);
    store?.resource(PILING); // (made by the read alone, at its default)
    expect(await h.call('session.replay', {})).toMatchObject({ same: true });

    if (store) store.resource(PILING).pileNo = 5; // (changed: a difference all the same)
    expect(await h.call('session.replay', {})).toMatchObject({ same: false, differs: ['resource piling'] });
  });

  it("gives the session's state in parts: its digest and sizes, or one part by its pointer (the whole is too big for an MCP answer)", async () => {
    const h = await host('whole-farm'),
      brief = await h.call('session.snapshot', { brief: true });

    expect(at(brief, '/phase')).toBe('construct');
    expect(at(brief, '/digest')).toMatch(/^[0-9a-f]{16}$/);
    expect(at(brief, '/resources/books')).toBeGreaterThan(0);
    expect(at(brief, '/components/crew')).toBeGreaterThan(0);
    expect(at(brief, '/state')).toBeUndefined();

    expect(at(await h.call('session.snapshot', { path: '/components/crew/wtiv/role' }), '/state')).toBe('wtiv');
    await expect(h.call('session.snapshot', { path: '/resources/nothing' })).rejects.toThrow(
      'nothing at /resources/nothing in the state',
    );
  });

  it('says what an edit of the fleet does not reach at once: the roster, a data plan for a role with code', async () => {
    const h = await host('whole-farm');

    expect(
      await h.call('content.patch', { key: 'fleet', ops: [{ op: 'replace', path: '/roster/0/name', value: 'Titan' }] }),
    ).toMatchObject({ ok: true, notes: [expect.stringMatching(/^the roster is read as a game starts/)] });
    expect(
      await h.call('content.patch', {
        key: 'fleet',
        ops: [{ op: 'add', path: '/roles/wtiv/plan', value: [{ sail: 'quay', label: 'home' }] }],
      }),
    ).toMatchObject({
      ok: true,
      notes: ["role 'wtiv' plans by its code, which comes first: a data plan is for a role without one"],
    });
    expect(
      await h.call('content.patch', { key: 'rules', ops: [{ op: 'replace', path: '/limits/tow/hs', value: 3 }] }),
    ).toEqual({ ok: true });
  });

  it('documents every command of the 3D world', async () => {
    const h = await host('whole-farm');

    for (const c of list(await h.call('command.list')))
      expect(isJsonObject(c) && isString(c.doc) ? c.doc.length : 0, JSON.stringify(c)).toBeGreaterThan(20);
  });
});

describe('the Chart Room says more', () => {
  it("returns the board's words with a command, and each query's result schema", async () => {
    const h = await host('develop');

    expect(at(await h.call('command.dispatch', { type: 'desk' }), '/ok')).toBe(true);

    const est = at(await h.call('query.run', { name: 'state' }), '/lease/estimate'),
      r = await h.call('command.dispatch', { type: 'leaseBid', payload: { fee: isNumber(est) ? est * 2 : 0 } });

    expect(at(r, '/ok')).toBe(true);
    // (the envelopes opened at once: the board heard who won)
    expect(list(at(r, '/said')).length).toBeGreaterThan(0);
    expect(isString(at(r, '/said/0/text'))).toBe(true);
    // (a refusal says nothing new)
    expect(at(await h.call('command.dispatch', { type: 'desk' }), '/said')).toEqual([]);

    for (const name of list(await h.call('query.list')))
      expect(isJsonObject(at(await h.call('query.describe', { name }), '/result')), JSON.stringify(name)).toBe(true);
  });
});

describe('sessions, events and phases', () => {
  it("starts a new session's events afresh, its cursor running on", async () => {
    const h = await host('whole-farm');

    await h.call('time.advance', { hours: 6, auto: 0.6 });

    const before = await h.call('events.since', { cursor: 0 }),
      cursor = at(before, '/cursor');

    expect(list(at(before, '/events')).length).toBeGreaterThan(0);

    await h.call('session.new', { scenario: 'develop', seed: 7 });
    const after = await h.call('events.since', { cursor: 0 });

    expect(at(after, '/events')).toEqual([]);
    expect(at(after, '/cursor')).toBe(cursor);
  });

  it('says the report card is the operating year, and a scenario build goes no further', async () => {
    const h = await host('whole-farm');

    await expect(h.call('query.run', { name: 'reportCard' })).rejects.toThrow(
      /the report card is the operating year's/,
    );
    await expect(h.call('session.handover')).rejects.toThrow(/a scenario's build goes no further.*operate-winter/);
  });
});

describe('edits: limits, warnings, tests', () => {
  it('refuses a weather limit below nothing', async () => {
    const h = await host('whole-farm');

    const r = await h.call('content.patch', {
      key: 'rules',
      ops: [{ op: 'replace', path: '/limits/transit/hs', value: -2 }],
    });

    expect(at(r, '/ok')).toBe(false);
    expect(at(r, '/why')).toMatch(/\/limits\/transit\/hs/);
  });

  it("returns a map's warnings with an edit, and the value a failed test found", async () => {
    const h = await host('whole-farm'),
      target = 'maps/north-sea-east';

    const fine = await h.call('editor.apply', { target, ops: [{ op: 'replace', path: '/island/r', value: 700 }] });

    expect(fine).toMatchObject({ ok: true, warnings: [] });

    const land = await h.call('editor.apply', {
      target,
      ops: [{ op: 'replace', path: '/berths/0/lz', value: -600 }],
      label: 'berth A ashore',
    });

    expect(land).toMatchObject({ ok: true, warnings: [{ path: '/berths/0', message: 'berth A is on land' }] });

    const test = await h.call('editor.apply', { target, ops: [{ op: 'test', path: '/island/r', value: 1 }] });

    expect(at(test, '/ok')).toBe(false);
    expect(at(test, '/why')).toMatch(/test failed at \S*\/island\/r: it is 700$/);
  });
});
