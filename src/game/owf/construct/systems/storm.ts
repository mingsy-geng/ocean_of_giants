// The storm call: one call when the forecast crosses Hs 3 within 48 h. Each vessel in play goes in to port
// or rides it out (the defaults by her survival limit); those sent in shelter alongside their berth, at a storm
// mooring inside the breakwaters, or (the harbour full) at the anchorage off it, until it has passed. A jack-up with a
// load on her hook sets it first, then jacks down; Anvil with a pile in the gripper finishes it.
// The storm watch: once answered, the call keeps reading the forecast at each new issue. Those
// sheltering stay in until the revised end (or go back out if it is called off), and if it grows past the limit of
// a vessel riding it out, she is called again. Off by default (books.stormWatch): classic play calls a storm once.
import type { SimContext, SimSystem } from '../../../../libs/maritime/context';
import { CREW as CREW_KEY, childOf, parentOf, type Crew } from '../../../../libs/maritime/components';
import { crews, dockStep, inPlay, interrupt, sailStep, standby, vesselOf } from '../../../../libs/maritime/jobs/engine';
import { letGo, canAnchor } from '../../../../libs/maritime/fleet/anchoring';
import { note, when } from '../../../../libs/maritime/journal';
import { books, cable, dist, piling, site, siteReq } from '../helpers';
import { FAULTS, type StormRecord } from '../state';
import { jackStep } from '../roles/turbines';
import { unpickLoad } from '../roles/supply';
import { tow, towBack } from './tow';
import { found, lower } from '../../../../kernel';

export const stormWatch: SimSystem = {
  id: 'construct.storm',
  order: 170,
  enabled: (ctx) => !books(ctx).done,
  run(ctx) {
    const B = books(ctx),
      S = ctx.content.rules.storm;

    // the storm come with its call unanswered: the call's defaults stand (else no one shelters, and while the call is
    // open no other storm is called)
    if (B.stormCall && ctx.t >= B.stormCall.start) {
      note(ctx, 'the storm is here and its call was never answered: its defaults stand', 'warn');
      answerStorm(ctx);
    }

    if (B.stormCall || Math.floor(ctx.t) === B.lastStormScan) return;
    B.lastStormScan = Math.floor(ctx.t);

    if (B.stormWatch && watchStorm(ctx)) return;

    let start: number | null = null,
      end: number | null = null,
      peak = 0;

    for (let T = ctx.t; T < ctx.t + S.lookahead_h + 48; T += 1) {
      const hs = ctx.weather.forecast(T, ctx.t).hs;

      if (hs >= S.hs) {
        if (start == null) {
          if (T > ctx.t + S.lookahead_h) break;
          start = T;
        }

        peak = Math.max(peak, hs);
        end = T + 1;
      } else if (start != null) break;
    }

    if (start == null || start - ctx.t < 6) return;

    if (B.storms.some((s) => Math.abs(s.start - start) < 24 || (start >= s.start && start <= lastEnd(s) + 6))) return;
    const choices: Record<string, 'in' | 'ride'> = {};

    for (const crew of crews(ctx))
      if (inPlay(ctx, crew) && !crew.onshore) choices[crew.id] = stormDefault(ctx, crew, peak);
    const until = found(end, "the storm's end");
    B.stormCall = { start, end: until, peak, choices };
    B.storms.push({ start, end: until, peak, t: ctx.t });
    note(
      ctx,
      `storm coming: Hs ${peak.toFixed(1)} m from ${when(ctx, start)} to ${when(ctx, until)}. Your call: who goes in`,
      'bad',
    );
    ctx.events.emit('storm', B.stormCall);
  },
};

/** The sea a vessel survives riding a storm out (Hs, m), by her class. */
export function survivalHs(ctx: SimContext, crew: Crew): number {
  const S = ctx.content.rules.storm.survival_hs;

  return S[vesselOf(ctx, crew).kind] ?? S.default;
}

/** The storm's end as last forecast (the storm watch's latest revision, or as called). */
function lastEnd(s: StormRecord): number {
  const r = s.revisions?.at(-1);

  return r ? (r.end ?? s.end) : s.end;
}

