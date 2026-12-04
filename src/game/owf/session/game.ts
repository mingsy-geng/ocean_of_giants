// The Game: one simulation. It owns the state store, the content it was built from, the
// derived services (weather, seabed, survey, navigation), the schedule of systems, the event and command buses and the
// registries plugins fill. Systems, roles and step types are given it as their SimContext. No DOM, no three.js.
//
// A game is made from content, a scenario and a seed: createGame() in sim/create.ts, with the built-in plugins.
// Plugins (sim plugins: phases, roles, step types, systems, commands) register before the world is built; the
// scenario's first phase then enters.
import {
  CommandBus,
  EventBus,
  OwnedList,
  Owners,
  PluginHost,
  Registry,
  Schedule,
  Store,
  SessionLog,
  isString,
  issues,
  lookup,
  type CommandResult,
  type Json,
  type Plugin,
  tableCheck,
  expectSchema,
} from '../../../kernel';
import { MapGeometry, mapOf, scenarioOf, type Content, type ScenarioDef, type VesselClass } from '../content';
import { CLOCK, FARM, MARINE_BOOKS, RNG, SURVEY, WEATHER, WIND, type Vessel } from '../../../libs/maritime/components';
import type { NoiseNow, SimContext, SimRegistries, WindNow } from '../../../libs/maritime/context';
import { SimEvents } from '../../../libs/maritime/events';
import { SimCommands, type SimCommandResults } from './commands';
import { MARITIME_QUERIES } from './queries';
import { StoreRng } from '../../../libs/maritime/rng';
import { Weather } from '../../../libs/maritime/env/weather';
import { Calendar } from '../../../libs/maritime/env/calendar';
import { yearOfWeather } from '../../../libs/maritime/env/climate';
import { SUMMER_SUN, type SunPath } from '../../../libs/maritime/env/conditions';
import { Bathymetry } from '../../../libs/maritime/env/bathymetry';
import { Survey } from '../../../libs/maritime/env/survey';
import { Marine } from '../../../libs/maritime/env/marine';
import { flowDir, scaledTurbine, type WakeOptions } from '../../../libs/maritime/env/wakes';
import { NavGrid } from '../../../libs/maritime/fleet/nav';
import { restructure } from '../../../libs/maritime/fleet/structures';
import { buildFarm, buildFleet, surveyedAtStart } from './build';
import { solveWakes, worldSystems } from '../../../libs/maritime/world';
import { coreArrivals } from '../../../libs/maritime/fleet/arrivals';
import { coreEffects, coreStepTypes } from '../../../libs/maritime/jobs/types';
import { JOBS } from '../../../libs/maritime/jobs/engine';
import { contentRevisions } from '../content/revisions';
import type { ContentRevisions } from '../../../platform/content';
import { followBerths, repairOnLand, reroute } from './repair';
import { checkContent, type BuiltMap } from './content-check';
import { patchState } from './state-patch';
import { GRID, SHORE } from '../components';

/** What a sim plugin is given to register into. */
// The offshore wind farm, as the maritime library's contexts know it: its content, scenario and commands
// (the library reads only its own contract of them: libs/maritime/context.ts).
declare module '../../../libs/maritime/context' {
  interface GameTypes {
    content: Content;
    scenario: ScenarioDef;
    commands: SimCommands;
    commandResults: SimCommandResults;
  }
}

/** Strict by default in development and the tests (Vite's and Vitest's DEV), not in a build or in Node. */
const STRICT = import.meta.env?.DEV === true;

export interface SimPluginApi {
  game: Game;
  reg: SimRegistries;
  schedule: Schedule<SimContext>;
  commands: CommandBus<SimContext, SimCommands, SimCommandResults>;
  events: EventBus<SimEvents>;
}

export type SimPlugin = Plugin<SimPluginApi>;

/** The maritime core: the arrivals, step types and effects every phase uses, and the world's systems
 *  (motion, wakes, marine life). Registered first, as `maritime.core`. */
