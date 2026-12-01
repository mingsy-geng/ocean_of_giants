// The Chief Engineer's drafts (the Drawing Board's Auto tool; Harbour mode's helper): a layout for a goal you
// pick, or strings and an export route for the turbines you placed. They are starting points to edit, not answers:
// each goal leans one way and pays for it the others.
import type { ChartPoint, DevelopDef } from '../content';
import { found } from '../../../kernel';
import {
  addString,
  emptyDesign,
  exportRoute,
  issues,
  modelOf,
  setModel,
  setRing,
  type Design,
  type DesignTurbine,
} from './design';
import { inLane, inRadar, inZone, segDistance, segmentsCross, trawlAt, type Zone } from './zone';

export type AutoGoal = 'cheapest' | 'energy' | 'kindest';

export const AUTO_GOALS: readonly AutoGoal[] = ['cheapest', 'energy', 'kindest'];

/** Rows across the prevailing south-westerly (they run north-west to south-east). */
const ROW_DEG = 150;

/** Grid points over the zone: `along` metres apart in a row, rows `across` apart, rotated to `deg`. */
function grid(zone: Zone, along: number, across: number, deg: number, stagger: boolean): ChartPoint[] {
  const a = (deg * Math.PI) / 180,
    ux = Math.sin(a),
    uz = -Math.cos(a),
    vx = -uz,
    vz = ux,
    R = Math.hypot(zone.def.half_w, zone.def.half_h),
    pts: ChartPoint[] = [],
    edge = 300;

  for (let j = -Math.ceil(R / across); j <= Math.ceil(R / across); j++)
    for (let i = -Math.ceil(R / along); i <= Math.ceil(R / along); i++) {
      const s = i * along + (stagger && j % 2 ? along / 2 : 0),
        p = { x: s * ux + j * across * vx, z: s * uz + j * across * vz };

      if (Math.abs(p.x) <= zone.def.half_w - edge && Math.abs(p.z) <= zone.def.half_h - edge) pts.push(p);
    }

  return pts;
}

/** The fishing corridor the kind draft leaves: along the rows, through the Mackerel Bank's heart. */
interface Corridor {
  a: ChartPoint;
  b: ChartPoint;
  half_w: number;
}

function bankCorridor(D: DevelopDef): Corridor {
  const bank = D.zone.fishing.trawl[0],
    a = (ROW_DEG * Math.PI) / 180,
    ux = Math.sin(a),
    uz = -Math.cos(a),
    L = 14000;

  return { a: { x: bank.x - ux * L, z: bank.z - uz * L }, b: { x: bank.x + ux * L, z: bank.z + uz * L }, half_w: 650 };
}

/** A whole draft for a goal. */
export function autoDraft(D: DevelopDef, zone: Zone, goal: AutoGoal): Design {
  const base = emptyDesign(D),
    tall = D.turbines.find((t) => !t.proven) ?? found(D.turbines.at(-1), 'a turbine model'),
    proven = modelOf(D, base);

  let d: Design =
    goal === 'kindest' ? setModel(D, base, tall.id, tall.hub_max) : setModel(D, base, proven.id, proven.hub);

  const m = modelOf(D, d),
    count = Math.floor(D.zone.capacity_mw / m.rated + 1e-6),
    sp = { cheapest: [6, 5], energy: [7, 6], kindest: [8.5, 7] }[goal];

  const corridor = goal === 'kindest' ? bankCorridor(D) : null,
    stives = D.zone.views[0];

  const ok = (p: ChartPoint) =>
    inZone(zone, p) &&
    (goal === 'cheapest' || !inLane(zone, p)) &&
    (goal !== 'kindest' || !inRadar(zone, p)) &&
    (!corridor || segDistance(p, corridor.a, corridor.b) > corridor.half_w + 150);

  // where each goal wants the farm: near the shore and the landfall (cheap), the windward edge (energy), far from
  // the town and off the bank (kind)
  const want = (p: ChartPoint) => {
    const town = Math.hypot(p.x - stives.x, p.z - stives.z);

    if (goal === 'cheapest') return Math.hypot(p.x - D.zone.landfall.x, p.z - D.zone.landfall.z);

    // the most energy: out to the zone's edges, where fewer turbines stand in each other's wakes
    if (goal === 'energy') return -Math.hypot(p.x / zone.def.half_w, p.z / zone.def.half_h) * 10000;

    return -town + trawlAt(zone, p) * 4000;
  };

  const pts = grid(zone, sp[0] * m.D, sp[1] * m.D, ROW_DEG, goal !== 'cheapest')
    .filter(ok)
    .sort((a, b) => want(a) - want(b))
    .slice(0, count);

  const turbines: DesignTurbine[] = pts.map((p, i) => ({ id: `T${i + 1}`, x: Math.round(p.x), z: Math.round(p.z) }));

  const cx = turbines.reduce((a, t) => a + t.x, 0) / Math.max(1, turbines.length),
    cz = turbines.reduce((a, t) => a + t.z, 0) / Math.max(1, turbines.length);

  // the substation at the farm's heart, between rows
  d = { ...d, turbines, next: turbines.length + 1, oss: { x: Math.round(cx + 300), z: Math.round(cz + 200) } };
  d = autoStrings(D, d, goal === 'kindest');
  d = { ...d, exportVia: autoExport(D, d) };

  if (corridor) d = { ...d, giveBack: [{ id: `G${d.next}`, kind: 'fishing', ...corridor }], next: d.next + 1 };

  return d;
}

