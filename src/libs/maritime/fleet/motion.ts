// Vessels under way, as a system over Vessel components. Each follows her planned route by pure
// pursuit at her own speed and rate of turn, and keeps clear of the others. Every vessel near by is checked for the
// closest point of approach (CPA); if one would come inside both safety radii within 15 minutes, she searches a few
// courses and speeds (up to 70 degrees off, down to a crawl) for the one that clears everyone soonest at least cost,
// with the collision regulations (COLREGs) as a bias:
//   give-way (Rule 16)   the other on her starboard side (crossing, Rule 15), head-on (Rule 14, both give way),
//                        overtaking (Rule 13), or the other holding station: she acts early and prefers altering to
//                        starboard or easing off over turning to port
//   stand-on (Rule 17)   she keeps her course and speed until close quarters, then acts too
// Vessels holding station (jacked up, on DP) are obstacles to the rest. No course runs onto a bank, the breakwater or
// a structure (a probe ahead on the navigation grid). Headings: the bow points along (cos h, -sin h), x
// east, z south. Speeds: knots at real scale, run on the diorama's compressed distances (/ K), so a trip takes its
// real time.
import type { VesselClass } from '../schemas';
import type { SimContext } from '../context';
import { VESSEL, type P2, type Vessel } from '../components';
import { UKC, type NavNeeds } from './nav';
import { distToSegment, found, wrapAngle } from '../../../kernel';

const KN = 0.5144;

const DEG = Math.PI / 180;

/** s: how far ahead a CPA matters */
const HORIZON = 900;

/** Her top speed now (drawn m/s): a working speed if set, the survey speed on a line, eased in waves. */
export function vmax(ctx: SimContext, a: Vessel, c: VesselClass = ctx.cls(a)): number {
  return (
    ((a.slowKn ?? (a.surveying ? found(c.surveySpeed, `${a.id}'s survey speed`) : c.speed)) * a.speedK * KN) / ctx.K
  );
}

export function velocity(a: Vessel): P2 {
  return { x: Math.cos(a.heading) * a.v, z: -Math.sin(a.heading) * a.v };
}

/**
 * What a vessel needs to actually move through: her draft plus 0.3 m under the keel (plans keep the full clearance,
 * so small deviations don't count as grounding) and a third of her clearance from structures.
 */
export function limits(c: VesselClass): NavNeeds {
  return { draft: c.draft - UKC + 0.3, clearance: c.clearance * 0.35 };
}

/** Route a vessel to (x, z); returns false (and says why) if she has no way there. */
export function goTo(ctx: SimContext, a: Vessel, to: P2, note = ''): boolean {
  const c = ctx.cls(a);
  // under pilotage into the harbour: a tight track (the tugs hold her), a semi-sub deballasted to 11 m
  const v = a.piloted ? { draft: Math.min(c.draft, 11), clearance: c.clearance * 0.35 } : c;
  const path = ctx.nav.plan(a.pos, to, v);

  if (!path) {
    a.note = 'no route: too shallow or blocked';
    a.path = null;

    return false;
  }

  a.path = path;
  a.wp = 1;
  a.goal = { ...path[path.length - 1] };
  a.hold = 0;
  a.note = note;
  a.state = 'underway';

  return true;
}

/** Advance every vessel by dt game seconds, in substeps short enough for the avoidance to act. */
export function moveFleet(ctx: SimContext, dt: number, onStep?: (a: Vessel, before: P2) => void): void {
  if (dt <= 0) return;
  const steps = Math.min(240, Math.max(1, Math.ceil(dt / 5)));
  const h = dt / steps;
  const agents = ctx.store.all(VESSEL);

  for (let s = 0; s < steps; s++) {
    for (const a of agents) {
      const before = { x: a.pos.x, z: a.pos.z };
      step(ctx, agents, a, h);
      onStep?.(a, before);
    }
  }
}

