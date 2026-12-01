// The app's plugins (docs/architecture.md section 5): the presentation's tables as registries the app
// owns, filled by plugins: `present.render` (each role's work, each vessel's gear), `owf.ui` (the HUD's panels),
// `shell.keys` (the key map), then the mods' app hooks, each under its own id. One owner scope, so a mod's panels
// are its own.
import { Owners, PluginHost, Registry, type Plugin } from '../kernel';
import { panelDef, registerBuiltinPanels, type PanelRegistry } from '../game/owf/ui';
import { renderRegistries, type RenderRegistries } from '../present/render/registries';
import { WORK_PRESENTERS } from '../present/render/work-roles';
import { VESSEL_GEAR } from '../present/render/views/fleet';
import { KEYMAP } from './input';
import type { App } from './app';
import type { ModPlugin } from './mod-plugin';
import { makeModPanel } from './mod-panel';
import { makeEditorPanel, type EditorPanel } from './editor-host';
import { BUILTIN_WAYS, type WayToPlay } from './modes/ways';

/** What an app plugin registers into. */
export interface AppPluginApi {
  app: App;
  panels: PanelRegistry;
  render: RenderRegistries;
  /** The key map: a key (or a chord: 'ctrl+s') to an action. */
  keys: Registry<string>;
  /** Actions a plugin adds (what its keys do). */
  actions: Registry<(e: KeyboardEvent) => void>;
  /** The ways to play. */
  modes: Registry<WayToPlay>;
}

declare module '../present/ui/hud' {
  // the shell's panels' kinds
  interface HudPanels {
    editor: EditorPanel;
    modManager: ReturnType<typeof makeModPanel>;
  }
}

export type AppPlugin = Plugin<AppPluginApi>;

export const BUILTIN_APP_PLUGINS: AppPlugin[] = [
  {
    id: 'present.render',
    register({ render }) {
      for (const [role, w] of Object.entries(WORK_PRESENTERS)) render.work.add(role, w);

      for (const [cls, g] of Object.entries(VESSEL_GEAR)) render.gear.add(cls, g);
    },
  },
  { id: 'owf.ui', register: ({ panels }) => registerBuiltinPanels(panels) },
  // the ways to play
  {
    id: 'owf.modes',
    dependsOn: ['owf.ui'],
    register({ modes }) {
      for (const [id, way] of BUILTIN_WAYS) modes.add(id, way, way.label);
    },
  },
  {
    id: 'shell.keys',
    register({ keys }) {
      for (const [key, action] of Object.entries(KEYMAP)) keys.add(key, action);
    },
  },
  // the editor: its window, Shift+E; undo and redo
  {
    id: 'shell.editor',
    dependsOn: ['owf.ui'],
    register({ app, panels, keys, actions }) {
      panels.add(
        'editor',
        panelDef('editor', (hud) => makeEditorPanel(app, hud)),
      );
      keys.add('shift+e', 'editor');
      keys.add('ctrl+z', 'undo');
      keys.add('ctrl+y', 'redo');
      keys.add('ctrl+shift+z', 'redo');
      actions.add('editor', () => app.hud.get('editor')?.editor.toggle());
      actions.add('undo', (e) => {
        const ed = app.hud.get('editor')?.editor;

        if (ed?.open) {
          e.preventDefault();
          ed.undo();
        }
      });
      actions.add('redo', (e) => {
        const ed = app.hud.get('editor')?.editor;

        if (ed?.open) {
          e.preventDefault();
          ed.redo();
        }
      });
    },
  },
  // the mod manager's window
  {
    id: 'shell.mods',
    dependsOn: ['owf.ui'],
    register({ app, panels, keys }) {
      panels.add(
        'modManager',
        panelDef('modManager', (hud) => makeModPanel(hud, app.mods)),
      );
      keys.add('shift+m', 'mods');
    },
  },
];

/** The panels a mod owned before a reload and owns after it. */
export interface PanelSwap {
  before: string[];
  after: string[];
}

export class AppPlugins {
  readonly owners = new Owners();
  readonly panels: PanelRegistry = new Registry('panel', this.owners);
  readonly render = renderRegistries(this.owners);
  readonly keys = new Registry<string>('key', this.owners);
  readonly actions = new Registry<(e: KeyboardEvent) => void>('action', this.owners);
  readonly modes = new Registry<WayToPlay>('way to play', this.owners);
  readonly host = new PluginHost<AppPluginApi>(this.owners).use(...BUILTIN_APP_PLUGINS);

  /** A mod's app hook, as an app plugin under the mod's id. */
  useMod(id: string, mod: ModPlugin): void {
    if (mod.app) this.host.use({ id, dependsOn: ['owf.ui'], register: ({ app }) => mod.app?.(app) });
  }

  /** A mod's app hook swapped for a new version: its old entries go, the new ones come. Returns the
   *  panels it owned before and owns now, for the HUD to swap. */
  reloadMod(app: App, id: string, mod: ModPlugin): PanelSwap {
    const owned = (): string[] => this.panels.describe().flatMap((e) => (e.owner === id ? [e.key] : []));
    const before = owned();

    if (mod.app)
      this.host.reloadSync(
        { id, dependsOn: ['owf.ui'], register: ({ app: a }) => mod.app?.(a) },
        { app, panels: this.panels, render: this.render, keys: this.keys, actions: this.actions, modes: this.modes },
      );

    return { before, after: owned() };
  }

  /** Register every plugin not yet registered (the app calls it as it boots, before the HUD and the views). */
  register(app: App): void {
    this.host.registerAllSync({
      app,
      panels: this.panels,
      render: this.render,
      keys: this.keys,
      actions: this.actions,
      modes: this.modes,
    });
  }

  /** In development, reload a running mod's code when its built file changes (`oog mod dev`), within a
   *  second: the mods the address named and those loaded since (none is bundled with the game). */
  watch(app: App): void {
    if (import.meta.env.DEV) app.mods.watch(app.life.signal);
  }

  /** The key map as a table (input reads it). */
  keyMap(): Record<string, string> {
    return Object.fromEntries(this.keys.entries());
  }
}
