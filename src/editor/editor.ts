// The editor (docs/architecture.md section 9): one window over the running game. The outliner on the
// left (the content's tables, the map's points, the store's entities), the chart editor or a table's form in the
// middle, the inspector on the right, and the history and the problems below. Every change is an edit (history.ts):
// undone and redone, logged, applied live (the world follows), and saved as the workspace pack, which a new game
// loads as a mod. "Play from here" keeps a snapshot to go back to; the clock is the game's.
import type { TSchema } from '@sinclair/typebox';
import { toJSON, valueAt, type Json, type P2 } from '../kernel';
import type { MapGeometry } from '../libs/maritime/map';
import type { PatchOp } from '../platform/content';
import { button, draw, html, icon, nothing, tabs, type View } from '../present/ui/kit';
import { EditHistory, type Edit, type EditResult, type HistoryFile } from './history';
import { Inspector, schemaAt } from './inspector';
import { MapCanvas } from './map-canvas';
import { mapHandles, type MapHandle, type Snapping } from './map-handles';
import { mapProblems, schemaProblems, type Problem } from './validate';
import { workspacePack, type PackFiles } from './workspace';
import type { Gizmos } from './gizmos';
import type { EditorTab, TabContext } from './tabs';
import { EDITOR_TABS } from './tabs/index';
import './editor.css';

/** An entity of the store, as the outliner shows it (plain data, read only). */
export interface EntityLine {
  id: string;
  kind: string;
  data: Json;
  at?: P2;
}

/** What the editor needs of the game and the shell (the shell implements it: shell/editor-host.ts). */
export interface EditorHost {
  /** The tables an edit can target: content keys, and maps and scenarios by id ('maps/north-sea-east'). */
  targets(): string[];
  read(target: string): Json | undefined;
  schema(target: string): TSchema | undefined;
  /** Apply an edit (the `edit.apply` command). */
  apply(e: Edit): EditResult;
  /** The map the game sails, and its target; the scenario's target. */
  map(): MapGeometry;
  mapTarget(): string;
  scenarioTarget(): string;
  /** Be told when the content changes (an edit, an undo, a pack). */
  watch(fn: () => void, signal: AbortSignal): void;
  entities(): EntityLine[];
  /** Point the camera at a place in the world. */
  focus(p: P2): void;
  paused(): boolean;
  /** Pause or run the clock. */
  playPause(): void;
  /** Keep the game as it is now; returns the way back to it ("Play from here", "Revert"). */
  fork(): () => void;
  toast(text: string): void;
  /** Keep the workspace pack in the browser (a new game loads it as `@workspace`), with the history that made it. */
  keep(pack: PackFiles, history: HistoryFile): void;
  /** The history kept with the workspace this game loaded (none if it didn't load it). */
  kept(): HistoryFile | null;
  /** Write the workspace pack out as a mod (to disk in development; a download otherwise); where it went. */
  exportMod(pack: PackFiles): Promise<string>;
  /** A new game, with the workspace loaded as a mod. */
  newGame(): void;
  /** The world's farm as built: its turbines and array cables (the layout editor copies it); the substations. */
  farm(): {
    sites: { id: string; x: number; z: number; jacket: boolean }[];
    cables: { child: string; parent: string }[];
  };
  stations(): string[];
  /** The step types registered (the plans editor's choices). */
  stepTypes(): string[];
  /** The 3D lenses (built-in and plugins'), whether each is on; turn one on or off. */
  lenses(): { id: string; label: string; on: boolean }[];
  setLens(id: string): void;
  /** Play beats with the director (the narrative editor's "Play"); why not, or null. */
  playBeats(beats: Json): string | null;
  /** The hex grid's size (centre to corner) and the chart's depth at a point: what snapping needs. */
  hexSize(): number;
  depthAt(x: number, z: number): number;
  /** The 3D world's gizmos, if the world is there. */
  gizmos?: Gizmos;
}