export const maritimeCore: SimPlugin = {
  id: 'maritime.core',
  register({ game, reg, schedule }) {
    for (const [k, fn] of Object.entries(coreArrivals)) reg.arrivals.add(k, fn);

    for (const [k, t] of Object.entries(coreStepTypes)) reg.stepTypes.add(k, t);

    for (const [k, fn] of Object.entries(coreEffects)) reg.effects.add(k, fn);

    for (const sys of worldSystems(game.marine)) schedule.add(sys);

    for (const [name, q] of Object.entries(MARITIME_QUERIES)) reg.queries.add(name, q, q.doc);
  },
};

export interface GameOptions {
  content: Content;
  scenario?: string;
  seed?: number;
  /** The farm's size in rings round the OSS (1-3); the scenario's default if absent. */
  rings?: number;
  plugins?: SimPlugin[];
  /** The session's store and log, when the game is one phase of a longer session (session/session.ts);
   *  a game of its own makes its own. */
  store?: Store;
  log?: SessionLog;
  /** Check the game's own commands and events against their schemas (default: in development and the
   *  tests, where a payload gone wrong should say so where it happens; not in a player's build or a study). */
  strict?: boolean;
}

export class Game implements SimContext {
  readonly store: Store;
  readonly content: Content;
  readonly scenario: ScenarioDef;
  map: MapGeometry;
  readonly seed: number;
  readonly rings: number;
  readonly K: number;
  readonly size: number;
  readonly wakeOpts: Partial<WakeOptions>;
  readonly weather: Weather;
  /** The scenario's calendar, if it runs for months (operations). */
  readonly calendar: Calendar | null;
  bathy: Bathymetry;
  survey: Survey;
  nav: NavGrid;
  /** The content's revisions: an edit (`content.patch`) swaps a key and the game rebuilds what it derived. */
  readonly revisions: ContentRevisions;
  readonly marine: Marine;
  /** Who owns each registration: the plugin that made it (kernel/owners.ts). */
  readonly owners = new Owners();
  readonly events = new EventBus<SimEvents>(this.owners);
  readonly schedule = new Schedule<SimContext>(this.owners);
  readonly commands: CommandBus<SimContext, SimCommands, SimCommandResults>;
  /** Whether it checks its own commands, events and queries' answers against their schemas. */
  readonly strict: boolean;
  readonly reg: SimRegistries = {
    arrivals: new Registry('arrival handler', this.owners),
    stepTypes: new Registry('step type', this.owners),
    conditions: new Registry('condition', this.owners),
    resolvers: new Registry('resolver', this.owners),
    limitFns: new Registry('limit function', this.owners),
    effects: new Registry('effect', this.owners),
    roles: new Registry('role', this.owners),
    phases: new Registry('phase', this.owners),
    queries: new Registry('query', this.owners),
    commands: new Registry('plugin command', this.owners),
    hooks: {
      work: new OwnedList('work hook', this.owners),
      pause: new OwnedList('pause hook', this.owners),
      abort: new OwnedList('abort hook', this.owners),
      eta: new OwnedList('eta hook', this.owners),
      planGuards: new OwnedList('plan guard', this.owners),
      planChecks: new OwnedList('plan check', this.owners),
      interrupt: new OwnedList('interrupt hook', this.owners),
    },
  };
  /** The sim's plugins: the maritime core, the game's phases, the mods; each can unload and load again. */
  readonly plugins: PluginHost<SimPluginApi>;
  /** Every command and every step of the sim, in order: the game replays from it (session/replay.ts). */
  readonly log: SessionLog;
  noiseSource: (() => NoiseNow | null) | null = null;
  private rngs = new Map<string, StoreRng>();
  private berthOf: Map<string, string>;
  /** The map in play as an edit's check built it, for the rebuild that follows the edit. */
  private built: BuiltMap | null = null;
  /** The vessel classes as this scenario sails them (a tight drawn farm's smaller clearance). */
  private classes: Record<string, VesselClass>;

