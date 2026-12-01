// Safety. The captains never take a transfer past their limit, and
// the game never lets the player make them; the pressure shows instead as near misses, in G+'s categories, each a
// chance on a risky moment:
//   transfer   a team put on or taken off within 10% of the boat's limit (the margin order transfers only to 90%)
//   late       a team picked up in the window's last hour, called back as the sea rose (the boat plan's floor)
//   rough      a crew boat's crossing in a rough sea: the team arrives seasick and works at 85%
//   ladder     marine growth on a ladder: it grows through the warm months; Beacon's gangway steps over it, and a
//              team told to cleans a fouled one (~90 min) before its work
// Each near miss goes in the safety log, and the crew chief speaks up. A run of them brings an incident: a
// technician hurt, the boat stood down for a day, the investigation's cost. A careful year has a few near misses
// and seldom an incident; a year pushed to every limit has many, and its incidents.

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';
import { NearKind } from '../content';
import { type SimContext } from '../../../libs/maritime/context';
import { type Crew } from '../../../libs/maritime/components';
import { note, notice } from '../../../libs/maritime/journal';
import { siteReq, turbineSites } from '../construct/helpers';
import { resource } from '../../../kernel';
import { desk } from './faults';
import { type Visit } from './state';
import { stream } from './draws';

export const NearMiss = Type.Object({
  t: Type.Number(),
  kind: NearKind,
  crew: Type.String(),
  site: Type.String(),
});

export type NearMiss = Static<typeof NearMiss>;

export const Incident = Type.Object({
  t: Type.Number(),
  crew: Type.String(),
  site: Type.String(),
  kind: NearKind,
});

export type Incident = Static<typeof Incident>;

export const Safety = Type.Object({
  log: Type.Array(NearMiss),
  incidents: Type.Array(Incident),
  growth: doc(
    Type.Record(Type.String(), Type.Number()),
    "Each turbine's ladder: its marine growth (0 clean, 1 thick).",
  ),
  downUntil: doc(
    Type.Record(Type.String(), Type.Number()),
    'A boat stood down after an incident, until when (by crew).',
  ),
  lastRemark: Type.Number(),
  stats: Type.Object({
    cleaned: Type.Number(),
    rough: Type.Number(),
    cost: Type.Number(),
    risky: Type.Number(),
  }),
});

export type Safety = Static<typeof Safety>;

export type SafetyReport = ReturnType<typeof safetyReport>;

/** (An older save has none: an empty log, clean ladders.) */
export const SAFETY = resource('safety', Safety, () => ({
  log: [],
  incidents: [],
  growth: {},
  downUntil: {},
  lastRemark: -1e9, // (plain data: a save keeps it)
  stats: { cleaned: 0, rough: 0, cost: 0, risky: 0 },
}));

export const safetyOf = (ctx: SimContext): Safety => ctx.store.resource(SAFETY);

const { rand } = stream('safety');

export function openSafety(ctx: SimContext): Safety {
  const growth: Record<string, number> = {};

  // (the year opens in October: the summer's growth on the ladders, not yet cleaned)
  for (const s of turbineSites(ctx)) growth[s.id] = 0.2 + 0.4 * rand(ctx);

  return {
    log: [],
    incidents: [],
    growth,
    downUntil: {},
    lastRemark: -1e9, // (plain data: a save keeps it)
    stats: { cleaned: 0, rough: 0, cost: 0, risky: 0 },
  };
}

/** Whether a boat is stood down after an incident. */
export const stoodDown = (ctx: SimContext, id: string): boolean => ctx.t < (safetyOf(ctx).downUntil[id] ?? -1);

const REMARK: Record<NearKind, (site: string, hs: number) => string> = {
  transfer: (s, hs) => `That transfer at ${s} in ${hs.toFixed(1)} m was closer than I'd like, boss.`,
  late: (s) => `We got the team off ${s} with the window closing behind us. Too close.`,
  rough: (s) => `Half the team were green by the time we reached ${s}. Nobody should start work like that.`,
  ladder: (s) => `The ladder at ${s} is thick with weed. One of the lads nearly went in.`,
};

/** A risky moment: maybe a near miss (logged, the crew chief speaks up), and maybe, after a run of them, an incident. */
function risky(ctx: SimContext, crew: Crew, v: Visit, kind: NearKind, chance: number): void {
  const Z = safetyOf(ctx),
    K = ctx.content.operations.safety,
    s = siteReq(ctx, v.site),
    hs = ctx.weather.at(ctx.t).hs;

  Z.stats.risky++;

  if (rand(ctx) >= chance) return;

  const recent = Z.log.filter((x) => ctx.t - x.t <= K.incident.window_days * 24).length;
  Z.log.push({ t: ctx.t, kind, crew: crew.id, site: s.id });
  note(ctx, `a near miss at ${s.name} (${kind})`, 'warn', crew.id);

  if (rand(ctx) < K.incident.per_near * (1 + recent / K.incident.run)) {
    incident(ctx, crew, v, kind);

    return;
  }

  if (ctx.t - Z.lastRemark < K.remark_h) return;
  Z.lastRemark = ctx.t;
  notice(ctx, {
    key: `near:${Math.floor(ctx.t)}`,
    kind: 'warn',
    advisor: 'ops',
    crew: crew.id,
    text: `The crew chief: "${REMARK[kind](s.name, hs)}" (${recent + 1} near miss${recent ? 'es' : ''} in ${K.incident.window_days} days)`,
  });
}

