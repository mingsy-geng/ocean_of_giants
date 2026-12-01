// Plugins assemble the game (Bevy's add_plugins): each registers what it brings (systems, roles, step types,
// commands, panels, views, themes...) into the API it is given. The host orders them by their dependencies and
// registers each once. The built-in game is a set of plugins; a mod is one more. Whatever a plugin
// registers is stamped with its id (kernel/owners.ts), so the host can unload it, and its dependents first, and load
// it again: the registries come back as they were.
import { Owners } from './owners';

export interface Plugin<Api> {
  readonly id: string;
  readonly dependsOn?: readonly string[];
  register(api: Api): void | Promise<void>;
  /** Release what the registries can't see (timers, sockets, its own entities), after its entries have been
   *  dropped: on an unload, or before a reload (a new version of it registers next; the game keeps its state). */
  dispose?(why: 'unload' | 'reload'): void;
}

/** What `checkUnload` found: whether the registries came back the same, what was unloaded, and any difference. */
export interface UnloadCheck {
  same: boolean;
  gone: string[];
  lost: string[];
  gained: string[];
}

export class PluginHost<Api> {
  private plugins = new Map<string, Plugin<Api>>();
  private done: string[] = [];

  constructor(readonly owners: Owners = new Owners()) {}

  use(...plugins: Plugin<Api>[]): this {
    for (const p of plugins) {
      if (this.plugins.has(p.id)) throw new Error(`plugin '${p.id}' is already in use`);
      this.plugins.set(p.id, p);
    }

    return this;
  }

  /** The plugins in registration order: each after everything it depends on (then in the order given). */
  ordered(): Plugin<Api>[] {
    const out: Plugin<Api>[] = [];
    const state = new Map<string, 'visiting' | 'done'>();

    const visit = (p: Plugin<Api>, path: string[]): void => {
      const s = state.get(p.id);

      if (s === 'done') return;

      if (s === 'visiting') throw new Error(`plugin dependency cycle: ${[...path, p.id].join(' -> ')}`);
      state.set(p.id, 'visiting');

      for (const d of p.dependsOn ?? []) {
        const dep = this.plugins.get(d);

        if (!dep) throw new Error(`plugin '${p.id}' needs '${d}', which is not in use`);
        visit(dep, [...path, p.id]);
      }

      state.set(p.id, 'done');
      out.push(p);
    };

    for (const p of this.plugins.values()) visit(p, []);

    return out;
  }

  /** The plugins registered now, in the order they were. */
  loaded(): string[] {
    return [...this.done];
  }

  async registerAll(api: Api): Promise<string[]> {
    for (const p of this.ordered()) {
      if (this.done.includes(p.id)) continue;
      await this.owners.asAsync(p.id, async () => p.register(api));
      this.done.push(p.id);
    }

    return [...this.done];
  }

  /** The same, for plugins whose `register` is synchronous (the sim's). */
  registerAllSync(api: Api): string[] {
    for (const p of this.ordered()) {
      if (this.done.includes(p.id)) continue;
      const r = this.owners.as(p.id, () => p.register(api));

      if (r instanceof Promise) throw new Error(`plugin '${p.id}' registers asynchronously: use registerAll`);
      this.done.push(p.id);
    }

    return [...this.done];
  }

  /** The loaded plugins that depend on `id`, directly or not, the last loaded first (the order to unload them). */
  dependents(id: string): string[] {
    const deps = new Set<string>();

    for (let grew = true; grew;) {
      grew = false;

      for (const p of this.done)
        if (!deps.has(p) && (this.plugins.get(p)?.dependsOn ?? []).some((d) => d === id || deps.has(d))) {
          deps.add(p);
          grew = true;
        }
    }

    return [...this.done].reverse().filter((p) => deps.has(p));
  }

  /** Unload a plugin, its dependents first: all they registered goes, and what they overrode comes back.
   *  Returns the ids unloaded, in that order. The plugins stay in use, ready to load again. */
  unload(id: string, why: 'unload' | 'reload' = 'unload'): string[] {
    if (!this.done.includes(id)) return [];

    const gone = [...this.dependents(id), id];

    for (const p of gone) {
      this.owners.drop(p);
      this.plugins.get(p)?.dispose?.(why);
      this.done = this.done.filter((x) => x !== p);
    }

    return gone;
  }

  /** The unload check (`oog check unload`): unload a plugin (and its dependents), load them again, and say
   *  whether every registry, schedule, bus and hook list holds what it held, owner for owner, in the same order. */
  checkUnload(id: string, api: Api): UnloadCheck {
    const before = this.owners.describe();
    const gone = this.unload(id);
    this.registerAllSync(api);
    const after = this.owners.describe();

    const lost = before.filter((l) => !after.includes(l)),
      gained = after.filter((l) => !before.includes(l));

    return { same: before.join('\n') === after.join('\n'), gone, lost, gained };
  }

  /** Swap a plugin for a new version in a running game: unload it (its dependents first), then load it and them
   *  again, in dependency order. Returns the ids loaded. */
  reloadSync(plugin: Plugin<Api>, api: Api): string[] {
    this.unload(plugin.id, 'reload');
    this.plugins.set(plugin.id, plugin);

    return this.registerAllSync(api);
  }
}
