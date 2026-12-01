// The Drawing Board's design: the player's own farm, turbine by turbine and cable by cable.
// It is plain data, saved with the game and kept as blueprints. The edits here are
// pure: each returns a new design (the ledger compares the two for its deltas). Nothing is forbidden but the zone's
// edge (and, after consent, the envelope: consent.ts); everything else has a price the ledger shows.

import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../../kernel/schema';
import { distToSegment } from '../../../kernel/math';
import { ChartPoint } from '../content';
import { type DevelopDef, type TurbineDef } from '../content';
import { inZone, segmentsCross, type Zone } from './zone';

export const DesignTurbine = Type.Composite([
  ChartPoint,
  Type.Object({
    id: Type.String(),
  }),
]);

export type DesignTurbine = Static<typeof DesignTurbine>;

/** A string: turbine ids from the substation outward. `ringTo`: the string whose far end this one's closes onto. */
export const CableString = Type.Object(
  {
    id: Type.String(),
    ids: Type.Array(Type.String()),
    ringTo: Type.Union([Type.String(), Type.Null()]),
  },
  {
    description:
      "A string: turbine ids from the substation outward. `ringTo`: the string whose far end this one's closes onto.",
  },
);

export type CableString = Static<typeof CableString>;

export const GiveBackKind = Type.Union([Type.Literal('fishing'), Type.Literal('shipping'), Type.Literal('birds')]);

export type GiveBackKind = Static<typeof GiveBackKind>;

/** A corridor kept clear: a fishing lane, a shipping buffer, a bird hotspot. */
export const GiveBack = Type.Object(
  {
    id: Type.String(),
    kind: GiveBackKind,
    a: ChartPoint,
    b: ChartPoint,
    half_w: Type.Number(),
  },
  { description: 'A corridor kept clear: a fishing lane, a shipping buffer, a bird hotspot.' },
);

export type GiveBack = Static<typeof GiveBack>;

export const Design = Type.Object({
  model: Type.String(),
  hub: Type.Number(),
  turbines: Type.Array(DesignTurbine),
  oss: ChartPoint,
  strings: Type.Array(CableString),
  exportVia: doc(
    Type.Array(ChartPoint),
    'The export cable from the substation to the landfall: its bends (the ends are implied).',
  ),
  giveBack: Type.Array(GiveBack),
  next: doc(Type.Number(), 'The next id to hand out.'),
});

export type Design = Static<typeof Design>;

export const DesignIssue = Type.Object({
  kind: Type.Union([
    Type.Literal('over'),
    Type.Literal('cross'),
    Type.Literal('unstrung'),
    Type.Literal('close'),
    Type.Literal('capacity'),
    Type.Literal('corridor'),
    Type.Literal('model'),
  ]),
  text: Type.String(),
  at: Type.Union([ChartPoint, Type.Null()]),
});

export type DesignIssue = Static<typeof DesignIssue>;

export function modelOf(D: DevelopDef, d: Design): TurbineDef {
  return D.turbines.find((t) => t.id === d.model) ?? D.turbines[1];
}

/** An empty design: the proven 15 MW at its hub, the substation at the zone's centre, the export straight in. */
export function emptyDesign(D: DevelopDef): Design {
  const m = D.turbines.find((t) => t.proven && t.rated === 15) ?? D.turbines[0];

  return {
    model: m.id,
    hub: m.hub,
    turbines: [],
    oss: { x: 0, z: 2000 },
    strings: [],
    exportVia: [],
    giveBack: [],
    next: 1,
  };
}

const byId = (d: Design) => new Map(d.turbines.map((t) => [t.id, t]));

/** The export cable's whole route: the substation, its bends, the landfall. */
export function exportRoute(D: DevelopDef, d: Design): ChartPoint[] {
  return [d.oss, ...d.exportVia, { x: D.zone.landfall.x, z: D.zone.landfall.z }];
}

/** A string's cable as points: the substation, then its turbines in order (and its ring's far end, if closed). */
export function stringRoute(d: Design, s: CableString): ChartPoint[] {
  const T = byId(d),
    pts: ChartPoint[] = [d.oss];

  for (const id of s.ids) {
    const t = T.get(id);

    if (t) pts.push(t);
  }

  return pts;
}

/** The ring's closing link (this string's last turbine to the other's), if there is one. */
export function ringLink(d: Design, s: CableString): [ChartPoint, ChartPoint] | null {
  if (!s.ringTo || !s.ids.length) return null;

  const o = d.strings.find((x) => x.id === s.ringTo),
    T = byId(d);

  const a = T.get(s.ids.at(-1) ?? ''),
    b = o && T.get(o.ids.at(-1) ?? '');

  return a && b ? [a, b] : null;
}

export const polyLength = (pts: readonly ChartPoint[]): number =>
  pts.reduce((a, p, i) => a + (i ? Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0), 0);

// ---- the edits ----