/** The tabs: the map, the scenario and the tables here; the rest in tabs/. */
type Tab = 'map' | 'scenario' | 'table' | (string & {});

interface Selection {
  target: string;
  path: string;
  label: string;
}

/** The snapping choices: off, a square grid (m), the hex grid's centres, the depth contours (every 5 m). */
const SNAPS = [
  { id: 'off', label: 'off' },
  { id: '50', label: '50 m' },
  { id: '100', label: '100 m' },
  { id: '250', label: '250 m' },
  { id: '1000', label: '1000 m' },
  { id: 'hex', label: 'hex centres' },
  { id: 'contour', label: 'depth contours (5 m)' },
] as const;

type SnapId = (typeof SNAPS)[number]['id'];

export class Editor {
  readonly el: HTMLElement;
  readonly history: EditHistory;
  private readonly inspector: Inspector;
  private readonly canvasEl = document.createElement('canvas');
  private readonly mapView: MapCanvas;
  private tab: Tab = 'map';
  private table = 'rules';
  private sel: Selection | null = null;
  private problems: Problem[] = [];
  private note = '';
  private snapId: SnapId = 'off';
  private revert: (() => void) | null = null;
  private outlineOpen = new Set<string>(['map']);
  private readonly life = new AbortController();

  constructor(
    private readonly host: EditorHost,
    parent: HTMLElement,
  ) {
    this.el = document.createElement('div');
    this.el.id = 'editor';
    this.el.className = 'paper pop hidden';
    parent.append(this.el);
    // (every edit made, undone or redone: the selection follows the item it was on)
    this.history = new EditHistory((e) => {
      const r = host.apply(e);

      if (r.ok) this.follow(e);

      return r;
    });
    this.inspector = new Inspector(
      (target, ops, label) => this.edit(target, ops, label),
      () => this.render(),
    );
    this.canvasEl.width = 560;
    this.canvasEl.height = 420;
    this.canvasEl.className = 'ed-canvas';
    this.mapView = new MapCanvas(
      this.canvasEl,
      {
        map: () => host.map(),
        edit: (ops, label, target) => this.edit(target ?? host.mapTarget(), ops, label),
        handles: () => this.handles(),
        pick: (h) => this.pickHandle(h),
        snapping: () => this.snapping(),
      },
      this.life.signal,
    );
    host.watch(() => this.changed(), this.life.signal);
    // (the workspace kept as the history changes: an edit is in it once it is done, an undo once it is undone)
    this.history.watch(() => {
      this.keepWorkspace();
      this.render();
    });
    // Delete takes the selected point away, wherever it was picked (the chart, the world, the outliner), unless a
    // field has the keys
    document.addEventListener(
      'keydown',
      (e) => {
        if (!this.open || (e.key !== 'Delete' && e.key !== 'Backspace')) return;

        if (e.target instanceof Element && e.target.closest('input, select, textarea')) return;

        if (this.mapView.removeSelected()) e.preventDefault();
      },
      { signal: this.life.signal },
    );

    // a game on the workspace: its history back, so its edits undo as they did
    const kept = host.kept();

    if (kept) this.history.restore(kept);
    this.changed();
  }

  get open(): boolean {
    return !this.el.classList.contains('hidden');
  }

  toggle(force = !this.open): void {
    this.el.classList.toggle('hidden', !force);

    if (this.host.gizmos) this.host.gizmos.on = force;

    if (force) {
      this.render();
      this.mapView.fit();
    }
  }

  close(): boolean {
    if (!this.open) return false;
    this.toggle(false);

    return true;
  }

  dispose(): void {
    this.life.abort();
    this.el.remove();
  }

  /** An edit on a target, through the history; why not, or null. */
  edit(target: string, ops: PatchOp[], label: string, by = 'designer', joined = false): string | null {
    const r = this.history.edit({ target, ops, label, by, joined });
    this.note = r.ok ? '' : `Not done: ${r.why}`;

    if (!r.ok) this.render();

    return r.ok ? null : r.why;
  }

