// The turning farm's faults and the Ops desk: alarms on the commissioned turbines (0.018 a turbine-day), each sent to
// the nearest able vessel: a crew boat by day in Hs 1.5 or less, else Beacon in Hs 3 or less. The build's only:
// operations has its own (sim/operate/faults.ts, desk.ts).
import type { SimSystem } from '../../../../libs/maritime/context';
import type { Crew } from '../../../../libs/maritime/components';
import { crewByRole, crews, planNext, vesselOf, wx } from '../../../../libs/maritime/jobs/engine';
import { daylight, limitHs } from '../../../../libs/maritime/env/conditions';
import { hourOf, note, notice } from '../../../../libs/maritime/journal';
import { books, dist, siteReq, turbineSites } from '../helpers';
import { FAULTS, type Fault } from '../state';
import { stringBuried } from '../roles/service';
import { GRID as GRID_KEY } from '../../components';

const FAULT_KINDS = [
  'converter fault',
  'pitch system alarm',
  'yaw drive fault',
  'cooling pump trip',
  'gearbox oil sensor',
  'anemometer fault',
];

export const faults: SimSystem = {
  id: 'construct.faults',
  order: 140,
  enabled: (ctx) => !books(ctx).done,
  run(ctx, h) {
    const F = ctx.content.rules.faults,
      rand = ctx.rng('camp').next,
      sites = turbineSites(ctx);

    const turning = sites.filter((s) => s.live).length;

    if (turning && rand() < (F.per_turbine_day * turning * h) / 24) {
      const live = sites.filter((s) => s.live && !s.fault);
      const s = live[Math.floor(rand() * live.length)];

      if (s) {
        const B = books(ctx);

        const f: Fault = {
          id: `fault${B.stats.faults}`,
          site: s.id,
          kind: FAULT_KINDS[Math.floor(rand() * FAULT_KINDS.length)],
          hours: F.repair_h[0] + rand() * (F.repair_h[1] - F.repair_h[0]),
          t: ctx.t,
          by: null,
        };

        f.hours = Math.round(f.hours * 2) / 2;
        s.fault = f.id;
        ctx.store.resource(FAULTS).push(f);
        B.stats.faults++;
        note(ctx, `alarm at ${s.name}: ${f.kind}, the turbine has stopped (~${f.hours} h to fix)`, 'warn');
        notice(ctx, {
          key: `fault:${s.id}`,
          kind: 'fault',
          advisor: 'ops',
          text: `${s.name}: ${f.kind}. The Ops desk sends the nearest able vessel.`,
        });
      }
    }
  },
};

/** The Ops desk: each fault to the nearest able vessel. */
export const opsDesk: SimSystem = {
  id: 'construct.opsDesk',
  order: 150,
  enabled: (ctx) => !books(ctx).done,
  run(ctx) {
    const w = wx(ctx),
      day = daylight(hourOf(ctx), ctx.sun()) > 0.5,
      L = ctx.content.rules.limits,
      all = ctx.store.resource(FAULTS);

    for (const f of all) {
      if (f.by) continue;

      const free = (c: Crew | undefined): c is Crew =>
        !!c &&
        c.onHire &&
        !c.manual &&
        !c.shelter &&
        (c.plan.length === 0 || (c.state !== 'working' && !c.task)) &&
        !all.some((x) => x.by === c.id);

      const site = siteReq(ctx, f.site);

      const ctvs = crews(ctx).filter(
        (c) => c.role === 'ctv' && free(c) && day && w.hs <= limitHs(L.ctv_transfer, 'ctv_transfer'),
      );

      let pick = ctvs.sort((a, b) => dist(vesselOf(ctx, a).pos, site) - dist(vesselOf(ctx, b).pos, site))[0];
      const sov = crewByRole(ctx, 'sov');

      if (
        !pick &&
        free(sov) &&
        w.hs <= limitHs(L.w2w, 'w2w') &&
        !(
          ctx.store.resource(GRID_KEY).exportLive &&
          turbineSites(ctx).some((s) => s.stage === 6 && !s.live && stringBuried(ctx, s))
        )
      )
        pick = sov;

      if (!pick) continue;
      f.by = pick.id;
      note(ctx, `Ops desk: ${vesselOf(ctx, pick).name} to ${site.name} (${f.kind})`, 'auto');

      if (pick.state !== 'working') {
        vesselOf(ctx, pick).hold = 0;
        planNext(ctx, pick);
      }
    }
  },
};
