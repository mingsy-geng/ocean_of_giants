// The command bus: every intent (the player's, the dev auto-pilot's, a future AI's or editor's) is a typed,
// serializable command. A handler validates it and applies it to the game; the result says whether it happened and
// why not. Applied commands can be logged with the game time, for replays and tests. A handler is owned by
// the plugin that registered it; replacing one stacks over it, and unloading the plugin restores the one beneath.
import { Owners, type Owned, type OwnedEntry } from './owners';
import { fromJSON, toJSON } from './codec';
import type { SessionLog } from './log';
import type { TableCheck } from './schema';

export interface CommandResult {
  ok: boolean;
  why?: string;
}

/**
 * Command K's result: a CommandResult plus what its handler adds, from the results map R (a command missing from R
 * adds nothing). The additions are optional, since a refusal carries only `ok` and `why`.
 */
export type ResultOf<R, K> = K extends keyof R ? CommandResult & Partial<R[K]> : CommandResult;

export interface CommandHandler<C, P, Res extends CommandResult = CommandResult> {
  /** A reason to refuse, or null to go ahead. */
  validate?(ctx: C, payload: P): string | null;
  apply(ctx: C, payload: P): Res;
}

export interface LoggedCommand {
  t: number;
  type: string;
  payload: unknown;
  ok: boolean;
}

/** A refusal, as any command's result: ResultOf makes every addition optional, so ok and why are a whole result. */
function refusal<R, K>(why: string): ResultOf<R, K> {
  // SAFETY: ResultOf<R, K> is CommandResult & Partial<R[K]> or CommandResult, and this is a CommandResult.
  return { ok: false, why } as ResultOf<R, K>;
}

export class CommandBus<C, M extends object, R extends object = Record<never, never>> implements Owned {
  readonly kind = 'command';
  private handlers = new Map<keyof M, { handler: unknown; owner: string }[]>();
  /** Applied commands, when `recording` is on. */
  readonly log: LoggedCommand[] = [];
  recording = false;
  /** The session log every dispatch goes into, when the bus has one. */
  session: SessionLog | null = null;
  /** A strict bus checks every payload against its command's schema (in development and the tests), as
   *  `dispatchJson` checks one from outside: a payload not its command's is refused, and says why. */
  check: TableCheck | null = null;

  constructor(
    private readonly ctx: () => C,
    private readonly now: () => number = () => 0,
    private readonly owners: Owners = new Owners(),
  ) {
    owners.join(this);
  }

  register<K extends keyof M>(type: K, handler: CommandHandler<C, M[K], ResultOf<R, K>>): void {
    if (this.handlers.get(type)?.length) throw new Error(`command '${String(type)}' is already registered`);
    this.handlers.set(type, [{ handler, owner: this.owners.current }]);
  }

  /** Swap a handler (a plugin changing what a command does): stacked over the one it replaces. */
  replace<K extends keyof M>(type: K, handler: CommandHandler<C, M[K], ResultOf<R, K>>): void {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), { handler, owner: this.owners.current }]);
  }

  has(type: keyof M): boolean {
    return (this.handlers.get(type)?.length ?? 0) > 0;
  }

  dropOwner(owner: string): number {
    let n = 0;

    for (const [type, stack] of this.handlers) {
      const kept = stack.filter((h) => h.owner !== owner);
      n += stack.length - kept.length;

      if (kept.length) this.handlers.set(type, kept);
      else this.handlers.delete(type);
    }

    return n;
  }

  owned(): OwnedEntry[] {
    return [...this.handlers].flatMap(([type, stack]) => stack.map((h) => ({ key: String(type), owner: h.owner })));
  }

  dispatch<K extends keyof M>(type: K, payload: M[K]): ResultOf<R, K> {
    // SAFETY: register() and replace() are the only writers, and they store K's handler under K.
    const h = this.handlers.get(type)?.at(-1)?.handler as CommandHandler<C, M[K], ResultOf<R, K>> | undefined;

    if (!h) return refusal(`unknown command '${String(type)}'`);

    const bad = this.check?.(String(type), payload),
      ctx = this.ctx();

    const why = bad ? `not a '${String(type)}': ${bad}` : (h.validate?.(ctx, payload) ?? null);
    const result = why ? refusal<R, K>(why) : h.apply(ctx, payload);

    if (this.recording)
      this.log.push({ t: this.now(), type: String(type), payload: structuredClone(payload), ok: result.ok });

    this.session?.command(String(type), fromJSON(toJSON(payload)), result.ok);

    return result;
  }
}
