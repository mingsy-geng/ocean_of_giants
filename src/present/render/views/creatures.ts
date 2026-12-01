// Marine life models, built here rather than in Blender: each animal is a lofted body (elliptical rings along its
// length, from the tail to the nose) with flat fins, coloured per vertex (a dark back over a pale belly, and each
// species' marks: an orca's eye patch and saddle, a humpback's white flippers, a mackerel's bars), on the same toon
// material as everything else so the three art styles hold. Low-poly on purpose: at diorama distance an animal is
// a few dozen pixels, and the ink outline does the rest.
// Frame: +x forward (the nose), y up, z to starboard; origin mid-body; true size in metres. The vertex shader bends
// the body as it swims: whales and dolphins up and down (flukes), fish and seals side to side; jellyfish pulse; a
// flying fish's wings spread. Per instance: aSwim = (tail-beat phase, amplitude, turn curvature, wing spread).
import * as THREE from 'three';
import { toon, nprPatch } from '../npr/materials';

export const C = (h: string) => new THREE.Color(h);

/** A profile key: [s (0 tail .. 1 nose), halfWidth, halfHeight, yCentre], fractions of length. */
export type Key = [number, number, number, number];

/** A body's colour at s along it, a round it, v up the section, z across it. */
export type Colour = (s: number, a: number, v: number, z: number) => THREE.Color;

type Uv = [number, number];

type FinColour = THREE.Color | ((u: number, v: number) => THREE.Color);

type Outline = keyof typeof OUTLINES;

interface FinOpt {
  s: number;
  outline: Outline;
  base: number;
  h: number;
  col: FinColour;
}

interface PecOpt {
  s: number;
  outline: Outline;
  base: number;
  len: number;
  droop: number;
  sweep: number;
  col: FinColour;
  wing?: boolean;
}

interface CetaceanOpts {
  dorsal?: FinOpt;
  pec?: PecOpt;
  fluke?: { chord: number; span: number; col: FinColour };
}

interface FishOpts {
  dorsal?: FinOpt;
  anal?: FinOpt;
  caudal?: { outline: Outline; chord: number; span: number; lower?: number; col: FinColour };
  pec?: PecOpt;
  finlets?: THREE.Color;
}

/** A species' model: its length (m), its swim (0 side to side, 1 up and down, 2 a jellyfish's pulse), its geometry. */
export interface Creature {
  L: number;
  swim: number;
  geo: THREE.BufferGeometry;
}

// ---- geometry helpers ----
// A smooth profile through keys [s, halfWidth, halfHeight, yCentre] (fractions of length; s 0 tail .. 1 nose).
export function profile(keys: Key[], s: number): [number, number, number] {
  let i = 0;

  while (i < keys.length - 2 && s > keys[i + 1][0]) i++;

  const a = keys[i],
    b = keys[i + 1],
    t = Math.min(1, Math.max(0, (s - a[0]) / (b[0] - a[0] || 1)));

  const e = t * t * (3 - 2 * t);

  return [a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e, a[3] + (b[3] - a[3]) * e];
}

// A lofted body: rings of `seg` points at `rings` stations; colour(s, a, v) with a the angle round (0 = top,
// pi/2 = starboard) and v the height on the section (-1 belly .. 1 back).
export function loft(L: number, keys: Key[], colour: Colour, rings = 18, seg = 12): THREE.BufferGeometry {
  const P: number[] = [],
    N: number[] = [],
    Co: number[] = [],
    idx: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const s = r / rings,
      [w, h, yc] = profile(keys, s),
      x = (s - 0.5) * L;

    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2,
        sy = Math.cos(a),
        sz = Math.sin(a);

      P.push(x, yc * L + sy * h * L, sz * w * L);
      N.push(0, sy, sz);
      const c = colour(s, a, sy, sz);
      Co.push(c.r, c.g, c.b);
    }
  }

  for (let r = 0; r < rings; r++)
    for (let k = 0; k < seg; k++) {
      const a = r * seg + k,
        b = r * seg + ((k + 1) % seg),
        c = a + seg,
        d = b + seg;

      idx.push(a, c, b, b, c, d);
    }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(Co, 3));
  g.setIndex(idx);
  g.computeVertexNormals();

  return g.toNonIndexed();
}

// A flat fin: an outline of [u, v] points (a fan from the first), placed by a matrix; one colour, or a function of
// the point (u, v) for two-tone fins.
export function fin(outline: Uv[], m: THREE.Matrix4, colour: FinColour): THREE.BufferGeometry {
  const P: number[] = [],
    Co: number[] = [];

  const v3 = new THREE.Vector3();
  const col = (u: number, v: number) => (colour instanceof THREE.Color ? colour : colour(u, v));

  for (let i = 1; i < outline.length - 1; i++)
    for (const q of [outline[0], outline[i], outline[i + 1]]) {
      v3.set(q[0], q[1], 0).applyMatrix4(m);
      P.push(v3.x, v3.y, v3.z);
      const c = col(q[0], q[1]);
      Co.push(c.r, c.g, c.b);
    }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(Co, 3));
  g.computeVertexNormals();

  return g;
}

