// The editors' history: undo applies an edit's inverse as an edit of its own, redo the edit again; a new
// edit drops what was undone; jump goes back and forward through it.
import { describe, expect, it } from 'vitest';
import { applyPatch } from '../../../src/platform/content';
import { EditHistory, HistoryFile, type Edit, type EditResult } from '../../../src/editor/history';
import { workspacePack, workspaceFile } from '../../../src/editor/workspace';
import { conforms, isJsonObject, toJSON, type Json } from '../../../src/kernel';

/** A document edited through the history (as the game edits its content). */
interface Doc {
  get: () => Json;
  history: EditHistory;
  applied: Edit[];
}

function doc(start: Json): Doc {
  let value = start;
  const applied: Edit[] = [];

  const apply = (e: Edit): EditResult => {
    const r = applyPatch(value, e.ops);

    if ('why' in r) return { ok: false, why: r.why };
    value = r.value;
    applied.push(e);

    return { ok: true, inverse: r.inverse, revision: applied.length };
  };

  return { get: () => value, history: new EditHistory(apply), applied };
}

const set = (path: string, v: Json, label = `set ${path}`): Edit => ({
  target: 'maps/m',
  ops: [{ op: 'replace', path, value: v }],
  label,
  by: 'designer',
});

describe('the edit history', () => {
  it('undoes, redoes and jumps, each as an edit applied', () => {
    const d = doc({ a: 1, b: [1, 2] });
    d.history.edit(set('/a', 2));
    d.history.edit({ target: 'maps/m', ops: [{ op: 'add', path: '/b/-', value: 3 }], label: 'add', by: 'agent' });
    expect(d.get()).toEqual({ a: 2, b: [1, 2, 3] });

    d.history.undo();
    expect(d.get()).toEqual({ a: 2, b: [1, 2] });
    d.history.undo();
    expect(d.get()).toEqual({ a: 1, b: [1, 2] });
    expect(d.history.canUndo).toBe(false);
    expect(d.history.lines().map((l) => [l.label, l.done])).toEqual([
      ['set /a', false],
      ['add', false],
    ]);

    d.history.redo();
    expect(d.get()).toEqual({ a: 2, b: [1, 2] });
    d.history.jump(2);
    expect(d.get()).toEqual({ a: 2, b: [1, 2, 3] });
    d.history.jump(0);
    expect(d.get()).toEqual({ a: 1, b: [1, 2] });
    // every step went through apply (the game's command): two edits, two undos, a redo, a jump forward and back
    expect(d.applied.map((e) => e.label)).toEqual([
      'set /a',
      'add',
      'undo: add',
      'undo: set /a',
      'set /a',
      'add',
      'undo: add',
      'undo: set /a',
    ]);
    expect(d.applied.at(2)?.by).toBe('agent'); // (an undo keeps who made the edit)
  });

  it('drops the undone edits on a new edit, and keeps a refused edit out', () => {
    const d = doc({ a: 1 });
    d.history.edit(set('/a', 2));
    d.history.undo();
    d.history.edit(set('/a', 5));
    expect(d.history.canRedo).toBe(false);
    expect(d.history.edit(set('/nope/x', 1)).ok).toBe(false);
    expect(d.history.length).toBe(1);
    expect(d.get()).toEqual({ a: 5 });
  });
  it('is kept as plain data and comes back over the content it made, undoing as before', () => {
    const d = doc({ a: 1, b: [] });
    d.history.edit(set('/a', 2));
    d.history.edit(set('/a', 3));
    d.history.undo();
    const kept = structuredClone(d.history.file());

    expect(conforms(HistoryFile, kept)).toBe(true);

    // a new game on the workspace: the content as the edits left it, the history back
    const again = doc(d.get());
    again.history.restore(kept);
    expect(again.history.lines().map((l) => [l.label, l.done])).toEqual([
      ['set /a', true],
      ['set /a', false],
    ]);
    again.history.redo();
    expect(again.get()).toEqual({ a: 3, b: [] });
    again.history.jump(0);
    expect(again.get()).toEqual({ a: 1, b: [] });
  });
});

describe('the workspace pack', () => {
  it('writes each edited table whole, by key or by id, and reads back as the loader reads a mod', () => {
    const tables = new Map<string, Json>([
      ['maps/m', { id: 'm', x: 1 }],
      ['rules', { k: 2 }],
      ['species', { s: 1 }],
    ]);

    const p = workspacePack({ id: 'workspace', name: 'W' }, ['rules', 'maps/m', 'species'], (t) => tables.get(t));

    expect(p.manifest).toMatchObject({
      id: 'workspace',
      kind: 'data',
      files: { maps: { m: 'maps/m.json' }, rules: 'rules.json', species: 'species.json' },
    });
    expect(p.files['maps/m.json']).toEqual({ $replace: true, id: 'm', x: 1 });
    expect(p.files['species.json']).toEqual({ species: { $replace: true, s: 1 } }); // (species.json wraps its table)

    const stored = toJSON(p);
    expect(workspaceFile(stored, 'pack.json')).toEqual(p.manifest);
    expect(workspaceFile(stored, 'rules.json')).toEqual({ $replace: true, k: 2 });
    expect(workspaceFile(null, 'pack.json')).toBeNull();
    expect(isJsonObject(workspaceFile(stored, 'maps/m.json'))).toBe(true);
  });

  // an act that edits twice (the Fleet's copy: her terms, then her) is one step
  it('undoes and redoes a joined edit with the one before it, as one step', () => {
    const d = doc({ a: 1, b: 1 });

    d.history.edit(set('/a', 2));
    d.history.edit({ ...set('/b', 2), joined: true });
    d.history.undo();
    expect(d.get()).toEqual({ a: 1, b: 1 });
    expect(d.history.length).toBe(0);
    d.history.redo();
    expect(d.get()).toEqual({ a: 2, b: 2 });
    expect(d.history.length).toBe(2);
    expect(d.applied.every((e) => !('joined' in e))).toBe(true); // (the command itself is a plain edit)
  });
});
