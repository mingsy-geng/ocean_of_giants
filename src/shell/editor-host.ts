// The editor in the 3D app: the shell's side of editor/editor.ts. It reads and edits the game's content
// (the `edit.apply` command), lists the store's vessels, points the camera, runs the clock, keeps a snapshot for "Play
// from here", keeps the workspace pack in the browser and writes it out as a mod (in development, to
// public/mods/workspace/ through the dev server; otherwise a download), and starts a new game with it.
import type { TSchema } from '@sinclair/typebox';
import { expectSchema, fromJSON, lookup, objectOf, plain, toJSON, valueAt } from '../kernel';
import { Content, MapDef, ScenarioDef } from '../game/owf/content';
import { CABLE, SITE, SURVEY, VESSEL } from '../libs/maritime/components';
import { LENS_NAMES } from '../present/ui/context';
import { Director, directorBeats } from './experience';
import type { Hud, Panel } from '../present/ui/hud';
import { go } from '../present/ui/dom';
import { Editor, type EditorHost, type EntityLine } from '../editor/editor';
import { Gizmos } from '../editor/gizmos';
import { HISTORY_KEY, WORKSPACE_KEY, WORKSPACE_MOD, type PackFiles } from '../editor/workspace';
import { HistoryFile } from '../editor/history';
import type { App } from './app';
import { useMap } from '../present/render/map';
import { Chart } from '../present/render/chart';

export interface EditorPanel extends Panel {
  editor: Editor;
}

/** The content keys an editor may target (the loader's own bookkeeping is not content to edit). */
const NOT_EDITED = new Set(['packs', 'assets', 'extra']);

/** The beats the narrative editor is playing, if it is. */
let directing: Director | null = null;

const schemaOf = (target: string): TSchema | undefined => {
  const [key, id] = target.split('/');

  if (id) return key === 'maps' ? MapDef : key === 'scenarios' ? ScenarioDef : undefined;

  return lookup(Content.properties, key);
};

/** The shell's side of the editor, over the running 3D app. */
function editorHost(app: App, gizmos: Gizmos): EditorHost {
  const game = () => app.game;

  return {
    targets: () => {
      const G = game(),
        keys = Object.keys(Content.properties).filter((k) => !NOT_EDITED.has(k));

      return [
        ...keys,
        ...Object.keys(G.content.maps).map((id) => `maps/${id}`),
        ...Object.keys(G.content.scenarios).map((id) => `scenarios/${id}`),
      ];
    },
    read: (target) => {
      const [key, ...rest] = target.split('/');

      return valueAt(game().revisions.get(key), rest.length ? `/${rest.join('/')}` : '');
    },
    schema: schemaOf,
    apply: (e) => {
      const r = game().commands.dispatch('edit.apply', { target: e.target, ops: e.ops, label: e.label, by: e.by });

      return r.ok && r.inverse && r.revision !== undefined
        ? { ok: true, inverse: r.inverse, revision: r.revision }
        : { ok: false, why: r.why ?? 'not applied' };
    },
    map: () => game().map,
    mapTarget: () => `maps/${game().scenario.map}`,
    scenarioTarget: () => `scenarios/${game().scenario.id}`,
    watch: (fn, signal) => void game().revisions.watch('*', fn, signal),
    entities: () =>
      game()
        .store.all(VESSEL)
        .map((v): EntityLine => ({ id: v.id, kind: v.kind, data: objectOf(plain(v)), at: v.pos })),
    focus: (p) => app.camera.jumpTo(p.x, p.z, { dist: Math.max(app.camera.goal.dist, 1400) }),
    paused: () => app.time.paused,
    playPause: () => app.time.togglePause(),
    fork: () => {
      const G = game(),
        snap = G.store.snapshot(),
        logAt = G.log.entries.length,
        edits = app.hud.get('editor')?.editor.history.length ?? 0;

      return () => {
        // the content back as it was (the edits made since undone), then the state, then the log
        app.hud.get('editor')?.editor.history.jump(edits);
        G.store.restore(snap, [SURVEY]);
        G.rebuildDerived();
        G.log.entries.length = logAt;
      };
    },
    toast: (text) => app.toast(text),
    keep: (pack, history) => {
      try {
        localStorage.setItem(WORKSPACE_KEY, toJSON(pack));
        localStorage.setItem(HISTORY_KEY, toJSON(history));
      } catch {
        // (a full or blocked storage: the workspace is still in the game, and Export writes it out)
      }
    },
    // the history, if this game loaded the workspace it made (a game without it has none of its edits)
    kept: (): HistoryFile | null => {
      if (!app.params.get('mods')?.split(',').includes(WORKSPACE_MOD)) return null;

      try {
        return expectSchema(HistoryFile, fromJSON(localStorage.getItem(HISTORY_KEY) ?? 'null'), 'the kept history');
      } catch {
        return null;
      }
    },
    exportMod: (pack) => exportPack(pack),
    newGame: () => {
      const ed = app.hud.get('editor')?.editor;

      if (ed?.history.targets().length) ed.keepNow();
      go(`?mode=${app.mode}&seed=${app.seed}&mods=${WORKSPACE_MOD}`);
    },
    // what the fleet, layout, plans, look and narrative editors read and do
    farm: () => {
      const S = game().store,
        sites = S.all(SITE).filter((s) => !s.station && s.q !== undefined);

      return {
        sites: sites.map((s) => ({ id: s.id, x: Math.round(s.x), z: Math.round(s.z), jacket: s.jacket === true })),
        cables: S.all(CABLE).flatMap((c) => (c.child && c.parent ? [{ child: c.child, parent: c.parent }] : [])),
      };
    },
    stations: () =>
      game()
        .store.all(SITE)
        .flatMap((s) => (s.station ? [s.id] : [])),
    stepTypes: () => game().reg.stepTypes.keys(),
    lenses: () => [
      ...LENS_NAMES.map((id) => ({ id, label: id.charAt(0).toUpperCase() + id.slice(1), on: app.lens[id] })),
      ...app.pluginLenses(),
    ],
    setLens: (id) => app.setLens(id),
    playBeats: (beats) => {
      try {
        directing?.stop();
        directing = new Director(app, directorBeats(beats), { auto: 0.6, kiosk: false, onEnd: () => undefined });

        return null;
      } catch (e) {
        return e instanceof Error ? e.message : String(e);
      }
    },
    hexSize: () => game().size,
    depthAt: (x, z) => game().bathy.chartDepth(x, z),
    gizmos,
  };
}

