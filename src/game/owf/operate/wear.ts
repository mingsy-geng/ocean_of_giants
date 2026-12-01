// Wear and warning: the fog of wear. Each turbine's drivetrain
// parts (operations.json wear: the main bearing and generator, the converter's power module, the pitch motor) have a
// hidden health, their life left, which falls as the turbine runs: with its load against the farm's mean, more in a
// wake, less derated. At zero the part fails: a large or a small replacement, and run to failure it may have done
// secondary damage (the job half as long again). You read it two ways:
//   - condition monitoring (if the farm has it) sees a failing part months ahead, or misses it, by its sensitivity;
//     and raises false alarms, more of them the more sensitive it is;
//   - SCADA sees some days ahead.
// A warning is a forecast with a band, like the weather's. You can inspect (a team; it finds the truth and narrows
// the forecast, or finds nothing), plan the exchange (the part changed before it fails: the jack-up's queue, or a
// boat's), derate the turbine (its power capped, its wear slowed), or run it and watch. The report counts the
// warnings right, false and missed.

import { Type, type Static } from '@sinclair/typebox';
import { type SimContext, type SimSystem } from '../../../libs/maritime/context';
import { type Site } from '../../../libs/maritime/components';
import { IEA15 } from '../../../libs/maritime/env/wakes';
import { note, notice } from '../../../libs/maritime/journal';
import { siteReq, turbineSites } from '../construct/helpers';
import { operating } from '../session/phase';
import { ops } from './books';
import { fault, openOrder, orderOf } from './faults';
import { arrivals, wearOf } from './spares';
import { SMALL_KIT, emptyWearStats, type PartHealth, type Warning, type Wear } from './state';
import { stream } from './draws';

export const WarningAct = Type.Union([
  Type.Literal('inspect'),
  Type.Literal('exchange'),
  Type.Literal('derate'),
  Type.Literal('undoDerate'),
  Type.Literal('watch'),
]);

export type WarningAct = Static<typeof WarningAct>;

const { rand, between } = stream('wear');

/** A normal draw (Box-Muller). */
const normal = (ctx: SimContext) => Math.sqrt(-2 * Math.log(1 - rand(ctx))) * Math.cos(2 * Math.PI * rand(ctx));

/** A new part (or one as the year finds it, with `h` of its life left). */
function newPart(ctx: SimContext, part: string, h = 1): PartHealth {
  const D = ctx.content.operations.wear.parts[part];

  return {
    h,
    cmsAt: between(ctx, D.cms_months) / 12,
    scadaAt: between(ctx, D.scada_days) / 365,
    uCms: rand(ctx),
    uScada: rand(ctx),
    warning: null,
    order: null,
  };
}

/** The farm's parts as the year finds them, the monitoring as fitted, the spares on the shelf. */
export function openWear(ctx: SimContext): Wear {
  const OP = ctx.content.operations,
    W = OP.wear,
    S = OP.spares,
    parts: Wear['parts'] = {};

  for (const s of turbineSites(ctx))
    parts[s.id] = Object.fromEntries(
      Object.keys(W.parts).map((p) => [p, newPart(ctx, p, between(ctx, W.start_health))]),
    );

  const stock = { ...S.start, [SMALL_KIT]: S.small_stock };

  return {
    parts,
    warnings: [],
    cms: W.monitoring.cms,
    sensitivity: W.monitoring.sensitivity,
    stock,
    target: { ...stock },
    incoming: [],
    next: 0,
    stats: emptyWearStats(),
  };
}

export const warningOf = (ctx: SimContext, id: string | null): Warning | undefined =>
  id ? wearOf(ctx).warnings.find((w) => w.id === id) : undefined;

/** Months of life a part has left at the farm's mean load. */
const monthsLeft = (ctx: SimContext, part: string, H: PartHealth) =>
  Math.max(0, H.h) * ctx.content.operations.wear.parts[part].life_years * 12;

/** A warning in words, counted down to now: "failure likely in ~4 months (2–7)", or in days when it is that near. */
export function forecastText(w: Warning, now = w.at): string {
  const gone = (now - w.at) / 730,
    m = Math.max(0, w.months - gone),
    lo = Math.max(0, w.lo - gone),
    hi = Math.max(0, w.hi - gone),
    d = hi < 2,
    k = d ? 30 : 1,
    u = d ? 'days' : 'months',
    r = (x: number) => Math.max(d ? 1 : 0, Math.round(x * k));

  return m <= 0
    ? `failure due now (${r(lo)}–${r(hi)} ${u})`
    : `failure likely in ~${Math.max(1, r(m))} ${u} (${r(lo)}–${r(hi)})`;
}

