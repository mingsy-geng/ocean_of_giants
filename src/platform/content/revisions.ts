// Content with revisions (docs/architecture.md section 6): the merged content changes only by revisions
// (a pack loaded or unloaded, a patch applied, an edit), each with the keys and the paths it changed. The content
// object stays the same (the game holds it); a key's value is replaced, never changed in place, so what didn't
// change is shared. Consumers watch the keys they derive from (`watch('maps', rebuild)`). Edits are JSON Patch (RFC
// 6902: add, remove, replace, test) with their inverse made as they apply, for undo and for unloading.
import type { TSchema } from '@sinclair/typebox';
import { isJsonObject, issues, uncommented, type Json } from '../../kernel';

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

/** A JSON Pointer's segments ('/berths/2/lx' -> ['berths', '2', 'lx']). */
export const pointer = (path: string): string[] => (path === '' ? [] : path.split('/').slice(1).map(unescape));

/** Apply ops to a copy of `doc`; returns the new value and the inverse ops (in the order to apply them), or why not. */
export function applyPatch(doc: Json, ops: readonly PatchOp[]): { value: Json; inverse: PatchOp[] } | { why: string } {
  let root: Json = structuredClone(doc);
  const inverse: PatchOp[] = [];

  for (const op of ops) {
    const segs = pointer(op.path);

    if (!segs.length) {
      if (op.op === 'test') {
        if (JSON.stringify(root) !== JSON.stringify(op.value)) return { why: `test failed at '' ` };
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
        ? parent[Number(s)]
        : isJsonObject(parent)
          ? parent[s]
          : undefined;

      if (next === undefined) return { why: `no ${op.path}: '${s}' is missing` };
      parent = next;
    }

    if (Array.isArray(parent)) {
      const i = last === '-' ? parent.length : Number(last);

      if (!Number.isInteger(i) || i < 0 || i > parent.length) return { why: `${op.path}: no index ${last}` };

      if (op.op === 'add') {
        parent.splice(i, 0, structuredClone(op.value));
        inverse.unshift({ op: 'remove', path: op.path.replace(/\/-$/, `/${i}`) });
      } else if (op.op === 'test') {
        if (JSON.stringify(parent[i]) !== JSON.stringify(op.value)) return { why: `test failed at ${op.path}` };
      } else if (i >= parent.length) return { why: `${op.path}: no index ${last}` };
      else if (op.op === 'remove') {
        inverse.unshift({ op: 'add', path: op.path, value: parent[i] });
        parent.splice(i, 1);
      } else {
        inverse.unshift({ op: 'replace', path: op.path, value: parent[i] });
        parent[i] = structuredClone(op.value);
      }
    } else if (isJsonObject(parent)) {
      const had = last in parent,
        was = parent[last];

      if (op.op === 'test') {
        if (JSON.stringify(was) !== JSON.stringify(op.value)) return { why: `test failed at ${op.path}` };
      } else if (op.op === 'remove') {
        if (!had) return { why: `no ${op.path} to remove` };
        inverse.unshift({ op: 'add', path: op.path, value: was });
        delete parent[last];
      } else {
        if (op.op === 'replace' && !had) return { why: `no ${op.path} to replace` };
        inverse.unshift(had ? { op: 'replace', path: op.path, value: was } : { op: 'remove', path: op.path });
        parent[last] = structuredClone(op.value);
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

  /** Apply a JSON Patch to one content key (paths within it); checked against the key's schema; watchers told. */
  patch(key: string, ops: readonly PatchOp[], by = 'edit'): PatchResult {
    const before = this.access.get(key);

    if (before === undefined) return { ok: false, why: `no content key '${key}'` };

    const r = applyPatch(before, ops);

    if ('why' in r) return { ok: false, why: `${key}: ${r.why}` };

    const schema = this.access.schemaOf(key);

    if (schema) {
      const found = issues(schema, uncommented(r.value), 3);

      if (found.length) return { ok: false, why: `${key} ${found.map((f) => `${f.path}: ${f.message}`).join('; ')}` };
    }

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