function step(ctx: SimContext, agents: readonly Vessel[], a: Vessel, dt: number): void {
  const c = ctx.cls(a);

  if (a.stationary || a.hidden) {
    a.v = 0;

    return;
  }

  if (a.hold > 0) {
    a.hold -= dt;
    a.v = Math.max(0, a.v - ((c.accel * KN) / ctx.K / 60) * dt * 4);

    return;
  }

  if (!a.path) {
    a.v = Math.max(0, a.v - ((c.accel * KN) / ctx.K / 60) * dt);
    move(ctx, a, c, dt);

    return;
  }

  // pure pursuit on the current leg, looking ahead ~1.5 minutes of travel (at least 3 hull radii)
  const look = Math.max(3 * c.radius, a.v * 90);
  let wp = a.path[a.wp];

  // Skip ahead only to a waypoint in plain sight, her hull clear of every structure on the way (a detour's corner is
  // kept, and so is the turn round a breakwater's head), but never asking more than the route's legs were drawn with
  // (the planner's clearance and its 20 m margin: from a waypoint, the next always counts as in sight). A waypoint she
  // is on, or has gone past on her way in, is passed whatever she sees (a vessel parked by the next leg since: she
  // would come back round for it for ever); never before she reaches it, so a corner is still kept.
  const drawn = (a.piloted ? limits(c).clearance : c.clearance) + 20,
    sight = { ...limits(c), clearance: Math.min(drawn, Math.max(limits(c).clearance, c.hull)) };

  while (a.wp < a.path.length - 1) {
    const d = Math.hypot(wp.x - a.pos.x, wp.z - a.pos.z),
      prev = a.path[a.wp - 1],
      past = !!prev && (a.pos.x - wp.x) * (wp.x - prev.x) + (a.pos.z - wp.z) * (wp.z - prev.z) > 0;

    if (d >= 30 && !past && (d >= look || !ctx.nav.lineFree(a.pos, a.path[a.wp + 1], sight))) break;
    wp = a.path[++a.wp];
  }

  const goal = found(a.goal, `where ${a.id} is bound`),
    toGoal = Math.hypot(goal.x - a.pos.x, goal.z - a.pos.z);

  if (a.wp === a.path.length - 1 && toGoal < Math.max(6, c.radius * 0.3)) {
    arrive(ctx, a);

    return;
  }

  let want = Math.atan2(-(wp.z - a.pos.z), wp.x - a.pos.x);
  // slow down to arrive: brake over the stopping distance, never below a steerage crawl
  const top = vmax(ctx, a, c);
  let vWant = top;
  const brake = (a.v * a.v) / (2 * ((c.accel * KN) / ctx.K / 60));

  if (a.wp === a.path.length - 1 && toGoal < brake * 1.4 + c.radius)
    vWant = Math.max(top * 0.12, (top * toGoal) / (brake * 1.4 + c.radius));

  // the goal off the bow and close: slow enough to turn inside it (else she circles it for ever)
  if (a.wp === a.path.length - 1 && Math.abs(wrapAngle(want - a.heading)) > 0.6)
    vWant = Math.min(vWant, Math.max(top * 0.08, toGoal * c.rot * DEG * 0.5));

  // a vessel brought in by the harbour's pilot and tugs follows her track at a crawl; the others keep clear of her
  if (a.piloted) vWant = Math.min(vWant, (5 * KN) / ctx.K);
  const threats = a.piloted ? [] : findThreats(ctx, agents, a, c, want, vWant);
  a.avoid = threats.length ? threats[0].b.id : null;
  [want, vWant] = chooseCourse(ctx, a, c, want, vWant, threats);

  // rate of turn and acceleration limits
  const dh = wrapAngle(want - a.heading),
    rot = c.rot * DEG * dt;

  a.heading = wrapAngle(a.heading + Math.max(-rot, Math.min(rot, dh)));

  const dv = vWant * (Math.abs(dh) > 1.2 ? 0.5 : 1) - a.v,
    acc = ((c.accel * KN) / ctx.K / 60) * dt;

  a.v += Math.max(-acc * 2, Math.min(acc, dv));
  move(ctx, a, c, dt);

  if (!a.path) return; // (a replan from a blocked move can find no way)

  // well off the route (after giving way): plan again from here
  const prev = a.path[Math.max(0, a.wp - 1)],
    next = a.path[a.wp];

  if (distToSegment(a.pos, prev, next) > 350 && !a.avoid) goTo(ctx, a, found(a.goal, `where ${a.id} is bound`), a.note);
}

