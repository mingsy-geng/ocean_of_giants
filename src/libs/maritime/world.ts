// The world's own systems, run every substep before the phase's: the clock and the forecast's
// issues, nacelles yawing, the wake solution, anchors, the fleet under way (a survey line painting the seabed as she
// goes), easing alongside, and marine life after the phase.
import type { SimContext, SimSystem } from './context';
import { CLOCK, FARM, SITE, VESSEL, WEATHER, WIND } from './components';
import { solve as solveWakesModel, flowDir, type WakeTurbine } from './env/wakes';
import { moveFleet } from './fleet/motion';
import { anchorsPre, anchorsStep } from './fleet/anchoring';
import type { Marine } from './env/marine';
import { found } from '../../kernel';

const YAW_RATE = 0.5; // deg/s, a nacelle's yaw drive

/** Wakes follow the wind and the farm: solve again when the wind, a turning nacelle or a turbine's state changes. */
export function solveWakes(ctx: SimContext): void {
  const w = ctx.windNow(),
    target = Math.PI - (w.from * Math.PI) / 180;

  const sites = ctx.store.all(SITE).filter((s) => !s.station);

  let turning = 0,
    on = '';

  for (const s of sites) {
    s.run = !!s.live && !s.fault && !s.stopped;
    on += s.run ? '1' : '0';
    const yaw = s.run ? found(s.yaw, `${s.id}'s yaw`) : 0;
    s.yawOffset = s.run ? Math.atan2(Math.sin(target - yaw), Math.cos(target - yaw)) : 0;
    turning += Math.abs(s.yawOffset);
  }

  const o = ctx.wakeOpts,
    wind = ctx.store.resource(WIND),
    F = ctx.store.resource(FARM);

  const k = `${Math.round(w.from)}:${(Math.round(w.hub * 4) / 4).toFixed(2)}:${wind.stability}:${o.model}:${o.dirSigma}:${turning.toFixed(1)}:${on}`;

  if (k === F.wakeKey) return;
  F.wakeKey = k;

  const ts: (WakeTurbine & { site: (typeof sites)[number] })[] = sites.map((s) => ({
    x: s.x,
    z: s.z,
    live: !!s.run,
    yawOffset: found(s.yawOffset, `${s.id}'s yaw offset`),
    site: s,
  }));

  const sol = solveWakesModel(ts, { from: w.from, u: w.hub }, { ...o, stability: wind.stability });

  for (const t of ts) Object.assign(t.site, { u: t.u, ct: t.ct, p: t.p, ti: t.ti, tiEff: t.tiEff, rpm: t.rpm });
  Object.assign(F, sol);
  // what the turbines commissioned so far make (the whole farm is new: nothing ran before)
  F.old = 0;
  F.new = sites.reduce((a, s) => a + found(s.p, `${s.id}'s power`), 0);
}

export const worldSystems = (marine: Marine): SimSystem[] => [
  {
    id: 'clock',
    order: 0,
    run(ctx, dtH) {
      const C = ctx.store.resource(CLOCK),
        every = ctx.weather.f.issue_every_h;

      const before = Math.floor(C.t / every);
      C.t += dtH;

      if (Math.floor(C.t / every) !== before) ctx.store.resource(WEATHER).issued = ctx.weather.issueAt(C.t);
    },
  },
  {
    // nacelles in service yaw into the undisturbed wind (a slow drive: 0.5 deg/s); one being built faces the vessel
    id: 'turbines.yaw',
    order: 10,
    run(ctx, dtH) {
      const dt = dtH * 3600,
        target = Math.PI - (ctx.store.resource(WIND).from * Math.PI) / 180,
        build = ctx.scenario.farm.buildYaw;

      for (const s of ctx.store.all(SITE)) {
        if (s.station) continue;
        const want = s.live ? target : build;

        const yaw = found(s.yaw, `${s.id}'s yaw`),
          d = Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw)),
          m = ((YAW_RATE * Math.PI) / 180) * dt;

        s.yaw = yaw + Math.max(-m, Math.min(m, d));
      }
    },
  },
  { id: 'wakes', order: 20, run: (ctx) => solveWakes(ctx) },
  { id: 'anchors.pre', order: 30, run: (ctx) => anchorsPre(ctx) },
  {
    id: 'fleet.motion',
    order: 40,
    run(ctx, dtH) {
      // a survey line paints the seabed as she goes
      moveFleet(ctx, dtH * 3600, (a, prev) => {
        if (a.surveying && (a.pos.x !== prev.x || a.pos.z !== prev.z))
          ctx.survey.paintSegment(prev, a.pos, ctx.survey.swathAt(a.pos.x, a.pos.z) / 2);
      });
    },
  },
  { id: 'anchors.step', order: 50, run: (ctx, dtH) => anchorsStep(ctx, dtH) },
  {
    // alongside: eased onto the berth (a tug's work)
    id: 'fleet.alongside',
    order: 60,
    run(ctx, dtH) {
      const k = Math.min(1, dtH / 0.15);

      for (const a of ctx.store.all(VESSEL)) {
        const b = a.alongside ? ctx.map.berths[a.alongside] : null;

        if (!b || a.path) continue;
        a.v = 0;
        a.heading += Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading)) * k;
        a.pos.x += (b.x - a.pos.x) * k;
        a.pos.z += (b.z - a.pos.z) * k;
      }
    },
  },
  { id: 'marine', order: 300, run: (_ctx, dtH) => marine.update(dtH) },
];

export { flowDir };