/** Strings for the turbines placed: swept round the substation, each a chain outward; rings between neighbours. */
export function autoStrings(D: DevelopDef, d: Design, rings: boolean): Design {
  const m = modelOf(D, d),
    o = d.oss,
    ang = (t: DesignTurbine) => Math.atan2(t.z - o.z, t.x - o.x);

  const sorted = [...d.turbines].sort((a, b) => ang(a) - ang(b)),
    nStrings = Math.ceil(sorted.length / m.per_string);

  // start the sweep at the widest gap between neighbours, so no string straddles it
  let start = 0,
    gap = -1;

  for (let i = 0; i < sorted.length; i++) {
    const a = ang(sorted[i]),
      b = ang(sorted[(i + 1) % sorted.length]) + (i + 1 === sorted.length ? Math.PI * 2 : 0);

    if (b - a > gap) {
      gap = b - a;
      start = (i + 1) % sorted.length;
    }
  }

  const ring = [...sorted.slice(start), ...sorted.slice(0, start)];
  let out: Design = { ...d, strings: [] };

  for (let k = 0; k < nStrings; k++) {
    const chunk = ring.slice(k * m.per_string, (k + 1) * m.per_string);

    const chain = chainOf(o, chunk);

    out = addString(
      out,
      chain.map((t) => t.id),
    );
  }

  // rings between neighbouring strings, where the closing link crosses nothing
  if (rings)
    for (let k = 0; k + 1 < out.strings.length; k += 2) {
      const before = crossings(D, out),
        tried = setRing(out, out.strings[k].id, out.strings[k + 1].id);

      if (crossings(D, tried) === before) out = tried;
    }

  return out;
}

/**
 * A string through these turbines from the substation: the nearest first, then each time the
 * nearest left, then untangled (2-opt: two links that cross are swapped for two that don't, the run between them
 * reversed) until no link crosses another. By distance from the substation alone, a string zigzagged across itself.
 */
function chainOf(o: ChartPoint, ts: readonly DesignTurbine[]): DesignTurbine[] {
  const left = [...ts],
    path: DesignTurbine[] = [];

  let at: ChartPoint = o;

  while (left.length) {
    let best = 0;

    for (let i = 1; i < left.length; i++)
      if (Math.hypot(left[i].x - at.x, left[i].z - at.z) < Math.hypot(left[best].x - at.x, left[best].z - at.z))
        best = i;
    const [next] = left.splice(best, 1);

    path.push(next);
    at = next;
  }

  // (the substation is the path's fixed start: point 0)
  const pt = (i: number): ChartPoint => (i === 0 ? o : path[i - 1]);

  for (let pass = 0, swapped = true; swapped && pass < 50; pass++) {
    swapped = false;

    for (let i = 0; i + 2 < path.length; i++)
      for (let j = i + 2; j < path.length; j++)
        if (segmentsCross(pt(i), pt(i + 1), pt(j), pt(j + 1))) {
          path.splice(i, j - i, ...path.slice(i, j).reverse());
          swapped = true;
        }
  }

  return path;
}

const crossings = (D: DevelopDef, d: Design) => issues(D, d).filter((i) => i.kind === 'cross').length;

/** An export route round the reef (on the side away from the wreck), else straight in. */
export function autoExport(D: DevelopDef, d: Design): ChartPoint[] {
  const reef = D.zone.reef,
    end = exportRoute(D, { ...d, exportVia: [] }),
    a = end[0],
    b = end[1];

  if (segDistance(reef, a, b) > reef.sd * 1.4) return [];

  const L = Math.hypot(b.x - a.x, b.z - a.z),
    px = -(b.z - a.z) / L,
    pz = (b.x - a.x) / L,
    w = D.zone.wreck;

  const side = (s: number) => ({ x: reef.x + px * s * reef.sd * 1.7, z: reef.z + pz * s * reef.sd * 1.7 });
  const away = [side(1), side(-1)].sort((p, q) => Math.hypot(q.x - w.x, q.z - w.z) - Math.hypot(p.x - w.x, p.z - w.z));

  return [{ x: Math.round(away[0].x), z: Math.round(away[0].z) }];
}
