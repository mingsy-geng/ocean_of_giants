// `oog mcp --headless` over stdio, as an MCP client sees it: initialize; the tools (the protocol's calls);
// a long call with progress, and one cancelled; the resources, a subscription to the clock; the prompts.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fromJSON, isJsonObject, isNumber, type Json, type JsonObject } from '../../src/kernel';

const ROOT = new URL('../../', import.meta.url).pathname;

let proc: ChildProcessWithoutNullStreams;
const seen: JsonObject[] = [];
const waiting = new Map<number, (m: JsonObject) => void>();
let n = 0;

const send = (method: string, params: Json = {}): Promise<JsonObject> =>
  new Promise((ok) => {
    const id = ++n;
    waiting.set(id, ok);
    proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });

const result = (m: JsonObject): JsonObject => (isJsonObject(m.result) ? m.result : {});

const structured = (m: JsonObject): JsonObject => {
  const r = result(m);

  return isJsonObject(r.structuredContent) ? r.structuredContent : {};
};

beforeAll(() => {
  proc = spawn('node', ['tools/oog.ts', 'mcp', '--headless'], { cwd: ROOT });
  createInterface({ input: proc.stdout }).on('line', (line) => {
    const m = fromJSON(line);

    if (!isJsonObject(m)) return;
    seen.push(m);

    if (isNumber(m.id)) waiting.get(m.id)?.(m);
  });
});

afterAll(() => proc.kill());

describe('oog mcp --headless', () => {
  it('initializes, lists the calls as tools, plays a session with progress, and cancels a long call', async () => {
    const init = await send('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });

    expect(result(init)).toMatchObject({ serverInfo: { name: 'oog' }, protocolVersion: '2025-06-18' });

    const tools = result(await send('tools/list')).tools;
    const names = Array.isArray(tools) ? tools.map((t) => (isJsonObject(t) ? t.name : '')) : [];
    expect(names).toEqual(
      expect.arrayContaining(['time_advance', 'command_dispatch', 'state_patch', 'session_replay']),
    );

    expect(
      structured(
        await send('tools/call', { name: 'session_new', arguments: { scenario: 'whole-farm', seed: 7, rings: 1 } }),
      ),
    ).toMatchObject({ phase: 'construct' });
    await send('resources/subscribe', { uri: 'oog://clock' });

    const adv = await send('tools/call', {
      name: 'time_advance',
      arguments: { hours: 30, auto: 0.6 },
      _meta: { progressToken: 'p1' },
    });

    expect(structured(adv)).toMatchObject({ reached: true, why: 'hours' });
    expect(
      seen.some(
        (m) => m.method === 'notifications/progress' && isJsonObject(m.params) && m.params.progressToken === 'p1',
      ),
    ).toBe(true);
    expect(seen.some((m) => m.method === 'notifications/resources/updated')).toBe(true);

    // a long call, cancelled
    const long = send('tools/call', { name: 'time_advance', arguments: { hours: 5000 } });
    setTimeout(
      () =>
        proc.stdin.write(
          `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: n } })}\n`,
        ),
      400,
    );
    expect(structured(await long)).toMatchObject({ why: 'cancelled' });

    // a call refused for its arguments comes back as a tool error, with its reason
    const bad = result(await send('tools/call', { name: 'session_new', arguments: { seed: 'x' } }));
    expect(bad.isError).toBe(true);

    expect(structured(await send('tools/call', { name: 'session_replay', arguments: {} }))).toMatchObject({
      same: true,
    });
  }, 240000);

  it('serves resources and prompts', async () => {
    const list = result(await send('resources/list')).resources;
    expect(JSON.stringify(list)).toContain('oog://manifest');
    const clock = result(await send('resources/read', { uri: 'oog://clock' }));
    expect(JSON.stringify(clock)).toContain('day');
    const schema = result(await send('resources/read', { uri: 'oog://schema/maps' }));
    expect(JSON.stringify(schema)).toContain('coastLocal');

    const prompts = result(await send('prompts/list')).prompts;
    expect(JSON.stringify(prompts)).toContain('play-to-fid');
    const p = result(await send('prompts/get', { name: 'edit-the-map', arguments: { what: 'the island 1 km east' } }));
    expect(JSON.stringify(p)).toContain('editor_apply');
  }, 60000);
});
