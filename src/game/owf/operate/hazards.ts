// The crises from the sky and from the maker:
//   lightning   strikes come in heavy rain (~1 a turbine-year); a struck turbine stops. By the standing order it is
//               inspected first (a drone: by day, a calm wind: in winter it may wait days, stopped) or restarted blind;
//               about one strike in twelve damages a blade: found, a repair; missed, it shows days later, sometimes
//               worse (a blade exchange)
//   storms      Beacon goes in to port before a storm past her limit (4.5 m) and comes out when it has passed; told
//               to ride storms out, she stays on DP to 6 m, back at work sooner, her teams tired after a rough night
//   the serial defect   a blade fails (its bond line); two weeks on, the OEM's bulletin: every turbine's blades
//               inspected (a team, inside), each derated until it is; some strengthened, a few exchanged. The parts are
//               the OEM's; the boats, the windows and the output are yours
import type { SimContext, SimSystem } from '../../../libs/maritime/context';
import type { Site } from '../../../libs/maritime/components';
import { note, notice } from '../../../libs/maritime/journal';
import { siteReq, turbineSites } from '../construct/helpers';
import { operating } from '../session/phase';
import { ops } from './books';
import { desk, fault, finishOrder, openOrder, orderOf } from './faults';
import { airOf } from './air';
import { crisesOf } from './crises';
import type { Fault } from '../construct/state';
import { stream } from './draws';
import { found } from '../../../kernel';

const { rand, between } = stream('crises');

// ---- lightning ----

/** A turbine struck: stopped for its inspection (or restarted blind), and maybe a blade damaged. */
export function strike(ctx: SimContext, s: Site): void {
  const C = crisesOf(ctx),
    L = ctx.content.operations.crises.lightning,
    damaged = rand(ctx) < L.damage,
    inspect = desk(ctx).orders.strikeInspect;

  C.stats.strikes++;

  if (damaged) C.stats.strikeDamage++;

  if (inspect && !s.fault) {
    // (a team's look from the nacelle at the receptors and the blades: inside work, any light)
    const f = openOrder(ctx, s, 'inside', 'an inspection after a lightning strike', true);
    Object.assign(f, { hours: L.inspect_h, left: L.inspect_h, excluded: 'lightning' });
    C.strikes.push({ site: s.id, t: ctx.t, damaged, order: f.id, shows: null });
    note(ctx, `${s.name} struck by lightning: stopped until a team has looked at its blades`, 'warn');

    return;
  }

  // (a turbine already with an order open runs on: its damage, if any, shows later as a blind restart's)
  note(ctx, `${s.name} struck by lightning: restarted ${inspect ? '(an order already open)' : 'blind'}`, 'warn');

  if (damaged)
    C.strikes.push({ site: s.id, t: ctx.t, damaged, order: null, shows: ctx.t + between(ctx, L.worse_days) * 24 });
}

/** A blade's lightning damage, as a repair: found by an inspection, it runs on until the repair; shown by itself (a
 *  blind restart's), it has stopped the turbine, or grown into an exchange. */
function bladeDamage(ctx: SimContext, s: Site, inspected: boolean, worse: boolean): Fault {
  const L = ctx.content.operations.crises.lightning;

  if (worse) {
    crisesOf(ctx).stats.worse++;
    const f = fault(ctx, s, 'large', true, 'blade');
    Object.assign(f, { kind: 'blade, its lightning damage grown', excluded: 'lightning' });

    return f;
  }

  const f = openOrder(ctx, s, 'outside', 'lightning damage on a blade', !inspected);
  Object.assign(f, { hours: L.repair_h, left: L.repair_h, excluded: 'lightning' });
  note(ctx, `${s.name}: lightning damage on a blade, a repair (~${L.repair_h} h)`, 'warn');

  return f;
}

