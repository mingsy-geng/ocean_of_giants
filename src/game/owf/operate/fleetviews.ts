// The fleet's charters as the season board shows them: each charter's plan by season, whether
// she is on charter now (or going off it), when a change takes effect, her day rate and the days she has been paid.
import type { SimContext } from '../../../libs/maritime/context';
import { CREW, VESSEL } from '../../../libs/maritime/components';
import { charterFrom, charterSeason, chartersOf, type CharterSeason } from './fleet';
import { limitHs } from '../../../libs/maritime/env/conditions';

export interface CharterRow {
  id: string;
  name: string;
  plan: Record<CharterSeason, boolean>;
  on: boolean;
  leaving: boolean;
  /** The notice after the last change (days), and when a change made now takes effect (its date). */
  noticeDays: number;
  from: string | null;
  dayRate: number;
  days: number;
  /** Her transfer limit by day (Hs, m). */
  hs: number;
}

export interface FleetView {
  season: CharterSeason;
  rows: CharterRow[];
}

export function fleetView(ctx: SimContext): FleetView {
  const C = chartersOf(ctx),
    OP = ctx.content.operations,
    L = ctx.content.rules.limits;

  const rows = Object.keys(C.plan).map((id) => {
    const c = ctx.store.get(id, CREW),
      t = charterFrom(ctx, id);

    return {
      id,
      name: ctx.store.get(id, VESSEL)?.name ?? id,
      plan: { ...C.plan[id] },
      on: !!c?.onHire,
      leaving: !!C.leaving[id],
      noticeDays: OP.charters.vessels[id].notice_days,
      from: t > ctx.t + 1e-6 ? (ctx.calendar?.label(t) ?? null) : null,
      dayRate: ctx.content.rules.vessels[id]?.day_rate ?? 0,
      days: C.days[id] ?? 0,
      hs:
        id === OP.charters.swath.id
          ? OP.charters.swath.hs
          : id === 'sov'
            ? limitHs(L.w2w, 'w2w')
            : limitHs(L.ctv_transfer, 'ctv_transfer'),
    };
  });

  return { season: charterSeason(ctx), rows };
}
