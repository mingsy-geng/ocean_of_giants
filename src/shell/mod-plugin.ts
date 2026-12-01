// A mod's code (docs/MODDING.md): sim plugins, and a hook to wire itself into the app before it boots.
// Apart from the mod manager (shell/mod-manager.ts), which imports a mod's built code, so the Mod API names it.
import type { SimPlugin } from '../game/owf/session/game';
import type { App } from './app';
import type { ChartRoomRegistries } from '../game/owf/chartroom/model';

export interface ModPlugin {
  /** Sim plugins, registered after the built-in ones. */
  sim?: SimPlugin[];
  /** Called with the app before it boots: register panels, themes, views. */
  app?(app: App): void;
  /** Called with the Chart Room's registries as it opens: a lens, a tool or a card of the mod's. */
  chartroom?(reg: ChartRoomRegistries): void;
}
