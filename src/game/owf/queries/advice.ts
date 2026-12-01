// What the desk tells you about a call, read from the sim and never written to it: what
// waiting costs and who waits behind her, when the next window opens, the storm's forecast band and each vessel's
// chance of seeing more than she survives, and after a storm, its logbook: called, revised, what came, what it cost.
// Without these a call is under-informed (GO shows a risk, Wait nothing; a storm called at 3.0 m can come at
// 4.44 m): this is the information the sim already has.
import { lookup } from '../../../kernel';
import type { SimContext } from '../../../libs/maritime/context';
import { CREW, type Crew } from '../../../libs/maritime/components';
import type { StormCall } from '../../../libs/maritime/events';
import type { StormRecord } from '../construct/state';
import {
  JOBS,
  callKey,
  crews,
  estimate,
  forecastEta,
  inPlay,
  limitOf,
  needsGo,
  sequenceConfidence,
  vesselOf,
} from '../../../libs/maritime/jobs/engine';
import { books } from '../construct/helpers';
import { survivalHs } from '../construct/systems/storm';
import { LOG } from '../../../libs/maritime/journal';

/** z for the 10th and 90th percentiles of a normal. */
const Z90 = 1.2816;

/**
 * Whether her standing order answers the call now, so it needn't hold the clock: she will GO by herself (the
 * call reaches goAt), or waits by herself (it is under waitBelow). Between the two the call is yours.
 */
export function orderAnswers(ctx: SimContext, c: Crew): boolean {
  const o = c.order;

  if (!o || (o.once && o.key != null && o.key !== callKey(c))) return false;

  if (o.until != null && ctx.t >= o.until) return false; // (its watch is over)

  if (o.notBefore != null && ctx.t < o.notBefore) return true; // (not yet: she waits, as planned)
  const p = sequenceConfidence(ctx, c).p;

  return p >= o.goAt || p < o.waitBelow;
}

/** What she costs an hour now (€): her day rate, fuel at what she is doing, port dues alongside. */
export function crewBurn(ctx: SimContext, crew: Crew): number {
  if (!crew.onHire) return 0;

  return (
    (crew.dayRate +
      (crew.stats.fuelDay ?? 0) +
      (crew.mode === 'alongside' ? ctx.content.rules.costs.port_dues_day : 0)) /
    24
  );
}

/** What the crews waiting on a role say while they wait (their `why`), by the role they wait on. */
const WAITS_ON = {
  fiv: /monopile|next pile|hammer/i,
  tpj: /\bTPs?\b/,
  fpv: /rock/i,
  ahts: /curtain/i,
  survey: /survey/i,
  barge: /monopiles \(Carrier\)/i,
  wtiv: /turbine to commission|jack-up to clear/i,
  sscv: /topside|substation/i,
  clv: /cable to bury/i,
  eclv: /export system/i,
  crew: /HDD/,
} satisfies Record<string, RegExp>;

/** The crews held up waiting on her work (by what they say they wait for, or her name). */
export function waitingBehind(ctx: SimContext, crew: Crew): Crew[] {
  const name = vesselOf(ctx, crew).name,
    re = lookup(WAITS_ON, crew.role);

  return crews(ctx).filter(
    (c) =>
      c !== crew &&
      c.onHire &&
      inPlay(ctx, c) &&
      (c.state === 'blocked' || c.state === 'idle') &&
      !!c.why &&
      (c.why.includes(name) || (!!re && re.test(c.why))),
  );
}

/** The call's confidence if she started at `start` instead of now (sequenceConfidence, moved later). */
export function confidenceAt(ctx: SimContext, crew: Crew, start: number): number {
  if (start <= ctx.t) return sequenceConfidence(ctx, crew).p;
  const end = ctx.store.resource(JOBS).granularity === 'lift' ? crew.i + 1 : crew.plan.length;

  let t0 = start,
    p = 1;

  for (let i = crew.i; i < end; i++) {
    const d = crew.plan[i];

    if (!d) break;
    const base = i === crew.i ? Math.max(0.1, estimate(ctx, crew, d) - crew.progress) : estimate(ctx, crew, d);
    const lim = d.kind === 'sail' ? null : limitOf(ctx, crew, d);
    const hours = base / forecastEta(ctx, crew, d, t0, base);

    if (lim)
      p = Math.min(p, ctx.weather.windowConfidence(t0, d.past === 'pause' ? Math.min(hours, 6) : hours, ctx.t, lim));
    t0 += hours;
  }

  return p;
}

