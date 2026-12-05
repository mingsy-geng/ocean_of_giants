// Content with revisions (docs/architecture.md section 6): the merged content changes only by revisions
// (a pack loaded or unloaded, a patch applied, an edit), each with the keys and the paths it changed. The content
// object stays the same (the game holds it); a key's value is replaced, never changed in place, so what didn't
// change is shared. Consumers watch the keys they derive from (`watch('maps', rebuild)`). Edits are JSON Patch (RFC
// 6902: add, remove, replace, test) with their inverse made as they apply, for undo and for unloading.
import type { TSchema } from '@sinclair/typebox';
import { isJsonObject, isNumber, issues, uncommented, type Json } from '../../kernel';

export type PatchOp =
  | { op: 'add' | 'replace'; path: string; value: Json }
  | { op: 'remove'; path: string }
  | { op: 'test'; path: string; value: Json };

/** A revision: what changed, by key and path. */
export interface Revision {
  n: number;
  keys: string[];
  paths: string[];
  /** Who made it: a pack's id, an editor, an agent. */
  by: string;
}

/** What an edit did: done (with its inverse), or why not. */
export type PatchResult = { ok: true; inverse: PatchOp[]; revision: Revision } | { ok: false; why: string };

const unescape = (s: string): string => s.replace(/~1/g, '/').replace(/~0/g, '~');

/** A JSON Pointer's segments ('/berths/2/lx' -> ['berths', '2', 'lx']); a path that is not one (no leading '/')
 *  throws, as RFC 6901 has it, rather than lose its first segment. */
export const pointer = (path: string): string[] => {
  if (path === '') return [];

  if (!path.startsWith('/')) throw new Error(`'${path}' is not a JSON pointer: it starts with '/'`);

  return path.split('/').slice(1).map(unescape);
};

/** An array's index as a pointer gives it: digits with no leading zero (RFC 6901), else NaN ('' is no index). */
const indexOf = (s: string): number => (/^(0|[1-9][0-9]*)$/.test(s) ? Number(s) : NaN);

/** The first number in `v` that JSON cannot hold (NaN, Infinity), by its path; null if there is none. */
function unjson(v: Json, at = ''): string | null {
  if (isNumber(v)) return Number.isFinite(v) ? null : at || '/';

  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const bad = unjson(v[i] ?? null, `${at}/${i}`);

      if (bad) return bad;
    }
  } else if (isJsonObject(v))
    for (const [k, x] of Object.entries(v)) {
      const bad = unjson(x, `${at}/${k}`);

      if (bad) return bad;
    }

  return null;
}

/** A `test` op that failed: where, and what is there (its JSON, cut short), so the next try can be right. */
function testFailed(path: string, was: Json | undefined): string {
  const there = was === undefined ? 'nothing' : JSON.stringify(was);

  return `test failed at ${path || "''"}: it is ${there.length > 120 ? `${there.slice(0, 117)}...` : there}`;
}

/**
 * Apply ops to a copy of `doc`; returns the new value and the inverse ops (in the order to apply them), or why not.
 * `guard`: the inverse tests, before it undoes each op, that what the op wrote is still there, so an undo after
 * another change to the same place (an edit made past the history) fails instead of undoing the wrong thing.
 */
