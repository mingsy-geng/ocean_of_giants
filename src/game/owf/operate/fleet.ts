// The fleet as the year's choice. Swift and Tern are the
// farm's own crew boats; Beacon (the SOV) and Petrel (a SWATH crew boat, steadier in a sea) are chartered by the
// season, winter and summer. A change takes effect after the charter's notice (a month for Beacon, two weeks for
// Petrel): the plan for a season is the plan when its first day comes, or the notice after a change, whichever is
// later. Off charter, a boat finishes her run (her teams fetched), goes in to port and leaves; on it, she comes
// back to her berth and goes to work. Her day rate runs while she is chartered (the crews' books).

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';
import { type SimContext, type SimSystem } from '../../../libs/maritime/context';
import { CREW, VESSEL, type Crew } from '../../../libs/maritime/components';
import { note, notice } from '../../../libs/maritime/journal';
import { newVessel } from '../session/build';
import { makeCrew } from '../construct/plugin';
import { planNext } from '../../../libs/maritime/jobs/engine';
import { resource } from '../../../kernel';
import { desk } from './faults';
import { operating } from '../session/phase';
import { ops } from './books';
import { foul } from './safety';

export const CharterSeason = Type.Union([Type.Literal('winter'), Type.Literal('summer')]);

export type CharterSeason = Static<typeof CharterSeason>;

export const Charters = Type.Object({
  plan: doc(
    Type.Record(Type.String(), Type.Record(CharterSeason, Type.Boolean())),
    "Each charter's plan, by roster id: on in winter, on in summer.",
  ),
  lock: doc(
    Type.Record(Type.String(), Type.Number()),
    'No change takes effect before this (the notice after the last change), by id.',
  ),
  leaving: doc(Type.Record(Type.String(), Type.Boolean()), 'Going off charter: her run finished, then in to port.'),
  days: doc(Type.Record(Type.String(), Type.Number()), 'Days chartered this year, by id.'),
});

export type Charters = Static<typeof Charters>;

/** (An older save has none: no charters to change, the fleet as it was.) */
export const CHARTERS = resource('charters', Charters, () => ({ plan: {}, lock: {}, leaving: {}, days: {} }));

export const chartersOf = (ctx: SimContext): Charters => ctx.store.resource(CHARTERS);

/** The season at game time t (winter: its months round the year's end). */
export function charterSeason(ctx: SimContext, t = ctx.t): CharterSeason {
  const [a, b] = ctx.content.operations.charters.winter,
    m = ctx.calendar?.date(t).month ?? 1;

  return m >= a || m <= b ? 'winter' : 'summer';
}

export function openCharters(ctx: SimContext): Charters {
  const V = ctx.content.operations.charters.vessels,
    plan: Charters['plan'] = {};

  for (const [id, v] of Object.entries(V)) plan[id] = { ...v.plan, ...ctx.scenario.charters?.[id] };

  return { plan, lock: {}, leaving: {}, days: {} };
}

/** Petrel, lying hidden at her berth until a charter brings her on (her crew off hire). */
export function swathBoat(ctx: SimContext): void {
  const K = ctx.content.operations.charters.swath,
    b = ctx.map.berths[K.berth],
    S = ctx.store;

  if (S.get(K.id, VESSEL)) return;
  const a = newVessel({ id: K.id, name: K.name, class: K.class, role: 'ctv', start: { berth: K.berth } }, b, 0);

  Object.assign(a, { alongside: b.id, pos: { x: b.x, z: b.z }, heading: b.heading, state: 'alongside', hold: 1e9 });
  a.hidden = true;
  S.set(S.spawn(K.id), VESSEL, a);
  S.set(K.id, CREW, Object.assign(makeCrew(ctx, K.id), { onHire: false }));
}

/** Change a season's charter: it takes effect after the charter's notice. */
export function setCharter(ctx: SimContext, id: string, season: CharterSeason, on: boolean): void {
  const C = chartersOf(ctx),
    V = ctx.content.operations.charters.vessels[id];

  if (!V || C.plan[id][season] === on) return;
  C.plan[id][season] = on;
  C.lock[id] = ctx.t + V.notice_days * 24;
}

/** Whether a boat is going off charter (the desk plans her no new run). */
export const leaving = (ctx: SimContext, id: string): boolean => !!chartersOf(ctx).leaving[id];

/** When a charter's plan for now takes effect: now, or once the notice after a change has run. */
export const charterFrom = (ctx: SimContext, id: string): number => Math.max(ctx.t, chartersOf(ctx).lock[id] ?? 0);

const nameOf = (ctx: SimContext, id: string) => ctx.store.get(id, VESSEL)?.name ?? id;

/** A boat comes on charter: back at her berth, to work. */
function onCharter(ctx: SimContext, c: Crew): void {
  const a = ctx.store.req(c.id, VESSEL);

  Object.assign(c, { onHire: true, finished: false, state: 'idle', plan: [], i: 0 });
  a.hidden = false;
  chartersOf(ctx).leaving[c.id] = false;
  note(ctx, `${a.name} on charter`, 'info', c.id);
  planNext(ctx, c);
}

/** Her run done and her teams aboard, in port: off charter, gone. */
function offCharter(ctx: SimContext, c: Crew): boolean {
  const D = desk(ctx),
    a = ctx.store.req(c.id, VESSEL);

  if (D.runs[c.id] || D.visits.some((v) => v.crew === c.id) || !a.alongside || c.plan.length > c.i) return false;

  Object.assign(c, { onHire: false, plan: [], i: 0, state: 'idle' });
  a.hidden = true;
  chartersOf(ctx).leaving[c.id] = false;
  note(ctx, `${a.name}'s charter ends: she leaves port`, 'info', c.id);

  return true;
}

/** The charters each substep: on and off by the season and the plan, after the notice; the days counted. */
export function charters(ctx: SimContext, h: number): void {
  const C = chartersOf(ctx);

  for (const id of Object.keys(C.plan)) {
    const c = ctx.store.get(id, CREW);

    if (!c) continue;

    if (c.onHire) C.days[id] = (C.days[id] ?? 0) + h / 24;

    if (ctx.t < (C.lock[id] ?? 0)) continue;
    const want = C.plan[id][charterSeason(ctx)];

    if (want && !c.onHire) onCharter(ctx, c);
    else if (want && C.leaving[id]) C.leaving[id] = false;
    else if (!want && c.onHire && !C.leaving[id]) {
      C.leaving[id] = true;
      notice(ctx, {
        key: `charter:${id}:${Math.floor(ctx.t)}`,
        kind: 'info',
        advisor: 'ops',
        text: `${nameOf(ctx, id)}'s charter ends: she finishes her run, brings her teams in and leaves.`,
      });
    }

    if (C.leaving[id] && c.onHire) offCharter(ctx, c);
  }
}

/** The charters and the ladders' growth, each substep. */
export const opsFleet: SimSystem = {
  id: 'operate.fleet',
  order: 148,
  enabled: operating,
  run(ctx, h) {
    if (ops(ctx).done) return;
    charters(ctx, h);
    foul(ctx, h);
  },
};
