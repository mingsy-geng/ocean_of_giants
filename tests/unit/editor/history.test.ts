// The editors' history: undo applies an edit's inverse as an edit of its own, redo the edit again; a new
// edit drops what was undone; jump goes back and forward through it. A step of two edits is undone, redone and made
// whole or not at all; an undo after a change made past the history fails rather than undo the wrong thing.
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

function doc(start: Json, refuse: (v: Json) => boolean = () => false): Doc & { set: (v: Json) => void } {
  let value = start;
  const applied: Edit[] = [];

  // (guarded, as the game's edit.apply is; `refuse`: what the game's check would not take)
  const apply = (e: Edit): EditResult => {
    const r = applyPatch(value, e.ops, true);

    if (!('why' in r) && refuse(r.value)) return { ok: false, why: 'refused' };

    if ('why' in r) return { ok: false, why: r.why };
    value = r.value;
    applied.push(e);

    return { ok: true, inverse: r.inverse, revision: applied.length };
  };

  return { get: () => value, set: (v) => (value = v), history: new EditHistory(apply), applied };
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

describe('an edit step, whole or not at all', () => {
  it("undoes nothing of a step whose earlier edit can't be undone, and puts back what it had undone", () => {
    // (the second edit's undo is fine; the first's is refused: the step stays done, both parts)
    const d = doc({ a: 1, b: 1 }, (v) => isJsonObject(v) && v.a === 1 && v.b === 1);

    d.history.edit(set('/a', 2));
    d.history.edit({ ...set('/b', 2), joined: true });
    expect(d.history.undo()?.ok).toBe(false);
    expect(d.get()).toEqual({ a: 2, b: 2 });
    expect(d.history.length).toBe(2);
    expect(d.history.canRedo).toBe(false);
  });

  it('makes a group of edits all, or takes back those made', () => {
    const d = doc({ a: 1, b: 1 });

    expect(d.history.group([set('/a', 2), set('/nope/x', 1)])?.ok).toBe(false);
    expect(d.get()).toEqual({ a: 1, b: 1 });
    expect(d.history.length).toBe(0);

    expect(d.history.group([set('/a', 2), set('/b', 2)])?.ok).toBe(true);
    d.history.undo();
    expect(d.get()).toEqual({ a: 1, b: 1 }); // (one step)
    d.history.redo();
    expect(d.get()).toEqual({ a: 2, b: 2 });
  });

  it('refuses an undo, or a redo, after the same place was changed past the history', () => {
    const d = doc({ berths: [{ id: 'A', lx: -510 }] });

    d.history.edit(set('/berths/0/lx', 111));
    // (an agent's content.patch: a berth put in before it, past the history)
    d.set({
      berths: [
        { id: 'Z', lx: 7 },
        { id: 'A', lx: 111 },
      ],
    });
    expect(d.history.undo()?.ok).toBe(false);
    expect(d.get()).toEqual({
      berths: [
        { id: 'Z', lx: 7 },
        { id: 'A', lx: 111 },
      ],
    }); // (Z kept its own)

    const e = doc({ a: 1 });
    e.history.edit(set('/a', 2));
    e.history.undo();
    e.set({ a: 5 });
    expect(e.history.redo()?.ok).toBe(false);
    expect(e.get()).toEqual({ a: 5 });
  });
});

describe('a JSON Patch', () => {
  it('takes pointers as RFC 6901 has them: from /, an index of digits', () => {
    const v = { berths: [{ lx: 1 }, { lx: 2 }] };

    expect(applyPatch(v, [{ op: 'replace', path: '/berths//lx', value: 5 }])).toHaveProperty('why');
    expect(applyPatch(v, [{ op: 'replace', path: 'berths/0/lx', value: 5 }])).toHaveProperty('why');
    expect(applyPatch(v, [{ op: 'replace', path: '/berths/01/lx', value: 5 }])).toHaveProperty('why');
    expect(applyPatch(v, [{ op: 'replace', path: '/berths/1/lx', value: 5 }])).toMatchObject({
      value: { berths: [{ lx: 1 }, { lx: 5 }] },
    });
  });

  it('holds only what JSON can: no NaN, no Infinity', () => {
    expect(applyPatch({ a: 1 }, [{ op: 'replace', path: '/a', value: Number.NaN }])).toHaveProperty('why');
    expect(applyPatch({ a: [1] }, [{ op: 'add', path: '/a/-', value: { r: Infinity } }])).toHaveProperty('why');
  });
});

describe('the workspace pack, edited by table and by map', () => {
  it('saves a table edited whole once, its maps in it', () => {
    const tables = new Map<string, Json>([
      ['maps', { m: { id: 'm', x: 2 }, n: { id: 'n' } }],
      ['maps/m', { id: 'm', x: 2 }],
    ]);

    const p = workspacePack({ id: 'workspace', name: 'W' }, ['maps/m', 'maps'], (t) => tables.get(t));

    expect(p.manifest.files).toEqual({ maps: 'maps.json' });
    expect(Object.keys(p.files)).toEqual(['maps.json']);
  });

  it('reads a damaged workspace as none', () => {
    expect(workspaceFile('{bad json', 'pack.json')).toBeNull();
  });
});
