// A keyed registry of definitions or behaviours (roles, step types, conditions, panels, views...). Plugins fill
// registries during registration; lookups by key fail loudly with the registry's name, so a content pack that names
// a missing role says so. Every entry has an owner and may carry a doc; `override` stacks an entry over
// another and the top one wins; dropping an owner removes its entries and pops its overrides, restoring what was
// under them. A key keeps its first place in the order, so a plugin unloaded and loaded again lists as before.
import { Owners, type Owned, type OwnedEntry } from './owners';

interface Entry<T> {
  value: T;
  owner: string;
  doc: string;
}

/** One key as the inspector and the reference see it. */
export interface RegistryEntry {
  key: string;
  owner: string;
  doc: string;
  /** The owners of the entries it overrides, bottom first. */
  under: string[];
}

export class Registry<T> implements Owned {
  private stacks = new Map<string, Entry<T>[]>();
  private rank = new Map<string, number>();
  private order: string[] | null = null;

  constructor(
    readonly kind: string,
    private readonly owners: Owners = new Owners(),
  ) {
    owners.join(this);
  }

  private place(key: string): void {
    if (!this.rank.has(key)) this.rank.set(key, this.rank.size);
    this.order = null;
  }

  /** Add a new key (an error if it is there: override on purpose instead). */
  add(key: string, value: T, doc = ''): T {
    if (this.stacks.get(key)?.length) throw new Error(`${this.kind} '${key}' is already registered`);
    this.stacks.set(key, [{ value, owner: this.owners.current, doc }]);
    this.place(key);

    return value;
  }

  /** Stack an entry over the key's (a mod overriding a built-in); adds it if missing. */
  override(key: string, value: T, doc = ''): T {
    const stack = this.stacks.get(key) ?? [];
    stack.push({ value, owner: this.owners.current, doc: doc || (stack.at(-1)?.doc ?? '') });
    this.stacks.set(key, stack);
    this.place(key);

    return value;
  }

  /** The older name for `override`. */
  replace(key: string, value: T): T {
    return this.override(key, value);
  }

  get(key: string): T | undefined {
    return this.stacks.get(key)?.at(-1)?.value;
  }

  require(key: string): T {
    const v = this.get(key);

    if (v === undefined)
      throw new Error(`unknown ${this.kind} '${key}' (registered: ${this.keys().join(', ') || 'none'})`);

    return v;
  }

  has(key: string): boolean {
    return (this.stacks.get(key)?.length ?? 0) > 0;
  }

  /** The keys, each in the place it first took. */
  keys(): string[] {
    this.order ??= [...this.stacks.keys()].sort((a, b) => (this.rank.get(a) ?? 0) - (this.rank.get(b) ?? 0));

    return this.order;
  }

  values(): T[] {
    return this.keys().map((k) => this.require(k));
  }

  entries(): [string, T][] {
    return this.keys().map((k) => [k, this.require(k)]);
  }

  get size(): number {
    return this.stacks.size;
  }

  /** Who owns the key's entry now. */
  ownerOf(key: string): string | undefined {
    return this.stacks.get(key)?.at(-1)?.owner;
  }

  /** Every key with its owner, its doc and what it overrides. */
  describe(): RegistryEntry[] {
    return this.keys().map((key) => {
      const stack = this.stacks.get(key) ?? [];
      const top = stack[stack.length - 1];

      return { key, owner: top.owner, doc: top.doc, under: stack.slice(0, -1).map((e) => e.owner) };
    });
  }

  dropOwner(owner: string): number {
    let n = 0;

    for (const [key, stack] of this.stacks) {
      const kept = stack.filter((e) => e.owner !== owner);
      n += stack.length - kept.length;

      if (!kept.length) this.stacks.delete(key);
      else this.stacks.set(key, kept);
    }

    if (n) this.order = null;

    return n;
  }

  owned(): OwnedEntry[] {
    return this.keys().flatMap((key) => (this.stacks.get(key) ?? []).map((e) => ({ key, owner: e.owner })));
  }
}
