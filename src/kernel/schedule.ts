// The schedule: the systems that advance the game, run in order every substep (Bevy's FixedUpdate). A system has an
// order number; plugins insert theirs between existing ones. Ties keep the order
// in which they were added. Each system is owned: dropping its owner removes it, and one added again
// keeps its first place among ties.
import { Owners, type Owned, type OwnedEntry } from './owners';

export interface System<C> {
  /** Unique, e.g. 'fleet.motion'. */
  readonly id: string;
  /** Lower runs first. The core uses 0 (clock), 10-60 (environment, fleet), 100-299 (the phase), 300 (life). */
  readonly order: number;
  /** When it runs: each substep of the clock (the default), or each turn (the Chart Room's month). */
  readonly cadence?: 'substep' | 'turn';
  /** Skip this substep when false (e.g. a phase's systems while another phase is active). */
  enabled?(ctx: C): boolean;
  run(ctx: C, dtH: number): void;
}

export class Schedule<C> implements Owned {
  readonly kind = 'system';
  private systems: System<C>[] = [];
  private seq = new Map<string, number>();
  private owner = new Map<string, string>();
  private n = 0;

  constructor(private readonly owners: Owners = new Owners()) {
    owners.join(this);
  }

  add(system: System<C>): this {
    if (this.owner.has(system.id)) throw new Error(`system '${system.id}' is already scheduled`);

    if (!this.seq.has(system.id)) this.seq.set(system.id, this.n++);
    this.owner.set(system.id, this.owners.current);
    this.systems.push(system);
    this.sort();

    return this;
  }

  /** Swap a system for another with the same id (a mod changing a rule), keeping its place unless the order changes. */
  replace(system: System<C>): this {
    const i = this.systems.findIndex((s) => s.id === system.id);

    if (i < 0) throw new Error(`no system '${system.id}' to replace`);
    this.systems[i] = system;
    this.sort();

    return this;
  }

  remove(id: string): this {
    this.systems = this.systems.filter((s) => s.id !== id);
    this.owner.delete(id);

    return this;
  }

  has(id: string): boolean {
    return this.owner.has(id);
  }

  dropOwner(owner: string): number {
    const ids = [...this.owner].flatMap(([id, o]) => (o === owner ? [id] : []));

    for (const id of ids) this.remove(id);

    return ids.length;
  }

  owned(): OwnedEntry[] {
    return this.systems.map((s) => ({ key: s.id, owner: this.owner.get(s.id) ?? '' }));
  }

  list(): readonly System<C>[] {
    return this.systems;
  }

  /** Systems switched off (`systems.set`, a logged command: the debugger's and the agents' switch). */
  readonly off = new Set<string>();

  /** Switch a system on or off; false if there is none by that id. */
  setOn(id: string, on: boolean): boolean {
    if (!this.has(id)) return false;

    if (on) this.off.delete(id);
    else this.off.add(id);

    return true;
  }

  /** One substep: the substep systems, in order. */
  run(ctx: C, dtH: number): void {
    for (const s of this.systems)
      if (s.cadence !== 'turn' && !this.off.has(s.id) && (!s.enabled || s.enabled(ctx))) s.run(ctx, dtH);
  }

  /** One turn: the turn systems, in order (each given a turn's length, 1). */
  turn(ctx: C): void {
    for (const s of this.systems)
      if (s.cadence === 'turn' && !this.off.has(s.id) && (!s.enabled || s.enabled(ctx))) s.run(ctx, 1);
  }

  private sort(): void {
    this.systems.sort((a, b) => a.order - b.order || (this.seq.get(a.id) ?? 0) - (this.seq.get(b.id) ?? 0));
  }
}