  /** Edits on several targets as one step: all of them, or none; why not, or null. */
  editAll(edits: readonly { target: string; ops: PatchOp[]; label: string }[], by = 'designer'): string | null {
    const r = this.history.group(edits.map((e) => ({ ...e, by })));
    this.note = !r || r.ok ? '' : `Not done: ${r.why}`;

    if (r && !r.ok) this.render();

    return r && !r.ok ? r.why : null;
  }

  /** Move a handle of the map ('harbour', 'berth:C', 'coast:4') to a point (world metres): an edit, as a drag makes. */
  moveHandle(id: string, to: P2, by = 'designer'): string | null {
    const h = mapHandles(this.host.map()).find((x) => x.id === id);

    if (!h) return `no handle '${id}' on the map`;

    return this.edit(
      this.host.mapTarget(),
      h.move(to),
      `move ${h.label.charAt(0).toLowerCase()}${h.label.slice(1)}`,
      by,
    );
  }

  undo(): void {
    const r = this.history.undo();

    if (r && !r.ok) this.host.toast(`Can't undo: ${r.why}`);
  }

  redo(): void {
    const r = this.history.redo();

    if (r && !r.ok) this.host.toast(`Can't redo: ${r.why}`);
  }

  /** Keep the workspace and its history in the browser now. */
  keepNow(): void {
    this.host.keep(this.pack(), this.history.file());
  }

  /** How a dragged handle snaps, as chosen (the map's canvas and the 3D gizmos alike). */
  snapping(): Snapping {
    const id = this.snapId;

    if (id === 'hex') return { hex: this.host.hexSize() };

    if (id === 'contour') return { contour: { step: 5, depthAt: (x, z) => this.host.depthAt(x, z) } };

    return { grid: id === 'off' ? 0 : Number(id) };
  }

  /** The workspace pack: every table edited, whole as it is now. */
  pack(): PackFiles {
    return workspacePack(
      { id: 'workspace', name: 'The workspace (made in the editors)' },
      this.history.targets(),
      (t) => this.host.read(t),
    );
  }

  /** Keep the workspace and its history in the browser, while there is a history (undone to nothing, the workspace
   *  kept is empty, its edits there to redo). */
  private keepWorkspace(): void {
    if (this.history.lines().length) this.host.keep(this.pack(), this.history.file());
  }

  /** The content changed (an edit or an undo, or a change made past the history): redraw, check again, keep the
   *  workspace. */
  private changed(): void {
    const map = this.host.map(),
      mt = this.host.mapTarget();

    this.problems = [
      ...this.history.targets().flatMap((t) => schemaProblems(t, this.host.schema(t), this.host.read(t))),
      ...mapProblems(map, mt),
    ];

    this.keepWorkspace();
    this.host.gizmos?.sync();
    this.frameTab();

    if (this.open) {
      this.mapView.draw();
      this.render();
    }
  }

  /** A handle picked (on the chart, or by a gizmo in the world): the inspector follows. It edits its own target (a
   *  tab's handles: the layout's turbines are the scenario's, a plan's points the fleet's), else the map. */
  pickHandle(h: MapHandle | null): void {
    this.sel = h ? { target: h.target ?? this.host.mapTarget(), path: h.path, label: h.label } : null;
    this.showSelected(h);

    if (h) this.inspector.reveal(h.path);
    this.mapView.draw();
    this.render();
  }

  /** The handle the selection is on, if it is one of the open tab's (or the map's). */
  private selectedHandle(): MapHandle | undefined {
    const s = this.sel,
      mt = this.host.mapTarget();

    return s ? this.handles().find((h) => h.path === s.path && (h.target ?? mt) === s.target) : undefined;
  }

  /** The chart and the world light the selected handle (or none). */
  private showSelected(h: MapHandle | null | undefined): void {
    this.mapView.selected = h?.id ?? null;

    if (this.host.gizmos) this.host.gizmos.selected = h?.id ?? null;
  }

