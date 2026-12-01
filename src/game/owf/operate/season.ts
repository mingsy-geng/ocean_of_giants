// The summer. Three campaigns, the
// contractors and the birds:
//   the annual service   the warranty's: from its start every turbine gets a service order (~48 h of a team's work,
//                        the turbine stopped while they work), taken in the campaign's order; a serviced turbine
//                        trips and needs repairs less for the rest of the year, and the service finds a part that is
//                        failing; a turbine not serviced by the deadline costs the warranty's penalty
//   the blades           their leading edges erode in the rain at tip speed (each turbine at its own rate); eroded,
//                        they lose energy. From June the drones inspect every turbine's blades (an hour, by day, wind
//                        <= 10 m/s), and the edges at the repair category or worse get a rope-access repair (by day,
//                        wind <= 10, dry and >= 15 °C). Erosion-safe mode slows the rotors in heavy rain
//   the contractors      booked ahead for the summer: more technicians on shift (the pool all the boats draw on),
//                        cheaper booked early; booked at the last moment, only some come
//   the birds            on a migration night called two days ahead, the farm idles some hours (unpaid)
import type { SimContext, SimSystem } from '../../../libs/maritime/context';
import type { Site } from '../../../libs/maritime/components';
import { IEA15 } from '../../../libs/maritime/env/wakes';
import { note, notice } from '../../../libs/maritime/journal';
import { CREW, VESSEL } from '../../../libs/maritime/components';
import { newVessel } from '../session/build';
import { makeCrew } from '../construct/plugin';
import { turbineSites } from '../construct/helpers';
import { FAULTS } from '../construct/state';
import { operating } from '../session/phase';
import { ops } from './books';
import { desk, openOrder, workOrders } from './faults';
import { airOf } from './air';
import { wearOf } from './spares';
import { warn } from './wear';
import { SEASON, type Blades, type Hire, type Season } from './state';
import { stream } from './draws';
import { calendarOf } from '../../../libs/maritime/env/calendar';

export const seasonOf = (ctx: SimContext): Season => ctx.store.resource(SEASON);

const { between } = stream('season');

/** A date's midnight (plus `hour`): the first on or after the scenario's start day. */
export function dateAt(ctx: SimContext, [month, day]: readonly [number, number], hour = 0): number {
  const cal = calendarOf(ctx),
    t = cal.timeOf(month, day);

  return (t < -cal.startHour - 1e-6 ? t + 365 * 24 : t) + hour;
}

/** The summer as a year finds it: the campaigns on their default dates, each turbine's blades as eroded as they are. */
export function openSeason(ctx: SimContext): Season {
  const C = ctx.content.operations.campaigns,
    B = C.blades,
    blades: Record<string, Blades> = {};

  for (const s of turbineSites(ctx))
    blades[s.id] = {
      e: between(ctx, ctx.scenario.blades ?? B.start_cat),
      factor: between(ctx, B.factor),
      seen: null,
      seenT: null,
      repairedT: null,
    };

  return {
    service: {
      start: dateAt(ctx, C.service.start, 6),
      deadline: dateAt(ctx, C.service.deadline) + 24,
      order: 'rows',
      cheap: false,
      opened: false,
      closed: false,
      done: {},
      missed: [],
      daily: [],
      lateSaid: 0,
    },
    blades: {
      drones: dateAt(ctx, B.drones, 6),
      fly: true,
      opened: false,
      repairAt: B.repair_at,
      safe: false,
      blades,
      daily: [],
    },
    hire: null,
    called: [],
    stats: {
      contractorDays: 0,
      contractorCost: 0,
      penalties: 0,
      birdNights: 0,
      birdHours: 0,
      inspected: 0,
      repaired: 0,
      safeHours: 0,
    },
  };
}

// ---- the technicians ----

/** Technicians on shift at t: the base, and the contractors while their hire runs (the boat's team with her). */
export function techPool(ctx: SimContext, t = ctx.t): number {
  const H = seasonOf(ctx).hire,
    T = ctx.content.operations.techs;

  return T.base + (H && t >= H.from && t < H.to ? H.came + (H.boat ? T.boat.techs : 0) : 0);
}

/** The summer's crew boat, lying hidden at her berth until a hire charters her (and her crew off hire). */
export function summerBoat(ctx: SimContext): void {
  const K = ctx.content.operations.techs.boat,
    b = ctx.map.berths[K.berth],
    S = ctx.store;

  if (S.get(K.id, VESSEL)) return;
  const a = newVessel({ id: K.id, name: K.name, class: K.class, role: 'ctv', start: { berth: K.berth } }, b, 0);

  Object.assign(a, { alongside: b.id, pos: { x: b.x, z: b.z }, heading: b.heading, state: 'alongside', hold: 1e9 });
  a.hidden = true;
  S.set(S.spawn(K.id), VESSEL, a);
  S.set(K.id, CREW, Object.assign(makeCrew(ctx, K.id), { onHire: false }));
}