/** Place a turbine (inside the zone). */
export function addTurbine(zone: Zone, d: Design, p: ChartPoint): Design {
  if (!inZone(zone, p)) return d;

  return { ...d, turbines: [...d.turbines, { id: `T${d.next}`, x: p.x, z: p.z }], next: d.next + 1 };
}

/** A row: turbines from a to b at `spacing` metres (the first at a). */
export function addRow(zone: Zone, d: Design, a: ChartPoint, b: ChartPoint, spacing: number): Design {
  const L = Math.hypot(b.x - a.x, b.z - a.z),
    n = Math.max(1, Math.floor(L / spacing + 1e-6) + 1);

  let out = d;

  for (let k = 0; k < n; k++) {
    const f = n === 1 ? 0 : (k * spacing) / L;
    out = addTurbine(zone, out, { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f });
  }

  return out;
}

/** Fill a rectangle (two corners) at a spacing along and across a heading (deg; 0 = rows run north-south). */
export function fillArea(
  zone: Zone,
  d: Design,
  a: ChartPoint,
  b: ChartPoint,
  along: number,
  across: number,
  stagger: boolean,
): Design {
  let out = d;

  const x0 = Math.min(a.x, b.x),
    x1 = Math.max(a.x, b.x),
    z0 = Math.min(a.z, b.z),
    z1 = Math.max(a.z, b.z);

  let row = 0;

  for (let z = z0; z <= z1 + 1e-6; z += along, row++)
    for (let x = x0 + (stagger && row % 2 ? across / 2 : 0); x <= x1 + 1e-6; x += across)
      out = addTurbine(zone, out, { x, z });

  return out;
}

/** Remove turbines (and take them out of their strings). */
export function removeTurbines(d: Design, ids: readonly string[]): Design {
  const gone = new Set(ids);

  return {
    ...d,
    turbines: d.turbines.filter((t) => !gone.has(t.id)),
    strings: pruneRings(
      d.strings.map((s) => ({ ...s, ids: s.ids.filter((i) => !gone.has(i)) })).filter((s) => s.ids.length),
    ),
  };
}

/** A ring to a string that is gone (emptied, taken over) is no ring. */
function pruneRings(strings: CableString[]): CableString[] {
  const ids = new Set(strings.map((s) => s.id));

  return strings.map((s) => (s.ringTo && !ids.has(s.ringTo) ? { ...s, ringTo: null } : s));
}

/** Move a turbine (inside the zone). */
export function moveTurbine(zone: Zone, d: Design, id: string, p: ChartPoint): Design {
  if (!inZone(zone, p)) return d;

  return { ...d, turbines: d.turbines.map((t) => (t.id === id ? { ...t, x: p.x, z: p.z } : t)) };
}

export function moveOss(zone: Zone, d: Design, p: ChartPoint): Design {
  return inZone(zone, p) ? { ...d, oss: { ...p } } : d;
}

/** Choose the turbine model (and its hub, clamped to the model's range). */
export function setModel(D: DevelopDef, d: Design, model: string, hub?: number): Design {
  const m = D.turbines.find((t) => t.id === model);

  if (!m) return d;

  return { ...d, model, hub: Math.max(m.hub, Math.min(m.hub_max, hub ?? m.hub)) };
}

/** A new string from the substation through these turbines (each leaves any string it was on). */
export function addString(d: Design, ids: readonly string[]): Design {
  const T = byId(d),
    keep = ids.filter((i, k) => T.has(i) && ids.indexOf(i) === k);

  if (!keep.length) return d;
  const taken = new Set(keep);

  const strings = d.strings.map((s) => ({ ...s, ids: s.ids.filter((i) => !taken.has(i)) })).filter((s) => s.ids.length);

  return { ...d, strings: pruneRings([...strings, { id: `S${d.next}`, ids: keep, ringTo: null }]), next: d.next + 1 };
}

/** ("there does not seem to be an easy way to edit a cable string once it has been laid") Carry a
 *  string on past its far end through these turbines (each leaves any string it was on). */
export function extendString(d: Design, id: string, ids: readonly string[]): Design {
  const s = d.strings.find((x) => x.id === id),
    T = byId(d);

  if (!s) return d;
  const more = ids.filter((i, k) => T.has(i) && !s.ids.includes(i) && ids.indexOf(i) === k);

  if (!more.length) return d;
  const taken = new Set(more);

  const strings = d.strings
    .map((x) => (x.id === id ? { ...x, ids: [...x.ids, ...more] } : { ...x, ids: x.ids.filter((i) => !taken.has(i)) }))
    .filter((x) => x.ids.length);

  return { ...d, strings: pruneRings(strings) };
}

/** The string whose cable passes within `tol` metres of a point (the nearest), or null. */
export function stringAt(d: Design, p: ChartPoint, tol: number): string | null {
  let best: string | null = null,
    bd = tol;

  for (const s of d.strings) {
    const pts = stringRoute(d, s);

    for (let i = 1; i < pts.length; i++) {
      const k = distToSegment(p, pts[i - 1], pts[i]);

      if (k < bd) {
        bd = k;
        best = s.id;
      }
    }
  }

  return best;
}

