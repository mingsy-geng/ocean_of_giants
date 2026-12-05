// One session from the lease to operations (docs/architecture.md section 7, principle 8):
// one store, one log, one save. The development game's state is a resource of the store
// (`develop.state`, the same object the Chart Room's commands change); at FID its build pack becomes the
// construction's farm, built into the same store; when the farm is built, operations take it over, the
// construction's record kept and the world rebuilt as the operating farm. The log marks each hand-over, so a session
// replays from its log. A session can also start at a phase (a shipped farm, the menu's Operate).
import { Type, type Static } from '@sinclair/typebox';
import {
  SessionLog,
  Store,
  TJson,
  doc,
  isJsonObject,
  resource,
  type CodeEntry,
  type Json,
  type LogEntry,
  type StoreSnapshot,
} from '../../../kernel';
import { codeNeeded, type CodeRunner } from './replay';
import type { Content } from '../content';
import {
  DevState,
  PACK_SCENARIOS,
  addPackScenarios,
  buildPack,
  devDispatchJson as devCommandJson,
  devSession,
  newDevelop,
  readBuildPack,
  restoreDevelop,
  type BuildPack,
  type DevGame,
  type DevSession,
  type Stakes,
} from '../develop';
import { summary } from '../construct/summary';
import { createSim } from './create';
import { SURVEY } from '../../../libs/maritime/components';
import type { Game, SimPlugin } from './game';

export type Phase = 'develop' | 'construct' | 'operate';

/** The development game's state, in the session's store. */
export const DEV_STATE = resource('develop.state', DevState);

/** Where the session is: its phase, its seed and (from FID) its build pack. */
export const SessionInfo = Type.Object({
  phase: Type.Union([Type.Literal('develop'), Type.Literal('construct'), Type.Literal('operate')]),
  seed: Type.Number(),
  pack: Type.Optional(doc(TJson, "FID's build pack: the farm the session builds and runs.")),
  scenario: Type.Optional(doc(Type.String(), 'The scenario a session started at, when not at the lease.')),
  rings: Type.Optional(doc(Type.Number(), "That scenario's farm size (rings of turbines).")),
});

export type SessionInfo = Static<typeof SessionInfo>;

export const SESSION = resource('session', SessionInfo);

/** The construction as it ended: what operations take over with the farm. */
export const ConstructionRecord = Type.Object({
  days: Type.Number(),
  cost: Type.Number(),
  storms: Type.Number(),
  faults: Type.Number(),
  aborts: Type.Number(),
  firstPowerDay: Type.Union([Type.Number(), Type.Null()]),
  exportLiveDay: Type.Union([Type.Number(), Type.Null()]),
});

export type ConstructionRecord = Static<typeof ConstructionRecord>;

export const CONSTRUCTION_RECORD = resource('construct.record', ConstructionRecord);

/** A hand-over in the log: the session moved to a phase (the replay does the same). */
const PHASE_COMMAND = 'session.phase';

export class OwfSession {
  readonly store = new Store();
  /** The development game (its state is the store's `develop.state`). */
  dev: DevSession | null = null;
  /** The world: construction, then operations. */
  game: Game | null = null;
  /** The content with the build pack's scenarios (from FID). */
  private packed: Content | null = null;

  private constructor(
    readonly content: Content,
    readonly seed: number,
    private readonly plugins: SimPlugin[],
    readonly log: SessionLog,
  ) {}

  get phase(): Phase {
    return this.store.resource(SESSION).phase;
  }

  /** A development game from the lease. */
  static develop(content: Content, seed: number, plugins: SimPlugin[] = [], stakes?: Stakes): OwfSession {
    return OwfSession.around(content, newDevelop(content, seed, stakes), new SessionLog(), plugins);
  }

  /** A session around a development game (its state goes into the store, the same object), its log the session's. */
  static around(content: Content, G: DevGame, log: SessionLog, plugins: SimPlugin[] = []): OwfSession {
    const s = new OwfSession(content, G.s.seed, plugins, log);
    s.store.setResource(DEV_STATE, G.s);
    s.store.setResource(SESSION, { phase: 'develop', seed: G.s.seed });
    s.dev = devSession(restoreDevelop(content, s.store.resource(DEV_STATE)), log);

    return s;
  }

  /** A session started at a 3D scenario (construction's 'whole-farm', operations' 'operate-year'...): an
   *  agent's or a study's, without the lease before it. */
  static play(
    content: Content,
    o: { scenario: string; seed: number; rings?: number; phase: 'construct' | 'operate' },
    plugins: SimPlugin[] = [],
  ): OwfSession {
    const s = new OwfSession(content, o.seed, plugins, new SessionLog());

    s.game = createSim({
      content,
      scenario: o.scenario,
      seed: o.seed,
      rings: o.rings,
      store: s.store,
      log: s.log,
      plugins,
    });
    const info: SessionInfo = { phase: o.phase, seed: o.seed, scenario: o.scenario };

    if (o.rings !== undefined) info.rings = o.rings;
    s.store.setResource(SESSION, info);

    return s;
  }

