// The simulation's context: what every system, role, step type and query is given (the Game implements it), and the
// shapes of the behaviour plugins register. One hub, so behaviour modules depend on this interface, not on each other.
// The library names no game: what it reads of a game's content and scenario is `MaritimeContent` and
// `MaritimeScenario`; a game declares its own (its content, its scenario, its commands) by augmenting `GameTypes`, and
// a context's fields are then the game's (game/owf/session/game.ts declares the offshore wind farm's).
import type { CommandBus, EventBus, Json, OwnedList, QueryDef, Registry, Schedule, Store } from '../../kernel';
import type { TSchema } from '@sinclair/typebox';
import type { FleetDef, Limit, SpeciesDef, VesselClass } from './schemas';
import type { MapGeometry } from './map';
import type { Arrival, Crew, EtaNow, P2, Vessel } from './components';
import type { SunPath, WeatherNow } from './env/conditions';
import type { Calendar } from './env/calendar';
import type { SimEvents } from './events';
import type { StepSpec, Ref } from './jobs/spec';
import type { Weather, WeatherSample } from './env/weather';
import type { Bathymetry } from './env/bathymetry';
import type { Survey } from './env/survey';
import type { NavGrid } from './fleet/nav';
import type { Marine } from './env/marine';
import type { WakeOptions } from './env/wakes';
import type { StoreRng } from './rng';

/** What the library reads of a game's content: its fleet, the limits and the efficiencies it works by,
 *  the wildlife, the hold loss. A game's content is more. */
export interface MaritimeContent {
  readonly fleet: FleetDef;
  readonly species: Record<string, SpeciesDef>;
  readonly rules: {
    readonly limits: Record<string, Limit>;
    readonly efficiency: Record<string, [number, number, number]>;
  };
  readonly ballpark: { readonly risk: { readonly hold_loss_h: { readonly value: number } } };
}

/** What the library reads of a game's scenario: when its day starts, how the farm's turbines face. */
export interface MaritimeScenario {
  readonly startHour: number;
  readonly farm: { readonly buildYaw: number };
}

/** The game a context runs, as the game declares it (TypeScript's module augmentation): its `content`,
 *  `scenario`, `commands` and `commandResults`. What it doesn't declare is the library's own contract. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- (filled by the game's augmentation)
export interface GameTypes {}

type Declared<K extends string, D> = GameTypes extends Record<K, infer T> ? T : D;

export type ContextContent = Declared<'content', MaritimeContent>;

export type ContextScenario = Declared<'scenario', MaritimeScenario>;

export type ContextCommands = Declared<'commands', Record<never, never>>;

export type ContextCommandResults = Declared<'commandResults', Record<never, never>>;

/** The wind now: the weather's truth at the hook, the dial's direction and where it blows. */
export interface WindNow extends WeatherSample {
  hub: number;
  from: number;
  flow: P2;
}

/** What the animals hear this instant (the piling system provides it). */
export interface NoiseNow extends P2 {
  pile: number;
  pin: boolean;
  striking: boolean;
  sel750: number;
  mit: number;
  rate: number;
  add: boolean;
  watch: boolean;
}

// ---- what plugins register ----

/** A system: run every substep in order (engine Schedule). */
export type SimSystem = Parameters<Schedule<SimContext>['add']>[0];

/** What happens when a vessel reaches the end of her route. */
export type ArrivalHandler = (ctx: SimContext, v: Vessel, arrival: Arrival) => void;

/** A step's behaviour: hooks the job engine calls, all optional. */
export interface StepType {
  /** As the step starts (after a sail step has its route). */
  start?(ctx: SimContext, crew: Crew, step: StepSpec): void;
  /** Each substep at work: f the step's fraction done, h the hours of this substep, dp the progress made. */
  tick?(ctx: SimContext, crew: Crew, step: StepSpec, f: number, h: number, dp: number): void;
  done?(ctx: SimContext, crew: Crew, step: StepSpec): void;
  /** Serve steps: finished when true. */
  until?(ctx: SimContext, crew: Crew, step: StepSpec): boolean;
  /** Hours left, when the step's own `hours` can't say (serve steps). */
  estimate?(ctx: SimContext, crew: Crew, step: StepSpec): number;
}

/** A condition a step waits on: a reason it can't start, or null. */
export type ConditionFn = (ctx: SimContext, crew: Crew, step: StepSpec, args: Ref) => string | null;

/** Where a step goes when it starts. */
export type ResolverFn = (ctx: SimContext, crew: Crew, step: StepSpec, args: Ref) => (P2 & { heading?: number }) | null;

/** A limit that depends on the moment (a crew transfer's day and night limits). */
export type LimitFn = (ctx: SimContext, crew: Crew | null, step: StepSpec, args: Ref) => Limit | null;

