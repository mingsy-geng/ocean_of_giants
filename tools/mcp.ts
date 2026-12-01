// The MCP server (docs/architecture.md section 10.4): the engine host's protocol over the Model Context
// Protocol, JSON-RPC 2.0 on stdio (one message a line). Tools are the protocol's calls ('time.advance' as
// `time_advance`), resources are the manifest, the schemas, the store, the log, the clock, the events and the view
// (the live ones can be subscribed to), prompts are task templates. A long call sends progress and can be cancelled.
// `--expose commands` adds a tool per command, with its exact schema. A target is where the calls go: a headless
// host in this process, a page in headless Chrome, or the designer's game through the dev bridge (targets.ts).
import { createInterface } from 'node:readline';
import { isJsonObject, isNumber, isString, objectOf, type Json, type JsonObject } from '../src/kernel/json.ts';
import { PROMPTS, promptMessages } from './prompts.ts';
import { codeOf, parseJson, type CallOptions, type Target } from './targets.ts';

const VERSION = '1.0.0';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

/** A protocol call's name as an MCP tool's ('time.advance' -> 'time_advance'). */
const toolName = (call: string) => call.replace(/\./g, '_');

/** A command's tool name ('setOrder' -> 'cmd_setOrder'). */
const commandTool = (type: string) => `cmd_${type.replace(/[^\w-]/g, '_')}`;

/** A protocol call and its arguments. */
type CallSpec = readonly [name: string, args: Json];

interface Resource {
  uri: string;
  name: string;
  description: string;
  call?: CallSpec;
  live?: boolean;
  mimeType?: string;
}

/** The resources an agent can read (and the live ones, subscribe to). */
const RESOURCES: Resource[] = [
  {
    uri: 'oog://manifest',
    name: 'manifest',
    description: 'Every call, command, query, event and registry, as JSON.',
    call: ['inspect.manifest', {}],
  },
  {
    uri: 'oog://clock',
    name: 'clock',
    description: 'The game time now (live).',
    call: ['query.run', { name: 'time' }],
    live: true,
  },
  {
    uri: 'oog://log',
    name: 'log',
    description: "The session's log: every command and step (live).",
    call: ['session.log', {}],
    live: true,
  },
  {
    uri: 'oog://events',
    name: 'events',
    description: 'The events kept, newest last (live).',
    call: ['events.since', { cursor: 0 }],
    live: true,
  },
  {
    uri: 'oog://registries',
    name: 'registries',
    description: "The 3D game's registries: entries, owners, docs.",
    call: ['inspect.registries', {}],
  },
  {
    uri: 'oog://view/screenshot',
    name: 'screenshot',
    description: 'The view now, as a PNG (a page target).',
    mimeType: 'image/png',
  },
];

const TEMPLATES = [
  { uriTemplate: 'oog://schema/{key}', name: 'schema', description: "A content key's schema (rules, fleet, maps...)." },
  {
    uriTemplate: 'oog://store/resource/{name}',
    name: 'store resource',
    description: 'A store resource, as a save holds it.',
  },
  { uriTemplate: 'oog://store/entity/{id}', name: 'store entity', description: "An entity's components." },
];

function resourceCall(uri: string): CallSpec | null {
  const fixed = RESOURCES.find((r) => r.uri === uri);

  if (fixed?.call) return fixed.call;
  let m = /^oog:\/\/schema\/([\w.-]+)$/.exec(uri);

  if (m?.[1]) return ['inspect.schema', { key: m[1] }];
  m = /^oog:\/\/store\/resource\/([\w.-]+)$/.exec(uri);

  if (m?.[1]) return ['store.get', { resource: m[1] }];
  m = /^oog:\/\/store\/entity\/([\w.-]+)$/.exec(uri);

  if (m?.[1]) return ['store.get', { entity: m[1] }];

  return null;
}

/** An error's text for the agent: its code first, if it has one. */
function errorText(e: Error): string {
  const code = codeOf(e);

  return `${code ? `[${code}] ` : ''}${e.message}`;
}

const listOf = (v: Json | undefined): Json[] => (Array.isArray(v) ? v : []);