/** The boats the desk runs: the fleet's, Petrel and the summer's crew boat, each while chartered. */
export function opsBoats(ctx: SimContext): string[] {
  const OP = ctx.content.operations;

  return [...OP.fleet, OP.charters.swath.id, OP.techs.boat.id].filter((id) => ctx.store.get(id, CREW)?.onHire);
}

/** The summer's boat comes on hire with the charter, and goes off it when it ends (her run done, in port). */
function charter(ctx: SimContext): void {
  const H = seasonOf(ctx).hire,
    K = ctx.content.operations.techs.boat,
    c = ctx.store.get(K.id, CREW),
    a = ctx.store.get(K.id, VESSEL),
    on = !!H?.boat && ctx.t >= H.from && ctx.t < H.to;

  if (!c || !a) return;

  if (on && !c.onHire) {
    Object.assign(c, { onHire: true, finished: false, state: 'idle', plan: [], i: 0 });
    a.hidden = false;
    note(ctx, `${K.name} on charter with her ${K.techs} contractors`, 'info', K.id);
  } else if (!on && c.onHire && !desk(ctx).runs[K.id] && a.alongside) {
    Object.assign(c, { onHire: false, plan: [], i: 0, state: 'idle' });
    a.hidden = true;
    note(ctx, `${K.name}'s charter ends`, 'info', K.id);
  }
}

/** Technicians out now: on the turbines, or planned onto them. */
export const techsOut = (ctx: SimContext): number =>
  desk(ctx)
    .visits.filter((v) => v.state !== 'down')
    .reduce((a, v) => a + v.techs, 0);

/** A contractor's day rate booked `days` ahead. */
export function hireRate(ctx: SimContext, days: number): number {
  const R = ctx.content.operations.techs.rates;

  return (R.find((r) => days >= r.days) ?? R[R.length - 1]).eur;
}

/** Book the summer's contractors (replacing a hire not yet begun): how many, from when to when, and whether with the
 *  crew boat and her team. Null if done, else why not. */
export function hire(ctx: SimContext, n: number, from: number, to: number, boat = false): string | null {
  const S = seasonOf(ctx),
    T = ctx.content.operations.techs;

  if (S.hire && ctx.t >= S.hire.from) return 'the contractors are already at work';

  if (to <= from || from < ctx.t) return 'not a period ahead';

  if (!n && !boat) {
    S.hire = null;

    return null;
  }

  const days = (from - ctx.t) / 24,
    came = days < T.short_days ? Math.round(n * T.short_share) : n,
    H: Hire = { n, came, boat, from, to, rate: hireRate(ctx, days), bookedT: ctx.t };

  S.hire = H;
  const cal = calendarOf(ctx);
  note(
    ctx,
    `${came + (boat ? T.boat.techs : 0)} contractors${boat ? ` (${T.boat.name} chartered with her team)` : ''} booked for ${cal.label(from)} to ${cal.label(to)} at €${H.rate} a day${came < n ? ` (of ${n} asked: too late for the rest)` : ''}`,
    'info',
  );

  return null;
}

// ---- the annual service ----

/** Each day's work (hours) on a campaign since it began: the season board's pace. */
export function logWork(ctx: SimContext, cls: string, h: number): void {
  const S = seasonOf(ctx),
    log = cls === 'service' ? S.service.daily : cls === 'drone' || cls === 'blade' ? S.blades.daily : null,
    since = cls === 'service' ? S.service.start : S.blades.drones;

  if (!log) return;
  const d = Math.max(0, Math.floor((ctx.t - since) / 24));

  while (log.length <= d) log.push(0);
  log[d] += h;
}

/** The service's progress and pace: turbines done of all, the work left (h), the pace of the last fortnight (h a
 *  day), when it would end at that pace, and how many turbines would miss the deadline. */
export function serviceProjection(ctx: SimContext) {
  const S = seasonOf(ctx).service,
    live = turbineSites(ctx).filter((s) => s.live),
    left = workOrders(ctx)
      .filter((f) => f.cls === 'service')
      .reduce((a, f) => a + (f.left ?? 0), 0),
    per = ctx.content.operations.faults.classes.service.hours[1],
    todo = S.opened ? left : (live.length - Object.keys(S.done).length) * per,
    recent = S.daily.slice(-14),
    pace = recent.length >= 3 ? recent.reduce((a, b) => a + b, 0) / recent.length : 0,
    from = Math.max(ctx.t, S.start),
    end = pace > 0 ? from + (todo / pace) * 24 : null,
    late = end == null || end <= S.deadline ? 0 : Math.ceil(((end - S.deadline) / 24) * (pace / per));

  return {
    done: Object.keys(S.done).length,
    total: live.length,
    left: todo,
    pace,
    end,
    late: S.opened && pace > 0 ? Math.min(live.length - Object.keys(S.done).length, late) : 0,
  };
}

