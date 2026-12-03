// Atlas's jacket barge and its tug: out of the harbour with its piece to moor by Atlas, the last hop in
// beside her a slow scripted tow (the collision rules would keep the two apart), back empty to fetch the next piece
// from the yard (off the map: tow_load_h there and back), home in a storm. It follows Atlas's job.
import type { ArrivalHandler, SimContext, SimSystem } from '../../../../libs/maritime/context';
import {
  TOW,
  VESSEL,
  type P2,
  type Pose,
  type Site,
  type Tow,
  type Vessel,
} from '../../../../libs/maritime/components';
import { within } from '../../../../libs/maritime/env/conditions';
import { crewByRole, wx } from '../../../../libs/maritime/jobs/engine';
import { fireArrival } from '../../../../libs/maritime/fleet/motion';
import { sail } from '../../../../libs/maritime/fleet/sailing';
import { note } from '../../../../libs/maritime/journal';
import { books, dist, headingOf, jacketOf, outward, siteReq, stations, turbineSites, unit } from '../helpers';
import { found } from '../../../../kernel';

const TOW_ID = 'tow';

export const tow = (ctx: SimContext): Tow => ctx.store.req(TOW_ID, TOW);

export const towVessel = (ctx: SimContext): Vessel => ctx.store.req(TOW_ID, VESSEL);

/** Where the barge moors beside Atlas at a site. */
export const moorOf = (s: { x: number; z: number }): Pose => ({ x: s.x - 125, z: s.z + 55, heading: -Math.PI / 2 });

/** The barge's home: the feeder barge's berth. */
function home(ctx: SimContext): P2 {
  const berth = ctx.content.fleet.roster.find((v) => v.role === 'barge')?.start.berth;
  const b = ctx.map.berths[berth ?? ''];

  return { x: b.x, z: b.z };
}

/** The next piece the barge should fetch from the yard: in Atlas's order, the first not yet set nor aboard. */
function nextPiece(ctx: SimContext): Tow['piece'] {
  const at = crewByRole(ctx, 'sscv'),
    order = [...stations(ctx), ...turbineSites(ctx).filter((s) => s.jacket)];

  const atSite = at?.task?.site,
    job = atSite ? order.find((x) => x.id === atSite) : null;

  const want = [
    ...(at?.queue ?? []).map((id) => order.find((x) => x.id === id)).filter((x): x is Site => !!x),
    ...(job ? [job] : []),
    ...order,
  ];

  for (const s of want) {
    if (!jacketOf(s).set) return { site: s.id, kind: 'jacket' };

    if (s.station && !s.topside) return { site: s.id, kind: 'topside' };
  }

  return null;
}

/** A storm called that passes the barge's limit, and not yet passed (as last forecast): she stays in the harbour,
 *  whoever is riding it out out there. */
function stormKeepsIn(ctx: SimContext): boolean {
  const S = ctx.content.rules.storm;

  return books(ctx).storms.some((s) => {
    const r = s.revisions?.at(-1),
      end = r ? (r.end ?? s.end) : s.end;

    return (r?.peak ?? s.peak) >= S.survival_hs.barge && ctx.t >= (s.t ?? s.start) && ctx.t < end + S.clear_h;
  });
}

/** Out of the harbour behind its tug with its piece, to wait off the site for Atlas. */
export function towOut(ctx: SimContext, s: Site, redirect = false): void {
  const t = tow(ctx),
    a = towVessel(ctx),
    o = outward(s);

  if (!within(ctx.content.rules.limits.tow, wx(ctx)) || stormKeepsIn(ctx)) return;
  t.bestD = null;
  t.bestT = ctx.t;
  const off = { x: s.x + o.x * 700 - o.z * 250, z: s.z + o.z * 700 + o.x * 250 };
  a.hidden = false;
  t.mode = 'out';
  t.site = s.id;
  a.hold = 0;
  sail(ctx, a, off, `towing the ${t.piece?.kind ?? 'jacket'} out to ${s.name}`);
  a.arrive = { kind: 'towWaiting' };

  if (!redirect) {
    note(
      ctx,
      `the barge leaves the harbour with the ${t.piece?.kind ?? 'jacket'} for ${s.name}`,
      'info',
      crewByRole(ctx, 'sscv')?.id ?? null,
    );
    ctx.events.emit('tow', 'go');
  }
}