export interface Window {
  start: number;
  p: number;
}

/** The first start in the next `horizon` hours (on the hour) at which the call reaches `p`; null if none. */
export function nextWindow(ctx: SimContext, crew: Crew, p: number, horizon = 96): Window | null {
  const now = sequenceConfidence(ctx, crew).p;

  if (now >= p) return { start: ctx.t, p: now };

  for (let T = Math.ceil(ctx.t + 1e-6); T <= ctx.t + horizon; T += 1) {
    const q = confidenceAt(ctx, crew, T);

    if (q >= p) return { start: T, p: q };
  }

  return null;
}

/** The price of a call: GO now against waiting for the next window that reaches `goAt`. */
export interface CallPrice {
  /** Confidence now, and the hours the task (or the lift) takes. */
  p: number;
  hours: number;
  /** € an hour: hers, and with those waiting behind her. */
  burn: number;
  burnAll: number;
  behind: { id: string; name: string; why: string; burn: number }[];
  /** GO now: the hours lost if the weakest step aborts, and their cost weighted by the chance. */
  lostIfAbort: number;
  goRisk: number;
  /** Wait: the next window at goAt, and what waiting for it costs. */
  next: Window | null;
  waitCost: number | null;
}

export function callPrice(ctx: SimContext, crew: Crew, goAt = 0.7): CallPrice {
  const c = sequenceConfidence(ctx, crew),
    burn = crewBurn(ctx, crew),
    behind = waitingBehind(ctx, crew).map((b) => ({
      id: b.id,
      name: vesselOf(ctx, b).name,
      why: b.why,
      burn: crewBurn(ctx, b),
    }));

  const burnAll = burn + behind.reduce((s, b) => s + b.burn, 0),
    lostIfAbort = c.weakest?.hours ?? 0,
    next = c.p >= goAt ? null : nextWindow(ctx, crew, goAt);

  return {
    p: c.p,
    hours: c.end - ctx.t,
    burn,
    burnAll,
    behind,
    lostIfAbort,
    goRisk: (1 - c.p) * lostIfAbort * burnAll,
    next,
    waitCost: next ? (next.start - ctx.t) * burnAll : null,
  };
}

/** The storm's forecast, hour by hour, with its band (10th to 90th percentile). */
export interface StormHour {
  t: number;
  p10: number;
  p50: number;
  p90: number;
  observed: boolean;
}

export interface StormOutlook {
  hours: StormHour[];
  /** The peak's band. */
  peak: { p10: number; p50: number; p90: number };
  /** Per crew in the call: her survival limit and the chance the sea passes it in the window. */
  exceed: Record<string, { limit: number; p: number }>;
}

export function stormOutlook(ctx: SimContext, call: StormCall): StormOutlook {
  const hours: StormHour[] = [];

  // (at least the hour now: a call left open past its end still reads, as the sea is now)
  for (let T = Math.floor(ctx.t); T <= Math.max(call.end + 24, Math.floor(ctx.t)); T += 1) {
    const fc = ctx.weather.forecast(T, ctx.t),
      k = Math.exp(Z90 * fc.sdLnH);

    hours.push({ t: T, p10: fc.hs / k, p50: fc.hs, p90: fc.hs * k, observed: fc.observed });
  }

  const inWin = hours.filter((h) => h.t >= call.start - 3 && h.t <= call.end + 3);

  const first = inWin[0] ?? hours[0],
    peak = inWin.reduce((m, h) => (h.p50 > m.p50 ? h : m), first);

  const exceed: StormOutlook['exceed'] = {};

  for (const id of Object.keys(call.choices)) {
    const crew = ctx.store.get(id, CREW);

    if (!crew) continue;
    const limit = survivalHs(ctx, crew);
    let p = 0;

    for (const h of inWin) p = Math.max(p, 1 - ctx.weather.pWithin(h.t, ctx.t, { hs: limit }));
    exceed[id] = { limit, p };
  }

  return { hours, peak: { p10: peak.p10, p50: peak.p50, p90: peak.p90 }, exceed };
}