/** Write the pack out: in development to public/mods/workspace/ (the dev server's oog plugin); else a download. */
async function exportPack(pack: PackFiles): Promise<string> {
  if (import.meta.env.DEV) {
    const r = await fetch('/__oog/mods/workspace', { method: 'POST', body: toJSON(pack) });

    if (!r.ok) throw new Error(await r.text());

    return `public/mods/workspace/ (load it with ?mods=workspace)`;
  }

  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toJSON(pack)], { type: 'application/json' }));
  a.download = 'workspace.oogpack.json';
  a.click();
  URL.revokeObjectURL(a.href);

  return 'a download (workspace.oogpack.json)';
}

/** The map changed (an editor's or an agent's edit; the game has rebuilt its geometry, seabed and lanes):
 *  the views drawn from it are built again, and the chart. */
export function mapChanged(app: App): void {
  useMap(app.game.map);
  app.presenter.rebuildMap();
  app.chart.life.abort();
  app.chart = new Chart(app.game, app.models.models, app.presenter, app.life.signal);
}

/** The editor's panel on the HUD: its window, and the gizmos in the world (on while the window is open). */
export function makeEditorPanel(app: App, hud: Hud): EditorPanel {
  let editor: Editor | null = null;

  const gizmos = new Gizmos({
    scene: app.presenter.scene,
    camera: app.camera.camera,
    map: () => app.game.map,
    groundAt: (x, y) => app.camera.groundAt(x, y),
    edit: (ops, label, target) => editor?.edit(target ?? `maps/${app.game.scenario.map}`, ops, label) ?? 'no editor',
    pick: (h) => editor?.pickHandle(h),
    handles: () => editor?.handles() ?? [], // the open tab's own (the layout's sites), or the map's
    snapping: () => editor?.snapping() ?? {}, // the editor's choice: it was always off here
  });

  editor = new Editor(editorHost(app, gizmos), hud.root);
  // (a map edit, the editor's or an agent's: the world's views follow; the app's game is this HUD's for its life)
  app.game.revisions.watch('maps', () => mapChanged(app), app.life.signal);
  let tool = false;

  if (app.params.has('edit')) editor.toggle(true);

  return {
    editor,
    update: () => {
      // (the camera's left-drag tool is the input's; the gizmos go first while they are on)
      if (!tool) {
        const before = app.camera.leftTool;
        app.camera.leftTool = (phase, e) => gizmos.tool(phase, e) || (before?.(phase, e) ?? false);
        tool = true;
      }

      gizmos.update(app.camera.dist);
    },
    close: () => editor?.close() ?? false,
  };
}