// Matrices for fins: vertical in the body's x-y plane (dorsal, caudal), or out to one side (sgn +1 starboard, -1
// port) with its tip drooping (droop > 0 down) and swept back, at (x, y, z).
const M = {
  vertical: (x: number, y: number, z = 0) => new THREE.Matrix4().makeTranslation(x, y, z),
  down: (x: number, y: number) =>
    new THREE.Matrix4().makeTranslation(x, y, 0).multiply(new THREE.Matrix4().makeRotationX(Math.PI)),
  side: (x: number, y: number, z: number, droop: number, sweep: number, sgn: number) =>
    new THREE.Matrix4()
      .makeTranslation(x, y, z)
      .multiply(new THREE.Matrix4().makeRotationY(-sgn * sweep))
      .multiply(new THREE.Matrix4().makeRotationX(sgn > 0 ? Math.PI / 2 + droop : -Math.PI / 2 - droop)),
};

export function merge(parts: THREE.BufferGeometry[], extra: { wing?: number[] } = {}): THREE.BufferGeometry {
  const n = parts.reduce((a, g) => a + g.attributes.position.count, 0);

  const P = new Float32Array(n * 3),
    N = new Float32Array(n * 3),
    Co = new Float32Array(n * 3),
    W = new Float32Array(n);

  let o = 0;
  parts.forEach((g, gi) => {
    const c = g.attributes.position.count;
    P.set(g.attributes.position.array, o * 3);
    N.set(g.attributes.normal.array, o * 3);
    Co.set(g.attributes.color.array, o * 3);

    if (extra.wing?.includes(gi)) W.fill(1, o, o + c);
    o += c;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.BufferAttribute(Co, 3));
  g.setAttribute('aWing', new THREE.BufferAttribute(W, 1));

  return g;
}

// Common fin outlines (unit size, u back along the body from the leading edge root, v out from the body).
const OUTLINES = {
  falcate: [
    [0, 0],
    [0.55, 0],
    [0.35, 0.35],
    [0.05, 1],
    [-0.1, 0.85],
  ], // curved-back dorsal
  triangle: [
    [0, 0],
    [0.7, 0],
    [0.2, 1],
  ],
  tall: [
    [0, 0],
    [0.7, 0],
    [0.45, 0.4],
    [0.3, 1],
    [0.1, 0.95],
  ], // an orca's dorsal
  paddle: [
    [0, 0],
    [0.45, 0],
    [0.55, 0.6],
    [0.35, 1],
    [0.05, 0.75],
  ],
  blade: [
    [0, 0],
    [0.3, 0],
    [0.45, 0.5],
    [0.4, 1],
    [0.12, 0.95],
    [-0.05, 0.4],
  ], // long pectoral
  fluke: [
    [0, 0],
    [0.25, 0.05],
    [0.95, 0.85],
    [0.75, 1],
    [0.35, 0.65],
    [0.1, 0.25],
  ],
  lunate: [
    [0, 0],
    [0.2, 0.05],
    [0.9, 1],
    [0.7, 0.95],
    [0.25, 0.35],
  ], // a tuna's crescent lobe
  fork: [
    [0, 0],
    [0.25, 0.1],
    [0.75, 1],
    [0.5, 0.95],
    [0.2, 0.4],
  ],
  wing: [
    [0, 0],
    [0.4, 0],
    [0.95, 0.55],
    [0.8, 1],
    [0.35, 0.9],
    [0.05, 0.3],
  ],
} satisfies Record<string, Uv[]>;

// A fin outline scaled: along (m back), out (m), mirrored (v -> -v).
const outline = (k: Outline, along: number, out: number, mirror = false): Uv[] =>
  OUTLINES[k].map(([u, v]) => [-u * along, (mirror ? -v : v) * out]);

// ---- the species ----
export function cetacean(L: number, keys: Key[], colour: Colour, o: CetaceanOpts): THREE.BufferGeometry {
  const parts = [loft(L, keys, colour, L > 5 ? 18 : 12, L > 5 ? 12 : 9)];
  const at = (s: number) => (s - 0.5) * L;

  const top = (s: number) => {
    const p = profile(keys, s);

    return (p[2] + p[1]) * L;
  };

  const side = (s: number) => profile(keys, s)[0] * L;

  if (o.dorsal)
    parts.push(
      fin(
        outline(o.dorsal.outline, o.dorsal.base * L, o.dorsal.h * L),
        M.vertical(at(o.dorsal.s), top(o.dorsal.s) - 0.02 * L),
        o.dorsal.col,
      ),
    );
  const pec = o.pec;

  if (pec)
    for (const sgn of [1, -1]) {
      const s = pec.s,
        y = profile(keys, s)[2] * L - profile(keys, s)[1] * L * 0.4;

      parts.push(
        fin(
          outline(pec.outline, pec.base * L, pec.len * L),
          M.side(at(s), y, sgn * side(s) * 0.8, pec.droop, pec.sweep, sgn),
          pec.col,
        ),
      );
    }

  const fluke = o.fluke;

  if (fluke)
    for (const sgn of [1, -1]) {
      const s = 0.02;
      parts.push(
        fin(
          outline('fluke', fluke.chord * L, (fluke.span * L) / 2),
          M.side(at(s) + 0.02 * L, profile(keys, s)[2] * L, 0, 0, 0, sgn),
          fluke.col,
        ),
      );
    }

  return merge(parts);
}

export function fish(L: number, keys: Key[], colour: Colour, o: FishOpts): THREE.BufferGeometry {
  const small = L < 1; // hundreds of small fish: fewer polygons each
  const parts = [small ? loft(L, keys, colour, 9, 7) : loft(L, keys, colour, 16, 10)];
  const at = (s: number) => (s - 0.5) * L;

  const top = (s: number) => {
    const p = profile(keys, s);

    return (p[2] + p[1]) * L;
  };

  const bot = (s: number) => {
    const p = profile(keys, s);

    return (p[2] - p[1]) * L;
  };

  const side = (s: number) => profile(keys, s)[0] * L;
  const wings: number[] = [];

  if (o.dorsal)
    parts.push(
      fin(
        outline(o.dorsal.outline, o.dorsal.base * L, o.dorsal.h * L),
        M.vertical(at(o.dorsal.s), top(o.dorsal.s) - 0.01 * L),
        o.dorsal.col,
      ),
    );

  if (o.anal)
    parts.push(
      fin(
        outline(o.anal.outline, o.anal.base * L, o.anal.h * L),
        M.down(at(o.anal.s), bot(o.anal.s) + 0.01 * L),
        o.anal.col,
      ),
    );

  if (o.caudal) {
    const x = at(0.02) + 0.01 * L,
      y = profile(keys, 0)[2] * L;

    parts.push(
      fin(outline(o.caudal.outline, o.caudal.chord * L, (o.caudal.span * L) / 2), M.vertical(x, y), o.caudal.col),
    );
    parts.push(
      fin(
        outline(o.caudal.outline, o.caudal.chord * L, ((o.caudal.span * L) / 2) * (o.caudal.lower ?? 1)),
        M.down(x, y),
        o.caudal.col,
      ),
    );
  }

  const pec = o.pec;

  if (pec)
    for (const sgn of [1, -1]) {
      const s = pec.s,
        y = profile(keys, s)[2] * L;

      if (pec.wing) wings.push(parts.length);
      parts.push(
        fin(
          outline(pec.outline, pec.base * L, pec.len * L),
          M.side(at(s), y, sgn * side(s) * 0.9, pec.droop, pec.sweep, sgn),
          pec.col,
        ),
      );
    }

  const finlets = o.finlets;

  if (finlets)
    for (let k = 0; k < 6; k++) {
      const s = 0.1 + k * 0.035;
      parts.push(fin(outline('triangle', 0.025 * L, 0.03 * L), M.vertical(at(s), top(s) - 0.005 * L), finlets));
      parts.push(
        fin(
          outline('triangle', 0.025 * L, 0.03 * L),
          M.down(at(s), (profile(keys, s)[2] - profile(keys, s)[1]) * L + 0.005 * L),
          finlets,
        ),
      );
    }

  return merge(parts, { wing: wings });
}

// The swim, in the vertex shader (after the model's own position, before the NPR bookkeeping).
const SWIM_GLSL = /* glsl */ `
  {
    float s = clamp( ( uLen * 0.5 - transformed.x ) / uLen, 0.0, 1.0 );          // 0 at the nose .. 1 at the tail
    float env = 0.15 * s + 0.85 * s * s;
    float wave = sin( aSwim.x - 5.5 * s ) * aSwim.y * uLen * env;
    float turn = aSwim.z * transformed.x * transformed.x / uLen;
    #if SWIM == 1
      transformed.y += wave; transformed.z += turn;
    #elif SWIM == 0
      transformed.z += wave + turn;
      if ( aWing > 0.5 ) {                                                        // flying fish: wings fold back
        float sp = aSwim.w, span = abs( transformed.z );
        transformed.z *= mix( 0.22, 1.0, sp );
        transformed.x -= ( 1.0 - sp ) * span * 0.7;
      }
    #else
      float bell = smoothstep( -0.02, 0.05, transformed.y );                        // the bell contracts and relaxes
      float k = sin( aSwim.x );
      transformed.xz *= 1.0 + 0.16 * k * bell;
      transformed.y *= 1.0 - 0.12 * k * bell;
      transformed.x += ( 1.0 - bell ) * 0.02 * sin( aSwim.x * 0.5 + transformed.y * 20.0 );
    #endif
  }`;

// One toon material per species: vertex colours, both sides (fins are single sheets), the swim bend.
export function creatureMaterial(len: number, swim: number): THREE.MeshToonMaterial {
  const m = toon('#FFFFFF', { vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    nprPatch(sh);
    sh.uniforms.uLen = { value: len };
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\n#define SWIM ${swim}\nattribute vec4 aSwim;\nattribute float aWing;\nuniform float uLen;`,
      )
      .replace('\tvNprObj = transformed;', `${SWIM_GLSL}\n\tvNprObj = transformed;`);
  };

  m.customProgramCacheKey = () => `creature-${swim}`;

  return m;
}
