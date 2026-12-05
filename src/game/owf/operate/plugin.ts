// Operations, as a sim plugin: the farm runs for a year, with its faults and the desk, the morning plan, wear and
// warning, the summer, the crises, the fleet's charters and safety. Entering the phase finds the farm built and exporting: every
// turbine commissioned, the substations hooked up, the cables buried and live. The construction fleet has gone home;
// the O&M fleet (operations.json) is on charter, and the jack-up waits to be booked. Its systems: the five classes of
// fault, spaced by the storyteller (faults.ts, story.ts); the parts' wear and the monitoring's warnings (wear.ts), the
// spares (spares.ts); the morning and the day's handover (day.ts); the Ops desk planning the boats' runs by the day's
// plan and its standing orders, and the teams at work (desk.ts, routes.ts); the jack-up (jackup.ts); the farm stopped
// while the price is below zero, the books, and the wakes at a year's pace. All of it does nothing unless the
// scenario operates (sim/phase.ts), so the construction campaigns are untouched.
import type { SimContext } from '../../../libs/maritime/context';
import type { SimPlugin } from '../session/game';
import { OPERATE_QUERIES } from '../session/queries';
import type { DeskOrders, StoryName } from '../content';
import { CABLE, CREW, SITE, VESSEL, WIND } from '../../../libs/maritime/components';
import { planNext } from '../../../libs/maritime/jobs/engine';
import { BOOKS, FAULTS } from '../construct/state';
import { makeCrew, openBooks } from '../construct/plugin';
import { solveWakes } from '../../../libs/maritime/world';
import { restructure } from '../../../libs/maritime/fleet/structures';
import { operating } from '../session/phase';
import { CRISES, DESK, OPS, SEASON, SMALL_KIT, WEAR, emptyDeskStats } from './state';
import { curtail, openOps, ops, opsBooks } from './books';
import { solveWakesKept } from './wakes';
import { desk, opsFaults } from './faults';
import { opsDesk, opsLimits, opsWork } from './desk';
import { opsRoles, routeEffects, routeTypes } from './routes';
import { STORIES, newStory } from './story';
import { nextPlanTime, openLog, opsDay, signDay } from './day';
import { actOn, openWear, opsWear, type WarningAct } from './wear';
import { largeParts, restock, wearOf } from './spares';
import { JACKUP, bookJackup, jackupEffects, jackupRole, jackupTypes, readyForJackup } from './jackup';
import { birdsIdle, hire, openSeason, opsSeason, summerBoat } from './season';
import { SPREAD, openCrises, opsCrises, spreadEffects, spreadRole, spreadTypes } from './crises';
import { opsHazards } from './hazards';
import { CHARTERS, openCharters, opsFleet, setCharter, swathBoat } from './fleet';
import { SAFETY, openSafety } from './safety';
import { backlog, campaignWhyNot, setCampaign } from './campaigns';
import { GRID, SHORE } from '../components';

/** The values each standing order takes (setDeskOrder). */
const ORDER_VALUES: Record<keyof DeskOrders, readonly (number | boolean)[]> = {
  resets: [1, 2, 3, 4, 5],
  blind: [false, true],
  bundleCount: [1, 2, 3, 4, 5, 6, 8, 10],
  bundleDays: [0, 3, 5, 7, 10, 14, 21, 28],
  curtail: [false, true],
  jackupBatch: [1, 2, 3, 4],
  jackupDays: [0, 14, 21, 28, 42, 60],
  strikeInspect: [true, false],
  stormRide: [false, true],
  cableOwn: [true, false],
  margin: [false, true],
  ladders: [false, true],
};

const ACTS: readonly WarningAct[] = ['inspect', 'exchange', 'derate', 'undoDerate', 'watch'];

const opsOnly = (ctx: SimContext) => (operating(ctx) ? null : 'only while operating');

/** The farm as it stands after First Power and the last commissioning: everything built, live and exporting. */
export function completeFarm(ctx: SimContext): void {
  const S = ctx.store,
    target = Math.PI - (S.resource(WIND).from * Math.PI) / 180;

  for (const s of S.all(SITE)) {
    s.future = false;
    s.found = 2;
    s.scour = 1;
    s.hole = 0;
    s.surveyed = true;
    s.busy = null;

    if (s.jkt) s.jkt = { set: true, legs: 4, grouted: true };

    if (s.station) {
      s.topside = true;
      s.hooked = true;
      continue;
    }

    s.tpSet = true;
    s.stage = 6;
    s.live = true;
    s.yaw = target;
  }

  for (const c of S.all(CABLE)) {
    c.state = 'buried';
    c.laid = 1;
    c.buried = 1;
    c.live = true;
    c.surveyed = true;
    c.exposedSince = null;

    if (c.export) c.ends = { a: true, b: true };
  }

  Object.assign(S.resource(SHORE), { hdd: 1, tjb: 1, joint: 1, jointed: true });
  S.resource(GRID).exportLive = true;
}

/** The storyteller a year starts with: the scenario's, or the content's default. */
const storyFor = (ctx: SimContext): StoryName => ctx.scenario.story ?? ctx.content.operations.story.default;

