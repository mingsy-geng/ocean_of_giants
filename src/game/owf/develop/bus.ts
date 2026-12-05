// The Chart Room's commands on the kernel's command bus: each DevCommand type is
// a registered command with its schema (its member of the DevCommand union), and every dispatch goes into the
// session's log. A development game replays from its log, and the Chart Room's undo is the log's.
import {
  CommandBus,
  SessionLog,
  conforms,
  isJsonObject,
  isString,
  issues,
  type Json,
  type LogEntry,
} from '../../../kernel';
import type { Content } from '../content';
import { devCommand, type DevResult } from './commands';
import { DevCommand, newDevelop, type DevGame } from './state';

/** Each command's payload by its type. */
export type DevCommandMap = { [K in DevCommand['type']]: Extract<DevCommand, { type: K }> };

export interface DevSession {
  G: DevGame;
  bus: CommandBus<DevGame, DevCommandMap>;
  log: SessionLog;
}

/** A session over a development game: its commands registered with their schemas, and a log. */
export function devSession(G: DevGame, log = new SessionLog()): DevSession {
  const session: DevSession = { G, bus: new CommandBus<DevGame, DevCommandMap>(() => session.G), log };

  for (const member of DevCommand.anyOf)
    session.bus.register(member.properties.type.const, { apply: (g, c) => devCommand(g, c) });

  session.bus.session = log;

  return session;
}

/** What is wrong with a command that isn't one: its type unknown, or the first issue against its own type's schema
 *  (against the whole union, the checker says only "Expected union value" at /, which names nothing to mend). */
export function devCommandIssue(c: Json): string {
  const type = isJsonObject(c) && isString(c.type) ? c.type : null,
    member = DevCommand.anyOf.find((m) => m.properties.type.const === type);

  if (!member)
    return `no Chart Room command ${type ?? '(no type)'}: ${DevCommand.anyOf.map((m) => m.properties.type.const).join(', ')}`;

  const [first] = issues(member, c, 1);

  return `the ${type} command: ${first?.path ?? '/'}: ${first?.message ?? 'not its schema'}`;
}

/** A command as plain data (a replay, the console, an agent): checked against the DevCommand schema first. */
export function devDispatchJson(s: DevSession, c: Json): DevResult {
  if (!conforms(DevCommand, c)) return { ok: false, why: devCommandIssue(c) };

  return s.bus.dispatch(c.type, c);
}

/** A development game replayed from its log: the same seed, then every command in order. */
export function replayDevelop(content: Content, seed: number, entries: readonly LogEntry[]): DevSession {
  const s = devSession(newDevelop(content, seed));

  entries.forEach((e, i) => {
    if (e.k !== 'cmd') return;

    const r = devDispatchJson(s, e.payload);

    if (r.ok !== e.ok) throw new Error(`the replay parts from the log at entry ${i} (${e.type})`);
  });

  return s;
}