/** The strikes followed up: an inspection's finding, or hidden damage showing. */
function strikes(ctx: SimContext, h: number): void {
  const C = crisesOf(ctx),
    L = ctx.content.operations.crises.lightning,
    air = airOf(ctx).at(ctx.t);

  // new strikes, in heavy rain (the year's ~1 a turbine spread over its heavy hours)
  if (air.rain === 2) {
    const heavy = ctx.content.operations.climate.air.heavy.reduce((a, b) => a + b, 0) / 12,
      p = (L.per_turbine_year * h) / (heavy * 8760);

    for (const s of turbineSites(ctx)) if (s.live && s.run && rand(ctx) < p) strike(ctx, s);
  }

  C.strikes = C.strikes.filter((x) => {
    const s = siteReq(ctx, x.site);

    if (x.order) {
      if (orderOf(ctx, x.order)) return true;

      if (x.damaged) bladeDamage(ctx, s, true, false);
      else note(ctx, `${s.name}: no lightning damage found`, 'good');

      return false;
    }

    // (hidden damage shows when its time comes: after any other fault there is fixed)
    if (x.shows == null || ctx.t < x.shows || s.fault) return true;
    bladeDamage(ctx, s, false, rand(ctx) < L.worse);

    return false;
  });
}

// ---- storms ----

/** The storm call, read each hour: Beacon goes in before a storm past her limit, and out when it has passed. */
function storms(ctx: SimContext, h: number): void {
  const C = crisesOf(ctx),
    K = ctx.content.operations.crises.storm,
    S = C.storm,
    lim = desk(ctx).orders.stormRide ? K.ride_hs : K.hs,
    hs = ctx.weather.at(ctx.t).hs;

  if (S.shelter) C.stats.shelterH += h;
  else if (hs >= K.hs) {
    C.stats.roughH += h;
    S.tiredUntil = ctx.t + K.tired_h;
  }

  if (Math.floor(ctx.t) === Math.floor(ctx.t - h)) return; // (the forecast read once an hour)

  let peak = 0,
    peakT = ctx.t;

  for (let T = ctx.t; T <= ctx.t + K.call_h; T += 1) {
    const f = ctx.weather.forecast(T, ctx.t).hs;

    if (f > peak) [peak, peakT] = [f, T];
  }

  if (!S.shelter && peak >= lim) {
    S.shelter = true;
    S.called = peakT;
    C.stats.storms++;
    notice(ctx, {
      key: `storm:${Math.floor(peakT)}`,
      kind: 'warn',
      advisor: 'ops',
      text: `A storm: Hs ${peak.toFixed(1)} m forecast by ${ctx.calendar?.label(peakT) ?? ''} ${String(Math.floor(ctx.calendar?.date(peakT).hour ?? 0)).padStart(2, '0')}:00. Beacon calls her teams back and goes in to port (her limit ${lim} m); the turbines park themselves past 25 m/s.`,
    });
    note(ctx, `a storm coming (Hs ${peak.toFixed(1)} m): Beacon goes in`, 'warn', 'sov');
  } else if (S.shelter && peak < lim - 1 && hs < lim - 1) {
    S.shelter = false;
    note(ctx, 'the storm has passed: Beacon goes back out to the field', 'info', 'sov');
  }
}

/** Beacon's teams after a rough night on DP: they work slower. */
export const tiredFactor = (ctx: SimContext): number =>
  ctx.t < crisesOf(ctx).storm.tiredUntil ? ctx.content.operations.crises.storm.tired : 1;

// ---- the serial defect ----

/** The first failure: a blade's bond line. The OEM's bulletin comes some days later. */
export function serialDefect(ctx: SimContext): void {
  const C = crisesOf(ctx),
    K = ctx.content.operations.crises.serial,
    free = turbineSites(ctx).filter((s) => s.live && !s.fault);

  if (C.serial || !free.length) return;

  const s = free[Math.floor(rand(ctx) * free.length)],
    f = fault(ctx, s, 'large', true, 'blade');

  Object.assign(f, { kind: 'blade: its bond line failed', excluded: 'serial' });
  C.serial = { t: ctx.t, site: s.id, bulletinT: ctx.t + K.bulletin_days * 24, issued: false, sites: {} };
  notice(ctx, {
    key: `serial:${Math.floor(ctx.t)}`,
    kind: 'fault',
    advisor: 'ops',
    text: `A blade has failed at ${s.name}: its bond line gave way. The OEM is looking at the batch; a bulletin may follow.`,
  });
}