  private select(target: string, path: string, label: string): void {
    this.sel = { target, path, label };
    this.inspector.reveal(path);
    const h = this.selectedHandle();
    this.showSelected(h);

    if (h) {
      this.mapView.centre(h.at);
      this.host.focus(h.at);
    }

    this.render();
  }

  /** An edit made: the selection stays on its item. An item of a list taken away (or put in) before it moves it by
   *  one; taken away itself (or what holds it), the selection goes. */
  private follow(e: Edit): void {
    for (const op of e.ops) {
      const s = this.sel;

      if (!s || s.target !== e.target || (op.op !== 'add' && op.op !== 'remove')) continue;

      if (op.op === 'remove' && (s.path === op.path || s.path.startsWith(`${op.path}/`))) {
        this.sel = null;
        continue;
      }

      const at = op.path.split('/'),
        sp = s.path.split('/'),
        d = at.length - 1,
        list = at.slice(0, d).join('/');

      if (sp.length <= d || sp.slice(0, d).join('/') !== list || !/^\d+$/.test(sp[d] ?? '')) continue;

      if (!Array.isArray(valueAt(this.host.read(e.target), list))) continue;

      const j = Number(sp[d]),
        i = at[d] === '-' ? Infinity : Number(at[d]);

      if (op.op === 'remove' && j > i) sp[d] = String(j - 1);
      else if (op.op === 'add' && j >= i) sp[d] = String(j + 1);
      else continue;

      this.sel = { ...s, path: sp.join('/') };
    }

    const was = this.mapView.selected;
    this.showSelected(this.selectedHandle());

    if (this.mapView.selected !== was) this.mapView.draw();
  }

  private playFromHere(): void {
    if (this.revert) {
      this.revert();
      this.revert = null;
      this.note = 'Back to the snapshot.';
    } else {
      this.revert = this.host.fork();
      this.note = 'Playing from a snapshot: Revert goes back to it.';

      if (this.host.paused()) this.host.playPause();
    }

    this.render();
  }

  private async exportMod(): Promise<void> {
    try {
      this.note = `Exported: ${await this.host.exportMod(this.pack())}`;
    } catch (e) {
      this.note = `Not exported: ${e instanceof Error ? e.message : String(e)}`;
    }

    this.render();
  }

  /** Draw the window. */
  render(): void {
    if (!this.open) return;

    const H = this.history,
      edited = H.targets().length > 0;

    draw(
      this.el,
      html`<header class="ed-top">
          <h3>Editor</h3>
          ${tabs([...BUILT_IN, ...EDITOR_TABS], this.tab, (id) => this.setTab(id))}
          ${button({ label: html`${icon('undo')} Undo`, title: 'Undo (Ctrl+Z)', click: () => this.undo() })}
          ${button({ label: html`${icon('redo')} Redo`, title: 'Redo (Ctrl+Shift+Z)', click: () => this.redo() })}
          ${button({
            label: this.host.paused() ? '▶ Run' : '❚❚ Pause',
            click: () => {
              this.host.playPause();
              this.render();
            },
          })}
          ${button({ label: this.revert ? '⟲ Revert' : 'Play from here', on: this.revert !== null, click: () => this.playFromHere() })}
          <label class="ed-snap"
            >Snap
            <select
              @change=${(e: Event) => {
                const v = e.target instanceof HTMLSelectElement ? e.target.value : '';
                this.snapId = SNAPS.find((s) => s.id === v)?.id ?? 'off';
              }}
            >
              ${SNAPS.map((s) => html`<option .value=${s.id} ?selected=${s.id === this.snapId}>${s.label}</option>`)}
            </select>
          </label>
          <span class="ed-gap"></span>
          ${button({ label: 'Export as mod', click: () => void this.exportMod() })}
          ${button({ label: 'New game with it', on: edited, click: () => this.host.newGame() })}
          ${button({ label: '×', title: 'Close (Shift+E)', click: () => this.toggle(false) })}
        </header>
        <div class="ed-main">
          <nav class="ed-outline">${this.outline()}</nav>
          <section class="ed-centre">${this.centre()}</section>
          <aside class="ed-inspect">${this.inspect()}</aside>
        </div>
        <footer class="ed-foot">
          <div class="ed-history">
            <b>History</b>
            ${H.lines().map(
              (l, i) =>
                html`<a
                  href="#"
                  class=${l.done ? '' : 'undone'}
                  title=${`${l.target} · by ${l.by}`}
                  @click=${(e: Event) => {
                    e.preventDefault();
                    H.jump(i + 1);
                  }}
                  >${i + 1}. ${l.label}${l.by === 'designer' ? '' : ` (${l.by})`}</a
                >`,
            )}
            ${H.lines().length ? nothing : html`<small>No edits yet.</small>`}
          </div>
          <div class="ed-problems">
            <b>Problems</b>
            ${this.problems.map(
              (p) =>
                html`<a
                  href="#"
                  class=${p.level}
                  @click=${(e: Event) => {
                    e.preventDefault();
                    this.select(p.target, p.path, p.path);
                  }}
                  >${p.level === 'error' ? '✗' : '!'} ${p.message} <small>${p.target}${p.path}</small></a
                >`,
            )}
            ${this.problems.length ? nothing : html`<small>None.</small>`}
          </div>
        </footer>
        <small class="ed-note">${this.note}</small>`,
    );
  }

