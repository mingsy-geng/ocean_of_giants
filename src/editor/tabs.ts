// The editor's tabs beyond the map, the scenario and the tables (docs/architecture.md section 9, items
// 4 to 8): the fleet, the layout, plans, the look and the narrative. Each is a view in the window's middle over the
// same edits (history.ts), and may bring handles of its own to drag on the chart and in the world (the layout's sites).
import type { TSchema } from '@sinclair/typebox';
import type { PatchOp } from '../platform/content';
import type { View } from '../present/ui/kit';
import type { EditorHost } from './editor';
import type { MapHandle } from './map-handles';

/** What a tab may do in the editor. */
export interface TabContext {
  readonly host: EditorHost;
  /** An edit through the history; why not, or null. */
  /** `joined`: one step with the edit before it (undone and redone together). */
  edit(target: string, ops: PatchOp[], label: string, joined?: boolean): string | null;
  /** Edits on several targets as one step: all of them, or none; why not, or null. */
  editAll(edits: readonly { target: string; ops: PatchOp[]; label: string }[]): string | null;
  /** Show a node in the inspector (right). */
  select(target: string, path: string, label: string): void;
  /** The inspector's form for a node, in place. */
  form(target: string, path: string, name: string): View;
  /** The same, by a schema of the tab's own (a node the content leaves open: `extra`'s). */
  formWith(schema: TSchema, target: string, path: string, name: string): View;
  render(): void;
  /** A line under the window. */
  say(text: string): void;
  /** The node selected (its target and path), if any. */
  selected(): { target: string; path: string } | null;
  /** The chart's canvas, drawn with the tab's handles (to put in its view). */
  chart(): HTMLCanvasElement;
}

export interface EditorTab {
  id: string;
  label: string;
  /** The window's middle. */
  centre(cx: TabContext): View;
  /** Its own handles on the chart and in the world, if it has any (else the map's show). */
  handles?(cx: TabContext): MapHandle[];
}