/** The monitoring (or SCADA) warns of a part: a real one's forecast from its true life left, a false one's made up. */
export function warn(
  ctx: SimContext,
  s: Site,
  part: string,
  H: PartHealth,
  source: Warning['source'],
  real: boolean,
): void {
  const W = wearOf(ctx),
    M = ctx.content.operations.wear.monitoring,
    D = ctx.content.operations.wear.parts[part];

  const months = real
    ? monthsLeft(ctx, part, H) * Math.exp(M.forecast_sd * normal(ctx))
    : source === 'cms'
      ? between(ctx, D.cms_months)
      : between(ctx, D.scada_days) / 30;

  const w: Warning = {
    id: `w${W.next++}`,
    site: s.id,
    part,
    t: ctx.t,
    source,
    real,
    at: ctx.t,
    months,
    lo: months * M.band[0],
    hi: months * M.band[1],
    state: 'open',
    confirmed: false,
    derated: false,
    watch: false,
    order: null,
    outcome: null,
    end: '',
  };

  W.warnings.push(w);
  H.warning = w.id;

  const by =
    source === 'cms'
      ? 'the condition monitoring'
      : source === 'service'
        ? 'the annual service'
        : 'SCADA (its temperatures)';

  note(ctx, `${s.name}: ${by} warns of the ${part}: ${forecastText(w)}`, 'warn');
  notice(ctx, {
    key: `warn:${w.id}`,
    kind: 'info',
    advisor: 'ops',
    text: `${s.name}, the ${part}: ${by} says ${forecastText(w)}. Inspect it, plan the exchange, derate the turbine, or run it and watch (the Ops desk's Health page).`,
  });
}

/** A warning ends: right (the part was failing), or false (it wasn't); its derate lifted. */
export function settle(ctx: SimContext, w: Warning, outcome: 'right' | 'false', end: string): void {
  if (w.state === 'closed') return;

  const W = wearOf(ctx),
    s = siteReq(ctx, w.site),
    H = W.parts[w.site]?.[w.part];

  Object.assign(w, { state: 'closed', outcome, end });
  W.stats[outcome]++;

  if (w.derated && !W.warnings.some((x) => x !== w && x.site === w.site && x.derated && x.state !== 'closed'))
    s.derate = false;

  if (H?.warning === w.id && !H.order) H.warning = null;
}

/** A part at zero, its turbine running: it fails (and its planned exchange, if any, becomes the repair). */
function fail(ctx: SimContext, s: Site, part: string, H: PartHealth): void {
  const W = wearOf(ctx),
    D = ctx.content.operations.wear.parts[part],
    w = warningOf(ctx, H.warning);

  W.stats.failures++;

  // its exchange planned, not yet done: that order is now the failure's, and the turbine stops
  const planned = w?.state === 'planned' ? orderOf(ctx, w.order ?? '') : undefined;

  if (planned && w) {
    planned.stops = true;
    s.fault = planned.id;
    H.order = planned.id;
    settle(ctx, w, 'right', 'it failed before its exchange');
    note(ctx, `${s.name}: the ${part} failed before its exchange came`, 'bad');

    return;
  }

  const f = fault(ctx, s, D.cls, true, part);
  H.order = f.id;

  if (!w?.confirmed && rand(ctx) < D.secondary) {
    f.hours = Math.round(f.hours * 1.5 * 2) / 2;
    f.left = f.hours;
    f.kind = `${part}, with secondary damage`;
    W.stats.secondary++;
  }

  if (w) settle(ctx, w, 'right', 'it failed, as warned');
  else {
    W.stats.missed++;
    note(ctx, `${s.name}: the ${part} failed with no warning`, 'bad');
  }
}

/** A part replaced: new, its warning (if any) settled. */
function renew(ctx: SimContext, s: Site, part: string): void {
  const W = wearOf(ctx),
    old = W.parts[s.id][part],
    w = warningOf(ctx, old.warning);

  W.parts[s.id][part] = newPart(ctx, part);

  if (w && w.state !== 'closed') settle(ctx, w, w.real ? 'right' : 'false', 'exchanged');
}

/** The warnings' orders done: an inspection's finding, an exchange's part new. */
function followUp(ctx: SimContext): void {
  const W = wearOf(ctx),
    M = ctx.content.operations.wear.monitoring;

  for (const w of W.warnings) {
    if (w.state === 'closed' || !w.order || orderOf(ctx, w.order)) continue;

    const s = siteReq(ctx, w.site),
      H = W.parts[w.site][w.part];

    w.order = null;

    if (w.state === 'inspecting') {
      W.stats.inspections++;

      if (!w.real) {
        settle(ctx, w, 'false', 'the inspection found nothing');
        note(ctx, `${s.name}: the ${w.part} inspected: nothing wrong, a false alarm`, 'good');
        continue;
      }

      const m = monthsLeft(ctx, w.part, H) * Math.exp((M.forecast_sd / 3) * normal(ctx));
      Object.assign(w, { state: 'open', confirmed: true, at: ctx.t, months: m, lo: m * 0.8, hi: m * 1.25 });
      note(ctx, `${s.name}: the ${w.part} inspected: it is failing, ${forecastText(w)}`, 'warn');
      continue;
    }

    // the exchange done
    W.stats.exchanges++;
    const real = w.real;
    W.parts[w.site][w.part] = newPart(ctx, w.part);
    settle(ctx, w, real ? 'right' : 'false', real ? 'exchanged before it failed' : 'exchanged: the old part was sound');
    note(
      ctx,
      `${s.name}: the ${w.part} exchanged${real ? ' before it failed' : ': the old one was sound after all'}`,
      real ? 'good' : 'info',
    );
  }
}

