// The two clocks: the scour hole on a bare pile (late rock costs more; a deep hole forces a design check
// before the turbine) and an unburied cable's exposure (fishing gear or an anchor can snag it; a guard vessel cuts the
// risk). And riding out a storm at anchor: she can drag, and a dragged anchor over a cable cuts it.
import type { SimContext, SimSystem } from '../../../../libs/maritime/context';
import type { Cable, Crew } from '../../../../libs/maritime/components';
import { childOf } from '../../../../libs/maritime/components';
import { crews, vesselOf, wx } from '../../../../libs/maritime/jobs/engine';
import { dropNotice, note, notice, when } from '../../../../libs/maritime/journal';
import { allCables, books, charge, dist, siteReq, turbineSites } from '../helpers';
import { found } from '../../../../kernel';

export function cableDamaged(ctx: SimContext, c: Cable, why: string): void {
  const C = ctx.content.rules.clocks,
    B = books(ctx);

  c.state = 'damaged';
  c.laid = 0;
  c.buried = 0;
  c.guard = false;
  c.guardAsked = false;
  c.repairUntil = ctx.t + C.cable_repair_wait_h;
  B.stats.cablesDamaged++;
  charge(ctx, 'damage', ctx.content.rules.costs.cable_repair);
  dropNotice(ctx, `exposed:${c.id}`);
  const child = siteReq(ctx, childOf(c)).name;
  note(
    ctx,
    `the exposed cable to ${child} was ${why}: €${(ctx.content.rules.costs.cable_repair / 1e6).toFixed(0)}M, and it must be laid again`,
    'bad',
  );
  notice(ctx, {
    key: `damaged:${c.id}`,
    kind: 'damage',
    advisor: 'fisher',
    text: `Cable to ${child} damaged (${why}). €3M; Spindle lays it again once spares arrive (${when(ctx, c.repairUntil)}).`,
  });
  ctx.events.emit('damage', { cable: c.id });
}

function dragged(ctx: SimContext, crew: Crew): void {
  books(ctx).stats.drags++;

  const a = vesselOf(ctx, crew),
    c = allCables(ctx).find((x) => x.build && x.state === 'laid' && x.pts.some((p) => dist(p, a.pos) < 700));

  note(ctx, `dragged her anchor in the storm${c ? ' across a cable' : ''}`, 'bad', crew.id);

  if (c) cableDamaged(ctx, c, `cut by ${a.name}'s dragging anchor`);
  else
    notice(ctx, {
      key: `drag:${crew.id}:${Math.floor(ctx.t)}`,
      kind: 'drag',
      text: `${a.name} dragged her anchor in the storm and re-anchored. No harm done this time.`,
    });
}

export const clocks: SimSystem = {
  id: 'construct.clocks',
  order: 130,
  enabled: (ctx) => !books(ctx).done,
  run(ctx, h) {
    const C = ctx.content.rules.clocks,
      w = wx(ctx),
      B = books(ctx),
      rand = ctx.rng('camp').next;

    for (const s of turbineSites(ctx)) {
      if (s.found < 1 || s.scour >= 1) continue;
      s.hole = Math.min(1, s.hole + (h / (C.scour_hole_days * 24)) * (w.hs > C.scour_storm_hs ? C.scour_storm_x : 1));

      if (s.hole >= 1 && !s.checked) {
        s.checked = true;
        s.checkUntil = ctx.t + C.design_check_h;
        charge(ctx, 'checks', ctx.content.rules.costs.design_check);
        B.stats.checks++;
        note(
          ctx,
          `the scour hole at ${s.name} is deep: an inspection and a ${C.design_check_h} h design check before the turbine`,
          'bad',
        );
        notice(ctx, {
          key: `check:${s.id}`,
          kind: 'scour',
          text: `Scour at ${s.name}: the bare pile has scoured. Rock goes in late (50% more), and a design check holds the turbine until ${when(ctx, s.checkUntil)}.`,
        });
      }
    }

    // riding out a storm at anchor: she can drag, and a dragged anchor over a cable cuts it
    const S = ctx.content.rules.storm;

    if (w.hs > S.drag_hs)
      for (const crew of crews(ctx)) if (vesselOf(ctx, crew).anchor && rand() < S.drag_per_h * h) dragged(ctx, crew);
    const costs = ctx.content.rules.costs;

    for (const c of allCables(ctx)) {
      if (!c.build) continue;

      if (c.state === 'laid') {
        if (c.guard) charge(ctx, 'guard', (costs.guard_day * h) / 24);

        if (ctx.t - found(c.exposedSince, `when cable ${c.id} was laid`) > 0.5 && !c.guardAsked) {
          c.guardAsked = true;
          const child = siteReq(ctx, childOf(c)).name;

          if (B.guardPolicy === 'always') {
            c.guard = true;
            note(ctx, `guard vessel on station over the cable to ${child} (your standing order)`, 'info');
          } else if (B.guardPolicy !== 'never')
            notice(ctx, {
              key: `exposed:${c.id}`,
              kind: 'exposed',
              advisor: 'fisher',
              cable: c.id,
              text: `Cable to ${child} lies exposed until Mole buries it. Fishing gear or an anchor can snag it.`,
              actions: [
                { id: 'guard', label: `Guard vessel €${costs.guard_day / 1000}k/day` },
                { id: 'accept', label: 'Accept the risk' },
                { id: 'always', label: 'Always guard' },
                { id: 'never', label: 'Never ask' },
              ],
            });
        }

        const p =
          ((C.cable_damage_per_day * h) / 24) *
          (w.hs > C.cable_storm_hs ? C.cable_storm_x : 1) *
          (c.guard ? C.guard_cut : 1);

        if (rand() < p) cableDamaged(ctx, c, 'snagged by fishing gear');
      }

      if (c.state === 'damaged' && ctx.t >= found(c.repairUntil, `cable ${c.id}'s spares`)) {
        c.state = 'none';
        c.laid = 0;
        c.buried = 0;
        note(ctx, `spares for the cable to ${siteReq(ctx, childOf(c)).name} on the quay: it can be laid again`, 'info');
      }
    }
  },
};