  constructor(opts: GameOptions) {
    this.store = opts.store ?? new Store();
    this.log = opts.log ?? new SessionLog();
    const C = (this.content = opts.content);
    this.scenario = scenarioOf(C, opts.scenario ?? 'whole-farm');
    this.map = new MapGeometry(mapOf(C, this.scenario.map));
    this.seed = Math.max(1, Math.floor(opts.seed ?? 7));
    this.rings = Math.max(1, Math.min(this.scenario.farm.maxRings, opts.rings ?? this.scenario.farm.rings));
    this.K = C.ballpark.campaign.sim_km_per_visual_km;
    this.classes = this.deriveClasses();
    this.size = C.ballpark.farm.spacing_m_visual / Math.sqrt(3);
    // wakes: physics at real scale (the farm is drawn at 420 m for 1900 m); the power averaged over the hour's
    // direction wander (4 deg), as a real farm's hourly output is
    this.wakeOpts = {
      model: 'turbogauss',
      scale: C.ballpark.farm.spacing_m_real / C.ballpark.farm.spacing_m_visual,
      dirSigma: 4,
    };

    // the build pack's turbine: its curves at its own rotor, rating and hub
    const T = this.scenario.turbine;

    if (T) this.wakeOpts = { ...this.wakeOpts, turbine: scaledTurbine(T.name, T.rated, T.D, T.hub) };
    this.berthOf = new Map(
      C.fleet.roster.flatMap((v): [string, string][] => (v.start.berth ? [[v.id, v.start.berth]] : [])),
    );
    this.berthOf.set(C.operations.techs.boat.id, C.operations.techs.boat.berth); // (the summer's crew boat)
    this.berthOf.set(C.operations.charters.swath.id, C.operations.charters.swath.berth); // (Petrel)
    this.commands = new CommandBus<SimContext, SimCommands, SimCommandResults>(
      () => this,
      () => this.t,
      this.owners,
    );
    this.commands.session = this.log;

    this.strict = opts.strict ?? STRICT;

    if (this.strict) {
      this.commands.check = tableCheck(SimCommands);
      this.events.check = tableCheck(SimEvents);
    }

    // state: the resources every game has, and the random streams, seeded as the baselines were
    const S = this.store;
    S.resource(CLOCK);
    S.resource(WEATHER);
    Object.assign(S.resource(WIND), { from: this.scenario.wind.from, stability: this.scenario.wind.stability });
    S.resource(FARM);
    S.resource(SHORE);
    S.resource(GRID);
    S.resource(MARINE_BOOKS);
    S.resource(RNG);
    S.resource(JOBS);
    this.rng('marine').seed(this.seed * 977 + 13);
    this.rng('camp').seed(this.seed * 7919 + 3);

    // derived services
    const cal = this.scenario.calendar;
    this.calendar = cal ? new Calendar(cal, this.scenario.startHour) : null;
    const startDay0 = (this.calendar?.startDoy ?? 1) - 1;

    this.weather = new Weather(
      C.ballpark.climate_summer_north_sea,
      C.ballpark.forecast,
      this.seed,
      this.scenario.weatherDays,
      () => S.resource(WEATHER),
      this.scenario.climate === 'year'
        ? (hours) => yearOfWeather(C.operations.climate, this.seed, hours, startDay0, this.scenario.startHour)
        : undefined,
    );
    this.bathy = new Bathymetry(this.map);
    this.survey = new Survey(this.map, this.bathy, this.K, () => S.resource(SURVEY));
    S.setResource(SURVEY, this.survey.empty());
    this.nav = new NavGrid(this.bathy, this.map.bounds);
    this.marine = new Marine(this);
    this.revisions = contentRevisions(C, (key, before, after) =>
      checkContent(this.content, this.scenario.map, key, before, after, (b) => (this.built = b)),
    );
    this.watchContent();

    // behaviour: the maritime core's (a plugin like the rest), then the plugins'
    this.plugins = new PluginHost<SimPluginApi>(this.owners).use(maritimeCore, ...(opts.plugins ?? []));
    this.plugins.registerAllSync(this.pluginApi());

    // the world at 06:00 on Day 1
    buildFarm(this);
    surveyedAtStart(this);
    buildFleet(this);
    restructure(this);
    solveWakes(this);
    this.marine.spawnAll();

    for (const id of this.scenario.phases.slice(0, 1)) this.reg.phases.get(id)?.enter?.(this);
  }

