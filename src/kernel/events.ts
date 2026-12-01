// A typed event bus: the sim emits what happened (payloads are ids and plain data, never live objects); the app,
// audio, UI and plugins listen. The sim never calls them directly. A listener added while a plugin registers
// is that plugin's, and goes when it unloads.
import { CORE_OWNER, Owners, type Owned, type OwnedEntry } from './owners';
import type { TableCheck } from './schema';

export type Listener<P> = (payload: P) => void;

export class EventBus<E extends object> implements Owned {
  readonly kind = 'listener';
  private listeners = new Map<keyof E, Listener<never>[]>();
  private any: ((type: keyof E, payload: E[keyof E]) => void)[] = [];
  private owner = new Map<Listener<never>, string>();

  constructor(private readonly owners: Owners = new Owners()) {
    owners.join(this);
  }

  /** Listen; returns the function that stops listening. */
  on<K extends keyof E>(type: K, fn: Listener<E[K]>): () => void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);

    if (this.owners.current !== CORE_OWNER) this.owner.set(fn, this.owners.current);

    return () => this.off(type, fn);
  }

  dropOwner(owner: string): number {
    let n = 0;

    for (const [type, list] of this.listeners) {
      const kept = list.filter((f) => this.owner.get(f) !== owner);
      n += list.length - kept.length;
      this.listeners.set(type, kept);
    }

    for (const [f, o] of this.owner) if (o === owner) this.owner.delete(f);

    return n;
  }

  owned(): OwnedEntry[] {
    return [...this.listeners].flatMap(([type, list]) =>
      list.flatMap((f) => {
        const o = this.owner.get(f);

        return o ? [{ key: String(type), owner: o }] : [];
      }),
    );
  }

  once<K extends keyof E>(type: K, fn: Listener<E[K]>): () => void {
    const off = this.on(type, (p) => {
      off();
      fn(p);
    });

    return off;
  }

  off<K extends keyof E>(type: K, fn: Listener<E[K]>): void {
    const list = this.listeners.get(type);

    if (list)
      this.listeners.set(
        type,
        // SAFETY: a widening for the comparison only: fn was stored under its type by on().
        list.filter((f) => f !== (fn as Listener<never>)),
      );
  }

  /** Every event (logging, tests, replays). */
  onAny(fn: (type: keyof E, payload: E[keyof E]) => void): () => void {
    this.any.push(fn);

    return () => (this.any = this.any.filter((f) => f !== fn));
  }

  /** A strict bus checks every payload against its event's schema (in development and the tests). */
  check: TableCheck | null = null;

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const bad = this.check?.(String(type), payload);

    if (bad) throw new Error(`the event '${String(type)}' was emitted with a payload not its own: ${bad}`);

    // SAFETY: on() files a listener only under the type whose payloads it takes.
    const list = (this.listeners.get(type) ?? []) as Listener<E[K]>[];

    for (const fn of list) fn(payload);

    for (const fn of this.any) fn(type, payload);
  }
}
