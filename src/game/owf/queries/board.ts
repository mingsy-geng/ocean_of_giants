// The board's view of the future: each vessel's plan laid out
// from now as bars, as long as night and weather are forecast to make them, coloured by her own limits against the
// forecast (go, marginal, no-go); then her later jobs, roughly, from the work still to do. Also the weather rows
// (median and P10-P90 of the wind at hook height and Hs), nights, rain, the storm, and the Joining lane.
import type { Limit } from '../content';
import type { SimContext } from '../../../libs/maritime/context';
import type { Crew } from '../../../libs/maritime/components';
import { childOf } from '../../../libs/maritime/components';
import { SUNRISE, SUNSET, rainIntensity } from '../../../libs/maritime/env/conditions';
import { crews, estimate, forecastEta, inPlay, limitOf, vesselOf } from '../../../libs/maritime/jobs/engine';
import { when } from '../../../libs/maritime/journal';
import { allCables, exportCables, siteReq, turbineSites } from '../construct/helpers';
import { nextDelivery } from '../construct/systems/supply';
import type { StepSpec } from '../../../libs/maritime/jobs/spec';
import { found } from '../../../kernel';

const P10 = 1.2816;

export type BarType = 'work' | 'marg' | 'nogo' | 'transit' | 'away' | 'standby';

export interface Bar {
  t0: number;
  t1: number;
  type: BarType;
  label: string;
  step: StepSpec | null;
  p: number;
  /** The site a later job is at (the Watch's table moves it to the head of her list). */
  site?: string;
}

/** The colour of a step against the forecast: go (>= 70%), marginal (>= 40%), no-go. */
function kindOf(p: number): BarType {
  return p >= 0.7 ? 'work' : p >= 0.4 ? 'marg' : 'nogo';
}

/** One crew's bars from now to `until` (hours from the start); held on standby until `from`. */
export function projectCrew(ctx: SimContext, crew: Crew, until: number, from = ctx.t): Bar[] {
  const now = ctx.t,
    out: Bar[] = [];

  let t = now;

  const push = (t1: number, type: BarType, label: string, step: StepSpec | null = null, p = 1, site?: string) => {
    if (t1 > t + 0.05) {
      const bar: Bar = { t0: t, t1: Math.min(t1, until), type, label, step, p };

      if (site) bar.site = site;
      out.push(bar);
    }

    t = t1;
  };

  if (!inPlay(ctx, crew)) return out;
  const a = vesselOf(ctx, crew);

  if (from > now) push(from, 'standby', 'held: your plan');

  // waiting on another vessel: standby until the dependency is likely done (or for half a day)
  if (crew.state === 'blocked' || (crew.state === 'idle' && !crew.plan.length)) {
    const st = crew.plan[crew.i];
    push(
      Math.max(t, now + (st ? 10 : 12)),
      'standby',
      a.alongside ? 'alongside' : a.anchor ? 'at anchor' : crew.why || 'standby',
    );
  }

  for (let i = crew.i; i < crew.plan.length && t < until; i++) {
    const st = crew.plan[i],
      base = Math.max(0.1, estimate(ctx, crew, st) - (i === crew.i ? crew.progress : 0));

    if (st.kind === 'sail') {
      push(t + base, 'transit', st.short, st);
      continue;
    }

    if (st.kind === 'away') {
      push(t + base, 'away', `${st.label.replace(/^Load /, '').toLowerCase()} · back ${when(ctx, t + base)}`, st);
      continue;
    }

    if (st.kind === 'serve') {
      push(t + Math.max(base, 0.5), st.id === 'air' ? 'work' : 'transit', st.short, st);
      continue;
    }

    const lim = limitOf(ctx, crew, st),
      dur = base / forecastEta(ctx, crew, st, t, base);

    const p = lim ? ctx.weather.windowConfidence(t, dur, now, lim) : 1;
    push(t + dur, kindOf(p), st.short, st, p);
  }

  // later jobs, roughly
  for (const b of preview(ctx, crew)) {
    if (t >= until) break;

    if ('gap' in b) {
      push(t + b.gap, 'standby', '');
      continue;
    }

    if (b.kind === 'transit') {
      push(t + b.hours, 'transit', b.label);
      continue;
    }

    const p = b.limit ? ctx.weather.windowConfidence(t, b.hours, now, b.limit) : 1;
    push(t + b.hours, kindOf(p), b.label, null, p, b.site);
  }

  return out;
}

type Preview =
  { gap: number } | { kind?: 'transit'; label: string; hours: number; limit?: Limit | undefined; site?: string };