  /** The vessel classes as this scenario sails them (a tight drawn farm's smaller clearance). */
  private deriveClasses(): Record<string, VesselClass> {
    const nav = this.scenario.navClearance ?? 1,
      C = this.content;

    return nav === 1
      ? C.fleet.classes
      : Object.fromEntries(
          Object.entries(C.fleet.classes).map(([k, c]) => [k, { ...c, clearance: c.clearance * nav }]),
        );
  }

  /** The content's edits: `content.patch` (logged, so a replay makes them at the same tick), and the
   *  rebuilds the keys this game derived from (the fleet's classes; the map's geometry, seabed and lanes, then a
   *  repair: a vessel left on land goes to the nearest water and her crew plans again). Rules are read live. */
  private watchContent(): void {
    this.commands.register('content.patch', {
      apply: (_ctx, p) => {
        const r = this.revisions.patch(p.key, p.ops, p.by ?? 'edit');

        return r.ok ? { ok: true } : { ok: false, why: r.why };
      },
    });
    // the direct level's writes: the store's data, and the systems' switches
    this.commands.register('state.patch', {
      apply: (_ctx, p) => {
        const r = patchState(this.store, p.ops);

        if (!r.ok) return r;
        this.rebuildDerived();

        return { ok: true, inverse: r.inverse };
      },
    });
    // a plugin's own command, by its name: its arguments checked against its schema
    this.commands.register('plugin.command', {
      apply: (ctx, p) => {
        const c = this.reg.commands.get(p.name);

        if (!c) return { ok: false, why: `no command '${p.name}' (a plugin adds it)` };
        const [first] = issues(c.args, p.args ?? {}, 1);

        return first ? { ok: false, why: `${p.name}: ${first.path} ${first.message}` } : c.run(ctx, p.args ?? {});
      },
    });
    this.commands.register('systems.set', {
      apply: (_ctx, p) => (this.schedule.setOn(p.id, p.on) ? { ok: true } : { ok: false, why: `no system '${p.id}'` }),
    });
    // an editor's edit: on a key, or on one map or scenario within it ('maps/north-sea-east')
    // (its inverse tests first that what it wrote is still there: an undo after a change made past the history
    // fails rather than undo the wrong thing)
    this.commands.register('edit.apply', {
      apply: (_ctx, p) => {
        const at = editTarget(p.target),
          prefix = (path: string): string => `${at.prefix}${path}`,
          stray = p.ops.find((o) => o.path !== '' && !o.path.startsWith('/'));

        if (stray) return { ok: false, why: `'${stray.path}' is not a JSON pointer: it starts with '/'` };

        const r = this.revisions.patch(
          at.key,
          p.ops.map((o) => ({ ...o, path: prefix(o.path) })),
          p.by ?? 'editor',
          true,
        );

        if (!r.ok) return { ok: false, why: r.why };

        return {
          ok: true,
          inverse: r.inverse.map((o) => ({ ...o, path: o.path.slice(at.prefix.length) })),
          revision: r.revision.n,
        };
      },
    });
    this.revisions.watch('fleet', () => (this.classes = this.deriveClasses()));
    this.revisions.watch('maps', () => {
      const was = this.map,
        def = mapOf(this.content, this.scenario.map),
        built = this.built?.def === def ? this.built : null; // (as the edit's check built it)

      this.built = null;
      this.map = built?.map ?? new MapGeometry(def);
      this.bathy = built?.bathy ?? new Bathymetry(this.map);
      this.survey = new Survey(this.map, this.bathy, this.K, () => this.store.resource(SURVEY));
      this.nav = built?.nav ?? new NavGrid(this.bathy, this.map.bounds);
      restructure(this);
      followBerths(this, was);
      repairOnLand(this);
      reroute(this);
    });
  }