/** An incident: a technician hurt; the team brought back, the boat stood down, the investigation paid for. */
function incident(ctx: SimContext, crew: Crew, v: Visit, kind: NearKind): void {
  const Z = safetyOf(ctx),
    K = ctx.content.operations.safety.incident,
    s = siteReq(ctx, v.site);

  Z.incidents.push({ t: ctx.t, crew: crew.id, site: s.id, kind });
  Z.downUntil[crew.id] = ctx.t + K.stand_down_h;
  Z.stats.cost += K.cost_eur;
  v.recall = true;
  notice(ctx, {
    key: `incident:${Math.floor(ctx.t)}`,
    kind: 'fault',
    advisor: 'ops',
    crew: crew.id,
    text: `An incident at ${s.name}: a technician hurt (${kind}). The team is brought back, the boat stood down for ${K.stand_down_h} h, and the inspector will want to see the safety log.`,
  });
  note(ctx, `an incident at ${s.name}: a technician hurt`, 'bad', crew.id);
}

/** A transfer's risk: near the boat's limit (and, for a pick-up, called back as the sea rose). */
function transferRisk(ctx: SimContext, crew: Crew, v: Visit, lim: number, pick: boolean): void {
  const K = ctx.content.operations.safety,
    hs = ctx.weather.at(ctx.t).hs;

  if (pick && v.recall && hs >= 0.8 * lim) risky(ctx, crew, v, 'late', K.near.late);
  else if (hs >= K.margin * lim) risky(ctx, crew, v, 'transfer', K.near.transfer);
}

/**
 * A team put on its turbine: the transfer's risk; from a crew boat, the crossing's (a rough one leaves them seasick)
 * and the ladder's (cleaned first, if the desk says so). `lim` is the boat's limit now, `ctvLim` a crew boat's.
 */
export function onDrop(ctx: SimContext, crew: Crew, v: Visit, lim: number, ctvLim: number): void {
  const Z = safetyOf(ctx),
    K = ctx.content.operations.safety,
    hs = ctx.weather.at(ctx.t).hs;

  transferRisk(ctx, crew, v, lim, false);

  if (crew.role === 'sov') return; // (her gangway lands them on the platform: no crossing, no ladder)

  // (a steadier hull feels a sea less: the threshold scales with her limit)
  if (hs >= (K.rough_hs * lim) / ctvLim) {
    v.rough = true;
    Z.stats.rough++;
    risky(ctx, crew, v, 'rough', K.near.rough);
  }

  const g = Z.growth[v.site] ?? 0;

  if (desk(ctx).orders.ladders && g >= K.fouled / 2) {
    v.clean = K.clean_h;
    Z.growth[v.site] = 0;
    Z.stats.cleaned++;
  } else if (g >= K.fouled) risky(ctx, crew, v, 'ladder', K.near.ladder * g);
}

/** A team taken off: the transfer's risk (a late pick-up's, if called back as the sea rose). */
export const onPick = (ctx: SimContext, crew: Crew, v: Visit, lim: number): void =>
  transferRisk(ctx, crew, v, lim, true);

/** The ladders foul by the month (the warm months most), each substep. */
export function foul(ctx: SimContext, h: number): void {
  const Z = safetyOf(ctx),
    K = ctx.content.operations.safety,
    m = (ctx.calendar?.date(ctx.t).month ?? 1) - 1,
    d = (K.growth_day[m] * h) / 24;

  for (const id of Object.keys(Z.growth)) Z.growth[id] = Math.min(1, Z.growth[id] + d);
}

/** The team's pace on its work: seasick after a rough crossing; nothing done while it cleans the ladder. */
export function teamPace(ctx: SimContext, v: Visit, h: number): number {
  if (v.clean && v.clean > 0) {
    const used = Math.min(v.clean, h);
    v.clean -= used;

    return (h - used) / h;
  }

  return v.rough ? ctx.content.operations.safety.rough_eta : 1;
}

/** The safety log for the report card: near misses by kind, the incidents, the risky moments, the ladders. */
export function safetyReport(ctx: SimContext) {
  const Z = safetyOf(ctx),
    by: Record<NearKind, number> = { transfer: 0, late: 0, rough: 0, ladder: 0 };

  for (const x of Z.log) by[x.kind]++;

  const g = Object.values(Z.growth);

  return {
    near: Z.log.length,
    by,
    incidents: Z.incidents.map((x) => ({ ...x, site: siteReq(ctx, x.site).name })),
    risky: Z.stats.risky,
    rough: Z.stats.rough,
    cleaned: Z.stats.cleaned,
    cost: Z.stats.cost,
    fouled: g.filter((x) => x >= ctx.content.operations.safety.fouled).length,
    ladders: g.length,
  };
}
