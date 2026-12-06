// The calls' shared pieces (calls.ts): plain data, the tests and conditions a long call stops on, the
// Chart Room's named queries, the event tap, and the replay check.
import { Type, type TSchema } from '@sinclair/typebox';
import {
  TJson,
  fromJSON,
  hashText,
  isJsonObject,
  isNumber,
  isString,
  lookup,
  objectOf,
  plain,
  toJSON,
  valueAt,
  type Json,
  type JsonObject,
  type Store,
  type StoreSnapshot,
} from '../kernel';
import { replayGameWithCode } from '../game/owf/session/replay';
import { SESSION, replaySessionWithCode } from '../game/owf/session/session';
import { codeRunner } from './code';
import {
  DevCommand,
  DevState,
  Design,
  Envelope,
  Ledger,
  Ready,
  Stage,
  autoDraft,
  isReady,
  ledgerOf,
  mappedCluster,
  monthLabel,
  optionEnds,
  proposeEnvelope,
  readiness,
} from '../game/owf/develop';
import { NOTICES } from '../libs/maritime/journal';
import { Cable, Crew, Site, Vessel } from '../libs/maritime/components';
import { SimCommands } from '../game/owf/session/commands';
import { HostError } from './protocol';
import { devOf, gameOf, phaseOf, type SessionLike, type World } from './world';
import type { Game } from '../game/owf/session/game';

/** Whether a replay of the session's log comes out as the session is. */
export interface ReplayCheck {
  same: boolean;
  /** Where the two part (the first few resources and components that differ). */
  differs: string[];
}

/** The resources and components that differ between two snapshots (the first `max`). */
function differs(a: StoreSnapshot, b: StoreSnapshot, max = 6): string[] {
  const out: string[] = [];
  const eq = (x: Json, y: Json): boolean => toJSON(sorted(x)) === toJSON(sorted(y));

  for (const k of new Set([...Object.keys(a.resources), ...Object.keys(b.resources)]))
    if (!eq(plain(a.resources[k] ?? null), plain(b.resources[k] ?? null))) out.push(`resource ${k}`);

  for (const c of new Set([...Object.keys(a.components), ...Object.keys(b.components)]))
    for (const id of new Set([...Object.keys(a.components[c] ?? {}), ...Object.keys(b.components[c] ?? {})]))
      if (!eq(plain(a.components[c]?.[id] ?? null), plain(b.components[c]?.[id] ?? null))) out.push(`${c} ${id}`);

  return out.slice(0, max);
}

/** A string argument (checked by the call's schema) as text. */

export const num = (j: Json | undefined): number | undefined => (j !== undefined && isNumber(j) ? j : undefined);

export const str = (j: Json | undefined): string | undefined => (isString(j) ? j : undefined);

/** A value at a JSON pointer, tested ({ eq, ne, gt, gte, lt, lte, truthy }). */
export const Test = Type.Object({
  eq: Type.Optional(TJson),
  ne: Type.Optional(TJson),
  gt: Type.Optional(Type.Number()),
  gte: Type.Optional(Type.Number()),
  lt: Type.Optional(Type.Number()),
  lte: Type.Optional(Type.Number()),
  truthy: Type.Optional(Type.Boolean()),
});

export function passes(v: Json | undefined, t: JsonObject): boolean {
  const n = num(v);

  if ('eq' in t && toJSON(v ?? null) !== toJSON(t.eq ?? null)) return false;

  if ('ne' in t && toJSON(v ?? null) === toJSON(t.ne ?? null)) return false;

  for (const [k, ok] of [
    ['gt', (a: number, b: number) => a > b],
    ['gte', (a: number, b: number) => a >= b],
    ['lt', (a: number, b: number) => a < b],
    ['lte', (a: number, b: number) => a <= b],
  ] as const) {
    const b = num(t[k]);

    if (b !== undefined && (n === undefined || !ok(n, b))) return false;
  }

  if (t.truthy !== undefined && Boolean(v) !== t.truthy) return false;

  return true;
}

