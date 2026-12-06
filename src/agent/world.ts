// What the engine host drives (docs/architecture.md section 10): a world holds one session (the lease to
// operations, or a 3D scenario started on its own) and offers what its place can (a page can show and steer the
// view; a Node process can't). The calls (calls.ts) are written once against this, so the headless target, the
// headless browser and the designer's own game answer them alike.
import type { Content } from '../game/owf/content';
import type { DevSession } from '../game/owf/develop';
import { OwfSession, type Phase } from '../game/owf/session/session';
import type { Game, SimPlugin } from '../game/owf/session/game';
import { EditHistory, type Edit, type EditResult } from '../editor/history';
import type { Json, SessionLog, Store, StoreSnapshot } from '../kernel';

export type { Phase };

/** A new session: 'develop' (the Chart Room, from the lease) or a 3D scenario, with its seed. */
export interface NewSession {
  scenario: string;
  seed: number;
  rings?: number;
}

/** A picture of the view: PNG as base64. */
export interface Picture {
  mime: string;
  data: string;
  /** Whether the HUD is in it (the 3D canvas alone: false; the whole page: true). */
  hud?: boolean;
}

/** What only a page has: the view, the camera, the panels, the real-time clock. */
export interface PagePorts {
  screenshot(o: { width?: number; height?: number }): Promise<Picture>;
  viewState(): Json;
  activity(query: string): Promise<void>;
  camera(o: { x?: number; z?: number; dist?: number; yaw?: number; pitch?: number; follow?: string }): void;
  /** A lens on (or off: `on` false); `sea` takes them all off. */
  lens(name: string, on: boolean): void;
  panel(id: string, open: boolean): void;
  skin(id: string): Promise<void>;
  action(name: string): void;
  pick(entity: string | null): void;
  clock(o: { pause?: boolean; speed?: number }): Json;
  /** Run an experience (its manifest, checked) on the page. */
  experience(manifest: Json): Promise<Json>;
  /** Play beats with the director (null: stop it); where it is. */
  director(beats: Json | null): Json;
}

/** A session as the calls use it: an OwfSession (the lease to operations), or a page's 3D game started on its own. */
export interface SessionLike {
  readonly phase: Phase;
  readonly seed: number;
  readonly game: Game | null;
  readonly dev: DevSession | null;
  readonly store: Store;
  readonly log: SessionLog;
  snapshot(): StoreSnapshot;
  toConstruction(): void;
  toOperations(): void;
}

/** A pack given whole: its manifest, its data files by path, its built code (an ES module's text) if it has code. */
export interface InlinePack {
  manifest: Json;
  files: Record<string, Json>;
  code: string | null;
}

/** What a script is given: the Mod API, the session's 3D game, and its queries and commands by name. */
export interface ScriptContext {
  api: unknown;
  game: Game | null;
  query: (name: string, args?: Json) => Json;
  dispatch: (type: string, payload?: Json) => { ok: boolean; why?: string };
}

/** Mods and code in the session's game: what `module.load`, `mods.*` and `script.run` reach. */
export interface ModsPort {
  list(): Json;
  load(pack: InlinePack): Promise<Json>;
  /** A pack by its folder's address (a page: `mods/example-tug`). */
  fromUrl?: (address: string) => Promise<Json>;
  reload?: (id: string) => Promise<void>;
  unload(id: string): void;
  /** A new session (or a handover): the mods loaded go into its game too. The ids carried, and those waiting for a 3D
   *  world (the Chart Room has none). */
  carry?: () => Promise<{ carried: string[]; waiting: string[] }>;
  logs(id: string): string[];
  /** Run a script's built ES module: its default export, given the API and the session. */
  exec(code: string): Promise<Json>;
}

