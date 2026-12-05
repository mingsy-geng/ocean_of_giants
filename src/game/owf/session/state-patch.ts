// `state.patch` (docs/architecture.md section 10.1, the `direct` level): a JSON Patch on the store's plain
// data, as a save holds it. Paths name an entity's component (`/entities/ctv1/vessel/pos/x`), a resource
// (`/resources/wind/fixed`), or an entity whole (`add /entities/<id>` with its components: a spawn; `remove`: a
// despawn). Each value written is checked against its key's schema, as a load checks it; resources with a codec are
// the game's derived state and are not patched. The command is logged, so a replay makes the same writes at the same
// tick, and its inverse comes back for undo.
import { fromJSON, isJsonObject, isString, issues, toJSON, type Json, type Store } from '../../../kernel';
import { applyPatch, pointer, type PatchOp } from '../../../platform/content';

export type StatePatchResult = { ok: true; inverse: PatchOp[] } | { ok: false; why: string };

const escape = (s: string): string => s.replace(/~/g, '~0').replace(/\//g, '~1');

/** One op's target: an entity whole, an entity's component, or a resource; and the path within its value. */
type Target =
  | { kind: 'entity'; id: string }
  | { kind: 'component'; id: string; name: string; rest: string }
  | { kind: 'resource'; name: string; rest: string };

function targetOf(path: string): Target | string {
  if (!path.startsWith('/')) return `${path}: a path is a JSON pointer, from '/'`;

  const [root, a, b, ...more] = pointer(path),
    rest = more.length ? `/${more.map(escape).join('/')}` : '';

  if (root === 'entities' && a && !b) return { kind: 'entity', id: a };

  if (root === 'entities' && a && b) return { kind: 'component', id: a, name: b, rest };

  if (root === 'resources' && a) {
    const r = [b, ...more].filter((x) => x !== undefined);

    return { kind: 'resource', name: a, rest: r.length ? `/${r.map(escape).join('/')}` : '' };
  }

  return `${path}: a path names /entities/<id>[/<component>/...] or /resources/<name>/...`;
}

/** Apply ops to the store; all or none (a failed op puts back what the ones before it wrote). */
export function patchState(store: Store, ops: readonly PatchOp[]): StatePatchResult {
  const inverse: PatchOp[] = [];

  // (a failed op puts back what the ones before it wrote)
  const fail = (why: string): StatePatchResult => {
    patchState(store, inverse);

    return { ok: false, why };
  };

  for (const op of ops) {
    const t = targetOf(op.path);

    if (isString(t)) return fail(t);

    if (t.kind === 'entity') {
      if (op.op === 'remove') {
        if (!store.exists(t.id)) return fail(`no entity '${t.id}'`);
        const was: Record<string, Json> = {};

        for (const name of componentsOf(store, t.id)) {
          const key = store.keyOf(name);

          if (key) was[name] = fromJSON(toJSON(store.get(t.id, key)));
        }

        store.despawn(t.id);
        inverse.unshift({ op: 'add', path: op.path, value: was });
      } else if (op.op === 'add') {
        if (store.exists(t.id)) return fail(`entity '${t.id}' is already there`);

        if (!isJsonObject(op.value)) return fail('a spawn gives its components as an object');
        store.spawn(t.id);
        inverse.unshift({ op: 'remove', path: op.path });

        for (const [name, value] of Object.entries(op.value)) {
          const why = write(store, { kind: 'component', id: t.id, name, rest: '' }, value);

          if (why) return fail(why);
        }
      } else return fail(`${op.op} on an entity whole: add (spawn) or remove (despawn) it`);

      continue;
    }

    const before = read(store, t);

    if (isString(before)) return fail(before);
    const r = applyPatch(before ?? {}, [{ ...op, path: t.rest }]);

    if ('why' in r) return fail(`${op.path}: ${r.why}`);
    const why = write(store, t, r.value);

    if (why) return fail(why);
    inverse.unshift(
      ...r.inverse.map((o) => ({ ...o, path: `${op.path.slice(0, op.path.length - t.rest.length)}${o.path}` })),
    );
  }

  return { ok: true, inverse };
}

/** The components an entity has (the store's keys it has a value for). */
function componentsOf(store: Store, id: string): string[] {
  const snap = store.snapshot();

  return Object.entries(snap.components).flatMap(([name, rows]) => (id in rows ? [name] : []));
}

function read(store: Store, t: Exclude<Target, { kind: 'entity' }>): Json | undefined | string {
  const key = store.keyOf(t.name);

  if (!key) return `the store has no '${t.name}'`;

  if (t.kind === 'resource') {
    if ('codec' in key && key.codec) return `'${t.name}' is derived state (a codec's): not patched`;

    return 'init' in key && store.hasResource(key) ? fromJSON(toJSON(store.resource(key))) : null;
  }

  if (!store.exists(t.id)) return `no entity '${t.id}'`;

  return fromJSON(toJSON(store.get(t.id, key) ?? null));
}

function write(store: Store, t: Exclude<Target, { kind: 'entity' }>, value: Json): string | null {
  const key = store.keyOf(t.name);

  if (!key) return `the store has no '${t.name}'`;

  if (key.schema) {
    const found = issues(key.schema, value, 3);

    if (found.length) return `${t.name}: ${found.map((f) => `${f.path} ${f.message}`).join('; ')}`;
  }

  if (t.kind === 'resource') store.setResource(key, value);
  else store.set(t.id, key, value);

  return null;
}