/** A storm's logbook, once it has passed: as called, as revised, as it came, and what your answers did. */
export interface StormLog {
  /** Its index in the books' storms. */
  i: number;
  calledAt: number | null;
  called: { start: number; end: number; peak: number };
  revisions: { t: number; peak: number; end: number | null }[];
  /** The sea as it came (the sim's truth, now in the past): its peak, when, hours over the call's threshold. */
  real: { peak: number; peakT: number; over: number; hours: { t: number; hs: number }[] };
  crews: {
    id: string;
    name: string;
    choice: 'in' | 'ride';
    limit: number;
    /** In: hours sheltering and what they cost. Ride: the most she saw and her margin. */
    shelterH: number;
    shelterCost: number;
    margin: number;
    drags: number;
  }[];
  /** Over (the sea back under the threshold and the shelters' end passed). */
  over: boolean;
}

function lastEnd(s: StormRecord): number {
  const r = s.revisions?.at(-1);

  return r ? (r.end ?? s.end) : s.end;
}

export function stormLog(ctx: SimContext, i: number): StormLog | null {
  const B = books(ctx),
    s = B.storms[i],
    S = ctx.content.rules.storm;

  if (!s) return null;

  const from = Math.max(0, s.start - 24),
    to = Math.min(ctx.t, lastEnd(s) + 24);

  const hours: { t: number; hs: number }[] = [];

  for (let T = Math.ceil(from); T <= to; T += 1) hours.push({ t: T, hs: ctx.weather.at(T).hs });
  const top = hours.reduce((m, h) => (h.hs > m.hs ? h : m), hours[0] ?? { t: s.start, hs: 0 });
  const end = lastEnd(s) + S.clear_h;

  const log = ctx.store.resource(LOG);

  const rows = Object.entries(s.choices ?? {}).flatMap(([id, choice]) => {
    const crew = ctx.store.get(id, CREW);

    if (!crew) return [];

    const limit = survivalHs(ctx, crew),
      shelterH = choice === 'in' ? Math.max(0, Math.min(ctx.t, end) - (s.answeredAt ?? s.start)) : 0;

    return [
      {
        id,
        name: vesselOf(ctx, crew).name,
        choice,
        limit,
        shelterH,
        shelterCost: (shelterH * crew.dayRate) / 24,
        margin: limit - top.hs,
        drags: log.filter((e) => e.crew === id && e.t >= from && e.t <= to && e.text.startsWith('dragged her anchor'))
          .length,
      },
    ];
  });

  return {
    i,
    calledAt: s.t ?? null,
    called: { start: s.start, end: s.end, peak: s.peak },
    revisions: (s.revisions ?? []).map((r) => ({ t: r.t, peak: r.peak, end: r.end })),
    real: { peak: top.hs, peakT: top.t, over: hours.filter((h) => h.hs >= S.hs).length, hours },
    crews: rows,
    over: ctx.t > end && ctx.weather.at(ctx.t).hs < S.hs,
  };
}

/** A calm window ahead for one of yours waiting on a call: a chance to arm her GO for it. */
export interface Opportunity {
  crew: string;
  start: number;
  p: number;
  /** Confidence now, for the chip's comparison. */
  now: number;
}

/** Your crews waiting on a call below `minP` whose call reaches it within `horizon` hours. */
export function opportunities(ctx: SimContext, minP = 0.8, horizon = 72): Opportunity[] {
  const out: Opportunity[] = [];

  for (const crew of crews(ctx)) {
    if (!crew.manual || !inPlay(ctx, crew) || !needsGo(ctx, crew)) continue;
    const now = sequenceConfidence(ctx, crew).p;

    if (now >= minP) continue;
    const w = nextWindow(ctx, crew, minP, horizon);

    if (w) out.push({ crew: crew.id, start: w.start, p: w.p, now });
  }

  return out;
}

/** When her next call should come (game hours), as far as her plan shows: now if it is waiting; null if not known. */
export function nextCallAt(ctx: SimContext, crew: Crew): number | null {
  if (!inPlay(ctx, crew)) return null;

  if (needsGo(ctx, crew)) return ctx.t;
  let t = ctx.t;

  for (let i = crew.i; i < crew.plan.length; i++) {
    const st = crew.plan[i];

    if (st.critical && !crew.committed) return t;

    const left =
      i === crew.i && crew.state === 'working' ? Math.max(0, st.hours - crew.progress) : estimate(ctx, crew, st);

    t += left / Math.max(0.3, i === crew.i ? (crew.eta?.eta ?? 1) : 1);
  }

  return null;
}
