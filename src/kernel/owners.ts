// Ownership (docs/architecture.md, principle 6 and section 4): whatever registers can unregister. A
// game's registries, schedule, buses and hook lists share one `Owners`. While a plugin registers, its id is the
// current owner, and everything added meanwhile is stamped with it, whichever path it came by (the plugin's API or
// the game it was handed). Unloading the plugin drops all it added and restores what it overrode.

/** Something that keeps owned entries: a registry, a hook list, the schedule, a bus. */
export interface Owned {
  /** What it holds, for messages and the inspector: 'role', 'system', 'command'... */
  readonly kind: string;
  /** Drop every entry `owner` added (restoring what it overrode); how many went. */
  dropOwner(owner: string): number;
  /** Every entry, with its owner (the overridden ones too): for comparing registries and for the inspector. */
  owned(): OwnedEntry[];
}

export interface OwnedEntry {
  key: string;
  owner: string;
}

/** The owner of what the game registers outside any plugin. */
export const CORE_OWNER = 'core';

export class Owners {
  private stack: string[] = [CORE_OWNER];
  private parts: Owned[] = [];

  /** Who registers now. */
  get current(): string {
    return this.stack[this.stack.length - 1];
  }

  /** Run `fn` with `owner` stamped on everything it registers. */
  as<T>(owner: string, fn: () => T): T {
    this.stack.push(owner);

    try {
      return fn();
    } finally {
      this.stack.pop();
    }
  }

  /** The same, for a registration that awaits. */
  async asAsync<T>(owner: string, fn: () => Promise<T>): Promise<T> {
    this.stack.push(owner);

    try {
      return await fn();
    } finally {
      this.stack.pop();
    }
  }

  /** A registry, list or bus joins: it will drop an owner's entries with the rest. */
  join(part: Owned): void {
    this.parts.push(part);
  }

  /** Drop everything `owner` added, everywhere; how many entries went. */
  drop(owner: string): number {
    return this.parts.reduce((n, p) => n + p.dropOwner(owner), 0);
  }

  /** Every owned entry, as `kind key owner` lines in a stable order: two games registered alike describe alike. */
  describe(): string[] {
    return this.parts.flatMap((p) => p.owned().map((e) => `${p.kind} ${e.key} ${e.owner}`));
  }

  /** The owners that have entries now. */
  owners(): string[] {
    return [...new Set(this.parts.flatMap((p) => p.owned().map((e) => e.owner)))];
  }
}

/** A list of hooks (the job engine's): pushed in order, each stamped with its owner, iterated as a list. */
export class OwnedList<T> implements Owned, Iterable<T> {
  private items: { value: T; owner: string }[] = [];

  constructor(
    readonly kind: string,
    private readonly owners: Owners = new Owners(),
  ) {
    owners.join(this);
  }

  push(value: T): number {
    return this.items.push({ value, owner: this.owners.current });
  }

  get length(): number {
    return this.items.length;
  }

  *[Symbol.iterator](): Iterator<T> {
    for (const i of this.items) yield i.value;
  }

  dropOwner(owner: string): number {
    const before = this.items.length;
    this.items = this.items.filter((i) => i.owner !== owner);

    return before - this.items.length;
  }

  owned(): OwnedEntry[] {
    return this.items.map((i, n) => ({ key: String(n), owner: i.owner }));
  }
}
