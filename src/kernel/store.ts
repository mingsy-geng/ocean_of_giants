// The state store: entities, components and resources, ECS-style (docs/architecture.md section 4).
//
// - An entity is a string id. Components are plain, JSON-safe records attached to entities under a typed key;
//   resources are singletons under a typed key. References between entities are ids, never objects.
// - Iteration is in spawn order, always (before and after a load): systems that walk entities see them in the same
//   order every run, which keeps the game deterministic.
// - `snapshot()` deep-copies the whole state into plain data (resources with a codec encode themselves, e.g. a
//   typed array as run-length coded text); `restore()` puts a snapshot back. A save is a snapshot.
//
// Systems hold component objects only for the length of a call: a restore replaces them.

import { KindGuard, type Static, type TSchema } from '@sinclair/typebox';
import type { Json } from './json';
import { issues } from './schema';

export type EntityId = string;

declare const TYPE: unique symbol;

/** A typed component key: `component('site', Site)` (with its schema and its version), or `component<T>(name)`. */
export interface ComponentKey<T> {
  readonly name: string;
  /** What its data must be: checked on a load and by the tests; the reference and the inspector read it. */
  readonly schema?: TSchema;
  /** Its data's version: a save records it; a change of shape raises it (and brings a migration). */
  readonly version: number;
  readonly [TYPE]?: T;
}

/** How a resource that is not plain JSON (a typed array, say) goes into a snapshot and back. */
export interface ResourceCodec<T> {
  encode(value: T): Json;
  /** Back from a snapshot (a save's, which comes from outside: check what you read). */
  decode(data: Json): T;
}

/** A typed resource key: `resource('clock', Clock, () => ({ t: 0 }))`, or `resource<T>(name, init)`. */
export interface ResourceKey<T> {
  readonly name: string;
  readonly init?: () => T;
  readonly codec?: ResourceCodec<T>;
  /** Derived, rebuilt on load: left out of snapshots. */
  readonly transient?: boolean;
  /** As a component key's. A resource with a codec is checked by its codec, not its schema. */
  readonly schema?: TSchema;
  readonly version: number;
  readonly [TYPE]?: T;
}

/** What else a resource key may carry. */
export interface ResourceOptions<T> {
  codec?: ResourceCodec<T>;
  transient?: boolean;
  version?: number;
}

export function component<S extends TSchema>(name: string, schema: S, version?: number): ComponentKey<Static<S>>;

export function component<T>(name: string): ComponentKey<T>;

export function component(name: string, schema?: TSchema, version = 1): ComponentKey<Json> {
  return schema ? { name, schema, version } : { name, version };
}

export function resource<S extends TSchema>(
  name: string,
  schema: S,
  init?: () => NoInfer<Static<S>>,
  opts?: ResourceOptions<NoInfer<Static<S>>>,
): ResourceKey<Static<S>>;

export function resource<T>(name: string, init?: () => T, opts?: ResourceOptions<T>): ResourceKey<T>;

export function resource<T>(
  name: string,
  a?: TSchema | (() => T),
  b?: (() => T) | ResourceOptions<T>,
  c: ResourceOptions<T> = {},
): ResourceKey<T> {
  const schema = KindGuard.IsSchema(a) ? a : undefined;
  const init = schema ? b : a;
  const opts = (schema ? c : b) ?? {};

  if (init !== undefined && !(init instanceof Function)) throw new Error(`resource '${name}': init must be a function`);

  if (opts instanceof Function) throw new Error(`resource '${name}': options must be an object`);

  const { version = 1, ...rest } = opts;

  if (init && schema) return { name, version, ...rest, init, schema };

  if (init) return { name, version, ...rest, init };

  if (schema) return { name, version, ...rest, schema };

  return { name, version, ...rest };
}

/** A whole store as plain data. */
export type StoreSnapshot = {
  ids: EntityId[];
  components: Record<string, Record<EntityId, Json>>;
  resources: Record<string, Json>;
};