/** The service will miss its deadline at its pace (once it has one). */
export function serviceBehind(ctx: SimContext): boolean {
  const P = serviceProjection(ctx),
    S = seasonOf(ctx).service;

  return S.opened && !S.closed && P.pace > 0 && P.end != null && P.end > S.deadline;
}

/** The service's work orders opened at its start: every live turbine not yet serviced. */
function openService(ctx: SimContext): void {
  const S = seasonOf(ctx).service;
  S.opened = true;
  let n = 0;

  for (const s of turbineSites(ctx).filter((x) => x.live && !S.done[x.id])) {
    openOrder(ctx, s, 'service', 'annual service', false);
    n++;
  }

  notice(ctx, {
    key: `service:${Math.floor(ctx.t)}`,
    kind: 'info',
    advisor: 'ops',
    text: `The annual service starts: ${n} turbines, ~${ctx.content.operations.faults.classes.service.hours[1]} h of work each, done by ${ctx.calendar?.label(S.deadline - 24) ?? ''}. The season board (S) shows the pace.`,
  });
}

/** A turbine's service done: when, and what it found (a part failing that no one had seen yet). */
function serviced(ctx: SimContext, s: Site): void {
  const S = seasonOf(ctx).service,
    W = wearOf(ctx),
    WD = ctx.content.operations.wear.parts;

  S.done[s.id] = ctx.t;

  for (const [part, H] of Object.entries(W.parts[s.id] ?? {}))
    if (!H.warning && !H.order && H.h * WD[part].life_years <= H.cmsAt) warn(ctx, s, part, H, 'service', true);
}

/** The deadline: the turbines not serviced cost the penalty; their orders still waiting are cancelled. */
function deadline(ctx: SimContext): void {
  const S = seasonOf(ctx),
    C = ctx.content.operations.campaigns.service;

  S.service.closed = true;
  S.service.missed = turbineSites(ctx)
    .filter((s) => s.live && !S.service.done[s.id])
    .map((s) => s.id);
  S.stats.penalties += S.service.missed.length * C.missed_eur;
  // (a team on one finishes it; it counts late)
  ctx.store.setResource(
    FAULTS,
    workOrders(ctx).filter((f) => f.cls !== 'service' || !!f.by),
  );

  if (S.service.missed.length)
    notice(ctx, {
      key: `service-missed:${Math.floor(ctx.t)}`,
      kind: 'warn',
      advisor: 'ops',
      text: `The annual service's deadline: ${S.service.missed.length} turbines missed it, €${((S.service.missed.length * C.missed_eur) / 1000).toFixed(0)}k under the warranty.`,
    });
}

// ---- the blades ----

/** The energy eroded blades lose at a category (the table's, linear between). */
export function erosionLoss(ctx: SimContext, e: number): number {
  const L = ctx.content.operations.campaigns.blades.loss,
    i = Math.max(0, Math.min(L.length - 2, Math.floor(e)));

  return L[i] + (L[i + 1] - L[i]) * Math.max(0, Math.min(1, e - i));
}

/** A blade order open at a turbine, of a class. */
const hasOrder = (ctx: SimContext, site: string, cls: string) =>
  workOrders(ctx).some((f) => f.site === site && f.cls === cls);

/** The erosion each substep: in the rain, at tip speed, at the turbine's own rate (slowed in heavy rain, if told). */
function erode(ctx: SimContext, h: number): void {
  const S = seasonOf(ctx),
    B = ctx.content.operations.campaigns.blades,
    air = airOf(ctx).at(ctx.t),
    rated = (ctx.wakeOpts.turbine ?? IEA15).rpm[1];

  for (const s of turbineSites(ctx)) {
    const b = S.blades.blades[s.id];

    if (!b) continue;
    s.safe = S.blades.safe && air.rain === 2 && !!s.run;

    if (s.safe) S.stats.safeHours += h / turbineSites(ctx).length;

    if (s.run && air.rain) {
      const tip = Math.min(1.2, (s.rpm ?? 0) / rated);
      b.e = Math.min(
        5,
        b.e + B.rate * (air.rain === 2 ? B.heavy_k : 1) * tip * tip * b.factor * (s.safe ? B.safe_wear : 1) * h,
      );
    }

    s.erosion = erosionLoss(ctx, b.e);
  }
}

