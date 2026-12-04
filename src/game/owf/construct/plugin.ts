// The construction phase (the whole farm from nothing), as a sim plugin. It registers the phase,
// its fourteen roles and their step types, conditions, resolvers, limit functions and effects, its systems in their
// tick order, its job hooks (piling, blade damage, endurance, storm shelter), its commands, and the barge's arrivals;
// entering the phase opens the books and puts every vessel's crew on the roster's terms.
import type { SimContext, SimSystem } from '../../../libs/maritime/context';
import type { SimPlugin } from '../session/game';
import { CONSTRUCT_QUERIES } from '../session/queries';
import { CREW, VESSEL, type Crew } from '../../../libs/maritime/components';
import { planNext, workStep } from '../../../libs/maritime/jobs/engine';
import { note } from '../../../libs/maritime/journal';
import { BOOKS, type Books } from './state';
import { books, charge, clamp01, turbineSites } from './helpers';
import { bargeRole, supplyConditions, supplyEffects, supplyTypes } from './roles/supply';
import { tpjRole, turbineEffects, turbineTypes, wtivRole } from './roles/turbines';
import { ahtsRole, curtainConditions, curtainResolvers, curtainTypes, fivRole } from './roles/piles';
import { jacketConditions, jacketEffects, jacketTypes, sscvRole } from './roles/jackets';
import { clvRole, fpvRole, seabedEffects, seabedTypes, tsvRole } from './roles/seabed';
import { eclvRole, exportConditions, exportEffects, exportTypes, landfallRole } from './roles/export';
import {
  ctvRole,
  serviceConditions,
  serviceEffects,
  serviceLimits,
  serviceResolvers,
  serviceTypes,
  sovRole,
} from './roles/service';
import { surveyClear, surveyConditions, surveyEffects, surveyRole } from './survey';
import { pileNoise, pilingConditions, pilingEffects, pilingTypes, registerPilingHooks } from './piling';
import { epciFactor, packConditions, packEffects } from './pack';
import { deliveries } from './systems/supply';
import { mobilise } from './systems/mobilise';
import { towArrivals, towSystem, tow } from './systems/tow';
import { clocks } from './systems/clocks';
import { faults, opsDesk } from './systems/faults';
import { bunkered, registerEnduranceHooks } from './systems/endurance';
import { registerStormHooks, stormWatch } from './systems/storm';
import { registerHelmHooks } from './helm';
import { crewsSystem, energy, transfers, wildlife } from './systems/books';
import { registerCommands } from './commands';

const notDone = (s: SimSystem): SimSystem => ({
  ...s,
  enabled: (ctx) => !books(ctx).done && (s.enabled?.(ctx) ?? true),
});

/** The books at the start: nothing on the quay; the maker's ships on their schedule. (operations opens them too.) */
export function openBooks(ctx: SimContext): Books {
  const SU = ctx.content.rules.supply,
    sites = turbineSites(ctx),
    n = sites.length;

  const due: Books['deliveries'] = [];

  for (let k = 0, left = n; left > 0; k++, left -= SU.sets_per_delivery)
    due.push({ t: SU.sets_first_h + k * SU.sets_every_h, sets: Math.min(SU.sets_per_delivery, left) });

  return {
    stock: 0,
    sets: 0,
    need: { piles: sites.filter((s) => !s.jacket).length, sets: n },
    supplied: { piles: 0, sets: 0 },
    deliveries: due,
    exportLiveT: null,
    ledger: { dayRates: 0, fuel: 0, dues: 0, mitigation: 0, rock: 0, guard: 0, damage: 0, checks: 0 },
    energy: {
      old: 0,
      new: 0,
      lostFaults: 0,
      lostStops: 0,
      lostNewWakes: 0,
      oldHours: 0,
      oldRunHours: 0,
      liveHours: 0,
      runHours: 0,
    },
    consent: { breaches: [], stopUntil: 0 },
    wildlife: { displacedAnimalH: 0 },
    stats: { firstPowerT: null, damages: 0, cablesDamaged: 0, drags: 0, faults: 0, faultsFixed: 0, checks: 0 },
    storms: [],
    stormCall: null,
    done: false,
    doneT: null,
    target: n,
    guardPolicy: null,
    mooringBy: [],
    blockDone: {},
    lastTransferScan: null,
    lastMobScan: null,
    lastStormScan: null,
    ptsSeen: 0,
  };
}