export const operatePlugin: SimPlugin = {
  id: 'owf.operate',
  dependsOn: ['owf.construct'],
  register({ reg, schedule, commands }) {
    for (const [name, q] of Object.entries(OPERATE_QUERIES)) reg.queries.add(name, q, q.doc);

    // the wakes: construction's solve, or (operating) the kept one
    schedule.replace({
      id: 'wakes',
      order: 20,
      run: (ctx) => (operating(ctx) ? solveWakesKept(ctx) : solveWakes(ctx)),
    });

    for (const s of [
      curtail,
      birdsIdle,
      opsFaults,
      opsWear,
      opsSeason,
      opsCrises,
      opsHazards,
      opsFleet,
      opsDay,
      opsDesk,
      opsWork,
      opsBooks,
    ])
      schedule.add(s);

    // the boats' runs: the crew boats and Beacon, planned by the desk while operating; Heron as the jack-up
    for (const r of opsRoles({ ctv: reg.roles.require('ctv'), sov: reg.roles.require('sov') }))
      reg.roles.replace(r.id, r);
    reg.roles.replace(JACKUP, jackupRole(reg.roles.require(JACKUP)));
    reg.roles.replace(SPREAD, spreadRole(reg.roles.require(SPREAD))); // (Spindle, the cable repair spread)

    for (const [k, v] of Object.entries({ ...routeTypes, ...jackupTypes, ...spreadTypes })) reg.stepTypes.add(k, v);

    for (const [k, v] of Object.entries({ ...routeEffects, ...jackupEffects, ...spreadEffects })) reg.effects.add(k, v);

    for (const [k, v] of Object.entries(opsLimits)) reg.limitFns.add(k, v);

    commands.register('setDeskOrder', {
      validate: (ctx, p) =>
        opsOnly(ctx) ??
        (!(p.key in ORDER_VALUES) || !ORDER_VALUES[p.key].includes(p.value)
          ? `no such order: ${p.key} = ${String(p.value)}${p.key in ORDER_VALUES ? ` (${p.key}: ${ORDER_VALUES[p.key].join(', ')})` : ''}`
          : null),
      apply(ctx, p) {
        Object.assign(ctx.store.resource(DESK).orders, { [p.key]: p.value });

        return { ok: true };
      },
    });

    // the morning plan
    commands.register('setDayPlanning', {
      validate: opsOnly,
      apply(ctx, p) {
        const D = desk(ctx);
        D.planning = p.on;
        // (switched on at a morning not yet planned: this one waits for you; off: the boats go)
        D.awaiting = p.on && !D.plan && ctx.t - D.log.t0 < 0.25;

        return { ok: true };
      },
    });
    commands.register('signDay', {
      validate: (ctx, p) => {
        const K = ctx.content.operations.desk;

        if (opsOnly(ctx)) return opsOnly(ctx);

        for (const [id, b] of Object.entries(p.boats)) {
          if (!ctx.store.get(id, CREW)) return `no boat '${id}'`;

          if (!K.floors.includes(b.floor)) return `no such floor: ${b.floor} (${K.floors.join(', ')})`;
          const gone = b.sites.find((x) => !ctx.store.get(x, SITE));

          if (gone !== undefined) return `no turbine '${gone}'`;
        }

        return null;
      },
      apply(ctx, p) {
        signDay(ctx, p);

        return { ok: true };
      },
    });
    commands.register('setStoryteller', {
      validate: (ctx, p) =>
        opsOnly(ctx) ?? (STORIES.includes(p.name) ? null : `no storyteller '${p.name}' (${STORIES.join(', ')})`),
      apply(ctx, p) {
        desk(ctx).story.name = p.name;

        return { ok: true };
      },
    });

    // wear and warning, the spares, the jack-up
    commands.register('warning', {
      validate: (ctx, p) =>
        opsOnly(ctx) ?? (ACTS.includes(p.act) ? null : `no such act: ${p.act} (${ACTS.join(', ')})`),
      apply(ctx, p) {
        const why = actOn(ctx, p.id, p.act);

        return why ? { ok: false, why } : { ok: true };
      },
    });
    commands.register('setMonitoring', {
      validate: (ctx, p) =>
        opsOnly(ctx) ??
        (p.sensitivity && !(p.sensitivity in ctx.content.operations.wear.monitoring.settings)
          ? `no such sensitivity (${Object.keys(ctx.content.operations.wear.monitoring.settings).join(', ')})`
          : null),
      apply(ctx, p) {
        const W = wearOf(ctx);

        if (p.cms != null) W.cms = p.cms;

        if (p.sensitivity) W.sensitivity = p.sensitivity;

        return { ok: true };
      },
    });
    commands.register('setSpares', {
      validate: (ctx, p) =>
        opsOnly(ctx) ??
        (p.part !== SMALL_KIT && !largeParts(ctx).includes(p.part)
          ? `no such part: ${p.part} (${[...largeParts(ctx), SMALL_KIT].join(', ')})`
          : Number.isInteger(p.n) && p.n >= 0 && p.n <= 20
            ? null
            : 'keep 0 to 20'),
      apply(ctx, p) {
        wearOf(ctx).target[p.part] = p.n;
        restock(ctx, p.part);

        return { ok: true };
      },
    });
    // the summer
    commands.register('setCampaign', {
      validate: (ctx, p) => opsOnly(ctx) ?? campaignWhyNot(ctx, p),
      apply(ctx, p) {
        setCampaign(ctx, p);

        return { ok: true };
      },
    });
    // the fleet's charters, by the season
    commands.register('setCharter', {
      validate: (ctx, p) =>
        opsOnly(ctx) ??
        (!(p.vessel in ctx.content.operations.charters.vessels)
          ? `no such charter: ${p.vessel} (${Object.keys(ctx.content.operations.charters.vessels).join(', ')})`
          : p.season === 'winter' || p.season === 'summer'
            ? null
            : `no such season: ${String(p.season)}`),
      apply(ctx, p) {
        setCharter(ctx, p.vessel, p.season, p.on);

        return { ok: true };
      },
    });
    commands.register('hireTechs', {
      validate: (ctx, p) =>
        opsOnly(ctx) ??
        ([0, ...ctx.content.operations.techs.offers].includes(p.n)
          ? null
          : `no such hire: ${p.n} technicians (${ctx.content.operations.techs.offers.join(', ')}; 0 cancels)`),
      apply(ctx, p) {
        const why = hire(ctx, p.n, p.from, p.to, !!p.boat);

        return why ? { ok: false, why } : { ok: true };
      },
    });
    commands.register('bookJackup', {
      validate: (ctx) =>
        opsOnly(ctx) ??
        (readyForJackup(ctx).length
          ? null
          : ctx.store.resource(FAULTS).some((f) => f.cls === 'large' && !f.by)
            ? 'no part will be in for her yet'
            : 'no large job waits for her'),
      apply(ctx) {
        bookJackup(ctx, 'by you');

        return { ok: true };
      },
    });

    reg.phases.add('operate', {
      id: 'operate',
      label: 'Operate',
      enter(ctx) {
        const S = ctx.store,
          OP = ctx.content.operations;

        // the build's books, closed: the campaign is done (its systems rest; the crews' costs run on)
        const B = openBooks(ctx);
        Object.assign(B, { done: true, doneT: ctx.t, exportLiveT: ctx.t, stock: 0, sets: 0 });
        B.supplied = { ...B.need };
        B.deliveries = B.deliveries.map((d) => ({ ...d, done: true }));
        B.stats.firstPowerT = ctx.t;
        S.setResource(BOOKS, B);
        completeFarm(ctx);
        restructure(ctx); // (the foundations and substations are obstacles to the fleet now)

        // the O&M fleet on charter; the construction fleet gone
        const fleet = new Set(OP.fleet);

        for (const v of S.all(VESSEL)) {
          if (!fleet.has(v.id)) {
            v.hidden = true;
            continue;
          }

          const crew = makeCrew(ctx, v.id);
          Object.assign(crew, { onHire: true, onCall: false, joinAt: null, offHire: false, crewT: ctx.t });
          S.set(v.id, CREW, crew);
        }

        S.setResource(OPS, openOps(ctx));
        S.setResource(DESK, {
          orders: { ...OP.desk.orders },
          visits: [],
          runs: {},
          jackup: null,
          trips: {},
          tried: {},
          next: 0,
          stats: emptyDeskStats(),
          planning: false,
          awaiting: false,
          plan: null,
          dayNext: nextPlanTime(ctx, ctx.t + 1e-3),
          log: {
            t0: ctx.t,
            by: null,
            planned: {},
            held: [],
            visited: {},
            at: { done: {}, lostMWh: 0, lostEur: 0, cost: 0 },
          },
          days: [],
          seen: [],
          lastRun: ctx.t,
          story: newStory(storyFor(ctx)),
        });
        ctx.rng('ops').seed(ctx.seed * 104729 + 17);
        ctx.rng('wear').seed(ctx.seed * 7919 + 3);
        S.setResource(WEAR, openWear(ctx));
        ctx.rng('season').seed(ctx.seed * 3571 + 11);
        S.setResource(SEASON, openSeason(ctx));
        summerBoat(ctx);
        ctx.rng('crises').seed(ctx.seed * 2953 + 23);
        S.setResource(CRISES, openCrises(ctx));
        swathBoat(ctx);
        S.setResource(CHARTERS, openCharters(ctx));
        ctx.rng('safety').seed(ctx.seed * 6007 + 31);
        S.setResource(SAFETY, openSafety(ctx));
        backlog(ctx);
        desk(ctx).log = openLog(ctx);
        ctx.marine.maxSteps = OP.marine_steps;
        solveWakesKept(ctx); // (the farm turning from the first frame)

        for (const crew of S.all(CREW)) if (!crew.plan.length) planNext(ctx, crew);
      },
      complete: (ctx) => ops(ctx).done,
    });
  },
};