function move(ctx: SimContext, a: Vessel, c: VesselClass, dt: number): void {
  const nx = a.pos.x + Math.cos(a.heading) * a.v * dt,
    nz = a.pos.z - Math.sin(a.heading) * a.v * dt;

  // never steam into a structure or aground: stop short, and after a minute of that plan a new way from here
  const nav = ctx.nav,
    lim = limits(c);

  if (a.ignore && Math.hypot(a.pos.x - a.ignore.x, a.pos.z - a.ignore.z) > c.hull + c.clearance) a.ignore = null;
  // Two ways out of a cell the grid calls too close to a structure (a pile can go in right beside a vessel): the pile
  // she is working at herself doesn't count, and moving away from the nearest structure is always allowed. A vessel
  // held up against a structure for over two minutes may slide along it (no closer than she is).
  const slide = a.blocked > 120 ? 0.5 : 0;

  const ok = () =>
    nav.freeAt(nx, nz, lim) ||
    (nav.depthOk(nx, nz, lim) &&
      ((a.ignore && nav.structDist(nx, nz, a.ignore) >= lim.clearance) ||
        nav.structDist(nx, nz) > nav.structDist(a.pos.x, a.pos.z) - slide));

  if (a.v > 0 && !ok()) {
    a.v *= 0.3;
    a.blocked = a.blocked + dt;

    if (a.blocked > 60 && !a.replanned && a.goal) {
      a.replanned = true;
      goTo(ctx, a, a.goal, a.note);
    } // plan a new way, once; then she may slide

    if (a.blocked > 600) {
      a.blocked = 0;
      a.replanned = false;
    }

    return;
  }

  a.blocked = 0;
  a.replanned = false;
  a.pos.x = nx;
  a.pos.z = nz;
}

function arrive(ctx: SimContext, a: Vessel): void {
  a.path = null;
  a.v *= 0.5;
  a.state = 'arrived';
  fireArrival(ctx, a);
}

/** Her arrival action: it stays set until another replaces it. */
export function fireArrival(ctx: SimContext, a: Vessel): void {
  if (a.arrive) ctx.reg.arrivals.require(a.arrive.kind)(ctx, a, a.arrive);
}

interface Threat {
  b: Vessel;
  vb: P2;
  giveWay: boolean;
  tcpa: number;
  dist: number;
}

/** Vessels that will come too close if this one holds her intended course (h, v): each with this vessel's role. */
function findThreats(
  ctx: SimContext,
  agents: readonly Vessel[],
  a: Vessel,
  c: VesselClass,
  h: number,
  v: number,
): Threat[] {
  const out: Threat[] = [],
    vx = Math.cos(h) * v,
    vz = -Math.sin(h) * v;

  const fx = Math.cos(a.heading),
    fz = -Math.sin(a.heading),
    sx = Math.sin(a.heading),
    sz = Math.cos(a.heading);

  const dock = a.dockTo ? ctx.map.berths[a.dockTo] : null;
  const berthing = !!dock && Math.hypot(a.pos.x - dock.x, a.pos.z - dock.z) < 500;
  // on her last leg to a goal against another's hull: coming alongside her (a crew boat to a vessel at sea)
  const goal = a.path && a.wp === a.path.length - 1 ? a.goal : null;

  for (const b of agents) {
    if (b === a || b.hidden) continue;
    const bc = ctx.cls(b);

    const rx = b.pos.x - a.pos.x,
      rz = b.pos.z - a.pos.z,
      dist = Math.hypot(rx, rz);

    // coming alongside at a quay where others lie: she berths beside them, keeping only her hull's length clear
    if (berthing && b.alongside && dist > c.hull + bc.hull) continue;

    if (dist > 3000) continue;
    // (held by a step but moved by it, a barge towed in or a tug round a curtain ring, she is under way: a held
    // vessel's way soon dies off without it)
    const still = b.stationary || b.v < 0.05;

    // the vessel she is coming alongside, at rest: she closes with her, as at a quay
    if (goal && still && Math.hypot(goal.x - b.pos.x, goal.z - b.pos.z) < c.hull + bc.hull + 20) continue;
    const vb = still ? { x: 0, z: 0 } : velocity(b);

    const wx = vb.x - vx,
      wz = vb.z - vz,
      w2 = wx * wx + wz * wz;

    const tcpa = w2 > 1e-9 ? -(rx * wx + rz * wz) / w2 : Infinity;
    const dcpa = Number.isFinite(tcpa) ? Math.hypot(rx + wx * tcpa, rz + wz * tcpa) : dist;

    const R = c.radius + bc.radius + 40,
      touching = dist < c.hull + bc.hull + 8;

    if (!touching && !(tcpa > 0 && tcpa < HORIZON && dcpa < R && dcpa < dist - 10)) continue;
    // bearing of b from a's bow (positive to starboard); a's bearing from b's bow (her aspect)
    const brg = Math.atan2(rx * sx + rz * sz, rx * fx + rz * fz) / DEG;

    const bfx = Math.cos(b.heading),
      bfz = -Math.sin(b.heading),
      bsx = Math.sin(b.heading),
      bsz = Math.cos(b.heading);

    const aspect = Math.atan2(-rx * bsx - rz * bsz, -rx * bfx - rz * bfz) / DEG;

    const giveWay =
      still ||
      (Math.abs(brg) < 12 && Math.abs(aspect) < 12) ||
      (brg > 0 && brg < 112.5) ||
      (Math.abs(brg) < 22.5 && Math.abs(aspect) > 112.5 && a.v > b.v);

    // the stand-on vessel holds on until close quarters
    if (!giveWay && !touching && (tcpa > HORIZON * 0.3 || dcpa > R * 0.6)) continue;
    out.push({ b, vb, giveWay, tcpa: Math.min(tcpa, HORIZON), dist });
  }

  return out.sort((p, q) => p.tcpa - q.tcpa);
}