/** Close (or open) a ring between two strings' far ends. A far end closes one ring: any other ring on either end is
 *  opened. */
export function setRing(d: Design, a: string, b: string | null): Design {
  if (a === b) return d;

  return {
    ...d,
    strings: d.strings.map((s) => {
      if (s.id === a) return { ...s, ringTo: b };

      return b && (s.ringTo === a || s.ringTo === b || s.id === b) ? { ...s, ringTo: null } : s;
    }),
  };
}

export function removeString(d: Design, id: string): Design {
  return {
    ...d,
    strings: d.strings.filter((s) => s.id !== id).map((s) => (s.ringTo === id ? { ...s, ringTo: null } : s)),
  };
}

export function setExport(d: Design, via: readonly ChartPoint[]): Design {
  return { ...d, exportVia: via.map((p) => ({ ...p })) };
}

export function addGiveBack(d: Design, kind: GiveBack['kind'], a: ChartPoint, b: ChartPoint, half_w: number): Design {
  return { ...d, giveBack: [...d.giveBack, { id: `G${d.next}`, kind, a, b, half_w }], next: d.next + 1 };
}

export function removeGiveBack(d: Design, id: string): Design {
  return { ...d, giveBack: d.giveBack.filter((g) => g.id !== id) };
}

/** What is wrong with a design (not forbidden: the board shows it red, and FID won't take it). */
export function issues(D: DevelopDef, d: Design): DesignIssue[] {
  const m = modelOf(D, d),
    out: DesignIssue[] = [],
    T = byId(d);

  const mw = d.turbines.length * m.rated;

  if (mw > D.zone.capacity_mw + 1e-6)
    out.push({
      kind: 'capacity',
      text: `${mw} MW: over the lease's ${D.zone.capacity_mw} MW`,
      at: null,
    });

  for (const s of d.strings)
    if (s.ids.length > m.per_string) {
      const t = T.get(s.ids.at(-1) ?? '');
      out.push({
        kind: 'over',
        text: `String ${s.id} carries ${s.ids.length * m.rated} MW: over the 66 kV cable's ${m.per_string * m.rated} MW`,
        at: t ?? null,
      });
    }

  const strung = new Set(d.strings.flatMap((s) => s.ids)),
    loose = d.turbines.filter((t) => !strung.has(t.id));

  if (loose.length)
    out.push({
      kind: 'unstrung',
      text: `${loose.length} turbine${loose.length === 1 ? '' : 's'} on no string`,
      at: loose[0],
    });

  // cables that cross
  const segs: [ChartPoint, ChartPoint, string][] = [];

  for (const s of d.strings) {
    const r = stringRoute(d, s);

    for (let i = 1; i < r.length; i++) segs.push([r[i - 1], r[i], s.id]);
    const ring = ringLink(d, s);

    if (ring) segs.push([ring[0], ring[1], s.id]);
  }

  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++)
      if (segmentsCross(segs[i][0], segs[i][1], segs[j][0], segs[j][1])) {
        const a = segs[i],
          b = segs[j];

        // where they cross (the two segments' intersection), for the chart's mark
        const ex = a[1].x - a[0].x,
          ez = a[1].z - a[0].z,
          fx = b[1].x - b[0].x,
          fz = b[1].z - b[0].z,
          den = ex * fz - ez * fx || 1,
          u = ((b[0].x - a[0].x) * fz - (b[0].z - a[0].z) * fx) / den;

        out.push({
          kind: 'cross',
          text: a[2] === b[2] ? `String ${a[2]} crosses itself` : `Strings ${a[2]} and ${b[2]} cross`,
          at: { x: a[0].x + u * ex, z: a[0].z + u * ez },
        });
      }

  // turbines closer than 3 rotors: the loads won't certify
  const min = 3 * m.D;

  for (let i = 0; i < d.turbines.length; i++)
    for (let j = i + 1; j < d.turbines.length; j++) {
      const a = d.turbines[i],
        b = d.turbines[j];

      if (Math.hypot(a.x - b.x, a.z - b.z) < min)
        out.push({ kind: 'close', text: `${a.id} and ${b.id} closer than 3 rotors`, at: a });
    }

  for (const g of d.giveBack)
    if (d.turbines.some((t) => distToSegment(t, g.a, g.b) < g.half_w))
      out.push({ kind: 'corridor', text: `Turbines stand in the ${g.kind} corridor ${g.id}`, at: g.a });

  return out;
}

/** The design's mean spacing to the nearest neighbour, in rotor diameters. */
export function meanSpacingD(D: DevelopDef, d: Design): number {
  const m = modelOf(D, d);

  if (d.turbines.length < 2) return 10;
  let s = 0;

  for (const a of d.turbines) {
    let best = Infinity;

    for (const b of d.turbines) if (a !== b) best = Math.min(best, Math.hypot(a.x - b.x, a.z - b.z));
    s += best;
  }

  return s / d.turbines.length / m.D;
}
