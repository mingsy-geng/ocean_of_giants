// The session log (docs/architecture.md section 8, "Determinism"): every input in the order it came,
// the commands with their payloads and the sim's integration steps with their lengths. A game replayed from its log
// is the game, state for state: the steps are logged as the sim took them (there is no fixed tick: a frame's time is
// cut into steps of at most 0.1 h, so the frames' timing is in the log, not lost). Equal steps in a
// row are one entry, so a long run stays short. Code loaded mid-session is in it too: a mod loaded or
// unloaded, a script run, each by its hash, the code itself kept beside the entries (`bodies`), so a replay loads and
// runs the same code at the same moment.
import { Type, type Static } from '@sinclair/typebox';
import { TJson, doc } from './schema';
import type { Json } from './json';
import { toJSON } from './codec';
import { hashText } from './hash';

export const LogEntry = Type.Union([
  Type.Object({
    k: Type.Literal('cmd'),
    type: doc(Type.String(), "The command's type."),
    payload: TJson,
    ok: doc(Type.Boolean(), 'Whether it was carried out (a replay checks it is again).'),
  }),
  Type.Object({
    k: Type.Literal('step'),
    h: doc(Type.Number(), 'The step, in game hours.'),
    n: doc(Type.Number(), 'How many such steps in a row.'),
  }),
  Type.Object({
    k: Type.Literal('code'),
    op: doc(
      Type.Union([Type.Literal('load'), Type.Literal('reload'), Type.Literal('unload'), Type.Literal('script')]),
      'A mod loaded afresh, reloaded (its code swapped, the game keeping its state), unloaded; a script run.',
    ),
    id: doc(Type.String(), "The mod's id ('script' for a script)."),
    hash: doc(Type.String(), "The code's hash (its body in the log's `bodies`); '' for an unload."),
  }),
]);

export type CodeEntry = Extract<LogEntry, { k: 'code' }>;

/** A session log as plain data (a save, a file): its entries and the code they load. */
export const LogFile = Type.Object({
  entries: Type.Array(LogEntry),
  bodies: doc(Type.Record(Type.String(), TJson), 'The code loaded mid-session, by its hash.'),
});

export type LogFile = Static<typeof LogFile>;

export type LogEntry = Static<typeof LogEntry>;

export class SessionLog {
  readonly entries: LogEntry[] = [];
  /** The code loaded mid-session, by its hash: a mod's pack given whole, a script's built module. */
  readonly bodies = new Map<string, Json>();
  recording = true;

  /** Code loaded or reloaded (a mod's pack whole), unloaded (null) or run (a script's module): logged by its hash,
   *  kept. */
  code(op: CodeEntry['op'], id: string, body: Json | null): string {
    const hash = body === null ? '' : hashText(toJSON(body));

    if (body !== null && !this.bodies.has(hash)) this.bodies.set(hash, structuredClone(body));

    if (this.recording) this.entries.push({ k: 'code', op, id, hash });

    return hash;
  }

  /** The code entries' bodies (a replay's; throws for a hash the log hasn't). */
  body(hash: string): Json {
    const b = this.bodies.get(hash);

    if (b === undefined) throw new Error(`the log has no code for ${hash}`);

    return b;
  }

  /** The log as plain data. */
  file(): LogFile {
    return { entries: structuredClone(this.entries), bodies: Object.fromEntries(this.bodies) };
  }

  /** A log from plain data. */
  static from(f: LogFile): SessionLog {
    const log = new SessionLog();
    log.entries.push(...structuredClone(f.entries));

    for (const [h, b] of Object.entries(f.bodies)) log.bodies.set(h, b);

    return log;
  }

  /** Whether code is loaded or run in it (a replay of it is then asynchronous: replay.ts). */
  hasCode(): boolean {
    return this.entries.some((e) => e.k === 'code');
  }

  command(type: string, payload: Json, ok: boolean): void {
    if (this.recording) this.entries.push({ k: 'cmd', type, payload: structuredClone(payload), ok });
  }

  step(h: number): void {
    if (!this.recording) return;

    const last = this.entries[this.entries.length - 1];

    if (last?.k === 'step' && last.h === h) last.n++;
    else this.entries.push({ k: 'step', h, n: 1 });
  }

  /** The commands only (the Chart Room's history; the tests). */
  commands(): Extract<LogEntry, { k: 'cmd' }>[] {
    return this.entries.flatMap((e) => (e.k === 'cmd' ? [e] : []));
  }

  /** The game hours the log steps through. */
  hours(): number {
    return this.entries.reduce((t, e) => (e.k === 'step' ? t + e.h * e.n : t), 0);
  }
}