/** The bulletin: every turbine's blades to be inspected, each derated until it is. */
function bulletin(ctx: SimContext): void {
  const C = crisesOf(ctx),
    K = ctx.content.operations.crises.serial,
    Z = found(C.serial, 'the serial defect');

  Z.issued = true;

  for (const s of turbineSites(ctx).filter((x) => x.live && x.id !== Z.site)) {
    const f = openOrder(ctx, s, 'inside', 'blade bond lines inspected (the OEM’s bulletin)', false);
    Object.assign(f, { hours: K.inspect_h, left: K.inspect_h, techs: K.techs, bulletin: true, excluded: 'serial' });
    s.bulletin = true;
    Z.sites[s.id] = { state: 'inspect', order: f.id };
  }

  notice(ctx, {
    key: `bulletin:${Math.floor(ctx.t)}`,
    kind: 'warn',
    advisor: 'ops',
    text: `The OEM's bulletin: a manufacturing deviation in a batch of blades. Every turbine's blades are to be inspected inside (a team of ${K.techs}, ~${K.inspect_h} h), each running at ${K.derate * 100}% until it is. The parts are under warranty; the boats and the windows are ours.`,
  });
}

/** The bulletin's work followed: an inspection's finding (sound, a strengthening, an exchange), a fix done. */
function serial(ctx: SimContext, h: number): void {
  const C = crisesOf(ctx),
    K = ctx.content.operations.crises.serial;

  if (!C.serial && C.script.serial != null && ctx.t >= C.script.serial) {
    C.script.serial = null;
    serialDefect(ctx);
  } else if (!C.serial && rand(ctx) < (K.per_year * h) / 8760) serialDefect(ctx);

  const Z = C.serial;

  if (!Z) return;

  if (!Z.issued) {
    if (ctx.t >= Z.bulletinT) bulletin(ctx);

    return;
  }

  for (const [id, x] of Object.entries(Z.sites)) {
    const s = siteReq(ctx, id),
      f = x.order ? orderOf(ctx, x.order) : undefined;

    // (the OEM's exchange, done when its jack-up has been)
    if (x.state === 'exchange' && f && x.due != null && ctx.t >= x.due) finishOrder(ctx, f, 'oem');

    if (x.state === 'ok' || (x.order && orderOf(ctx, x.order))) continue;

    if (x.state === 'inspect') {
      const r = rand(ctx);

      // (an exchange is the OEM's own: its jack-up, its timing; the turbine stopped until then)
      if (r < K.exchange) {
        const o = openOrder(ctx, s, 'large', 'blade: the bulletin’s deviation (the OEM exchanges it)', !s.fault);
        Object.assign(o, { by: 'oem', partAt: null, excluded: 'serial' });
        Object.assign(x, { state: 'exchange', order: o.id, due: ctx.t + K.oem_days * 24 });
        C.stats.serialExchanged++;
        continue;
      }

      // (a strengthening: the turbine runs derated until it is done)
      if (r < K.exchange + K.defective) {
        const o = openOrder(ctx, s, 'outside', 'blade bond lines strengthened (the bulletin)', false);
        Object.assign(o, { hours: K.fix_h, left: K.fix_h, bulletin: true, excluded: 'serial' });
        Object.assign(x, { state: 'fix', order: o.id });
        C.stats.serialDefective++;
        continue;
      }
    }

    x.state = 'ok';
    x.order = null;
    s.bulletin = false;
  }
}

// ---- the system ----

/** The sky's and the maker's crises, each substep. */
export const opsHazards: SimSystem = {
  id: 'operate.hazards',
  order: 147,
  enabled: operating,
  run(ctx, h) {
    if (ops(ctx).done) return;
    strikes(ctx, h);
    storms(ctx, h);
    serial(ctx, h);
  },
};