/** The drones, from their date (if flown); what they see; the repairs at the category; the repairs done. */
function bladeWork(ctx: SimContext): void {
  const S = seasonOf(ctx),
    BC = S.blades,
    B = ctx.content.operations.campaigns.blades;

  if (BC.fly && !BC.opened && ctx.t >= BC.drones) {
    BC.opened = true;

    for (const s of turbineSites(ctx).filter((x) => x.live)) openOrder(ctx, s, 'drone', undefined, false);
    note(ctx, 'the drones begin: every turbine’s blades to be inspected', 'info');
  }

  for (const s of turbineSites(ctx)) {
    const b = BC.blades[s.id];

    if (!b) continue;

    // a drone's sighting: the category to the half
    if (BC.opened && b.seenT == null && !hasOrder(ctx, s.id, 'drone')) {
      b.seen = Math.round(b.e * 2) / 2;
      b.seenT = ctx.t;
      S.stats.inspected++;
    }

    const repairing = hasOrder(ctx, s.id, 'blade');

    // a repair done: the edge as new
    if (b.repairedT === -1 && !repairing) {
      b.e = B.repaired_cat;
      b.seen = B.repaired_cat;
      b.seenT = ctx.t;
      b.repairedT = ctx.t;
      S.stats.repaired++;
      note(ctx, `${s.name}: the blades' leading edges repaired`, 'good');
    }

    // a repair due by the order
    if (BC.repairAt > 0 && b.seen != null && b.seen >= BC.repairAt && !repairing && b.repairedT !== -1) {
      const f = openOrder(ctx, s, 'blade', `leading-edge repair (category ${b.seen})`, false),
        hours = B.repair_h_per_cat * Math.max(1, b.seen - 1);

      Object.assign(f, { hours, left: hours });
      b.repairedT = -1; // (in hand)
    }
  }
}

// ---- the systems ----

/** The season, each substep after the faults: the campaigns opened, their work followed, the deadline, the blades'
 *  erosion, the contractors' pay. */
export const opsSeason: SimSystem = {
  id: 'operate.season',
  order: 144,
  enabled: operating,
  run(ctx, h) {
    if (ops(ctx).done) return;

    const S = seasonOf(ctx),
      SC = S.service;

    if (!SC.opened && !SC.closed && ctx.t >= SC.start) openService(ctx);

    if (SC.opened && !SC.closed)
      for (const s of turbineSites(ctx))
        if (s.live && !SC.done[s.id] && !hasOrder(ctx, s.id, 'service')) serviced(ctx, s);

    if (!SC.closed && ctx.t >= SC.deadline - 1e-3) deadline(ctx);

    erode(ctx, h);
    bladeWork(ctx);

    const H = S.hire;

    if (H && ctx.t >= H.from && ctx.t < H.to) {
      const n = H.came + (H.boat ? ctx.content.operations.techs.boat.techs : 0);

      S.stats.contractorDays += (n * h) / 24;
      S.stats.contractorCost += (n * H.rate * h) / 24;
    }

    charter(ctx);
  },
};

/** A migration night: the biologist calls it two days ahead; in its hours the farm idles (the turbines that run). */
export const birdsIdle: SimSystem = {
  id: 'operate.birds',
  order: 16,
  enabled: operating,
  run(ctx, h) {
    if (ops(ctx).done || !nightsKept(ctx)) return;

    const A = airOf(ctx),
      S = seasonOf(ctx),
      cal = calendarOf(ctx),
      B = ctx.content.operations.birds;

    for (const n of A.nights)
      if (ctx.t >= n.called && ctx.t < n.from && !S.called.includes(n.from)) {
        S.called.push(n.from);
        notice(ctx, {
          key: `birds:${n.from}`,
          kind: 'info',
          advisor: 'biologist',
          text: `The bird forecast calls a migration peak on ${cal.label(n.from)} night: under the consent the farm idles from ${String(B.from_h).padStart(2, '0')}:00 for ${B.hours} h. Those hours cost nothing for stop-work: Beacon's night shift can use them.`,
        });
      }

    const night = A.nightAt(ctx.t - h / 2);

    if (night) {
      if (ctx.t - h < night.from + 1e-6) {
        S.stats.birdNights++;
        note(ctx, 'a migration night: the farm idles for the birds', 'info');
      }

      S.stats.birdHours += h;
    }

    for (const s of turbineSites(ctx)) {
      if (night && s.live && !s.fault && !s.stopped) s.stopped = 'birds';
      else if (!night && s.stopped === 'birds') s.stopped = null;
    }
  },
};

/** The migration night now (for the books and the strip). */
export const birdNight = (ctx: SimContext, t = ctx.t) => (nightsKept(ctx) ? airOf(ctx).nightAt(t) : undefined);

/** Whether this farm's consent idles it on the migration nights (a farm from FID: only if the condition was taken). */
export const nightsKept = (ctx: SimContext): boolean => ctx.scenario.consent?.birdNights !== false;
