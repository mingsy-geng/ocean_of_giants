// The world at the start of a scenario, from data: the farm's sites by the scenario's
// layout (hex rings round the OSS; the deepest on jackets), the substations, every cable still to lay (the array as a
// tree over the hex neighbours toward the OSS; the export cable in its lengths), the landfall's works, what was
// surveyed before the campaign, and the fleet where the roster puts it at 06:00 on Day 1. Spawned in the baselines' order
// (sites, substations, cables, vessels), so systems walk them as the recorded campaigns did.
import type { CustomFarm, RosterEntry } from '../content';
import type { SimContext } from '../../../libs/maritime/context';
import { drawRefusals } from '../construct/pack';
import {
  CABLE,
  SITE,
  TOW,
  VESSEL,
  type Cable,
  type P2,
  type Site,
  type Vessel,
} from '../../../libs/maritime/components';
import { axialToWorld, cellsWithin, hexDistance, hexKey, worldToAxial } from '../../../libs/maritime/env/hex';
import { found } from '../../../kernel';

const N6: [number, number][] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

/** A point the scenario names: the landfall, the HDD exit, a substation. */
function placeOf(ctx: SimContext, name: string): P2 {
  const m = ctx.map;

  switch (name) {
    case 'landfall':
      return { x: m.landfall.x, z: m.landfall.z };
    case 'hddExit':
      return m.hddExit;
    case 'rcs':
      return m.rcs;
    case 'oss':
      return m.oss;
    default:
      throw new Error(`unknown place '${name}'`);
  }
}

const polyLen = (pts: P2[]) =>
  pts.reduce((a, p, i) => a + (i ? Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0), 0);

/** A turbine site with nothing built on it yet. */
function newSite(ctx: SimContext, id: string, x: number, z: number, q?: number, r?: number): Site {
  return {
    id,
    name: id.replace(/-/g, '−'),
    q,
    r,
    x,
    z,
    future: true,
    build: true,
    found: 0,
    stage: 0,
    live: false,
    yaw: ctx.scenario.farm.buildYaw,
    u: 0,
    ct: 0,
    p: 0,
    scour: 0, // scour rock placed (0..1)
    hole: 0, // the scour hole on a bare pile (0..1): the clock
    busy: null,
    fault: null,
    stopped: null,
    checkUntil: 0,
    depth: ctx.bathy.depthAt(x, z, 1),
    cable: null,
  };
}

export function buildFarm(ctx: SimContext): void {
  const S = ctx.store,
    F = ctx.scenario.farm;

  // the player's own farm, from the Drawing Board's build pack
  if (F.layout === 'custom' && F.custom) {
    buildCustom(ctx, F.custom);

    return;
  }

  const sites: Site[] = [];

  for (const { q, r } of cellsWithin(ctx.rings)) {
    const id = hexKey(q, r);

    if (id === '0,0') continue;
    const { x, z } = axialToWorld(q, r, ctx.size);
    sites.push(newSite(ctx, id, x, z, q, r));
  }

  // the deepest are too deep and stiff for an XL monopile: jackets on four pin piles, set by the crane vessel
  for (const s of sites
    .slice()
    .sort((a, b) => b.depth - a.depth)
    .slice(0, F.jackets.deepest)) {
    s.jacket = true;
    s.jkt = { set: false, legs: 0, grouted: false };
  }

  for (const s of sites) S.set(S.spawn(s.id), SITE, s);

  buildStations(ctx);

  // array cables: a tree over the hex neighbours, each site to a neighbour one ring nearer the centre
  const centre = S.req(F.centre, SITE);
  const byKey = new Map(sites.map((s) => [s.id, s]));

  for (const s of sites) {
    const q = found(s.q, `the hex of ${s.id}`),
      r = found(s.r, `the hex of ${s.id}`),
      ring = hexDistance({ q, r }, { q: 0, r: 0 });

    let parent: Site | null = null;

    for (const [dq, dr] of N6) {
      const n = { q: q + dq, r: r + dr };

      if (hexDistance(n, { q: 0, r: 0 }) === ring - 1) {
        parent =
          hexKey(n.q, n.r) === '0,0'
            ? centre
            : found(byKey.get(hexKey(n.q, n.r)), `the site at hex ${hexKey(n.q, n.r)}`);
        break;
      }
    }

    const up = found(parent, `the site inward of ${s.id}`);

    S.set(S.spawn(`${s.id}>${up.id}`), CABLE, arrayCable(ctx, s, up));
    s.cable = `${s.id}>${up.id}`;
  }

  buildExports(ctx);
}

/** An array cable from a site to its parent (a site, or the OSS). */
/** An array cable from a site to its parent toward the OSS; `K`: the real km a drawn km stands for (a player's farm
 *  brings its own: CustomFarm's km_per_drawn_km). */
