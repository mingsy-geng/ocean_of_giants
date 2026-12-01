// `window.oog`, the page's door for the console, the tests and agents (docs/architecture.md section
// 7): read the game by name, send it commands as plain data (checked against their schemas),
// read its log. The engine host's protocol grows from this.
import { MOD_API_VERSION as API_VERSION } from '../platform/content';
import {
  TJsonObject,
  conforms,
  lookup,
  plain,
  type CommandResult,
  type Json,
  type JsonObject,
  type LogEntry,
} from '../kernel';
import { devDispatchJson, isReady, ledgerOf, monthLabel, readiness } from '../game/owf/develop';
import type { App } from './app';
import type { DevelopApp } from './develop';

export interface OogPage {
  version: string;
  /** Which game this page runs. */
  app: '3d' | 'chartroom';
  /** The queries this page answers. */
  queries(): string[];
  query(name: string, args?: Json): Json;
  dispatch(type: string, payload?: Json): CommandResult;
  /** The session's log: every command and every step, in order. */
  log(): LogEntry[];
  /** The mods in the running game (the 3D world). */
  mods?: {
    list(): string[];
    load(url: string): Promise<string>;
    reload(id: string): Promise<void>;
    unload(id: string): void;
  };
}

declare global {
  interface Window {
    oog?: OogPage;
    /** The running 3D app: a dev handle for the tests and the capture tools. */
    oogGame?: App;
  }
}

/** The 3D world's door: the game's named queries and its commands. */
export function expose3d(app: App): void {
  window.oogGame = app;
  window.oog = {
    version: API_VERSION,
    app: '3d',
    queries: () => app.game.reg.queries.keys(),
    query: (name, args = {}) => app.game.query(name, args),
    dispatch: (type, payload = {}) => app.game.dispatchJson(type, payload),
    log: () => app.game.log.entries,
    mods: {
      list: () => [...app.mods.loaded.keys()],
      load: async (url) => (await app.mods.load(url)).id,
      reload: (id) => app.mods.reload(id),
      unload: (id) => app.mods.unload(id),
    },
  };
}

const DEV_QUERIES = {
  state: (r) => plain(r.G.s),
  time: (r) => ({ month: r.G.s.month, clock: monthLabel(r.G.D, r.G.s.month), stage: r.G.s.stage }),
  ledger: (r) => plain(ledgerOf(r.G)),
  readiness: (r) => plain({ ready: isReady(r.G), items: readiness(r.G) }),
} satisfies Record<string, (r: DevelopApp) => Json>;

/** The Chart Room's door: its state, ledger and readiness by name, and its commands (`{ type, ...payload }`). */
export function exposeChartRoom(room: DevelopApp): void {
  window.oog = {
    version: API_VERSION,
    app: 'chartroom',
    queries: () => Object.keys(DEV_QUERIES),
    query: (name) => {
      const q = lookup(DEV_QUERIES, name);

      if (!q)
        throw new Error(`unknown query '${name}' (the Chart Room answers ${Object.keys(DEV_QUERIES).join(', ')})`);

      return q(room);
    },
    dispatch: (type, payload = {}) => {
      const fields: JsonObject = conforms(TJsonObject, payload) ? payload : {};

      return devDispatchJson(room.session, { ...fields, type });
    },
    log: () => room.session.log.entries,
  };
}