/**
 * The storm watch, at each new forecast issue after the call is answered: revise the storm, move the shelters' end
 * with it, and call again those riding it out whose limit it now passes. True if a revised call is waiting.
 */
function watchStorm(ctx: SimContext): boolean {
  const B = books(ctx),
    S = ctx.content.rules.storm,
    s = B.storms.at(-1);

  if (s?.answeredAt == null) return false;
  const issue = ctx.weather.issued;

  if (s.seenIssue === issue || ctx.t > lastEnd(s) + S.clear_h) return false;
  s.seenIssue = issue;

  // from before the storm's start as last forecast: once it has begun its observed hours count (the past is the
  // truth), so a storm under way can't be called off and its peak can't shrink as it passes
  const was = s.revisions?.at(-1) ?? s,
    from = Math.max(0, Math.min(ctx.t, was.start ?? s.start) - 6);

  let start: number | null = null,
    end: number | null = null,
    peak = 0,
    top = 0;

  for (let T = Math.floor(from); T < lastEnd(s) + 48; T += 1) {
    const hs = ctx.weather.forecast(T, ctx.t).hs;
    top = Math.max(top, hs);

    if (hs >= S.hs) {
      start ??= T;
      peak = Math.max(peak, hs);
      end = T + 1;
    } else if (start != null) break;
  }

  const rev = { t: ctx.t, start, end, peak: start == null ? top : peak };

  const moved =
    (rev.start == null) !== (was.start == null) ||
    Math.abs(rev.peak - was.peak) >= 0.2 ||
    Math.abs((rev.end ?? 0) - (was.end ?? 0)) >= 2;

  if (!moved) return false;
  (s.revisions ??= []).push(rev);
  const until = rev.end == null ? ctx.t : rev.end + S.clear_h;

  for (const crew of crews(ctx))
    if (crew.shelter && crew.shelter.until !== until) {
      crew.shelter.until = until;
      note(
        ctx,
        rev.end == null ? 'the storm is called off: back to work' : `sheltering now until ${when(ctx, until)}`,
        'info',
        crew.id,
      );
    }

  note(
    ctx,
    rev.end == null
      ? `storm watch: the forecast no longer reaches Hs ${S.hs} m (peak ${rev.peak.toFixed(1)} m)`
      : `storm watch: Hs ${rev.peak.toFixed(1)} m now (called at ${s.peak.toFixed(1)} m), until ${when(ctx, rev.end)}`,
    rev.peak > was.peak ? 'warn' : 'info',
  );

  // riding it out, and now past her limit (she wasn't before): call her again
  const again = Object.entries(s.choices ?? {})
    .filter(([, c]) => c === 'ride')
    .map(([id]) => ctx.store.get(id, CREW_KEY))
    .filter((c): c is Crew => !!c && inPlay(ctx, c) && !c.onshore && !c.shelter)
    .filter(
      (c) => !(vesselOf(ctx, c).stationary && (vesselOf(ctx, c).kind === 'wtiv' || vesselOf(ctx, c).kind === 'tpj')),
    )
    .filter((c) => rev.peak >= survivalHs(ctx, c) && was.peak < survivalHs(ctx, c));

  if (!again.length || rev.start == null || rev.end == null) return false;
  B.stormCall = {
    start: rev.start,
    end: rev.end,
    peak: rev.peak,
    choices: Object.fromEntries(again.map((c) => [c.id, 'in' as const])),
    revised: true,
  };
  note(
    ctx,
    `storm revised: Hs ${rev.peak.toFixed(1)} m, past the limit of ${again.map((c) => vesselOf(ctx, c).name).join(', ')} riding it out. Your call`,
    'bad',
  );
  ctx.events.emit('storm', B.stormCall);

  return true;
}

function stormDefault(ctx: SimContext, crew: Crew, peak: number): 'in' | 'ride' {
  const a = vesselOf(ctx, crew),
    lim = survivalHs(ctx, crew);

  if ((a.kind === 'wtiv' || a.kind === 'tpj') && a.stationary) return 'ride';

  if (a.alongside) return 'in';

  return peak >= lim ? 'in' : 'ride';
}

/** A vessel come on hire since the storm was called, with it still to pass: on the call if you have yet to answer it,
 *  else she does as its default would have had her (in, if it passes her limit), and you are told. */