/** The jobs after the current plan, from the work still to do. */
function preview(ctx: SimContext, crew: Crew): Preview[] {
  const L = ctx.content.rules.limits,
    mine = (s: { busy: string | null; id: string }) => s.busy === crew.id || s.id === crew.task?.site,
    out: Preview[] = [];

  // her list first, in its order (a site, or for the cable crews the cable from it), then the rest as they come
  const rank = (id: string, cable?: string | null) => {
    const k = crew.queue.indexOf(cable ?? id);

    return k < 0 ? crew.queue.length : k;
  };

  const sites = (f: (s: ReturnType<typeof turbineSites>[number]) => boolean) =>
    turbineSites(ctx)
      .filter((s) => f(s) && !mine(s))
      .sort((p, q) => rank(p.id) - rank(q.id));

  const add = (list: ReturnType<typeof turbineSites>, label: string, hours: number, limit: Limit | undefined) => {
    for (const s of list.slice(0, 6)) {
      out.push({ kind: 'transit', label: '', hours: 1.2 });
      out.push({ label: `${label} ${s.name}`, hours, limit, site: s.id });
    }
  };

  const cables = allCables(ctx);

  switch (crew.role) {
    case 'wtiv':
      add(
        sites((s) => (s.stage ?? 0) < 6),
        'turbine',
        33,
        L.lift_blade,
      );
      break;
    case 'fiv':
      add(
        sites((s) => s.found === 0 && !s.jacket),
        'pile',
        10,
        L.pile,
      );
      break;
    case 'tpj':
      add(
        sites((s) => s.found < 2 && !s.jacket),
        'TP',
        13,
        L.lift_tp,
      );
      break;
    case 'fpv':
      add(
        sites((s) => s.scour < 1 && !s.jacket),
        'rock',
        4.5,
        L.rock,
      );
      break;
    case 'sscv':
      add(
        sites((s) => !!s.jacket && !s.jkt?.grouted),
        'jacket',
        46,
        L.jacket_lift,
      );
      break;
    case 'clv':
      for (const c of cables
        .filter((x) => x.build && !x.export && x.state === 'none' && x.busy !== crew.id)
        .sort((p, q) => rank(p.child ?? '', p.id) - rank(q.child ?? '', q.id))
        .slice(0, 5)) {
        out.push({ gap: 4 });
        out.push({ label: `lay ${siteReq(ctx, childOf(c)).name}`, hours: 17, limit: L.lay, site: childOf(c) });
      }

      break;
    case 'tsv':
      for (const c of cables
        .filter((x) => x.build && !x.export && x.state !== 'buried' && x.busy !== crew.id)
        .sort((p, q) => rank(p.child ?? '', p.id) - rank(q.child ?? '', q.id))
        .slice(0, 6)) {
        out.push({ gap: 3 });
        out.push({ label: `bury ${siteReq(ctx, childOf(c)).name}`, hours: 8, limit: L.trench, site: childOf(c) });
      }

      break;
    case 'sov':
      add(
        sites((s) => !s.live),
        'commission',
        13,
        L.w2w,
      );
      break;
    case 'eclv':
      for (const e of exportCables(ctx).filter((x) => x.laid < 0.96 && x.busy !== crew.id)) {
        out.push({ gap: 2 });
        out.push({
          label: `lay ${e.id === 'export1' ? 'to the RCS' : 'to the OSS'}`,
          hours: (e.km * (1 - e.laid)) / ctx.content.rules.export.lay_km_h,
          limit: L.lay_export,
        });
      }

      break;
    default:
      break;
  }

  return out;
}

export interface WeatherRow {
  t: number;
  wind: number;
  w10: number;
  w90: number;
  hs: number;
  h10: number;
  h90: number;
  rain: number;
}

/** The weather rows: per hour from a to b, the median and P10-P90 of the wind at hook height and of Hs; rain. */
export function weatherRows(ctx: SimContext, a: number, b: number): WeatherRow[] {
  const out: WeatherRow[] = [];

  for (let T = a; T <= b; T += 1) {
    const f = ctx.weather.forecast(T, ctx.t);

    const sdW = f.sdHook ?? 0,
      sdH = f.sdLnH ?? 0;

    out.push({
      t: T,
      wind: f.hook,
      w10: f.hook - P10 * sdW,
      w90: f.hook + P10 * sdW,
      hs: f.hs,
      h10: f.hs * Math.exp(-P10 * sdH),
      h90: f.hs * Math.exp(P10 * sdH),
      rain: rainIntensity(f.u10, f.hs),
    });
  }

  return out;
}

/** Nights between a and b (hours from the start): a night runs sunset to sunrise. */
export function nights(ctx: SimContext, a: number, b: number): [number, number][] {
  const out: [number, number][] = [],
    h0 = ctx.scenario.startHour;

  for (let d = Math.floor((a + h0) / 24) - 1; d * 24 - h0 < b; d++) {
    const s = d * 24 + SUNSET - h0,
      e = (d + 1) * 24 + SUNRISE - h0;

    if (e > a && s < b) out.push([Math.max(a, s), Math.min(b, e)]);
  }

  return out;
}

/** The next storm in the forecast (median Hs over the storm threshold), or null. */
export function nextStorm(ctx: SimContext, until: number): { start: number; end: number; peak: number } | null {
  const S = ctx.content.rules.storm;

  let start: number | null = null,
    end: number | null = null,
    peak = 0;

  for (let T = Math.floor(ctx.t); T < until; T += 1) {
    const hs = ctx.weather.forecast(T, ctx.t).hs;

    if (hs >= S.hs) {
      start ??= T;
      peak = Math.max(peak, hs);
      end = T + 1;
    } else if (start != null) break;
  }

  return start == null ? null : { start, end: found(end, "the storm's end"), peak };
}

/** Flags in the Joining lane: yours off hire, contractors called up or due, those away who will come back, the
 *  maker's next ship. */
export function joining(ctx: SimContext): { t: number; text: string; id: string | null }[] {
  const out: { t: number; text: string; id: string | null }[] = [];

  for (const c of crews(ctx)) {
    const name = vesselOf(ctx, c).name;

    if (c.offHire && !c.onHire && !c.finished) out.push({ t: ctx.t, text: `${name} off hire · mobilise?`, id: c.id });

    if (!c.onHire && c.joinAt != null && !c.finished)
      out.push({ t: c.joinAt, text: `${name} on hire · ${when(ctx, c.joinAt)}`, id: c.id });

    if (c.away && c.state === 'working') {
      const st = c.plan[c.i];
      const back = ctx.t + Math.max(0, st.hours - c.progress);
      out.push({ t: back, text: `${name} back · ${when(ctx, back)}`, id: c.id });
    }
  }

  const nd = nextDelivery(ctx);

  if (nd) out.push({ t: nd.t, text: `${nd.sets} turbine sets · ${when(ctx, nd.t)}`, id: null });

  return out;
}