/** An effect a step runs as it starts or when done (set a site's stage, write the log, emit an event...). */
export type EffectFn = (ctx: SimContext, crew: Crew, step: StepSpec, args: Ref) => void;

/** Hooks into the job engine, run in the order registered (a phase adds its rules: piling, blade damage...). */
export interface JobHooks {
  /** After a step's own tick, each substep at work (f: the fraction done). */
  work: OwnedList<(ctx: SimContext, crew: Crew, step: StepSpec, f: number) => void>;
  /** After a step pauses past its limit. */
  pause: OwnedList<(ctx: SimContext, crew: Crew, step: StepSpec) => void>;
  /** After a step aborts past its limit (w: the weather then; lim: the limit it broke). */
  abort: OwnedList<(ctx: SimContext, crew: Crew, step: StepSpec, w: WeatherNow, lim: Limit | null) => void>;
  /** Change a step's efficiency (a crew overdue for change works slower). */
  eta: OwnedList<(ctx: SimContext, crew: Crew, e: EtaNow) => EtaNow>;
  /** Before a crew's role plans: return true to take her over (storm shelter). */
  planGuards: OwnedList<(ctx: SimContext, crew: Crew) => boolean>;
  /** After her role planned: return true to replace the plan (bunkering first). */
  planChecks: OwnedList<(ctx: SimContext, crew: Crew, plan: StepSpec[]) => boolean>;
  /** A crew broken off her job (the storm call): settle what she held. */
  interrupt: OwnedList<(ctx: SimContext, crew: Crew) => void>;
}

/** A role: plans a crew's next job. null: no more work (she demobilises). */
export interface RoleDef {
  id: string;
  plan(ctx: SimContext, crew: Crew): StepSpec[] | null;
}

/** A game phase (construct; later operate, bid, develop...). */
export interface PhaseDef {
  id: string;
  label: string;
  enter?(ctx: SimContext): void;
  complete?(ctx: SimContext): boolean;
}

/** A command a plugin adds (a mod's own), dispatched by name (`plugin.command { name, args }`): its
 *  arguments' schema, what it does, and its run. Logged like every command, so a replay makes it again. */
export interface PluginCommand {
  args: TSchema;
  doc: string;
  run(ctx: SimContext, args: Json): { ok: boolean; why?: string };
}

export interface SimRegistries {
  arrivals: Registry<ArrivalHandler>;
  stepTypes: Registry<StepType>;
  conditions: Registry<ConditionFn>;
  resolvers: Registry<ResolverFn>;
  limitFns: Registry<LimitFn>;
  effects: Registry<EffectFn>;
  roles: Registry<RoleDef>;
  phases: Registry<PhaseDef>;
  /** Readings of the game by name, with their arguments' schemas. */
  queries: Registry<QueryDef<SimContext>>;
  /** The commands plugins add, by name. */
  commands: Registry<PluginCommand>;
  hooks: JobHooks;
}

export interface SimContext {
  readonly store: Store;
  readonly content: ContextContent;
  readonly scenario: ContextScenario;
  readonly map: MapGeometry;
  readonly seed: number;
  /** The farm's size: 1, 2 or 3 rings (6, 18, 36 sites). */
  readonly rings: number;
  /** Sim km per drawn km: distances on screen are compressed, sailing times are real. */
  readonly K: number;
  /** The farm's hex size (drawn m, centre to corner). */
  readonly size: number;
  readonly wakeOpts: Partial<WakeOptions>;
  readonly weather: Weather;
  /** The calendar of a scenario that runs for months; null for construction's one summer day. */
  readonly calendar: Calendar | null;
  readonly bathy: Bathymetry;
  readonly survey: Survey;
  readonly nav: NavGrid;
  readonly marine: Marine;
  readonly events: EventBus<SimEvents>;
  readonly schedule: Schedule<SimContext>;
  readonly commands: CommandBus<SimContext, ContextCommands, ContextCommandResults>;
  readonly reg: SimRegistries;
  /** Game hours since Day 1, 06:00. */
  readonly t: number;
  rng(name: string): StoreRng;
  /** The sun of the day at game time t (now if absent): the calendar's, or the summer day's. */
  sun(t?: number): SunPath;
  /** A vessel's class (hull, speed...). */
  cls(v: Vessel | string): VesselClass;
  /** The vessel's own berth (map id), if she has one. */
  homeBerth(vesselId: string): string | null;
  windNow(): WindNow;
  /** What the animals hear now, from whichever system provides it (piling). */
  noiseNow(): NoiseNow | null;
  /** Set by the piling system. */
  noiseSource: (() => NoiseNow | null) | null;
}