export function joinStorm(ctx: SimContext, crew: Crew): void {
  const B = books(ctx),
    S = ctx.content.rules.storm,
    s = B.storms.at(-1);

  if (!s || crew.onshore || crew.shelter || ctx.t >= lastEnd(s) + S.clear_h) return;

  const peak = s.revisions?.at(-1)?.peak ?? s.peak;

  if (B.stormCall) {
    B.stormCall.choices[crew.id] ??= stormDefault(ctx, crew, B.stormCall.peak);

    return;
  }

  if (s.answeredAt == null || s.choices?.[crew.id]) return;

  const c = stormDefault(ctx, crew, peak);
  s.choices = { ...s.choices, [crew.id]: c };

  if (c !== 'in') return;

  crew.shelter = { until: lastEnd(s) + S.clear_h };
  note(
    ctx,
    `on hire with the storm to come (Hs ${peak.toFixed(1)} m, past her ${survivalHs(ctx, crew)} m): in to port until ${when(ctx, crew.shelter.until)}`,
    'info',
    crew.id,
  );
}

/** Your answer: those sent in break off (keeping what is done) and shelter until the storm has passed. */
export function answerStorm(ctx: SimContext): void {
  const B = books(ctx),
    call = B.stormCall;

  if (!call) return;

  const until = call.end + ctx.content.rules.storm.clear_h,
    rec = B.storms.at(-1);

  if (rec) {
    // what was answered, for the storm's logbook
    rec.choices = { ...rec.choices, ...call.choices };
    rec.answeredAt ??= ctx.t;
  }

  let n = 0;

  for (const [id, c] of Object.entries(call.choices)) {
    const crew = ctx.store.get(id, CREW_KEY);

    if (!crew || c !== 'in') continue;
    n++;

    for (const f of ctx.store.resource(FAULTS)) if (f.by === id) f.by = null;
    crew.shelter = { until };

    // Anvil with a pile in the gripper finishes it; anyone else breaks off now, keeping what is done
    const st = crew.plan[crew.i],
      a = vesselOf(ctx, crew);

    if (crew.role === 'fiv' && ['upend', 'watch', 'soft', 'drive', 'finish'].includes(st?.id ?? '')) {
      crew.shelterAfter = true;
      continue;
    }

    if (a.stationary) {
      // jacked up: the load on her hook goes on first, then she jacks down
      const mid = crew.state === 'working' && st?.kind === 'work' && st.act === 'lift';
      crew.plan = [...(mid ? [st] : []), jackStep('down', site(ctx, crew.task?.site) ?? null)];
      crew.i = 0;
      crew.state = mid ? 'working' : 'ready';
      crew.committed = true;

      if (mid) note(ctx, `${lower(st.label)} first, then down and in`, 'info', crew.id);
      continue;
    }

    interrupt(ctx, crew);
  }

  const t = tow(ctx);

  if (['out', 'waiting', 'in', 'moored'].includes(t.mode) && call.peak >= ctx.content.rules.storm.survival_hs.barge)
    towBack(ctx, true);
  note(ctx, `storm call answered: ${n} in to port, the rest ride it out`, 'info');
  B.stormCall = null;
}

/** A storm mooring in the harbour for a vessel without a berth: hers, else the free one that fits her best. */
function harbourMooring(ctx: SimContext, crew: Crew): { x: number; z: number; r: number } | null {
  if (ctx.homeBerth(crew.id)) return null;

  const B = books(ctx),
    M = ctx.map.moorings;

  if (B.mooringBy.length !== M.length) B.mooringBy = M.map(() => null);
  const mine = B.mooringBy.indexOf(crew.id);

  if (mine >= 0) return M[mine];

  const swing = ctx.cls(vesselOf(ctx, crew)).hull * 0.9 + 13 * 2 + 10,
    free = M.map((m, i) => ({ m, i })).filter((x) => !B.mooringBy[x.i]);

  const pick =
    free.filter((x) => x.m.r >= swing * 0.9).sort((p, q) => p.m.r - q.m.r)[0] ?? free.sort((p, q) => q.m.r - p.m.r)[0];

  if (pick) B.mooringBy[pick.i] = crew.id;

  return pick?.m ?? null;
}

