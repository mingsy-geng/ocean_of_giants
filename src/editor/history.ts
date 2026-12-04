// The editors' history (docs/architecture.md section 9): every edit is a command on content (`edit.apply`,
// a JSON Patch on a target) whose inverse comes back as it applies, so undo is the inverse applied as an edit of its
// own and redo the edit again. Both go through the same command, so the session's log holds them and a replay makes
// them at the same ticks. Who made an edit (the designer, an agent) stays with it. The history is kept with
// the workspace in the browser, so a new game on the workspace comes back with it: its edits undone as before.
import { Type, type Static } from '@sinclair/typebox';
import { TJson } from '../kernel';
import type { PatchOp } from '../platform/content';

/** An edit: a JSON Patch on a target ('maps/north-sea-east', 'rules'), its name in the history and who made it. */
export interface Edit {
  target: string;
  ops: PatchOp[];
  label: string;
  by: string;
  /** Undone and redone with the edit before it, as one step (an act that edits two targets). */
  joined?: boolean;
}

/** What applying an edit did: its inverse (within the target) and the content's revision, or why not. */
export type EditResult = { ok: true; inverse: PatchOp[]; revision: number } | { ok: false; why: string };

/** An edit as the history keeps it: with the ops that undo it. */
export interface DoneEdit extends Edit {
  inverse: PatchOp[];
}

/** A line of the history, for its window. */
export interface HistoryLine {
  label: string;
  by: string;
  target: string;
  /** Done (true) or undone and waiting for a redo (false). */
  done: boolean;
}

const Op = Type.Union([
  Type.Object({ op: Type.Union([Type.Literal('add'), Type.Literal('replace')]), path: Type.String(), value: TJson }),
  Type.Object({ op: Type.Literal('remove'), path: Type.String() }),
  Type.Object({ op: Type.Literal('test'), path: Type.String(), value: TJson }),
]);

const Kept = Type.Object({
  target: Type.String(),
  ops: Type.Array(Op),
  label: Type.String(),
  by: Type.String(),
  inverse: Type.Array(Op),
  joined: Type.Optional(Type.Boolean()),
});

/** The history as the browser keeps it: the edits done, and those undone (the latest undone last). */
export const HistoryFile = Type.Object({ done: Type.Array(Kept), undone: Type.Array(Kept) });

export type HistoryFile = Static<typeof HistoryFile>;

export class EditHistory {
  private done: DoneEdit[] = [];
  private undone: DoneEdit[] = [];
  private listeners = new Set<() => void>();

  constructor(private readonly apply: (e: Edit) => EditResult) {}

  /** Make an edit; a new edit drops what was undone. */
  edit(e: Edit): EditResult {
    const r = this.apply({ target: e.target, ops: e.ops, label: e.label, by: e.by });

    if (r.ok) {
      this.done.push({ ...e, inverse: r.inverse });
      this.undone = [];
      this.changed();
    }

    return r;
  }

  /** Edits made as one step (an act that edits two targets): all of them, or none (those made are taken back). */
  group(edits: readonly Edit[]): EditResult | null {
    const made: DoneEdit[] = [];
    let last: EditResult | null = null;

    for (const [i, e] of edits.entries()) {
      const r = this.apply({ target: e.target, ops: e.ops, label: e.label, by: e.by });

      if (!r.ok) {
        this.takeBack(made);

        return r;
      }

      made.push({ ...e, joined: i > 0 || e.joined === true, inverse: r.inverse });
      last = r;
    }

    if (!made.length) return null;
    this.done.push(...made);
    this.undone = [];
    this.changed();

    return last;
  }

  get canUndo(): boolean {
    return this.done.length > 0;
  }

  get canRedo(): boolean {
    return this.undone.length > 0;
  }

  /** Undo the last step: its edit and those joined to it, all or none. Each is undone by its inverse, as an edit of
   *  its own, which tests first that the content is as the edit left it (an edit made past the history, on the
   *  same place, makes the undo fail rather than undo the wrong thing). */
  undo(): EditResult | null {
    const step: DoneEdit[] = [];

    for (let i = this.done.length - 1; i >= 0; i--) {
      const e = this.done[i];
      step.push(e);

      if (!e.joined) break;
    }

    if (!step.length) return null;
    const made: DoneEdit[] = [];
    let last: EditResult | null = null;

    for (const e of step) {
      const r = this.apply({ target: e.target, ops: e.inverse, label: `undo: ${e.label}`, by: e.by });

      if (!r.ok) {
        this.takeBack(made);

        return r;
      }

      // (redone by the undo's own inverse: it tests in turn that nothing has changed since)
      made.push({ ...e, ops: r.inverse, inverse: e.ops });
      last = r;
    }

    this.done.length -= step.length;
    this.undone.push(...made);
    this.changed();

    return last;
  }

  /** Make the last undone step again (its edit and those joined to it), all or none. */
  redo(): EditResult | null {
    const step: DoneEdit[] = [];

    for (let i = this.undone.length - 1; i >= 0; i--) {
      step.push(this.undone[i]);

      if (!this.undone[i - 1]?.joined) break;
    }

    if (!step.length) return null;
    const made: DoneEdit[] = [];
    let last: EditResult | null = null;

    for (const e of step) {
      const r = this.apply({ target: e.target, ops: e.ops, label: e.label, by: e.by });

      if (!r.ok) {
        this.takeBack(made);

        return r;
      }

      made.push({ ...e, inverse: r.inverse });
      last = r;
    }

    this.undone.length -= step.length;
    this.done.push(...made);
    this.changed();

    return last;
  }

  /** Take back edits just made (the latest last), by their inverses: a step that failed part way. */
  private takeBack(made: readonly DoneEdit[]): void {
    for (const e of [...made].reverse())
      this.apply({ target: e.target, ops: e.inverse, label: `undo: ${e.label}`, by: e.by });
  }

  /** Undo or redo until `n` edits are done (the history's "jump back"). */
  jump(n: number): void {
    while (this.done.length > n && this.undo()?.ok);

    while (this.done.length < n && this.redo()?.ok);
  }

  /** How many edits are done. */
  get length(): number {
    return this.done.length;
  }

  /** The history, oldest first: the done edits, then the undone ones (latest undone last). */
  lines(): HistoryLine[] {
    const line = (e: DoneEdit, done: boolean): HistoryLine => ({ label: e.label, by: e.by, target: e.target, done });

    return [...this.done.map((e) => line(e, true)), ...[...this.undone].reverse().map((e) => line(e, false))];
  }

  /** The targets edited (for the workspace pack). */
  targets(): string[] {
    return [...new Set(this.done.map((e) => e.target))];
  }

  /** The history as plain data, to keep. */
  file(): HistoryFile {
    return structuredClone({ done: this.done, undone: this.undone });
  }

  /** A kept history back, over content that already has its edits made (the workspace it was kept with). */
  restore(f: HistoryFile): void {
    this.done = structuredClone(f.done);
    this.undone = structuredClone(f.undone);
    this.changed();
  }

  /** Be told when the history changes; returns the way to stop. */
  watch(fn: () => void): () => void {
    this.listeners.add(fn);

    return () => this.listeners.delete(fn);
  }

  private changed(): void {
    for (const fn of this.listeners) fn();
  }
}