function arrayCable(ctx: SimContext, s: Site, p: Site, K = ctx.K): Cable {
  return {
    id: `${s.id}>${p.id}`,
    child: s.id,
    parent: p.id,
    pts: [
      { x: p.x, z: p.z },
      { x: s.x, z: s.z },
    ],
    state: 'none',
    laid: 0,
    buried: 0,
    live: false,
    build: true,
    km: (Math.hypot(s.x - p.x, s.z - p.z) / 1000) * K,
    busy: null,
    layFrom: 0,
    buryFrom: 0,
    exposedSince: null,
    guard: false,
  };
}

/** The player's farm: its sites, the stations, each string's cables in order, the export. */
function buildCustom(ctx: SimContext, F: CustomFarm): void {
  const S = ctx.store,
    taken = new Set<string>(['0,0']);

  // each turbine on its nearest free hex cell, for the views that draw the farm by cell (the chart, the farm strip)
  const cellOf = (x: number, z: number) => {
    const a = worldToAxial(x, z, ctx.size);

    let best = a,
      bd = Infinity;

    for (let dq = -3; dq <= 3; dq++)
      for (let dr = -3; dr <= 3; dr++) {
        const q = a.q + dq,
          r = a.r + dr,
          w = axialToWorld(q, r, ctx.size),
          d = Math.hypot(w.x - x, w.z - z);

        if (d < bd && !taken.has(hexKey(q, r))) {
          bd = d;
          best = { q, r };
        }
      }

    taken.add(hexKey(best.q, best.r));

    return best;
  };

  const sites = F.sites.map((c) => {
    const h = cellOf(c.x, c.z),
      s = newSite(ctx, c.id, c.x, c.z, h.q, h.r);

    s.ground = c.ground;
    s.cpt = c.surveyed;

    if (c.jacket) {
      s.jacket = true;
      s.jkt = { set: false, legs: 0, grouted: false };
    }

    return s;
  });

  drawRefusals(ctx, sites);

  for (const s of sites) S.set(S.spawn(s.id), SITE, s);
  buildStations(ctx);
  const byId = new Map(sites.map((s) => [s.id, s]));

  for (const c of F.cables) {
    const s = byId.get(c.child),
      p = byId.get(c.parent) ?? S.get(c.parent, SITE);

    if (!s || !p) continue;
    S.set(S.spawn(`${s.id}>${p.id}`), CABLE, arrayCable(ctx, s, p, F.km_per_drawn_km));
    s.cable = `${s.id}>${p.id}`;
  }

  buildExports(ctx);
}

/** The substations: a jacket on four pin piles (set, piled, grouted), then the topside; hooked up and commissioned. */
function buildStations(ctx: SimContext): void {
  const S = ctx.store;

  for (const st of ctx.scenario.stations) {
    const at = placeOf(ctx, st.at);
    S.set(S.spawn(st.id), SITE, {
      id: st.id,
      name: st.name,
      x: at.x,
      z: at.z,
      station: true,
      jacket: true,
      jkt: { set: false, legs: 0, grouted: false },
      topside: false,
      hooked: false,
      found: 0,
      scour: 1,
      hole: 0,
      busy: null,
      future: false,
      depth: ctx.bathy.depthAt(at.x, at.z, 1),
    });
  }
}

/** The export cable in its lengths, laid and ploughed in one pass; each end is pulled in (a: the first, b: the last). */
function buildExports(ctx: SimContext): void {
  const S = ctx.store,
    lengths = ctx.scenario.exports.map((e) =>
      routed(
        ctx,
        e.points.map((n) => placeOf(ctx, n)),
      ),
    );

  const drawn = lengths.reduce((a, pts) => a + polyLen(pts), 0),
    R = ctx.scenario.exportRoute;

  ctx.scenario.exports.forEach((e, i) => {
    const pts = lengths[i].map((p) => ({ x: p.x, z: p.z }));

    const c: Cable = {
      id: e.id,
      export: true,
      plough: true,
      pts,
      state: 'none',
      laid: 0,
      buried: 0,
      live: false,
      build: true,
      // the route the player drew is its real length; else the map's, at the campaign's scale
      km: R ? (R.km * polyLen(pts)) / drawn : (polyLen(pts) / 1000) * ctx.K,
      ends: { a: false, b: false },
      busy: null,
    };

    if (e.shoreEnd) c.shoreFrac = Math.hypot(pts[1].x - pts[0].x, pts[1].z - pts[0].z) / polyLen(pts); // under the beach
    S.set(S.spawn(c.id), CABLE, c);
  });
}