export interface ServeOptions {
  /** A tool per command, with its exact schema (`--expose commands`). */
  exposeCommands?: boolean;
}

/** Serve MCP on stdio over a target. */
export async function serve(target: Target, opts: ServeOptions = {}): Promise<void> {
  const out = (msg: Json): void => {
    process.stdout.write(`${JSON.stringify(msg)}\n`);
  };

  const running = new Map<Json, AbortController>(); // request id -> its call's controller
  const subscribed = new Set<string>();
  const seen = new Map<string, string>(); // uri -> last text
  let exposed: string[] = []; // the commands with tools (--expose commands)

  const reply = (id: Json, result: Json) => out({ jsonrpc: '2.0', id, result });
  const fail = (id: Json, code: number, message: string) => out({ jsonrpc: '2.0', id, error: { code, message } });
  const notify = (method: string, params: Json) => out({ jsonrpc: '2.0', method, params });

  async function callTools(): Promise<Json[]> {
    const calls = listOf(objectOf(await target.call('inspect.manifest', {})).calls);

    const full = await Promise.all(
      calls.map((c) => target.call('inspect.describe', { kind: 'call', key: objectOf(c).name ?? null })),
    );

    const tools: Json[] = full.filter(isJsonObject).map((c) => ({
      name: toolName(isString(c.name) ? c.name : ''),
      title: c.name ?? null,
      description: `${isString(c.doc) ? c.doc : ''} (level: ${isString(c.level) ? c.level : '?'})`,
      inputSchema: c.args ?? null,
      annotations: { readOnlyHint: c.level === 'observe' },
    }));

    if (opts.exposeCommands) {
      // (no session yet, so no commands: the list changes once one starts)
      const cmds = listOf(await target.call('command.list', {}).catch(() => []));
      exposed = [];

      for (const c of cmds) {
        const type = objectOf(c).type;

        if (!isString(type)) continue;
        const d = await target.call('inspect.describe', { kind: 'command', key: type }).catch(() => null);

        if (!isJsonObject(d)) continue;
        exposed.push(type);
        tools.push({
          name: commandTool(type),
          title: `command ${type}`,
          description: objectOf(c).doc ?? '',
          inputSchema: d.schema ?? null,
        });
      }
    }

    return tools;
  }

  /** After a call: the live resources subscribed to that changed. */
  async function refresh(): Promise<void> {
    for (const uri of subscribed) {
      const rc = resourceCall(uri);

      if (!rc) continue;

      let now: Json;

      try {
        now = await target.call(...rc);
      } catch (e) {
        now = e instanceof Error ? e.message : String(e);
      }

      const text = JSON.stringify(now);

      if (seen.get(uri) !== text) {
        seen.set(uri, text);
        notify('notifications/resources/updated', { uri });
      }
    }
  }

  /** A tool's call: the protocol's, or a command's (`cmd_…`). */
  async function callTool(id: Json, params: JsonObject): Promise<void> {
    const name = isString(params.name) ? params.name : '',
      args = params.arguments ?? {},
      token = objectOf(params._meta).progressToken;

    const ac = new AbortController();
    running.set(id, ac);

    const progress: CallOptions['progress'] =
      token === undefined
        ? undefined
        : (done, total, message) => {
            const p: JsonObject = { progressToken: token, progress: done, message };

            if (total != null) p.total = total;
            notify('notifications/progress', p);
          };

    try {
      const cmd = name.startsWith('cmd_') ? exposed.find((t) => commandTool(t) === name) : undefined;
      const call = cmd ? 'command.dispatch' : name.replace(/_/g, '.');

      const result = await target.call(call, cmd ? { type: cmd, payload: args } : args, {
        signal: ac.signal,
        progress,
      });

      await refresh(); // (the live resources it changed: told before the result, so a client reads them fresh)

      if (isJsonObject(result) && isString(result.mime) && isString(result.data))
        reply(id, { content: [{ type: 'image', data: result.data, mimeType: result.mime }] });
      else {
        const r: JsonObject = { content: [{ type: 'text', text: JSON.stringify(result, null, 1) }] };

        if (isJsonObject(result)) r.structuredContent = result;
        reply(id, r);
      }

      if (/^session_new|^mods_/.test(name)) notify('notifications/tools/list_changed', {});
    } catch (e) {
      reply(id, {
        content: [{ type: 'text', text: e instanceof Error ? errorText(e) : String(e) }],
        isError: true,
      });
    } finally {
      running.delete(id);
    }
  }

  async function readResource(id: Json, uri: string): Promise<void> {
    try {
      if (uri === 'oog://view/screenshot') {
        const shot = objectOf(await target.call('view.screenshot', {}));

        return reply(id, { contents: [{ uri, mimeType: shot.mime ?? 'image/png', blob: shot.data ?? null }] });
      }

      const rc = resourceCall(uri);

      if (!rc) return fail(id, -32602, `no resource ${uri}`);

      return reply(id, {
        contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(await target.call(...rc), null, 1) }],
      });
    } catch (e) {
      return fail(id, -32603, e instanceof Error ? e.message : String(e));
    }
  }

  async function onRequest(msg: JsonObject): Promise<void> {
    const id = msg.id ?? null,
      params = objectOf(msg.params);

    switch (msg.method) {
      case 'initialize':
        return reply(id, {
          protocolVersion:
            isString(params.protocolVersion) && PROTOCOLS.includes(params.protocolVersion)
              ? params.protocolVersion
              : (PROTOCOLS[0] ?? null),
          capabilities: {
            tools: { listChanged: true },
            resources: { subscribe: true, listChanged: false },
            prompts: { listChanged: false },
            logging: {},
          },
          serverInfo: { name: 'oog', title: 'Ocean of Giants engine host', version: VERSION },
          instructions:
            'The Ocean of Giants engine (1.0). Start with inspect_manifest (or the oog://manifest resource) and the generated reference (docs/reference/). Every write is a logged command, so a session replays from its log (session_replay). Long calls (time_advance) send progress and can be cancelled.',
        });
      case 'ping':
        return reply(id, {});
      case 'tools/list':
        return reply(id, { tools: await callTools() });
      case 'tools/call':
        return callTool(id, params);
      case 'resources/list':
        return reply(id, {
          resources: RESOURCES.map(({ uri, name, description, mimeType }) => ({
            uri,
            name,
            description,
            mimeType: mimeType ?? 'application/json',
          })),
        });
      case 'resources/templates/list':
        return reply(id, { resourceTemplates: TEMPLATES.map((t) => ({ ...t, mimeType: 'application/json' })) });
      case 'resources/read':
        return readResource(id, isString(params.uri) ? params.uri : '');
      case 'resources/subscribe':
        if (isString(params.uri)) subscribed.add(params.uri);

        return reply(id, {});
      case 'resources/unsubscribe':
        if (isString(params.uri)) subscribed.delete(params.uri);

        return reply(id, {});
      case 'prompts/list':
        return reply(id, {
          prompts: PROMPTS.map(({ name, title, description, arguments: a }) => ({
            name,
            title,
            description,
            arguments: a.map((x) => ({ name: x.name, description: x.description })),
          })),
        });
      case 'prompts/get': {
        const p = PROMPTS.find((x) => x.name === params.name);

        if (!p) return fail(id, -32602, `no prompt ${isString(params.name) ? params.name : '?'}`);

        return reply(id, { description: p.description, messages: promptMessages(p, objectOf(params.arguments)) });
      }

      case 'logging/setLevel':
        return reply(id, {});
      default:
        if (msg.id !== undefined) fail(id, -32601, `no method ${isString(msg.method) ? msg.method : '?'}`);
    }
  }

  const rl = createInterface({ input: process.stdin });

  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg: JsonObject;

    try {
      msg = objectOf(parseJson(line));
    } catch {
      return out({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } });
    }

    if (msg.method === 'notifications/cancelled') {
      const req = objectOf(msg.params).requestId;

      return running.get(isString(req) || isNumber(req) ? req : null)?.abort();
    }

    if (isString(msg.method) && msg.method.startsWith('notifications/')) return;
    void onRequest(msg);
  });
  await new Promise((done) => {
    rl.on('close', done);
  });
  await target.close();
}