/**
 * The course and speed to steer: the intended one if it is clear, else the cheapest of a few alternatives. Cost: how
 * far off the intended course and how slow, plus the risk (time to a close encounter) with every threat, plus a turn to
 * port while giving way; anything running onto a bank or a structure is out.
 */
function chooseCourse(
  ctx: SimContext,
  a: Vessel,
  c: VesselClass,
  want: number,
  vWant: number,
  threats: Threat[],
): [number, number] {
  // the water just ahead must be usable (a hard limit); further ahead, a blocked course only costs more
  const lim = limits(c),
    far = Math.max(c.hull * 2, a.v * 60),
    close = c.hull + a.v * 10;

  const at = (h: number, d: number) => ctx.nav.freeAt(a.pos.x + Math.cos(h) * d, a.pos.z - Math.sin(h) * d, lim);
  const clear = (h: number) => at(h, close);

  if (!threats.length && clear(want) && at(want, far)) return [want, vWant];
  const giveWay = threats.some((t) => t.giveWay);

  let best: [number, number] = [want, vWant * 0.4],
    bestCost = Infinity;

  for (const dh of [0, -10, 10, -20, 20, -35, 35, -50, 50, -70, 70, -95, 95, -130, 130, 180]) {
    const h = want + dh * DEG;

    if (!clear(h)) continue;

    for (const sf of [1, 0.6, 0.3, 0.05]) {
      const vx = Math.cos(h) * vWant * sf,
        vz = -Math.sin(h) * vWant * sf;

      let risk = 0;

      for (const t of threats) {
        const R = c.hull + ctx.cls(t.b).hull + (t.giveWay ? 45 : 20);
        const ttc = timeToContact(t.b.pos.x - a.pos.x, t.b.pos.z - a.pos.z, t.vb.x - vx, t.vb.z - vz, R);

        if (ttc < 30) risk += 20;
        else if (ttc < HORIZON) risk += 3 * (1 - ttc / HORIZON) ** 2;
      }

      const cost =
        Math.abs(dh) / 70 + (1 - sf) * 0.9 + risk + (giveWay && dh > 0 ? (0.5 * dh) / 70 : 0) + (at(h, far) ? 0 : 2);

      if (cost < bestCost) {
        bestCost = cost;
        best = [h, vWant * sf];
      }
    }
  }

  return best;
}

/** Time until two discs of combined radius R touch (Infinity if never; 0 if already touching and closing). */
function timeToContact(rx: number, rz: number, wx: number, wz: number, R: number): number {
  const c = rx * rx + rz * rz - R * R,
    b = rx * wx + rz * wz,
    a = wx * wx + wz * wz;

  if (c < 0) return b < 0 ? 0 : Infinity;

  if (a < 1e-12 || b >= 0) return Infinity;
  const disc = b * b - a * c;

  if (disc < 0) return Infinity;

  return (-b - Math.sqrt(disc)) / a;
}
