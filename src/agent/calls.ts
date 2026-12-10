// The protocol's calls (docs/architecture.md section 10.1), by namespace, written once against a world
// (world.ts): inspect, query, store, events, view and perf (observe); command, time, session and ui (play); state,
// content, editor, systems and assets (direct). The author's calls (mods, module, script) and the experiences'
// (director, experience) are added by author-calls.ts. Each reaches the game through its commands, queries, registries
// and store; a write is a logged command, so a replay makes it again.
import { Type } from '@sinclair/typebox';
import {
  Registry,
  TJson,
  isJsonObject,
  isString,
  lookup,
  objectOf,
  plain,
  textOf,
  toJSON,
  valueAt,
  type Json,
  type JsonObject,
} from '../kernel';
import { Content } from '../game/owf/content';
import { SimCommands } from '../game/owf/session/commands';
import { autopilot } from '../game/owf/session/autopilot';
import { DevCommand, devDispatchJson } from '../game/owf/develop';
import { SimEvents } from '../libs/maritime/events';
import { HostError, LEVELS, NoArgs, toJsonSchema, type CallDef, type EngineHost } from './protocol';
import { devAdvance } from './dev-time';
import { addAuthorCalls } from './author-calls';
import { addDirectCalls } from './direct-calls';
import { devOf, gameOf, logOf, phaseOf, type PagePorts, type World } from './world';
import {
  DEV_QUERIES,
  EventTap,
  type DevQuery,
  Test,
  Until,
  commandTypes,
  met,
  need,
  num,
  COMPONENTS,
  passes,
  replayOf,
  snapshotOf,
  runQuery,
  str,
  tick,
} from './support';

/** The modules loaded (module.load, mods.load) carried into the session's new game: what to say of them (nothing if
 *  none). */
async function carried(w: World): Promise<JsonObject> {
  const r = await w.mods?.carry?.();

  return !r || (!r.carried.length && !r.waiting.length)
    ? {}
    : {
        modules: r.carried.length ? { loaded: r.carried } : { waiting: r.waiting, for: 'a 3D world (construction on)' },
      };
}

/** No game: what to do about it (the main menu, or a server not yet given one). */
const NO_SESSION = 'no session: session.new first';

/** The clock's arguments by the phase they run in: the Chart Room counts turns and months, the 3D world hours. */
const CHART_ROOM_ONLY = ['turns', 'months'],
  WORLD_ONLY = ['hours', 'substeps', 'auto'];

/** An argument of the other phase's clock is refused, not ignored (a month asked of the 3D world would run an hour). */
function clockFits(develop: boolean, o: JsonObject): void {
  const wrong = (develop ? WORLD_ONLY : CHART_ROOM_ONLY).filter((k) => o[k] !== undefined),
    are = wrong.length > 1 ? 'are' : 'is';

  if (wrong.length && develop)
    throw new HostError(
      'refused',
      `the Chart Room's clock runs in turns (board meetings) or months: ${wrong.join(' and ')} ${are} the 3D world's`,
    );

  if (wrong.length)
    throw new HostError(
      'refused',
      `the 3D world's clock runs in hours (time.step: substeps of 0.1 h): ${wrong.join(' and ')} ${are} the Chart Room's`,
    );

  if (develop && o.turns !== undefined && o.months !== undefined)
    throw new HostError('refused', 'turns or months, not both (a turn runs the months until the board meets)');
}