/** When a long call stops: an event, a phase, or a query's value passing a test (all data, section 10.1). */
export const Until = Type.Union([
  Type.Object({ event: described('An event type (inspect.manifest lists them).') }),
  Type.Object({ phase: Type.Union([Type.Literal('develop'), Type.Literal('construct'), Type.Literal('operate')]) }),
  Type.Object({
    query: Type.String(),
    args: Type.Optional(TJson),
    pointer: Type.Optional(Type.String()),
    test: Test,
  }),
]);

function described(description: string) {
  return Type.String({ description });
}

/** A Chart Room query: what it answers, its arguments (if any), its answer's schema, and the answer. */
export interface DevQuery {
  doc: string;
  args?: TSchema;
  result: TSchema;
  run: (w: World, args: JsonObject) => Json;
}

/** A month as the `time` query gives it: its number and its label. */
const MonthAt = Type.Object({ month: Type.Number(), clock: Type.String() });

/** The Chart Room's queries by name (its state, ledger and readiness; the Chief Engineer's draft; the envelope). */
export const DEV_QUERIES = {
  state: {
    doc: "The development's whole state (large): its stage and month, the lease, what the surveys know (`known`), your design (`/design`), the consent and its concerns, the CfD, the grid, the packages and the jack-up's summers (`slots`), the money (`spent`, by line; `budget`, the development budget, which the lease fee, the deposits and a partner's price are not counted against), the board's agenda and the log. An agenda item with choices carries each one's command (`cmd`: send it as it is); one without is news, or says in its text what it asks for: the CfD round `cfdBid`, a concern's deadline `mitigate` or `contest`, the munitions `uxo`, the FID board `fid`.",
    result: DevState,
    run: (w) => plain(devOf(w)?.G.s),
  },
  // (the game time, as the 3D game's own `time` names it: the month, its label and the stage; `oog://clock` reads it)
  time: {
    doc: 'The month (0 at the lease round, a month a step), its label (Mar Year 1…), the stage (lease; develop; fid: at the FID board; then built, walked, lost to another bidder, or lapsed) and when the option on the seabed runs out (`optionEnds`: FID by then, or the seabed goes back).',
    result: Type.Composite([MonthAt, Type.Object({ stage: Stage, optionEnds: MonthAt })]),
    run: (w) => {
      const d = devOf(w);

      if (!d) return null;
      const end = optionEnds(d.G);

      return {
        month: d.G.s.month,
        clock: monthLabel(d.G.D, d.G.s.month),
        stage: d.G.s.stage,
        optionEnds: { month: end, clock: monthLabel(d.G.D, end) },
      };
    },
  },
  ledger: {
    doc: "Your design's numbers: its turbines (`n`) and MW, the energy (MWh a year: `p50`, `p90`, the capacity factor `cf`, the wake and electrical losses as shares), the capex (EUR, by line, with its contingency), the opex (EUR a year), the LCOE and the strike floor (EUR/MWh: the strike the farm breaks even at, at the board's hurdle), the bank's sheet, the environment's counts and each concern's weight.",
    result: Ledger,
    run: (w) => {
      const d = devOf(w);

      return d ? plain(ledgerOf(d.G)) : null;
    },
  },
  readiness: {
    doc: "FID's checklist: `ready`, and each item (the consent, the grid date, the revenue, the design frozen, the packages, the jack-up's summer, the ground surveyed) with whether it is met (`ok`; a `soft` one only warns). When ready: `fid { choice: 'open' }` (the board meets), then `fid { choice: 'go' }`.",
    result: Type.Object({ ready: Type.Boolean(), items: Type.Array(Ready) }),
    run: (w) => {
      const d = devOf(w);

      return d ? plain({ ready: isReady(d.G), items: readiness(d.G) }) : null;
    },
  },
  draft: {
    doc: "A design the Chief Engineer drafts for the zone, for a goal: not yours (yours is the state's `/design`), a starting point. Send it as it is with `design { design }`; once the consent is applied for, a design must keep within its envelope.",
    args: Type.Object({
      goal: Type.Optional(
        Type.Union([Type.Literal('kindest'), Type.Literal('cheapest'), Type.Literal('energy')], {
          description: 'kindest (the default: clear of the birds and the fishing), cheapest, or energy.',
        }),
      ),
    }),
    result: Design,
    run: (w, args) => {
      const d = devOf(w),
        goal = args.goal === 'cheapest' || args.goal === 'energy' ? args.goal : 'kindest';

      return d ? plain(autoDraft(d.G.D, d.G.zone, goal)) : null;
    },
  },
  envelope: {
    doc: 'The design envelope the Head of Consents proposes, drawn round your design with a margin (its turbines, models and heights): send it with `envelope { envelope }` before `apply`. Once applied for, it is fixed, and every design must keep within it.',
    result: Envelope,
    run: (w) => {
      const d = devOf(w);

      return d ? plain(proposeEnvelope(d.G)) : null;
    },
  },
  contacts: {
    doc: "The seabed's contact clusters the geophysics found: each one's index `i`, its place, and whether the ROV has mapped it (`survey { kind: 'rov', cluster: i }`).",
    result: Type.Array(Type.Object({ i: Type.Number(), x: Type.Number(), z: Type.Number(), mapped: Type.Boolean() })),
    run: (w) => {
      const d = devOf(w);

      return d
        ? plain(d.G.zone.contacts.map((c) => ({ i: c.i, x: c.x, z: c.z, mapped: mappedCluster(d.G, c.i) })))
        : null;
    },
  },
} satisfies Record<string, DevQuery>;