function releaseMooring(ctx: SimContext, crew: Crew): void {
  const B = books(ctx);
  B.mooringBy = B.mooringBy.map((x) => (x === crew.id ? null : x));
}

/** Before her role plans: in port until the storm has passed (a plan guard). */
function shelterGuard(ctx: SimContext, crew: Crew): boolean {
  if (crew.shelter && ctx.t >= crew.shelter.until) {
    crew.shelter = null;
    crew.shelterAfter = false;
    releaseMooring(ctx, crew);
    note(ctx, 'the storm has passed: back to work', 'info', crew.id);
  }

  if (!(crew.shelter && !crew.shelterAfter && ctx.t < crew.shelter.until)) return false;

  const a = vesselOf(ctx, crew),
    berth = ctx.homeBerth(crew.id),
    until = when(ctx, crew.shelter.until);

  if (berth) {
    // alongside at her own berth
    if (a.alongside) {
      crew.why = `sheltering alongside until ${until}`;
      crew.state = 'idle';
      standby(ctx, crew, 'alongside');

      return true;
    }

    crew.plan = [dockStep(ctx, crew, 'Run for shelter', { short: 'to port · storm', limit: null })]; // (no transit limit: she runs for shelter)
    crew.state = 'ready';

    return true;
  }

  const m = harbourMooring(ctx, crew);

  if (m) {
    // no berth: at anchor inside the harbour
    if ((a.anchor && dist(a.anchor, m) < 200) || dist(a.pos, m) < 60) {
      if (!a.anchor) {
        a.path = null;
        a.v = 0;
        a.hold = 1e9;
        letGo(ctx, a, { scope: 2, extra: 10 });
        note(ctx, 'anchored inside the harbour, out of the storm', 'info', crew.id);
      }

      crew.why = `sheltering in the harbour, at anchor, until ${until}`;
      crew.state = 'idle';

      return true;
    }

    crew.plan = [
      sailStep(ctx, crew, { x: m.x, z: m.z }, 'Into the harbour for shelter', {
        short: 'to the harbour · storm',
        mooring: true,
        limit: null,
      }),
    ];
    crew.state = 'ready';

    return true;
  }

  const home = ctx.map.anchorage(a.kind); // the harbour full: the anchorage off it

  if (dist(a.pos, home) < 300) {
    crew.why = `sheltering off the harbour until ${until} (no room inside)`;
    crew.state = 'idle';
    a.hold = 1e9;

    if (!a.anchor && canAnchor(ctx, a)) letGo(ctx, a);

    return true;
  }

  crew.plan = [
    sailStep(ctx, crew, home, 'To the anchorage off the harbour', { short: 'to the anchorage · storm', limit: null }),
  ];
  crew.state = 'ready';

  return true;
}

/** What a crew broken off her job (the storm call) settles: the load on the hook back to the quay, the curtain hose
 *  left as it is, gear in, the pile in hand dropped, a cable not yet pulled in taken back aboard, one being laid cut
 *  and its end buoyed. */
function onInterrupt(ctx: SimContext, crew: Crew): void {
  const a = vesselOf(ctx, crew),
    cur = crew.plan[crew.i];

  unpickLoad(ctx, cur);

  const hose = crew.task?.hose;

  if (hose) {
    const h = piling(ctx).hoses.find((x) => x.id === hose);

    if (h) h.recovering = false;
  }

  a.surveying = false;
  a.tool = null;
  a.dumping = false;
  a.pipe = 0;

  if (piling(ctx).job && crew.role === 'fiv') piling(ctx).job = null;

  if (crew.task?.cable) {
    const c = cable(ctx, crew.task.cable);

    if (c && c.state === 'none' && !c.export && !c.pulledA) c.laid = 0;

    if (c && c.state === 'none' && !c.export && c.pulledA)
      note(
        ctx,
        `the cable ${siteReq(ctx, parentOf(c)).name}–${siteReq(ctx, childOf(c)).name} cut and its end buoyed, to be taken up again`,
        'info',
        crew.id,
      );
  }
}

export function registerStormHooks(ctx: SimContext): void {
  ctx.reg.hooks.planGuards.push(shelterGuard);
  ctx.reg.hooks.interrupt.push(onInterrupt);
}