/** A vessel's crew on the roster's terms. */
export function makeCrew(ctx: SimContext, id: string): Crew {
  const a = ctx.store.req(id, VESSEL),
    v = ctx.content.rules.vessels[id];

  if (!v) throw new Error(`vessel '${id}' has no terms in the rules`);

  const crew: Crew = {
    id,
    role: a.role,
    group: v.group,
    manual: v.group === 'yours',
    threshold: ctx.content.ballpark.campaign.contractor_auto_go_confidence,
    dayRate: (v.day_rate + (v.tow_day_rate ?? 0)) * epciFactor(ctx),
    onHire: v.start === 'hire',
    onCall: v.start === 'on_call',
    joinAt: v.start === 'at' ? (v.mobilise_h ?? 0) : null,
    start: v.start,
    offHire: v.start === 'off',
    onshore: !!v.onshore,
    plan: [],
    i: 0,
    state: 'idle',
    progress: 0,
    committed: false,
    decisionPending: false,
    why: '',
    task: null,
    cargo: v.start_cargo ?? 0,
    standby: v.standby,
    nightRule: 'work',
    mode: 'dp',
    eta: null,
    stats: { cost: 0, wow: 0, idleGood: 0, aborts: 0, holds: 0, gos: 0, lostNight: 0, lostWx: 0, fuel: 0, fuelDay: 0 },
    wxWait: 0,
    wxStopped: false,
    finished: false,
    queue: [],
    away: false,
    fuel: 1,
    stores: 1,
    crewT: 0,
    after: null,
    shelter: null,
    shelterAfter: false,
    held: null,
    servePaused: false,
    alongsideH: 0,
    fuelWarned: false,
    mobAsk: null,
    blockedT: 0,
    idleT: 0,
    stepStartT: 0,
    arrived: false,
    bestD: null,
    bestT: null,
    pilotTries: 0,
  };

  if (v.default_package) crew.pkgDefault = { ...v.default_package };

  if (a.role === 'fpv') {
    a.rock = v.rock_t;
    a.pipe = 0;
  }

  if (a.role === 'survey') crew.orders = [];

  return crew;
}

export const constructPlugin: SimPlugin = {
  id: 'owf.construct',
  dependsOn: ['maritime.core'],
  register({ game, reg, schedule, commands }) {
    for (const [name, q] of Object.entries(CONSTRUCT_QUERIES)) reg.queries.add(name, q, q.doc);

    const add = <T>(r: { add(k: string, v: T): T }, items: Record<string, T>) => {
      for (const [k, v] of Object.entries(items)) r.add(k, v);
    };

    add(reg.stepTypes, {
      ...supplyTypes,
      ...turbineTypes,
      ...pilingTypes,
      ...curtainTypes,
      ...jacketTypes,
      ...seabedTypes,
      ...exportTypes,
      ...serviceTypes,
    });
    add(reg.effects, {
      ...supplyEffects,
      ...turbineEffects,
      ...pilingEffects,
      ...packEffects,
      ...jacketEffects,
      ...seabedEffects,
      ...exportEffects,
      ...serviceEffects,
      ...surveyEffects,
      bunkered: (ctx, crew) => bunkered(ctx, crew),
    });
    add(reg.conditions, {
      ...supplyConditions,
      ...pilingConditions,
      ...packConditions,
      ...curtainConditions,
      ...jacketConditions,
      ...exportConditions,
      ...serviceConditions,
      ...surveyConditions,
    });
    add(reg.resolvers, { ...curtainResolvers, ...serviceResolvers });
    add(reg.limitFns, serviceLimits);
    add(reg.arrivals, towArrivals);

    for (const r of [
      wtivRole,
      tpjRole,
      fivRole,
      ahtsRole,
      sscvRole,
      fpvRole,
      clvRole,
      tsvRole,
      eclvRole,
      landfallRole,
      sovRole,
      ctvRole,
      surveyRole,
      bargeRole,
    ])
      reg.roles.add(r.id, r);

    // the campaign tick, in order (while the campaign runs; then only the costs and energy)
    for (const s of [deliveries, mobilise, towSystem, surveyClear].map(notDone)) schedule.add(s);

    for (const s of [clocks, faults, opsDesk, transfers, stormWatch, crewsSystem, energy, wildlife]) schedule.add(s);
    registerPilingHooks(game);
    // a blade lift aborted in a gust can damage the blade: a repair step, and its cost
    reg.hooks.abort.push((ctx, crew, st, w, lim) => {
      if (st.part !== 'blade' || !lim?.wind) return;

      const risk = ctx.content.ballpark.risk.blade_damage_on_abort,
        [g0, g1] = risk.gust_factor,
        rand = ctx.rng('camp').next;

      const ratio = (w.hook * (g0 + (g1 - g0) * rand())) / lim.wind;
      const p = risk.p_max * clamp01((ratio - 1) / 0.25);

      if (rand() < p) {
        books(ctx).stats.damages++;
        charge(ctx, 'damage', risk.cost_eur, crew);

        const repair = workStep('repair', 'Repair the damaged blade', risk.repair_h, 'work', null, {
          short: 'blade repair',
          past: 'pause',
        });

        if (st.site) repair.site = st.site;
        crew.plan.splice(crew.i, 0, repair);
        note(
          ctx,
          `blade damaged in the gust: €${(risk.cost_eur / 1e6).toFixed(1)}M and ${risk.repair_h} h of repair`,
          'bad',
          crew.id,
        );
        ctx.events.emit('damage', { crew: crew.id });
      }
    });
    registerEnduranceHooks(game);
    registerStormHooks(game);
    registerHelmHooks(game); // after the storm's shelter: the storm comes first
    registerCommands(commands);
    reg.phases.add('construct', {
      id: 'construct',
      label: 'Construct',
      enter(ctx) {
        ctx.store.setResource(BOOKS, openBooks(ctx));

        for (const v of ctx.store.all(VESSEL)) if (!v.attached) ctx.store.set(v.id, CREW, makeCrew(ctx, v.id));
        Object.assign(tow(ctx), {
          mode: 'loading',
          cargo: 0,
          readyAt: ctx.content.rules.jackets.tow_load_h,
          site: null,
          piece: null,
        });
        ctx.noiseSource = () => pileNoise(ctx);

        for (const crew of ctx.store.all(CREW)) if (crew.onHire && !crew.plan.length) planNext(ctx, crew);
      },
      complete: (ctx) => books(ctx).done,
    });
  },
};