/** Run a named query on the session as it is (the Chart Room's in development, the 3D game's after). */
export function runQuery(w: World, name: string, args: Json = {}): Json {
  const g = gameOf(w);

  if (phaseOf(w) === 'develop') {
    const q: DevQuery | undefined = lookup(DEV_QUERIES, name);

    if (!q) throw new HostError('refused', `the Chart Room answers ${Object.keys(DEV_QUERIES).join(', ')}`);

    return q.run(w, objectOf(args));
  }

  if (!g) throw new HostError('refused', 'no session: session.new first');

  if (!g.reg.queries.get(name)) throw new HostError('refused', `no query '${name}' (query.list names them)`);

  return g.query(name, args);
}

/** Does the session meet `until` now? (events are counted by the caller.) */
export function met(w: World, u: JsonObject, seen: Set<string>): boolean {
  if (isString(u.event)) return seen.has(u.event);

  if (isString(u.phase)) return phaseOf(w) === u.phase;

  if (isString(u.query)) {
    const v = runQuery(w, u.query, u.args ?? {});

    return passes(isString(u.pointer) ? valueAt(v, u.pointer) : v, objectOf(u.test ?? {}));
  }

  return false;
}

export const need = <T>(v: T | null | undefined, why: string): T => {
  if (v === null || v === undefined) throw new HostError('not-here', why);

  return v;
};

export const tick = (): Promise<void> =>
  new Promise((ok) => {
    setTimeout(ok, 0);
  });

/** Events for the view, too many to keep for an agent (thousands a game day). */
const QUIET = new Set(['marine.surface']);

/** The events of the session's 3D game, kept as they come (a ring of the last 2,000), with a cursor. */
export class EventTap {
  private game: Game | null = null;
  private off: (() => void) | null = null;
  readonly kept: { n: number; type: string; t: number; payload: Json }[] = [];
  private n = 0;

  constructor(private readonly w: World) {}

  /** Listen to the session's game (again, if it changed: a handover's new game keeps the events before it). */
  bind(): void {
    const g = gameOf(this.w);

    if (g === this.game) return;
    this.off?.();
    this.game = g;
    this.off = g
      ? g.events.onAny((type, payload) => {
          // the view's moments (a porpoise's every blow) would drown the game's: not kept
          if (QUIET.has(type)) return;
          this.kept.push({ n: ++this.n, type, t: g.t, payload: plain(payload) });

          if (this.kept.length > 2000) this.kept.shift();
        })
      : null;
  }

  get cursor(): number {
    return this.n;
  }

  /** A new session: the last one's events go (the cursor runs on, so an old cursor asks for what is new). */
  reset(): void {
    this.kept.length = 0;
    this.bind();
  }
}

/** The calls of the observe, play and direct levels, added to `host` over `w`. */

/** The commands the session takes now, with their docs. */
export function commandTypes(w: World): { type: string; doc: string }[] {
  if (phaseOf(w) === 'develop')
    return DevCommand.anyOf.map((m) => ({ type: m.properties.type.const, doc: m.description ?? '' }));

  return Object.entries(SimCommands.properties).map(([type, s]) => ({ type, doc: s.description ?? '' }));
}