/** A component or a resource as snapshot data: a deep copy, which the store's contract says is plain data. */
function plainCopy<T>(value: T): Json {
  // SAFETY: components and resources without a codec are plain, JSON-safe data (this file's header); the save tests
  // round-trip every one of them through JSON and compare.
  return structuredClone(value) as Json;
}

export class Store {
  private order: EntityId[] = [];
  private rank = new Map<EntityId, number>();
  private tables = new Map<string, Map<EntityId, unknown>>();
  private lists = new Map<string, { ids: EntityId[]; values: unknown[] }>();
  private res = new Map<string, unknown>();
  private codecs = new Map<string, ResourceKey<unknown>>();
  /** Every key the store has seen, by name: their schemas and versions. */
  private keys = new Map<string, ComponentKey<unknown> | ResourceKey<unknown>>();
  private nextRank = 0;

  // ---- entities ----
  spawn(id: EntityId): EntityId {
    if (this.rank.has(id)) throw new Error(`entity '${id}' already exists`);
    this.rank.set(id, this.nextRank++);
    this.order.push(id);

    return id;
  }

  despawn(id: EntityId): void {
    if (!this.rank.has(id)) return;

    for (const [name, table] of this.tables) if (table.delete(id)) this.lists.delete(name);
    this.rank.delete(id);
    this.order = this.order.filter((x) => x !== id);
  }

  exists(id: EntityId): boolean {
    return this.rank.has(id);
  }

  /** Every entity, in spawn order. */
  entities(): readonly EntityId[] {
    return this.order;
  }

  // ---- components ----
  set<T>(id: EntityId, key: ComponentKey<T>, value: T): T {
    if (!this.rank.has(id)) throw new Error(`no entity '${id}' to set '${key.name}' on`);
    let table = this.tables.get(key.name);

    if (!table) this.tables.set(key.name, (table = new Map<EntityId, unknown>()));
    table.set(id, value);
    this.keys.set(key.name, key);
    this.lists.delete(key.name);

    return value;
  }

  get<T>(id: EntityId, key: ComponentKey<T>): T | undefined {
    // SAFETY: set() files a value under its key's name only as the key's T, and restore() only puts back what
    // snapshot() took from there; a key's name is its identity (component<T>(name), resource<T>(name)). The same holds
    // for the casts in req(), all() and resource().
    return this.tables.get(key.name)?.get(id) as T | undefined;
  }

  /** The component, which must be there. */
  req<T>(id: EntityId, key: ComponentKey<T>): T {
    const v = this.tables.get(key.name)?.get(id);

    if (v === undefined) throw new Error(`entity '${id}' has no '${key.name}'`);

    // SAFETY: as get().
    return v as T;
  }

  has<T>(id: EntityId, key: ComponentKey<T>): boolean {
    return this.tables.get(key.name)?.has(id) ?? false;
  }

  remove<T>(id: EntityId, key: ComponentKey<T>): void {
    if (this.tables.get(key.name)?.delete(id)) this.lists.delete(key.name);
  }

  /** The component's values, in spawn order (a cached array: do not mutate it). */
  all<T>(key: ComponentKey<T>): readonly T[] {
    // SAFETY: as get(): the list holds the key's table's values.
    return this.list(key).values as T[];
  }

  /** The ids carrying the component, in spawn order. */
  ids<T>(key: ComponentKey<T>): readonly EntityId[] {
    return this.list(key).ids;
  }

  private list<T>(key: ComponentKey<T>): { ids: EntityId[]; values: unknown[] } {
    let l = this.lists.get(key.name);

    if (l) return l;
    const table = this.tables.get(key.name) ?? new Map<EntityId, unknown>();
    const ids = [...table.keys()].sort((a, b) => (this.rank.get(a) ?? 0) - (this.rank.get(b) ?? 0));
    l = { ids, values: ids.map((id) => table.get(id)) };
    this.lists.set(key.name, l);

    return l;
  }

