// Fixed tables (labels, colours, builders by kind) keep their own keys, so a misspelt key in code fails to compile;
// looking one up with a key that comes from data (a vessel's kind, a key pressed, a mod's id) says it may be missing.

/** The table's own entry for `key`, or undefined (never one inherited from Object, like `constructor`). */
export function lookup<V>(table: Readonly<Record<string, V>>, key: string): V | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

/** The table's own entry for `key`, which must be there: data naming a missing one is a bug, so it says which. */
export function entry<V>(table: Readonly<Record<string, V>>, key: string, what: string): V {
  const v = lookup(table, key);

  if (v === undefined) throw new Error(`no ${what} '${key}'`);

  return v;
}

/** A value the data promises (a definition found by its id, a list's last item): it, or an error naming what was
 * missing. The checked alternative to a `!`. */
export function found<V>(v: V | null | undefined, what: string): V {
  if (v == null) throw new Error(`missing ${what}`);

  return v;
}

/** A map's value for `key`, made and kept on the first ask. */
export function upsert<K, V>(m: Map<K, V>, key: K, make: () => V): V {
  const had = m.get(key);

  if (had !== undefined) return had;
  const v = make();
  m.set(key, v);

  return v;
}