/** A store's state for comparing: its notices made, if nothing had read them yet (reading makes them). */
const settled = (s: SessionLike): string => {
  if (s.game) s.store.resource(NOTICES);

  return toJSON(sorted(fromJSON(toJSON(s.store.snapshot()))));
};

function sorted(j: Json): Json {
  if (Array.isArray(j)) return j.map(sorted);

  if (!isJsonObject(j)) return j;

  return Object.fromEntries(
    Object.keys(j)
      .sort()
      .map((k) => [k, sorted(j[k])]),
  );
}

/** A session's snapshot for `session.snapshot`: whole, its digest and each part's size (`brief`), or one part by its
 *  pointer in the state (`path`): the whole is past what an MCP answer carries in the 3D world. */
export function snapshotOf(s: SessionLike, o: JsonObject): Json {
  const state = s.snapshot(),
    head = { phase: s.phase, seed: s.seed, log: s.log.entries.length };

  if (o.brief === true) {
    const size = (j: Json): number => toJSON(j).length,
      text = toJSON(state);

    return plain({
      ...head,
      digest: hashText(text),
      bytes: text.length,
      entities: state.ids.length,
      components: Object.fromEntries(Object.entries(state.components).map(([k, v]) => [k, size(plain(v))])),
      resources: Object.fromEntries(Object.entries(state.resources).map(([k, v]) => [k, size(v)])),
    });
  }

  if (!isString(o.path)) return plain({ ...head, state });

  const part = valueAt(plain(state), o.path);

  if (part === undefined)
    throw new HostError(
      'bad-args',
      `nothing at ${o.path} in the state (/ids, /components/<name>/<entity>, /resources/<name>)`,
    );

  return plain({ ...head, path: o.path, state: part });
}

/** Each store with the resources the other has made: a resource is made the first time anything reads it, so a
 *  page's view that reads one in its first frame (outside the log) makes it there and not in a replay. Made on the
 *  other side too, it is its default: the same if the first side's is untouched, a difference if not. */
function settleBoth(a: Store, b: Store): void {
  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const)
    for (const name of Object.keys(from.snapshot().resources)) {
      const k = from.keyOf(name);

      if (k && 'init' in k && k.init && !to.hasResource(k)) to.resource(k);
    }
}

/** The session replayed from its log on fresh content (the mods it started with, the code its log loads): the same
 *  state or not. */
export async function replayOf(w: World, s: SessionLike): Promise<ReplayCheck> {
  const fresh = w.freshContent?.() ?? w.content(),
    plugins = (await w.freshPlugins?.()) ?? [],
    run = codeRunner(
      w.importer ??
        (() => {
          throw new Error('this place cannot import code (a replay of a log that loads code)');
        }),
    );

  const has = s.store.hasResource(SESSION),
    info = has ? s.store.resource(SESSION) : null;

  // (a session from the lease replays as a session; a 3D game started on its own, as a game)
  if (!s.game || info?.pack !== undefined || (info && !isString(info.scenario))) {
    const r = await replaySessionWithCode(fresh, s.seed, s.log, run, plugins);
    settleBoth(r.store, s.store);
    const same = settled(r) === settled(s);

    return { same, differs: same ? [] : differs(r.store.snapshot(), s.store.snapshot()) };
  }

  const scenario = info?.scenario ?? s.game.scenario.id,
    rings = info ? info.rings : s.game.rings;

  const g = await replayGameWithCode({ content: fresh, scenario, seed: s.seed, rings, plugins }, s.log, run);

  if (info) g.store.setResource(SESSION, info); // (the session's own record, which a bare game hasn't)
  g.store.resource(NOTICES);
  s.store.resource(NOTICES);
  settleBoth(g.store, s.store);

  const a = g.store.snapshot(),
    b = s.store.snapshot(),
    same = toJSON(sorted(plain(a))) === toJSON(sorted(plain(b)));

  return { same, differs: same ? [] : differs(a, b) };
}

/** The store's main components, by name, for `inspect.describe { kind: 'component' }`. */
export const COMPONENTS = { crew: Crew, vessel: Vessel, site: Site, cable: Cable };
