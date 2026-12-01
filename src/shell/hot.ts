// A mod's code reloaded in a running game (docs/architecture.md section 8): its sim plugins
// unload (their systems, hooks and handlers go; what they overrode comes back) and the new ones register; its app
// hook does the same, and the HUD swaps its panels. The game keeps its state: a mod's resources stay in the store.
import type { App } from './app';
import type { ModPlugin } from './mod-plugin';

export function reloadMod(app: App, id: string, mod: ModPlugin): void {
  const g = app.game;

  for (const p of mod.sim ?? []) g.plugins.reloadSync(p, g.pluginApi());
  const { before, after } = app.present.reloadMod(app, id, mod);

  for (const panel of before) app.hud.remove(panel);

  for (const panel of after) {
    const def = app.present.panels.get(panel);

    if (def) app.hud.add(def);
  }

  console.info(`[mods] ${id} reloaded: ${g.plugins.loaded().join(', ')}`);
}