/** What you do about a warning; null if done, else why not. */
export function actOn(ctx: SimContext, id: string, act: WarningAct): string | null {
  const w = warningOf(ctx, id),
    WD = ctx.content.operations.wear;

  if (!w || w.state === 'closed') return 'no such warning open';
  const s = siteReq(ctx, w.site);

  if (act === 'derate' || act === 'undoDerate') {
    w.derated = act === 'derate';
    s.derate = w.derated || wearOf(ctx).warnings.some((x) => x.site === w.site && x.derated && x.state !== 'closed');
    note(
      ctx,
      `${s.name} ${w.derated ? `derated to ${WD.derate * 100}%, to spare the ${w.part}` : 'back to full power'}`,
      'info',
    );

    return null;
  }

  if (act === 'watch') {
    w.watch = true;

    return null;
  }

  if (w.state !== 'open') return w.state === 'inspecting' ? 'an inspection is on its way' : 'its exchange is planned';

  if (act === 'inspect') {
    const f = openOrder(ctx, s, 'inside', `inspect the ${w.part}`, false);
    Object.assign(f, { hours: WD.inspect_hours, left: WD.inspect_hours, techs: WD.inspect_techs, inspect: true });
    f.warning = w.id;
    Object.assign(w, { state: 'inspecting', order: f.id });
    note(ctx, `${s.name}: an inspection of the ${w.part} ordered (~${WD.inspect_hours} h)`, 'info');

    return null;
  }

  const D = WD.parts[w.part],
    f = openOrder(ctx, s, D.cls, w.part, false);

  f.warning = w.id;
  Object.assign(w, { state: 'planned', order: f.id });
  note(
    ctx,
    `${s.name}: the ${w.part}'s exchange planned (${D.cls === 'large' ? 'the jack-up' : 'a team'}${f.partAt ? `, the part due ${ctx.calendar?.label(f.partAt) ?? ''}` : ''}): it runs until then`,
    'info',
  );

  return null;
}

/** The wear, each substep: the parts arriving, each turbine's parts wearing, warned of and failing; the false
 *  alarms; the warnings that lapsed. */
export const opsWear: SimSystem = {
  id: 'operate.wear',
  order: 142,
  enabled: operating,
  run(ctx, h) {
    if (ops(ctx).done) return;

    arrivals(ctx);
    followUp(ctx);

    const W = wearOf(ctx),
      WD = ctx.content.operations.wear,
      M = WD.monitoring,
      set = M.settings[W.sensitivity],
      rated = (ctx.wakeOpts.turbine ?? IEA15).rated,
      free = Math.max(0.5, ctx.windNow().hub),
      sites = turbineSites(ctx).filter((s) => s.live);

    for (const s of sites) {
      const P = W.parts[s.id];

      if (!P) continue;

      const load = s.run ? (s.p ?? 0) / rated : 0,
        deficit = Math.max(0, 1 - (s.u ?? free) / free),
        k = (load / WD.mean_load) * (1 + WD.wake_k * deficit * 10) * (s.derate ? WD.derate_wear : 1);

      for (const [part, H] of Object.entries(P)) {
        // its failure being fixed: a new part when the order is done
        if (H.order) {
          if (!orderOf(ctx, H.order)) renew(ctx, s, part);
          continue;
        }

        if (k > 0) H.h -= (h / 8760 / WD.parts[part].life_years) * k;
        const left = Math.max(0, H.h) * WD.parts[part].life_years;

        if (!H.warning) {
          if (W.cms && H.uCms < set.detect && left <= H.cmsAt) warn(ctx, s, part, H, 'cms', true);
          else if (H.uScada < M.scada_detect && left <= H.scadaAt) warn(ctx, s, part, H, 'scada', true);
        }

        if (H.h <= 0 && s.run) fail(ctx, s, part, H);
      }
    }

    // the false alarms (the monitoring's, on a part with none)
    if (W.cms) {
      const lambda = (set.false_per_turbine_year * sites.length * h) / 8760;

      if (rand(ctx) < lambda) {
        const s = sites[Math.floor(rand(ctx) * sites.length)],
          names = Object.keys(W.parts[s.id] ?? {}),
          part = names[Math.floor(rand(ctx) * names.length)],
          H = W.parts[s.id]?.[part];

        if (H && !H.warning && !H.order) warn(ctx, s, part, H, 'cms', false);
      }
    }

    // a false alarm's band passed with nothing: it lapses
    for (const w of W.warnings)
      if (!w.real && w.state === 'open' && ctx.t > w.at + w.hi * 730) settle(ctx, w, 'false', 'nothing came of it');
  },
};
