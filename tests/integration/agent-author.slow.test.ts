// The author's loop over MCP (docs/architecture.md section 10.3): `oog mcp --level author` on stdio, a
// role module scaffolded, checked (every stage), broken (a structured diagnostic says where) and fixed, loaded into a
// fork, run, heard from (its own log), looked at with a script, and unloaded clean.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fromJSON, isJsonObject, isNumber, isString, type Json, type JsonObject } from '../../src/kernel';

const ROOT = new URL('../../', import.meta.url).pathname;
const ID = 'guard-boat-test';

let proc: ChildProcessWithoutNullStreams;
const waiting = new Map<number, (m: JsonObject) => void>();
let n = 0;

const send = (method: string, params: Json = {}): Promise<JsonObject> =>
  new Promise((ok) => {
    const id = ++n;
    waiting.set(id, ok);
    proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });

/** A tool's result: its structured content, or its text parsed. */
async function tool(name: string, args: Json = {}): Promise<Json> {
  const m = await send('tools/call', { name, arguments: args }),
    r = isJsonObject(m.result) ? m.result : {};

  if (r.isError === true) throw new Error(JSON.stringify(r.content));

  if (r.structuredContent !== undefined) return r.structuredContent;
  const c = Array.isArray(r.content) && isJsonObject(r.content[0]) ? r.content[0].text : 'null';

  return fromJSON(c !== undefined && isString(c) ? c : 'null');
}

const o = (j: Json): JsonObject => (isJsonObject(j) ? j : {});

beforeAll(() => {
  rmSync(`${ROOT}mods/.scratch/${ID}`, { recursive: true, force: true });
  proc = spawn('node', ['tools/oog.ts', 'mcp', '--headless', '--level', 'author'], { cwd: ROOT });
  createInterface({ input: proc.stdout }).on('line', (line) => {
    const m = fromJSON(line);

    if (isJsonObject(m) && isNumber(m.id)) waiting.get(m.id)?.(m);
  });
});

afterAll(() => {
  proc.kill();
  rmSync(`${ROOT}mods/.scratch/${ID}`, { recursive: true, force: true });
});

describe("the author's loop over MCP", () => {
  it('scaffolds, checks, breaks and fixes, loads into a fork, runs, logs, scripts and unloads', async () => {
    await send('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    const tools = JSON.stringify(o((await send('tools/list')).result));
    expect(tools).toContain('module_check');
    expect(tools).toContain('mods_promote');

    expect(o(await tool('module_scaffold', { kind: 'role', id: ID })).written).toContain('src/index.ts');
    const checked = o(await tool('module_check', { id: ID }));
    expect(checked.diagnostics).toEqual([]);
    expect(checked.ok).toBe(true);

    // broken: a structured diagnostic, at its file and line, with its rule
    const files = o(await tool('module_read', { id: ID })),
      src = files['src/index.ts'],
      good = isString(src) ? src : '';

    await tool('module_write', {
      id: ID,
      files: { 'src/index.ts': good.replace('id: ID,\n          plan', 'id: 42,\n          plan') },
    });
    const broken = o(await tool('module_check', { id: ID, stages: ['types'] }));
    expect(broken.ok).toBe(false);
    const d = Array.isArray(broken.diagnostics) ? o(broken.diagnostics[0] ?? null) : {};
    expect(d).toMatchObject({ stage: 'types', file: `mods/.scratch/${ID}/src/index.ts` });
    expect(isString(d.rule) ? d.rule : '').toMatch(/^TS\d+$/);
    expect(isNumber(d.line ?? null)).toBe(true);
    await tool('module_write', { id: ID, files: { 'src/index.ts': good } });
    expect(o(await tool('module_check', { id: ID, stages: ['types', 'build'] })).ok).toBe(true);

    // into a fork: she sails, her code speaks, a script looks
    expect(o(await tool('module_load', { id: ID, target: 'fork' })).plugins).toEqual([ID]);
    await tool('module_fork', { name: 'time.advance', args: { hours: 6, auto: 0.6 } });
    expect(JSON.stringify(await tool('module_logs', { id: ID }))).toContain('patrol to');

    const mine = await tool('script_run', {
      source: `return (query('crews') as { id: string }[]).filter((c) => c.id === '${ID}');`,
    });

    expect(JSON.stringify(mine)).toContain(ID);

    // and out again: the game as it was
    await tool('module_unload', { id: ID });
    expect(await tool('module_fork', { name: 'inspect.plugins' })).toEqual([
      'maritime.core',
      'owf.construct',
      'owf.operate',
    ]);
  }, 600_000);
});