export function addCalls(host: EngineHost, w: World): void {
  const tap = new EventTap(w);
  const g3 = () => need(gameOf(w), 'no 3D world in this session (session.new a scenario, or hand over at FID)');
  const page = () => need(w.page, 'this needs a page (the --browser or --attach target): headless has no view');

  const call = (
    name: string,
    level: CallDef['level'],
    doc: string,
    args: CallDef['args'],
    run: CallDef['run'],
  ): CallDef => ({ name, level, doc, args, run });

  host.add(
    // ---- inspect ----
    call(
      'inspect.manifest',
      'observe',
      'Everything there is: the calls with their levels and arguments, the content keys, the commands, queries and events of the session as it is, and the registries.',
      NoArgs,
      () => {
        tap.bind();
        const g = gameOf(w);

        return plain({
          protocol: 'oog/1.0',
          where: w.where,
          phase: phaseOf(w),
          levels: LEVELS,
          granted: host.granted,
          calls: host.list().map((c) => ({ name: c.name, level: c.level, doc: c.doc })),
          content: Object.keys(Content.properties),
          commands: commandTypes(w),
          queries: g ? g.reg.queries.keys() : phaseOf(w) === 'develop' ? Object.keys(DEV_QUERIES) : [],
          events: Object.keys(SimEvents.properties),
          registries: g ? Object.keys(g.reg).filter((k) => k !== 'hooks') : [],
        });
      },
    ),
    call(
      'inspect.registries',
      'observe',
      "The 3D game's registries: each entry's key, owner (the plugin that registered it) and doc.",
      NoArgs,
      () => {
        const g = g3();

        return plain(
          Object.fromEntries(
            Object.entries(g.reg).flatMap(([k, r]) => (r instanceof Registry ? [[k, r.describe()]] : [])),
          ),
        );
      },
    ),
    call(
      'inspect.describe',
      'observe',
      "One thing exactly: a command's schema, a query's doc and owner, an event's schema, a content key's schema, a call's arguments.",
      Type.Object({
        kind: Type.Union(['command', 'query', 'event', 'content', 'call', 'component'].map((k) => Type.Literal(k))),
        key: Type.String(),
      }),
      (a) => {
        const { kind, key } = objectOf(a),
          k = textOf(key);

        if (kind === 'command') {
          const s = lookup(SimCommands.properties, k) ?? DevCommand.anyOf.find((m) => m.properties.type.const === k);

          return s ? { key: k, schema: toJsonSchema(s) } : null;
        }

        if (kind === 'event') {
          const s = lookup(SimEvents.properties, k);

          return s ? { key: k, schema: toJsonSchema(s) } : null;
        }

        if (kind === 'content') {
          const s = lookup(Content.properties, k);

          return s ? { key: k, schema: toJsonSchema(s) } : null;
        }

        if (kind === 'call') return plain(host.list().find((c) => c.name === k) ?? null);

        // a component's schema: the store's entities (crew, vessel, site, cable)
        if (kind === 'component') {
          const s = lookup(COMPONENTS, k);

          return s ? { key: k, schema: toJsonSchema(s) } : null;
        }

        const q = gameOf(w)
          ?.reg.queries.describe()
          .find((e) => e.key === k);

        return q ? plain(q) : null;
      },
    ),
    call(
      'inspect.schema',
      'observe',
      "A content key's schema (JSON Schema): rules, fleet, maps...",
      Type.Object({ key: Type.String() }),
      (a) => {
        const s = lookup(Content.properties, textOf(objectOf(a).key));

        return s ? toJsonSchema(s) : null;
      },
    ),
    call('inspect.plugins', 'observe', "The 3D game's plugins, in load order.", NoArgs, () =>
      plain(gameOf(w)?.plugins.loaded() ?? []),
    ),
    call(
      'inspect.entities',
      'observe',
      "The store's entities, or those with a component.",
      Type.Object({ component: Type.Optional(Type.String()) }),
      (a) => {
        const s = need(w.session(), NO_SESSION).store,
          c = str(objectOf(a).component);

        if (!c) return plain(s.entities());
        const key = s.keyOf(c);

        return key ? plain(s.ids(key)) : [];
      },
    ),

    // ---- query, store, events ----
    call('query.list', 'observe', 'The named queries this session answers now.', NoArgs, () => {
      const g = gameOf(w);

      return plain(phaseOf(w) === 'develop' ? Object.keys(DEV_QUERIES) : g ? g.reg.queries.keys() : []);
    }),
    call(
      'query.describe',
      'observe',
      "A named query: what it answers, its arguments' schema and its result's (its main fields).",
      Type.Object({ name: Type.String() }),
      (a) => {
        const name = textOf(objectOf(a).name);

        if (phaseOf(w) === 'develop') {
          const q: DevQuery | undefined = lookup(DEV_QUERIES, name);

          if (!q) throw new HostError('refused', `the Chart Room answers ${Object.keys(DEV_QUERIES).join(', ')}`);

          return plain({ doc: q.doc, args: q.args ? toJsonSchema(q.args) : null, result: toJsonSchema(q.result) });
        }

        const q = need(gameOf(w), 'no 3D world in this session').reg.queries.require(name);

        return plain({ doc: q.doc, args: toJsonSchema(q.args), result: q.result ? toJsonSchema(q.result) : null });
      },
    ),
    call(
      'query.run',
      'observe',
      "Run a named query ('summary', 'ledger'...) with its arguments.",
      Type.Object({ name: Type.String(), args: Type.Optional(TJson) }),
      (a) => runQuery(w, textOf(objectOf(a).name), objectOf(a).args ?? {}),
    ),
    call(
      'store.get',
      'observe',
      "Read the store as a save holds it: an entity's component, or a resource; a JSON pointer within it.",
      Type.Object({
        entity: Type.Optional(Type.String()),
        component: Type.Optional(Type.String()),
        resource: Type.Optional(Type.String()),
        path: Type.Optional(Type.String()),
      }),
      (a) => {
        const o = objectOf(a),
          snap = need(w.session(), NO_SESSION).store.snapshot();

        const v: Json | undefined = isString(o.resource)
          ? plain(snap.resources[o.resource] ?? null)
          : isString(o.entity) && isString(o.component)
            ? plain(snap.components[o.component]?.[o.entity] ?? null)
            : isString(o.entity)
              ? plain(
                  Object.fromEntries(
                    Object.entries(snap.components).flatMap(([c, rows]) =>
                      isString(o.entity) && o.entity in rows ? [[c, rows[o.entity]]] : [],
                    ),
                  ),
                )
              : plain({ entities: snap.ids.length, resources: Object.keys(snap.resources) });

        return isString(o.path) ? (valueAt(v, o.path) ?? null) : v;
      },
    ),
    call(
      'store.find',
      'observe',
      "The entities whose component passes a test at a pointer ({ component: 'vessel', pointer: '/state', test: { eq: 'alongside' } }).",
      Type.Object({ component: Type.String(), pointer: Type.Optional(Type.String()), test: Type.Optional(Test) }),
      (a) => {
        const o = objectOf(a),
          snap = need(w.session(), NO_SESSION).store.snapshot(),
          rows = snap.components[textOf(o.component)] ?? {};

        return plain(
          Object.entries(rows).flatMap(([id, v]) => {
            const at = isString(o.pointer) ? valueAt(plain(v), o.pointer) : plain(v);

            return !o.test || passes(at, objectOf(o.test)) ? [id] : [];
          }),
        );
      },
    ),
    call(
      'events.since',
      'observe',
      "The session's events since a cursor (0: all kept, the last 2000), and the cursor to ask with next. A new session starts them afresh (its cursor runs on); a handover keeps them. The view's moments (`marine.surface`) are not kept.",
      Type.Object({ cursor: Type.Optional(Type.Number()), type: Type.Optional(Type.String()) }),
      (a) => {
        tap.bind();

        const o = objectOf(a),
          from = num(o.cursor) ?? 0;

        return plain({
          cursor: tap.cursor,
          events: tap.kept.filter((e) => e.n > from && (!isString(o.type) || e.type === o.type)),
        });
      },
    ),
    call('perf', 'observe', "The store's size, the log's length, the clock.", NoArgs, () => {
      const s = need(w.session(), NO_SESSION);
      const snap = s.store.snapshot();

      return plain({
        phase: s.phase,
        t: gameOf(w)?.t ?? null,
        entities: snap.ids.length,
        resources: Object.keys(snap.resources).length,
        stateBytes: toJSON(snap).length,
        logEntries: s.log.entries.length,
      });
    }),
    call(
      'view.screenshot',
      'observe',
      "A picture of the view (PNG; `hud` says whether the HUD is in it). The headless target has none; the browser target takes the whole page, scaled to fit `width` and `height` if given (its shape kept); attached, it is the 3D canvas at its own size until the designer shares their view (the badge's 'Share view'), then the page as they see it.",
      Type.Object({ width: Type.Optional(Type.Number()), height: Type.Optional(Type.Number()) }),
      async (a) => plain(await page().screenshot(objectOf(a))),
    ),
    call(
      'view.state',
      'observe',
      'What the page shows: the activity, the panels, the camera, the lens, the skin.',
      NoArgs,
      () => page().viewState(),
    ),
    // ---- ui (a page) ----
    call(
      'ui.activity',
      'play',
      "Open an activity by its address ('?mode=develop', '?mode=operate&seed=7', '' for the menu).",
      Type.Object({ query: Type.String() }),
      async (a) => {
        await page().activity(textOf(objectOf(a).query));

        return plain(page().viewState());
      },
    ),
    call(
      'ui.camera',
      'play',
      'Point the camera (x, z, dist, yaw, pitch), or follow a vessel.',
      Type.Object({
        x: Type.Optional(Type.Number()),
        z: Type.Optional(Type.Number()),
        dist: Type.Optional(Type.Number()),
        yaw: Type.Optional(Type.Number()),
        pitch: Type.Optional(Type.Number()),
        follow: Type.Optional(Type.String()),
      }),
      (a) => {
        const o = objectOf(a),
          cam: Parameters<PagePorts['camera']>[0] = {};

        for (const k of ['x', 'z', 'dist', 'yaw', 'pitch'] as const) {
          const v = num(o[k]);

          if (v !== undefined) cam[k] = v;
        }

        const f = str(o.follow);

        if (f) cam.follow = f;
        page().camera(cam);

        return true;
      },
    ),
    call(
      'ui.lens',
      'play',
      "Put a lens on (`on` false: take it off): under, wake, noise, survey (it shows the seabed, so under comes on with it), a mod's lens by its name, or sea (every lens off). Lenses combine: one on leaves the others as they are.",
      Type.Object({ name: Type.String(), on: Type.Optional(Type.Boolean()) }),
      (a) => {
        const o = objectOf(a);

        page().lens(textOf(o.name), o.on !== false);

        return true;
      },
    ),
    call(
      'ui.panel',
      'play',
      'Open or close a panel by its id (view.state lists the open ones).',
      Type.Object({ id: Type.String(), open: Type.Boolean() }),
      (a) => {
        page().panel(textOf(objectOf(a).id), objectOf(a).open === true);

        return true;
      },
    ),
    call(
      'ui.skin',
      'play',
      'Wear a skin: paper, night-watch, bridge-glass, blueprint, logbook, instrument.',
      Type.Object({ id: Type.String() }),
      async (a) => {
        await page().skin(textOf(objectOf(a).id));

        return true;
      },
    ),
    call(
      'ui.action',
      'play',
      "Do a key-map action ('board', 'chart', 'editor'...), as its key would.",
      Type.Object({ name: Type.String() }),
      (a) => {
        page().action(textOf(objectOf(a).name));

        return true;
      },
    ),
    call(
      'ui.pick',
      'play',
      'Pick an entity (a vessel, or a turbine by its site id: its SCADA card, and its wake alone under the wake lens), as a click would; null to drop the pick.',
      Type.Object({ entity: Type.Union([Type.String(), Type.Null()]) }),
      (a) => {
        page().pick(str(objectOf(a).entity) ?? null);

        return true;
      },
    ),

    // ---- command, time ----
    call(
      'command.list',
      'play',
      "The commands the session takes now (the Chart Room's in development, the 3D game's after), each with its doc.",
      NoArgs,
      () => plain(commandTypes(w)),
    ),
    call(
      'command.dispatch',
      'play',
      "Send a command ({ type, payload }); its result, or why not. inspect.describe { kind: 'command', key: type } gives its schema. In the Chart Room the result has `said` too: what the board's people said of it as it happened (the lease round's envelopes, the CfD round's clearing, a survey ordered).",
      Type.Object({
        type: Type.String(),
        payload: Type.Optional(
          Type.Object(
            {},
            {
              description:
                "The command's fields, as an object (not a string of JSON); none for a command without (desk, apply).",
            },
          ),
        ),
      }),
      (a) => {
        const o = objectOf(a),
          type = textOf(o.type),
          payload = o.payload ?? {};

        if (phaseOf(w) === 'develop') {
          const d = need(devOf(w), 'no Chart Room'),
            last = d.G.s.log.at(-1),
            r = devDispatchJson(d, { ...objectOf(payload), type }),
            log = d.G.s.log,
            // (the lines after the last one before it; none if the log has rolled past it)
            at = last ? log.indexOf(last) : -1,
            from = !last ? 0 : at < 0 ? log.length : at + 1;

          return plain({ ...r, said: log.slice(from).map((l) => ({ who: l.who, text: l.text })) });
        }

        return plain(g3().dispatchJson(type, payload));
      },
    ),
    call(
      'time.step',
      'play',
      "Step the clock: substeps of 0.1 h in the 3D world; in the Chart Room, turns (board meetings: each runs the months until the board has something to hear, at most 18) or months. The other phase's units are refused. The Chart Room's result has the months run and the board's agenda.",
      Type.Object({
        substeps: Type.Optional(Type.Number()),
        turns: Type.Optional(Type.Integer({ minimum: 1 })),
        months: Type.Optional(Type.Integer({ minimum: 1 })),
      }),
      (a, cx) => {
        const o = objectOf(a);

        clockFits(phaseOf(w) === 'develop', o);

        if (phaseOf(w) === 'develop')
          return devAdvance(
            w,
            need(devOf(w), 'no Chart Room'),
            { turns: num(o.turns), months: num(o.months), until: null, budget: Infinity, stopAtAsks: false },
            cx,
          );

        const g = g3();

        for (let i = 0; i < (num(o.substeps) ?? 1); i++) g.update(0.1);

        return { t: g.t };
      },
    ),
    call(
      'time.advance',
      'play',
      "Run the clock within a wall-clock budget (s); sends progress, can be cancelled. In the 3D world: some hours, or until a condition holds ({ event }, { phase }, or { query, pointer, test }); `auto` lets the dev autopilot answer the calls (GO at that chance or better). In the Chart Room: turns (board meetings, 1 if nothing is given: each runs the months until the board has something to hear, at most 18), months, or until a { query, pointer, test } holds (tested month by month). It stops early when the board has something to answer (a choice, a deadline, the FID board, a CfD round open: each turn clears the agenda), and its result has the months run, the board's agenda (each choice with its command, `cmd`) and `passed`: the titles of the agenda items the board heard during the run and the run's next month cleared unseen (the agenda the last result showed, which you have seen, is not among them). The other phase's units (months or turns in the 3D world, hours or auto in the Chart Room) are refused.",
      Type.Object({
        hours: Type.Optional(Type.Number()),
        turns: Type.Optional(Type.Integer({ minimum: 1 })),
        months: Type.Optional(Type.Integer({ minimum: 1 })),
        until: Type.Optional(Until),
        budget: Type.Optional(Type.Number()),
        auto: Type.Optional(Type.Number()),
      }),
      async (a, cx) => {
        const o = objectOf(a),
          until = isJsonObject(o.until) ? o.until : null,
          budget = (num(o.budget) ?? 120) * 1000,
          start = Date.now(),
          seen = new Set<string>();

        let why = 'hours',
          last = Date.now();

        clockFits(phaseOf(w) === 'develop', o);

        if (phaseOf(w) === 'develop')
          return devAdvance(
            w,
            need(devOf(w), 'no Chart Room'),
            { turns: num(o.turns), months: num(o.months), until, budget, stopAtAsks: true },
            cx,
          );

        const g = g3(),
          hours = num(o.hours) ?? (until ? Infinity : 1),
          end = g.t + hours,
          t0 = g.t,
          auto = num(o.auto);

        const off = g.events.onAny((type) => seen.add(type));

        try {
          while (g.t < end - 1e-9) {
            if (until && met(w, until, seen)) {
              why = 'until';
              break;
            }

            if (auto !== undefined) autopilot(g, auto);
            g.advance(Math.min(0.25, end - g.t));

            if (Date.now() - last > 40) {
              last = Date.now();
              cx.progress(g.t - t0, Number.isFinite(hours) ? hours : null, `t = ${g.t.toFixed(2)} h`);
              await tick();

              if (cx.signal.aborted) {
                why = 'cancelled';
                break;
              }

              if (Date.now() - start > budget) {
                why = 'budget';
                break;
              }
            }
          }
        } finally {
          off();
        }

        if (why === 'hours' && until && met(w, until, seen)) why = 'until';

        return plain({
          reached: why === 'until' || (!until && why === 'hours'),
          why,
          t: g.t,
          hours: g.t - t0,
          phase: phaseOf(w),
        });
      },
    ),
    call(
      'time.clock',
      'play',
      "The page's real-time clock: pause it, or set its speed (0..4). The headless clock runs only as it is advanced.",
      Type.Object({
        pause: Type.Optional(Type.Boolean()),
        // (bounded: 9 was taken as 4 without a word)
        speed: Type.Optional(Type.Number({ minimum: 0, maximum: 4 })),
      }),
      (a) => page().clock(objectOf(a)),
    ),

    // ---- session ----
    call(
      'session.new',
      'play',
      "A new session: 'develop' (the Chart Room, from the lease) or a 3D scenario ('whole-farm', 'operate-year'...), with a seed; mods to load with it.",
      Type.Object({
        scenario: Type.String(),
        seed: Type.Number(),
        rings: Type.Optional(Type.Number()),
        mods: Type.Optional(Type.Array(Type.String())),
      }),
      async (a) => {
        const o = objectOf(a);

        if (Array.isArray(o.mods)) w.useMods(o.mods.flatMap((m) => (isString(m) ? [m] : [])));
        await w.newSession({ scenario: textOf(o.scenario), seed: num(o.seed) ?? 7, rings: num(o.rings) });
        tap.reset();

        return plain({ phase: phaseOf(w), seed: o.seed, ...(await carried(w)) });
      },
    ),
    call(
      'session.handover',
      'play',
      "Hand the session on: FID's farm to construction (the Chart Room said Go), or the built farm to operations.",
      NoArgs,
      async () => {
        const s = need(w.session(), NO_SESSION);

        if (w.handOver) await w.handOver();
        else if (s.phase === 'develop') s.toConstruction();
        else s.toOperations();
        tap.bind();

        return plain({ phase: phaseOf(w), ...(await carried(w)) });
      },
    ),
    call(
      'session.snapshot',
      'play',
      "The session as a save holds it (its store, phase and seed) and its log's length. The whole store is large in the 3D world (100 KB and more, past what an MCP answer carries): `brief` gives its digest and each part's size, `path` one part (a JSON pointer in `state`: /resources/books, /components/crew/wtiv).",
      Type.Object({
        path: Type.Optional(Type.String()),
        brief: Type.Optional(Type.Boolean()),
      }),
      (a) => snapshotOf(need(w.session(), NO_SESSION), objectOf(a)),
    ),
    call(
      'session.log',
      'play',
      "The session's log: every command and step, in order (from an entry on).",
      Type.Object({ from: Type.Optional(Type.Number()) }),
      (a) => plain(need(logOf(w), NO_SESSION).entries.slice(num(objectOf(a).from) ?? 0)),
    ),
    call(
      'session.replay',
      'play',
      "Replay the session from its log on fresh content, and say whether it comes out the same (the store's digest).",
      NoArgs,
      async () => {
        const s = need(w.session(), NO_SESSION),
          r = await replayOf(w, s);

        return plain({ same: r.same, differs: r.differs, entries: s.log.entries.length });
      },
    ),
  );
  addDirectCalls(host, w, call);
  addAuthorCalls(host, w, call);
}