export function applyPatch(
  doc: Json,
  ops: readonly PatchOp[],
  guard = false,
): { value: Json; inverse: PatchOp[] } | { why: string } {
  let root: Json = structuredClone(doc);
  const inverse: PatchOp[] = [];

  for (const op of ops) {
    let segs: string[];

    try {
      segs = pointer(op.path);
    } catch (e) {
      return { why: e instanceof Error ? e.message : String(e) };
    }

    if (op.op !== 'remove' && op.op !== 'test') {
      const bad = unjson(op.value);

      if (bad) return { why: `${op.path}: ${bad === '/' ? 'the value' : bad} is not a number JSON can hold` };
    }

    if (!segs.length) {
      if (op.op === 'test') {
        if (JSON.stringify(root) !== JSON.stringify(op.value)) return { why: testFailed('', root) };
        continue;
      }

      if (op.op === 'remove') return { why: 'cannot remove the whole document' };
      inverse.unshift({ op: 'replace', path: '', value: root });
      root = structuredClone(op.value);
      continue;
    }

    const last = segs[segs.length - 1];
    let parent: Json = root;

    for (const s of segs.slice(0, -1)) {
      const next: Json | undefined = Array.isArray(parent)
        ? parent[indexOf(s)]
        : isJsonObject(parent)
          ? parent[s]
          : undefined;

      if (next === undefined) return { why: `no ${op.path}: '${s}' is missing` };
      parent = next;
    }

    if (Array.isArray(parent)) {
      const i = last === '-' ? parent.length : indexOf(last);

      if (!Number.isInteger(i) || i < 0 || i > parent.length) return { why: `${op.path}: no index ${last}` };

      if (op.op === 'add') {
        const at = op.path.replace(/\/-$/, `/${i}`);
        parent.splice(i, 0, structuredClone(op.value));
        inverse.unshift({ op: 'remove', path: at });

        if (guard) inverse.unshift({ op: 'test', path: at, value: structuredClone(op.value) });
      } else if (op.op === 'test') {
        if (JSON.stringify(parent[i]) !== JSON.stringify(op.value)) return { why: testFailed(op.path, parent[i]) };
      } else if (i >= parent.length) return { why: `${op.path}: no index ${last}` };
      else if (op.op === 'remove') {
        inverse.unshift({ op: 'add', path: op.path, value: parent[i] });
        parent.splice(i, 1);
      } else {
        inverse.unshift({ op: 'replace', path: op.path, value: parent[i] });
        parent[i] = structuredClone(op.value);

        if (guard) inverse.unshift({ op: 'test', path: op.path, value: structuredClone(op.value) });
      }
    } else if (isJsonObject(parent)) {
      const had = last in parent,
        was = parent[last];

      if (op.op === 'test') {
        if (JSON.stringify(was) !== JSON.stringify(op.value)) return { why: testFailed(op.path, was) };
      } else if (op.op === 'remove') {
        if (!had) return { why: `no ${op.path} to remove` };
        inverse.unshift({ op: 'add', path: op.path, value: was });
        delete parent[last];
      } else {
        if (op.op === 'replace' && !had) return { why: `no ${op.path} to replace` };
        inverse.unshift(had ? { op: 'replace', path: op.path, value: was } : { op: 'remove', path: op.path });
        parent[last] = structuredClone(op.value);

        if (guard) inverse.unshift({ op: 'test', path: op.path, value: structuredClone(op.value) });
      }
    } else return { why: `${op.path}: its parent is not an object or an array` };
  }

  return { value: root, inverse };
}

type Watcher = (r: Revision) => void;

/** How the revisions reach the content the game holds: a key's value read as plain data, and swapped. */
export interface ContentAccess {
  get(key: string): Json | undefined;
  /** Swap a key's value (it has passed the key's schema). */
  set(key: string, value: Json): void;
  /** The schema of a key's value, to check an edit. */
  schemaOf(key: string): TSchema | undefined;
  /** What else is wrong with a key's new value (`before` is its value now), past its schema: what makes no sense,
   *  or what the game cannot build from it. Why not, or null. */
  check?(key: string, before: Json, after: Json): string | null;
}

/** The content and its revisions: its keys are swapped, never edited in place. */
export class ContentRevisions {
  private n = 0;
  private watchers = new Map<string, Set<Watcher>>();
  readonly history: Revision[] = [];

  constructor(private readonly access: ContentAccess) {}

  /** A key's value now, as plain data. */
  get(key: string): Json | undefined {
    return this.access.get(key);
  }

  get revision(): number {
    return this.n;
  }

  /** Apply a JSON Patch to one content key (paths within it); checked against the key's schema and the game's own
   *  check before anything changes; watchers told. `guard`: the inverse tests first (applyPatch). */
  patch(key: string, ops: readonly PatchOp[], by = 'edit', guard = false): PatchResult {
    const before = this.access.get(key);

    if (before === undefined) return { ok: false, why: `no content key '${key}'` };

    const r = applyPatch(before, ops, guard);

    if ('why' in r) return { ok: false, why: `${key}: ${r.why}` };

    const schema = this.access.schemaOf(key);

    if (schema) {
      const found = issues(schema, uncommented(r.value), 3);

      if (found.length) return { ok: false, why: `${key} ${found.map((f) => `${f.path}: ${f.message}`).join('; ')}` };
    }

    const wrong = this.access.check?.(key, before, r.value);

    if (wrong) return { ok: false, why: `${key}: ${wrong}` };
    this.access.set(key, r.value);

    return {
      ok: true,
      inverse: r.inverse,
      revision: this.commit(
        [key],
        ops.map((o) => `/${key}${o.path}`),
        by,
      ),
    };
  }

  /** Put a key's whole value (a pack loaded or unloaded); returns the revision. */
  set(key: string, value: Json, by: string): Revision {
    this.access.set(key, value);

    return this.commit([key], [`/${key}`], by);
  }

  /** Be told when a key changes (`'*'`: any key), until `signal` aborts; returns the way to stop. */
  watch(key: string, fn: Watcher, signal?: AbortSignal): () => void {
    const set = this.watchers.get(key) ?? new Set<Watcher>();
    set.add(fn);
    this.watchers.set(key, set);
    const off = (): void => void set.delete(fn);
    signal?.addEventListener('abort', off, { once: true });

    return off;
  }

  private commit(keys: string[], paths: string[], by: string): Revision {
    const rev: Revision = { n: ++this.n, keys, paths, by };
    this.history.push(rev);

    for (const k of keys) for (const w of this.watchers.get(k) ?? []) w(rev);

    for (const w of this.watchers.get('*') ?? []) w(rev);

    return rev;
  }
}