  /** What a sim plugin registers into (the same for a plugin loaded later). */
  pluginApi(): SimPluginApi {
    return { game: this, reg: this.reg, schedule: this.schedule, commands: this.commands, events: this.events };
  }

  get t(): number {
    return this.store.resource(CLOCK).t;
  }

  sun(t = this.t): SunPath {
    return this.calendar?.sun(t) ?? SUMMER_SUN;
  }

  rng(name: string): StoreRng {
    let r = this.rngs.get(name);

    if (!r) this.rngs.set(name, (r = new StoreRng(this.store, name)));

    return r;
  }

  cls(v: Vessel | string): VesselClass {
    const kind = isString(v) ? v : v.kind;
    const c = this.classes[kind];

    if (!c) throw new Error(`unknown vessel class '${kind}'`);

    return c;
  }

  homeBerth(vesselId: string): string | null {
    return this.berthOf.get(vesselId) ?? null;
  }

  windNow(): WindNow {
    const w = this.weather.at(this.t),
      dial = this.store.resource(WIND);

    return { ...w, hub: dial.fixed ?? w.hook, from: dial.from, flow: flowDir(dial.from) };
  }

  noiseNow(): NoiseNow | null {
    return this.noiseSource?.() ?? null;
  }

  /** Advance by dtH game hours in substeps of at most 0.1 h; shouldStop is checked between them. Returns hours used. */
  advance(dtH: number, shouldStop: (() => boolean) | null = null): number {
    let used = 0;

    while (used < dtH - 1e-9) {
      if (shouldStop?.()) break;
      const h = Math.min(0.1, dtH - used);
      this.update(h);
      used += h;
    }

    return used;
  }

  update(dtH: number): void {
    if (dtH <= 0) return;
    this.log.step(dtH);
    this.schedule.run(this, dtH);
  }

  /** A reading of the game by name (`summary`, `weather`...), its arguments checked against its schema. */
  query(name: string, args: Json = {}): Json {
    const q = this.reg.queries.require(name),
      r = q.run(this, args);

    // a strict game checks a query's answer against what it says it answers
    if (this.strict && q.result) expectSchema(q.result, r, `the query '${name}' answered`);

    return r;
  }

  /** A command from outside (a replay, the console, an agent): its payload checked against its schema. */
  dispatchJson(type: string, payload: Json): CommandResult {
    const schema = lookup(SimCommands.properties, type);

    if (!schema) return { ok: false, why: `unknown command '${type}'` };

    const found = issues(schema, payload);

    if (found.length) return { ok: false, why: `${type}: ${found.map((i) => `${i.path} ${i.message}`).join('; ')}` };

    // SAFETY: the payload conforms to the command's schema, SimCommands' property of that name
    return this.commands.dispatch(type as keyof SimCommands, payload as never);
  }

  /**
   * After a load: rebuild what is derived from the state (the navigation grid's structures). The wake solution is
   * state (its cache key too), so it is not solved again: a fresh solve at this instant's wind would differ from the
   * cached one and the game would drift from the one saved.
   */
  rebuildDerived(): void {
    restructure(this);
  }
}

/** An edit's target as a content key and the pointer prefix within it: 'maps/north-sea-east' is the key
 *  'maps' at '/north-sea-east'; 'rules' is the key itself. */
export interface EditTarget {
  key: string;
  /** The JSON pointer within the key ('' for the key itself). */
  prefix: string;
}

export function editTarget(target: string): EditTarget {
  const [key, ...rest] = target.split('/');

  return {
    key,
    prefix: rest.length ? `/${rest.map((s) => s.replace(/~/g, '~0').replace(/\//g, '~1')).join('/')}` : '',
  };
}