/** The last hop in beside the crane vessel: a slow, controlled tow. */
function towIn(ctx: SimContext, s: Site): void {
  const t = tow(ctx),
    a = towVessel(ctx);

  t.mode = 'in';
  a.path = null;
  a.hold = 1e9;
  t.moor = moorOf(s);
  a.note = `towing the ${t.piece?.kind ?? 'jacket'} in to Atlas at ${s.name}`;
}

/** Back to the harbour: for the next piece, or out of a storm. (Already in it, off the map, she is home at once: sent
 *  in for a storm while Atlas had her piece on the hook, and Atlas has set it since.) */
export function towBack(ctx: SimContext, shelter = false): void {
  const t = tow(ctx),
    a = towVessel(ctx);

  if (a.hidden) {
    t.moor = null;
    towArrivals.towHome(ctx, a);

    return;
  }

  t.mode = 'back';
  a.hold = 0;
  t.moor = null;
  t.bestD = null;
  t.bestT = ctx.t;
  sail(ctx, a, home(ctx), shelter ? 'back to the harbour out of the storm' : 'back to the harbour for the next piece');

  if (shelter) ctx.events.emit('tow', 'stop');
  a.arrive = { kind: 'towHome' };
}

/** Atlas's work done: the barge home if it is moored out there. */
export function towHome(ctx: SimContext): void {
  if (tow(ctx).mode === 'moored') towBack(ctx);
}

export const towArrivals = {
  towWaiting(ctx, a) {
    tow(ctx).mode = 'waiting';
    a.hold = 1e9;
  },
  towHome(ctx, a) {
    const t = tow(ctx);
    a.hidden = true;
    a.hold = 1e9;

    if (t.cargo > 0)
      t.mode = 'port'; // sheltered with her piece aboard
    else {
      t.mode = 'loading';
      t.readyAt = ctx.t + ctx.content.rules.jackets.tow_load_h;
    }
  },
} satisfies Record<string, ArrivalHandler>;

export const towSystem: SimSystem = {
  id: 'construct.tow',
  order: 120,
  run(ctx, h) {
    const t = tow(ctx),
      a = towVessel(ctx),
      at = crewByRole(ctx, 'sscv'),
      js = at?.onHire && at.task?.site ? siteReq(ctx, at.task.site) : null;

    // the barge follows Atlas's job: out with the piece she needs next, in beside her once she is on station
    if (js && at && t.cargo > 0 && t.piece?.site === js.id && !at.shelter) {
      const onStation = ['tow', 'jacket', 'topside'].includes(at.plan[at.i]?.id ?? '');

      if (t.mode === 'port') towOut(ctx, js);
      else if (t.mode === 'waiting' && t.site === js.id && onStation) towIn(ctx, js);
      else if ((t.mode === 'waiting' || t.mode === 'moored') && t.site !== js.id) towOut(ctx, js, true);
    }

    if ((t.mode === 'out' || t.mode === 'back') && !a.hidden) {
      // stalled under tow: close enough is there
      const goal = a.goal ?? a.pos,
        d = dist(a.pos, goal);

      if (d < (t.bestD ?? Infinity) - 30) {
        t.bestD = d;
        t.bestT = ctx.t;
      }

      if (ctx.t - (t.bestT ?? ctx.t) > 1.5) {
        if (d < 450 || !a.path) {
          a.path = null;
          a.v = 0;
          fireArrival(ctx, a);
        } else {
          t.bestT = ctx.t;
          sail(ctx, a, goal, a.note);
        }
      }
    }

    if (t.mode === 'in') {
      const m = found(t.moor, "the tow's mooring"),
        d = dist(a.pos, m),
        step = ((3 * 0.5144) / ctx.K) * h * 3600; // 3 kn

      if (d <= step) {
        a.pos.x = m.x;
        a.pos.z = m.z;
        t.mode = 'moored';
        a.v = 0;
      } else {
        const u = unit(a.pos, m);
        a.pos.x += u.x * step;
        a.pos.z += u.z * step;
        a.v = (3 * 0.5144) / ctx.K;
      }

      const want = d > 60 ? headingOf(unit(a.pos, m)) : m.heading;
      a.heading += Math.atan2(Math.sin(want - a.heading), Math.cos(want - a.heading)) * Math.min(1, h / 0.1);
    }

    if (t.mode === 'loading' && ctx.t >= t.readyAt) {
      const p = nextPiece(ctx);
      t.mode = 'port';
      t.cargo = p ? 1 : 0;
      t.piece = p;
      t.site = null;

      if (p)
        note(
          ctx,
          `the barge is back from the yard with the ${siteReq(ctx, p.site).name} ${p.kind}`,
          'info',
          at?.id ?? null,
        );
    }
  },
};