  /** A session from a save's parts (save v3, session-save.ts): its store put back, its develop game and world
   *  remade around it. */
  static restore(
    content: Content,
    o: { phase: Phase; seed: number; scenario?: string; rings?: number; state: StoreSnapshot },
    plugins: SimPlugin[] = [],
  ): OwfSession {
    const s = new OwfSession(content, o.seed, plugins, new SessionLog());

    const saved = o.state.resources.session,
      savedPack = isJsonObject(saved) ? saved.pack : undefined,
      pack = readBuildPack(savedPack);

    // the develop game's state alone goes straight back; a world is built first, then its state put back
    if (o.phase === 'develop') s.store.restore(o.state);
    else {
      const packed = pack ? (s.packed = structuredClone(content)) : content;

      if (pack) addPackScenarios(packed, pack);
      s.game = createSim({
        content: packed,
        scenario: pack ? PACK_SCENARIOS[o.phase === 'construct' ? 'build' : 'check'] : o.scenario,
        seed: o.seed,
        rings: o.rings,
        store: s.store,
        log: s.log,
        plugins,
      });
      s.store.restore(o.state, [SURVEY]);
      const broken = s.store.check(3);

      if (broken.length) throw new Error(`cannot load: a damaged save (${broken.join('; ')})`);
      s.game.rebuildDerived();
    }

    const info: SessionInfo = { phase: o.phase, seed: o.seed };

    if (savedPack !== undefined) info.pack = savedPack;
    s.store.setResource(SESSION, info);

    if (s.store.hasResource(DEV_STATE)) s.dev = devSession(restoreDevelop(content, s.store.resource(DEV_STATE)), s.log);

    return s;
  }

  /** The build pack the session builds (from FID). */
  pack(): BuildPack | null {
    return readBuildPack(this.store.resource(SESSION).pack);
  }

  /** FID's hand-over: the build pack becomes the construction's farm, built into this store. */
  toConstruction(): Game {
    const G = this.dev?.G;

    if (!G || G.s.stage !== 'built') throw new Error('no farm to build: FID has not said Go');

    const pack = buildPack(G);
    this.log.command(PHASE_COMMAND, { to: 'construct' }, true);

    return this.enter('construct', pack);
  }

  /** The farm built: operations take it over, the construction's record kept, the world rebuilt as the operating farm. */
  toOperations(): Game {
    const g = this.game,
      pack = this.pack();

    if (this.phase === 'operate') throw new Error('the farm is in operations already: the last phase');

    if (!g || this.phase !== 'construct') throw new Error('no construction to take over');

    // (a scenario's farm is the scenario's alone: operations take over the farm FID built, whose pack they carry on)
    if (!pack)
      throw new Error(
        "a scenario's build goes no further: operations take over a farm from FID (session.new 'develop', to FID's Go and two handovers), or start in them (session.new 'operate-winter', 'operate-year' or 'operate-summer')",
      );

    const S = summary(g);

    if (!S.done) throw new Error('the farm is not built yet');

    this.log.command(PHASE_COMMAND, { to: 'operate' }, true);

    const record: ConstructionRecord = {
      days: S.days,
      cost: S.cost,
      storms: S.storms,
      faults: S.faults,
      aborts: S.aborts,
      firstPowerDay: S.firstPowerDay,
      exportLiveDay: S.exportLiveDay,
    };

    // the world's entities and resources go; what the session keeps stays
    const dev = this.store.hasResource(DEV_STATE) ? this.store.resource(DEV_STATE) : null;
    this.store.restore({ ids: [], components: {}, resources: {} });

    if (dev) this.store.setResource(DEV_STATE, dev);
    this.store.setResource(CONSTRUCTION_RECORD, record);

    return this.enter('operate', pack);
  }

  /** Build the world for a phase from the pack, in this store and log. */
  private enter(phase: 'construct' | 'operate', pack: BuildPack): Game {
    const content = (this.packed ??= structuredClone(this.content));
    addPackScenarios(content, pack);
    this.store.setResource(SESSION, { phase, seed: this.seed, pack: packJson(pack) });
    this.game = createSim({
      content,
      scenario: PACK_SCENARIOS[phase === 'construct' ? 'build' : 'check'],
      seed: this.seed,
      store: this.store,
      log: this.log,
      plugins: this.plugins,
    });

    return this.game;
  }

  /** The session's state as a save holds it (the store's snapshot, the develop state in it). */
  snapshot(): StoreSnapshot {
    return this.store.snapshot();
  }
}

/** A build pack as the plain data a save holds. */
const packJson = (pack: BuildPack): Json => structuredClone(pack);

/** One entry of a session's log, again (code entries are the caller's). */
function replayInSession(s: OwfSession, e: Exclude<LogEntry, CodeEntry>, i: number): void {
  if (e.k === 'step') {
    for (let n = 0; n < e.n; n++) s.game?.update(e.h);

    return;
  }

  if (e.type === PHASE_COMMAND) {
    if (s.phase === 'develop') s.toConstruction();
    else s.toOperations();

    return;
  }

  const r = s.game ? s.game.dispatchJson(e.type, e.payload) : s.dev ? devCommandJson(s.dev, e.payload) : null;

  if (r?.ok !== e.ok) throw new Error(`the replay parts from the log at entry ${i} (${e.type})`);
}

/** A session replayed from its log: the same seed, then every command, step and hand-over in order. */
export function replaySession(content: Content, seed: number, log: SessionLog, plugins: SimPlugin[] = []): OwfSession {
  const s = OwfSession.develop(content, seed, plugins);

  log.entries.forEach((e, i) => {
    if (e.k === 'code') throw codeNeeded(e, i);
    replayInSession(s, e, i);
  });

  return s;
}

/** A session replayed from a log that may load code: each code entry run by `run` as it comes. */
export async function replaySessionWithCode(
  content: Content,
  seed: number,
  log: SessionLog,
  run: CodeRunner,
  plugins: SimPlugin[] = [],
): Promise<OwfSession> {
  const s = OwfSession.develop(content, seed, plugins);

  for (const [i, e] of log.entries.entries())
    if (e.k === 'code') await run(e, e.hash ? log.body(e.hash) : null, s.game);
    else replayInSession(s, e, i);

  return s;
}