export interface World {
  readonly where: 'headless' | 'page';
  /** The content the session plays (the packs loaded, the edits made). */
  content(): Content;
  session(): SessionLike | null;
  /** Hand the session on (a page goes by its address: the shell swaps the activity). */
  handOver?(): Promise<void>;
  /** The editor's history (the designer's own in a page, so an agent's edits are undone like theirs). */
  history(): EditHistory | null;
  newSession(o: NewSession): Promise<void>;
  /** The mods to load with the next new session. */
  useMods(ids: string[]): void;
  /** Content as the session's was loaded, fresh (for a replay). */
  freshContent?(): Content;
  /** The sim plugins of the mods the session started with, fresh (for a replay). */
  freshPlugins?(): Promise<SimPlugin[]>;
  /** How this place imports built code (a replay of a log that loads code runs it again). */
  importer?: (code: string) => Promise<{ default?: unknown }>;
  readonly page?: PagePorts;
  readonly mods?: ModsPort;
}

/** The session's phase, its 3D game and its Chart Room game, as the calls read them. */
export const phaseOf = (w: World): Phase | null => w.session()?.phase ?? null;

export const gameOf = (w: World): Game | null => w.session()?.game ?? null;

export const devOf = (w: World): DevSession | null => {
  const s = w.session();

  return s?.phase === 'develop' ? s.dev : null;
};

export const logOf = (w: World): SessionLog | null => w.session()?.log ?? null;

/** An edit history over a session's 3D game (its `edit.apply` command): the headless world's. */
export function historyOver(game: () => Game | null): EditHistory {
  return new EditHistory((e: Edit): EditResult => {
    const g = game();

    if (!g) return { ok: false, why: 'no 3D world in this session (edits apply from construction on)' };
    const r = g.commands.dispatch('edit.apply', { target: e.target, ops: e.ops, label: e.label, by: e.by });

    return r.ok && r.inverse && r.revision !== undefined
      ? { ok: true, inverse: r.inverse, revision: r.revision }
      : { ok: false, why: r.why ?? 'not applied' };
  });
}

/** The scenarios that start in operations (the rest start in construction). */
const operates = (scenario: string): boolean => scenario.startsWith('operate');

/** A world in a Node process: no view; content from the packs on disk (`load`, given the mods' ids). */
export class HeadlessWorld implements World {
  readonly where = 'headless';
  /** Mods and scripts in the session's game (the Node entry gives it: it has the Mod API). */
  mods?: ModsPort;
  importer?: (code: string) => Promise<{ default?: unknown }>;
  private s: OwfSession | null = null;
  private modIds: string[] = [];
  private hist: EditHistory | null = null;
  private base: Content;

  constructor(
    private readonly load: (mods: string[]) => Content,
    /** The sim plugins of the mods with code (their built code, imported): a new session registers them. */
    private readonly plugins: (mods: string[]) => Promise<SimPlugin[]> = () => Promise.resolve([]),
  ) {
    this.base = load([]);
  }

  content(): Content {
    return this.s?.game?.content ?? this.s?.content ?? this.base;
  }

  session(): OwfSession | null {
    return this.s;
  }

  history(): EditHistory | null {
    return this.hist;
  }

  useMods(ids: string[]): void {
    this.load(ids); // (one that won't load is refused here, not kept for every later session)
    this.modIds = ids;
  }

  async newSession(o: NewSession): Promise<void> {
    const content = this.load(this.modIds),
      plugins = await this.plugins(this.modIds);

    this.s =
      o.scenario === 'develop'
        ? OwfSession.develop(content, o.seed, plugins)
        : OwfSession.play(
            content,
            {
              scenario: o.scenario,
              seed: o.seed,
              rings: o.rings,
              phase: operates(o.scenario) ? 'operate' : 'construct',
            },
            plugins,
          );
    this.hist = historyOver(() => this.s?.game ?? null);
  }

  /** Put a session in place (a restore, a fork's copy). */
  adopt(s: OwfSession): void {
    this.s = s;
    this.hist = historyOver(() => this.s?.game ?? null);
  }

  /** Fresh content as the session's was loaded (for a replay). */
  freshContent(): Content {
    return this.load(this.modIds);
  }

  freshPlugins(): Promise<SimPlugin[]> {
    return this.plugins(this.modIds);
  }
}