  private setTab(t: Tab): void {
    this.tab = t;
    this.render();
    this.host.gizmos?.sync(); // a tab's own handles in the world, or the map's

    // (a tab with handles of its own: the chart frames them, once they are there; back on the map, the whole map)
    this.framed = false;
    this.frameTab();

    if (t === 'map') this.mapView.fit(); // (which draws it)
  }

  /** Whether the chart has framed the open tab's handles yet. */
  private framed = false;

  /** Frame the open tab's own handles on the chart, the first time it has some. */
  private frameTab(): void {
    if (this.framed || !this.extra()?.handles) return;
    const at = this.handles().map((h) => h.at);

    if (!at.length) return;
    this.mapView.frame(at);
    this.framed = true;
  }

  /** The open tab, if it is one of tabs/. */
  private extra(): EditorTab | undefined {
    return EDITOR_TABS.find((t) => t.id === this.tab);
  }

  /** The handles on the chart and in the world: the open tab's own, or the map's. */
  handles(): MapHandle[] {
    return this.extra()?.handles?.(this.cx) ?? mapHandles(this.host.map());
  }

  /** What a tab may do (tabs.ts). */
  private get cx(): TabContext {
    return this.tabContext();
  }

  private tabContext(): TabContext {
    return {
      host: this.host,
      edit: (target, ops, label, joined) => this.edit(target, ops, label, 'designer', joined),
      editAll: (edits) => this.editAll(edits),
      select: (target, path, label) => this.select(target, path, label),
      form: (target, path, name) => this.inspectorFor(target, path, name),
      formWith: (schema, target, path, name) =>
        this.inspector.view(target, schema, valueAt(this.host.read(target), path), path, name),
      render: () => this.render(),
      say: (text) => {
        this.note = text;
        this.render();
      },
      selected: () => (this.sel ? { target: this.sel.target, path: this.sel.path } : null),
      chart: () => this.canvasEl,
    };
  }

