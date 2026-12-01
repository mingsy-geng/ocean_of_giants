// The engine host's protocol (docs/architecture.md section 10.1): JSON in and JSON out, every call with
// its schema and the level it needs. The same calls serve agents (over MCP), the command line (`oog call`), the
// tests, the batch runner and the page's console (`window.oogHost`). There is no other way in: a call reaches the
// game through its registries, its commands and its store, never past them.
import { Type, type TSchema } from '@sinclair/typebox';
import { fromJSON, issues, toJSON, type Json } from '../kernel';

/** What a connection may do (section 10.2), each level including the ones before it. */
export const LEVELS = ['observe', 'play', 'direct', 'author'] as const;

export type Level = (typeof LEVELS)[number];

export const levelRank = (l: Level): number => LEVELS.indexOf(l);

/** What a call is given as it runs: a way to report progress, a signal to stop, and who is calling. */
export interface CallContext {
  progress: (done: number, total: number | null, message: string) => void;
  signal: AbortSignal;
  by: string;
}

/** A call: its name ('time.advance'), the level it needs, what it does, its arguments' schema, and its body. */
export interface CallDef {
  name: string;
  level: Level;
  doc: string;
  args: TSchema;
  run: (args: Json, cx: CallContext) => Json | Promise<Json>;
}

/** A call's def from its parts (calls.ts makes them; direct-calls.ts and author-calls.ts take its maker). */
export type CallMaker = (
  name: string,
  level: CallDef['level'],
  doc: string,
  args: CallDef['args'],
  run: CallDef['run'],
) => CallDef;

/** A call that could not be made: why, as a code an agent can act on. */
export class HostError extends Error {
  constructor(
    readonly code: 'unknown-call' | 'bad-args' | 'not-granted' | 'not-here' | 'refused' | 'cancelled',
    message: string,
  ) {
    super(message);
  }
}

/** A call's entry in the manifest. */
export interface CallInfo {
  name: string;
  level: Level;
  doc: string;
  args: Json;
}

const quiet = (): void => undefined;

export class EngineHost {
  private calls = new Map<string, CallDef>();
  /** The level granted to the connection (the designer's say: section 10.2). */
  granted: Level;
  /** Who holds the connection ('claude', 'oog call', 'designer'). */
  client = 'agent';

  constructor(granted: Level = 'play') {
    this.granted = granted;
  }

  add(...defs: CallDef[]): void {
    for (const d of defs) this.calls.set(d.name, d);
  }

  has(name: string): boolean {
    return this.calls.has(name);
  }

  /** Every call, with its level, doc and arguments' schema (JSON Schema). */
  list(): CallInfo[] {
    return [...this.calls.values()]
      .map((d) => ({ name: d.name, level: d.level, doc: d.doc, args: toJsonSchema(d.args) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Make a call: its arguments checked against its schema, its level against the grant. */
  async call(name: string, args: Json = {}, cx: Partial<CallContext> = {}): Promise<Json> {
    const d = this.calls.get(name);

    if (!d) throw new HostError('unknown-call', `no call '${name}' (inspect.manifest lists them)`);

    if (levelRank(d.level) > levelRank(this.granted))
      throw new HostError(
        'not-granted',
        `'${name}' needs the level '${d.level}'; this connection has '${this.granted}'`,
      );

    const found = issues(d.args, args, 6);

    if (found.length)
      throw new HostError('bad-args', `${name}: ${found.map((i) => `${i.path} ${i.message}`).join('; ')}`);

    const signal = cx.signal ?? new AbortController().signal;

    return d.run(args, { progress: cx.progress ?? quiet, signal, by: cx.by ?? this.client });
  }
}

/** A TypeBox schema as plain JSON Schema (its symbols dropped). */
export const toJsonSchema = (s: TSchema): Json => fromJSON(toJSON(s));

/** No arguments. */
export const NoArgs = Type.Object({});