  // ---- resources ----
  /** The resource; created from its `init` the first time if it has one. */
  resource<T>(key: ResourceKey<T>): T {
    if (this.res.has(key.name)) {
      // SAFETY: as get(): setResource() files a value under its key's name only as the key's T.
      return this.res.get(key.name) as T;
    }

    if (!key.init) throw new Error(`no resource '${key.name}'`);

    return this.setResource(key, key.init());
  }

  setResource<T>(key: ResourceKey<T>, value: T): T {
    this.res.set(key.name, value);
    this.keys.set(key.name, key);

    if (key.codec || key.transient) this.codecs.set(key.name, key);

    return value;
  }

  hasResource<T>(key: ResourceKey<T>): boolean {
    return this.res.has(key.name);
  }

  // ---- schemas ----
  /** Each key's version, by name (a save records them). */
  /** A key the store has seen, by its name (an agent's `state.patch` names components and resources). */
  keyOf(name: string): ComponentKey<unknown> | ResourceKey<unknown> | undefined {
    return this.keys.get(name);
  }

  versions(): Record<string, number> {
    return Object.fromEntries([...this.keys.values()].map((k) => [k.name, k.version]));
  }

  /** What in the store breaks its keys' schemas: `site/s3 /stage: Expected ...`, the first `max` (none: it all holds).
   *  A resource with a codec is left to its codec. */
  check(max = 8): string[] {
    const out: string[] = [];

    for (const k of this.keys.values()) {
      const { schema } = k;

      if (!schema) continue;

      if (this.res.has(k.name) && !('codec' in k && k.codec))
        for (const i of issues(schema, this.res.get(k.name))) out.push(`${k.name} ${i.path}: ${i.message}`);

      for (const [id, v] of this.tables.get(k.name) ?? [])
        for (const i of issues(schema, v, 2)) out.push(`${k.name}/${id} ${i.path}: ${i.message}`);
    }

    return out.slice(0, max);
  }

  // ---- snapshots ----
  snapshot(): StoreSnapshot {
    const components: StoreSnapshot['components'] = {};

    for (const [name, table] of this.tables) {
      const rows: Record<EntityId, Json> = {};

      for (const id of this.order) if (table.has(id)) rows[id] = plainCopy(table.get(id));
      components[name] = rows;
    }

    const resources: StoreSnapshot['resources'] = {};

    for (const [name, value] of this.res) {
      const k = this.codecs.get(name);

      if (k?.transient) continue;
      resources[name] = k?.codec ? k.codec.encode(value) : plainCopy(value);
    }

    return { ids: [...this.order], components, resources };
  }

  /**
   * Replace the whole state with a snapshot. `keys` lists the resource keys whose codecs decode their data
   * (resources without a codec come back as plain data); transient resources are kept as they are.
   */
  restore(snap: StoreSnapshot, keys: readonly ResourceKey<unknown>[] = []): void {
    const byName = new Map(keys.map((k) => [k.name, k]));

    for (const k of this.codecs.values()) if (!byName.has(k.name)) byName.set(k.name, k);
    this.order = [];
    this.rank.clear();
    this.tables.clear();
    this.lists.clear();
    this.nextRank = 0;

    for (const id of snap.ids) this.spawn(id);

    for (const [name, rows] of Object.entries(snap.components)) {
      const table = new Map<EntityId, unknown>();

      for (const id of snap.ids) if (id in rows) table.set(id, structuredClone(rows[id]));
      this.tables.set(name, table);
    }

    for (const name of this.res.keys()) if (!this.codecs.get(name)?.transient) this.res.delete(name);

    for (const [name, data] of Object.entries(snap.resources)) {
      const k = byName.get(name);
      this.res.set(name, k?.codec ? k.codec.decode(data) : structuredClone(data));

      if (k) this.codecs.set(name, k);
    }
  }
}
