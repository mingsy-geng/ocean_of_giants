// The built-in queries by name, each registered by the plugin whose state it reads: the maritime core's
// (the time, the weather, the crews), construction's (the summary, the books, the sites) and operations' (the
// report card). An agent or the console reads the game through these (`game.query('summary')`).
import { Type, type TSchema } from '@sinclair/typebox';
import { defineQuery, type QueryDef } from '../../../kernel';
import type { SimContext } from '../../../libs/maritime/context';
import { crews, wx } from '../../../libs/maritime/jobs/engine';
import { when } from '../../../libs/maritime/journal';
import { summary } from '../construct/summary';
import { books, turbineSites } from '../construct/helpers';
import { reportCard } from '../operate/queries';
import { operating } from './phase';
import { scadaOf } from '../queries/scada';

type Q = QueryDef<SimContext>;

const none = Type.Object({});

// What each answers: its main fields (an object may carry more)
const N = Type.Number(),
  S = Type.String(),
  B = Type.Boolean(),
  orNull = <T extends TSchema>(t: T) => Type.Union([t, Type.Null()]);

const Ledger = Type.Object({ dayRates: N, fuel: N, dues: N, mitigation: N, rock: N, guard: N, damage: N, checks: N });

export const MARITIME_QUERIES = {
  time: defineQuery(
    'time',
    none,
    'The game time: hours from the start, the day and the clock.',
    (g: SimContext) => ({ t: g.t, day: Math.floor(g.t / 24) + 1, clock: when(g, g.t) }),
    Type.Object({ t: N, day: N, clock: S }),
  ),
  weather: defineQuery(
    'weather',
    Type.Object({ t: Type.Optional(Type.Number({ description: 'Game hours (now if left out).' })) }),
    'The weather at a time: the sea, the wind at the hook and at 10 m, the visibility.',
    (g: SimContext, a) => wx(g, a.t ?? g.t),
    Type.Object({ u10: N, hook: N, hs: N }),
  ),
  crews: defineQuery(
    'crews',
    none,
    'Every crew: her vessel, her role, her state and the step in hand.',
    (g: SimContext) => crews(g).map((c) => ({ id: c.id, role: c.role, state: c.state, step: c.plan[c.i]?.id ?? null })),
    Type.Array(Type.Object({ id: S, role: S, state: S, step: orNull(S) })),
  ),
  scada: defineQuery(
    'scada',
    Type.Object({ site: Type.String({ description: "The turbine's site id (T1, T2…)." }) }),
    "A turbine's SCADA reading now: its state and why, power against its rating, the wind at its hub against the free stream, rotor speed, pitch, thrust, turbulence, yaw error, its alarms.",
    (g: SimContext, a) => scadaOf(g, a.site),
    Type.Object({
      id: S,
      name: S,
      state: S,
      status: S,
      turning: B,
      power: N,
      wind: N,
      free: N,
      rpm: N,
      ct: N,
      alarms: Type.Array(S),
    }),
  ),
} satisfies Record<string, Q>;

export const CONSTRUCT_QUERIES = {
  summary: defineQuery(
    'summary',
    none,
    'The campaign so far: days, cost, storms, faults, first power.',
    (g: SimContext) => summary(g),
    Type.Object({
      days: N,
      live: N,
      target: N,
      done: B,
      cost: N,
      ledger: Ledger,
      aborts: N,
      holds: N,
      storms: N,
      faults: N,
      firstPowerDay: orNull(N),
      exportLiveDay: orNull(N),
    }),
  ),
  books: defineQuery(
    'books',
    none,
    'The construction books: the ledger, the energy, the calls.',
    (g: SimContext) => books(g),
    Type.Object({ done: B, target: N, stock: N, sets: N, ledger: Ledger, exportLiveT: orNull(N), doneT: orNull(N) }),
  ),
  sites: defineQuery(
    'sites',
    none,
    'Every turbine site and its stage.',
    (g: SimContext) => turbineSites(g).map((s) => ({ id: s.id, x: s.x, z: s.z, live: s.live })),
    Type.Array(Type.Object({ id: S, x: N, z: N, live: Type.Optional(B) })),
  ),
} satisfies Record<string, Q>;

export const OPERATE_QUERIES = {
  reportCard: defineQuery(
    'reportCard',
    none,
    "The operating year's report card: revenue, O&M, availability (in operations: session.handover after the build, or an operate-* scenario).",
    (g: SimContext) => {
      // (construction has no operating year to report: its books are the `summary` and `books` queries)
      if (!operating(g))
        throw new Error(
          "the report card is the operating year's: in construction, read `summary` or `books` (session.handover takes a farm from FID on to operations)",
        );

      return reportCard(g);
    },
    Type.Object({
      from: S,
      to: S,
      days: N,
      done: B,
      ratedMW: N,
      availability: Type.Object({ time: N, energy: N, market: N }),
      capacityFactor: N,
      revenue: N,
      cost: N,
      net: N,
    }),
  ),
} satisfies Record<string, Q>;