  /** The middle: the chart editor, the scenario's form or a table's; a tab's own view. */
  private centre(): View {
    const extra = this.extra();

    if (extra) return extra.centre(this.cx);

    if (this.tab === 'map')
      return html`${this.canvasEl}
        <small class="ed-help"
          >Drag a point to move it (the harbour slides along the coast) · double-click the coast to add a point · Delete
          removes it · wheel to zoom, drag the open map to pan</small
        >`;

    const target = this.tab === 'scenario' ? this.host.scenarioTarget() : this.table;

    return html`${
      this.tab === 'table'
        ? html`<label class="ed-row"
              ><span class="ed-k">Table</span>
              <select
                @change=${(e: Event) => {
                  if (!(e.target instanceof HTMLSelectElement)) return;
                  this.table = e.target.value;
                  this.render();
                }}
              >
                ${this.host
                  .targets()
                  .filter((t) => !t.includes('/'))
                  .map((t) => html`<option .value=${t} ?selected=${t === this.table}>${t}</option>`)}
              </select></label
            >`
        : nothing
    }
      <div class="ed-form">${this.inspectorFor(target, '', target)}</div>`;
  }

  /** The inspector's form for a node. */
  private inspectorFor(target: string, path: string, name: string): View {
    const value = this.host.read(target),
      schema = this.host.schema(target);

    if (value === undefined) return html`<small>${target} is not in the content.</small>`;

    return this.inspector.view(target, schema && schemaAt(schema, value, path), valueAt(value, path), path, name);
  }

  /** The right: the selection's form, or a hint. */
  private inspect(): View {
    const s = this.sel;

    if (!s) return html`<small>Pick a point on the map, or an item on the left, to edit it here.</small>`;

    if (s.target.startsWith('entity:')) {
      const e = this.host.entities().find((x) => `entity:${x.id}` === s.target);

      return e
        ? html`<b>${e.id}</b> <small>${e.kind} (the store: read only here)</small>
            <pre class="ed-pre">${toJSON(e.data)}</pre>`
        : html`<small>${s.target} is gone.</small>`;
    }

    return html`<b>${s.label}</b> <small>${s.target}${s.path}</small> ${this.inspectorFor(s.target, s.path, s.label)}`;
  }

  /** The left: the map's points, the tables, the store's entities. */
  private outline(): View {
    const group = (id: string, name: string, items: () => View): View => {
      const on = this.outlineOpen.has(id);

      return html`<div class="ed-grp">
        <a
          href="#"
          @click=${(e: Event) => {
            e.preventDefault();

            if (on) this.outlineOpen.delete(id);
            else this.outlineOpen.add(id);

            this.render();
          }}
          >${icon(on ? 'fold' : 'unfold')} ${name}</a
        >
        ${on ? html`<div class="ed-items">${items()}</div>` : nothing}
      </div>`;
    };

    const item = (target: string, path: string, label: string): View =>
      html`<a
        href="#"
        class=${this.sel?.target === target && this.sel.path === path ? 'on' : ''}
        @click=${(e: Event) => {
          e.preventDefault();
          this.select(target, path, label);
        }}
        >${label}</a
      >`;

    const mt = this.host.mapTarget();

    return html`${group(
      'map',
      `The map (${mt.split('/')[1]})`,
      () =>
        html`${mapHandles(this.host.map())
          .filter((h) => h.kind !== 'coast')
          .map((h) => item(mt, h.path, h.label))}
        ${item(mt, '/coastLocal', 'The coast')} ${item(mt, '/harbour', "The harbour's basin")}
        ${item(mt, '/bathymetry', 'The seabed')}`,
    )}
    ${group('tables', 'Tables', () => html`${this.host.targets().map((t) => item(t, '', t))}`)}
    ${group(
      'entities',
      'The store',
      () =>
        html`${this.host.entities().map(
          (e) =>
            html`<a
              href="#"
              @click=${(ev: Event) => {
                ev.preventDefault();
                this.sel = { target: `entity:${e.id}`, path: '', label: e.id };

                if (e.at) this.host.focus(e.at);
                this.render();
              }}
              >${e.id} <small>${e.kind}</small></a
            >`,
        )}`,
    )}`;
  }
}

const BUILT_IN = [
  { id: 'map', label: 'Map' },
  { id: 'scenario', label: 'Scenario' },
  { id: 'table', label: 'Tables' },
];