/** A length of the export with the player's bends that fall along it (ordered from its first point). */
function routed(ctx: SimContext, pts: P2[]): P2[] {
  const via = ctx.scenario.exportRoute?.via;

  if (!via?.length || pts.length < 2) return pts;

  const m = ctx.map,
    ax = m.landfall.x - m.oss.x,
    az = m.landfall.z - m.oss.z,
    L2 = ax * ax + az * az,
    t = (p: P2) => ((p.x - m.oss.x) * ax + (p.z - m.oss.z) * az) / L2;

  const t0 = t(pts[pts.length - 2]),
    t1 = t(pts[pts.length - 1]),
    lo = Math.min(t0, t1),
    hi = Math.max(t0, t1),
    mine = via.filter((p) => t(p) > lo && t(p) < hi).sort((p, q) => (t1 > t0 ? t(p) - t(q) : t(q) - t(p)));

  // the bends go into the length's last leg (the offshore one: between the HDD exit or the RCS and the next point)
  return [...pts.slice(0, -1), ...mine, pts[pts.length - 1]];
}

/** What was mapped before the campaign: the harbour, its channel and the HDD's nearshore. The rest is fog. */
export function surveyedAtStart(ctx: SimContext): void {
  const m = ctx.map;

  for (const s of m.def.surveyedAtStart) {
    if ('portPath' in s)
      ctx.survey.paintPath(
        s.portPath.map(([lx, lz]) => m.portToWorld(lx, lz)),
        s.w,
      );
    else if ('portDisc' in s) ctx.survey.paintDisc(m.portToWorld(s.portDisc[0], s.portDisc[1]), s.r);
    else
      ctx.survey.paintPath(
        [
          { x: m.landfall.x, z: m.landfall.z },
          { x: m.hddExit.x, z: m.hddExit.z },
        ],
        s.w,
      );
  }
}

export function newVessel(e: RosterEntry, pos: P2, heading: number): Vessel {
  const v: Vessel = {
    id: e.id,
    name: e.name,
    kind: e.class,
    role: e.role,
    pos: { ...pos },
    heading,
    v: 0,
    path: null,
    wp: 0,
    goal: null,
    hold: 0,
    stationary: false,
    hidden: false,
    onshore: false,
    surveying: false,
    state: 'idle',
    note: '',
    avoid: null,
    alongside: null,
    dockTo: null,
    piloted: false,
    ignore: null,
    blocked: 0,
    replanned: false,
    speedK: 1,
    anchor: null,
    arrive: null,
    working: false,
  };

  if (e.jack != null) v.jack = e.jack;

  return v;
}

/**
 * The fleet at 06:00 on Day 1: in port alongside their berths (yours off hire, the harbour's contractors, the feeder
 * barge, the crew boats); off the map to the east until they mobilise (the TP jack-up, the crane vessel, the rock
 * and trenching vessels); the export cable layer at her factory; the landfall crew onshore; Atlas's barge hidden.
 */
export function buildFleet(ctx: SimContext): void {
  // a mod loaded with the game (`?mods=`) registers first and may have put its roster vessel in already
  for (const e of ctx.content.fleet.roster) if (!ctx.store.exists(e.id)) spawnVessel(ctx, e);
}

/** One roster entry's vessel, in the store (the fleet's at the start; a mod's, any time). */
export function spawnVessel(ctx: SimContext, e: RosterEntry): Vessel {
  const m = ctx.map,
    S = ctx.store;

  const st = e.start;
  let a: Vessel;

  if (st.berth) {
    const b = m.berths[st.berth];
    a = newVessel(e, b, e.heading ?? 0);
    a.alongside = b.id;
    a.pos = { x: b.x, z: b.z };
    a.heading = b.heading;
    a.state = 'alongside';
    a.hold = 1e9;
  } else if (st.offMap === 'east') {
    a = newVessel(e, { x: m.eastEntryX, z: st.z ?? 0 }, e.heading ?? Math.PI);
    a.hidden = true;
  } else if (st.place === 'factory') {
    a = newVessel(e, m.factory, e.heading ?? Math.PI);
    a.hidden = !!st.hidden;
  } else if (st.place === 'landfall') {
    a = newVessel(e, { x: m.landfall.x, z: m.landfall.z }, e.heading ?? m.landfall.yaw);
    a.onshore = true;
    a.stationary = true;
    a.state = 'onshore';
  } else if (st.port) {
    a = newVessel(e, m.portToWorld(st.port[0], st.port[1]), m.quayYaw + (st.yawFromQuay ?? 0));
    a.hidden = !!st.hidden;
  } else throw new Error(`vessel '${e.id}' has no start place`);

  if (e.attachedTo) a.attached = e.attachedTo;
  S.set(S.spawn(e.id), VESSEL, a);

  if (e.role === 'tow')
    S.set(e.id, TOW, {
      mode: 'loading',
      cargo: 0,
      readyAt: 0,
      site: null,
      piece: null,
      moor: null,
      bestD: null,
      bestT: null,
    });

  return a;
}
