// The species as built (creatures.ts makes the bodies and fins): each one's length, its swim and its geometry, with
// its colours and marks.
import * as THREE from 'three';
import { C, cetacean, fish, fin, merge, type Colour, type Creature } from './creatures';
import { hash2 } from '../hash2';

// Colour helpers: back over belly with a soft line, plus marks.
const counter =
  (
    back: THREE.Color,
    belly: THREE.Color,
    line = 0.0,
    soft = 0.25,
  ): ((s: number, a: number, v: number) => THREE.Color) =>
  (_s, _a, v) =>
    back.clone().lerp(belly, THREE.MathUtils.smoothstep(-v, -line - soft * 0.5 + 0.0, -line + soft * 0.5));

export const CREATURES = {
  humpback: () => {
    const back = C('#262A30'),
      belly = C('#C9CFD2'),
      white = C('#E4E8E8');

    const col: Colour = (s, a, v, z) => {
      let c = counter(back, belly, -0.35)(s, a, v);

      if (s > 0.58 && v < -0.15 && Math.sin(z * 40) > 0.2) c = c.clone().multiplyScalar(0.72); // throat grooves

      if (s > 0.86 && v > 0.3 && hash2(Math.round(s * 30), Math.round(a * 6)) > 0.6) c = C('#4A5058'); // knobs

      return c;
    };

    return {
      L: 14,
      swim: 1,
      geo: cetacean(
        14,
        [
          [0, 0.008, 0.008, 0],
          [0.07, 0.03, 0.04, 0],
          [0.3, 0.085, 0.09, 0],
          [0.55, 0.1, 0.1, 0],
          [0.8, 0.09, 0.08, -0.005],
          [0.94, 0.06, 0.045, -0.012],
          [1, 0.012, 0.01, -0.015],
        ],
        col,
        {
          dorsal: { s: 0.33, outline: 'triangle', base: 0.07, h: 0.025, col: back },
          pec: {
            s: 0.72,
            outline: 'blade',
            base: 0.06,
            len: 0.3,
            droop: 0.35,
            sweep: 0.45,
            col: (_u, v) => (v > 0.02 * 14 ? white : C('#9AA2A8')),
          },
          fluke: { chord: 0.09, span: 0.3, col: C('#2E3238') },
        },
      ),
    };
  },
  minke: () => {
    const back = C('#3C434A'),
      belly = C('#DCE0E2');

    return {
      L: 8,
      swim: 1,
      geo: cetacean(
        8,
        [
          [0, 0.008, 0.008, 0],
          [0.1, 0.03, 0.035, 0],
          [0.35, 0.075, 0.078, 0],
          [0.62, 0.08, 0.078, 0],
          [0.86, 0.05, 0.042, -0.006],
          [1, 0.006, 0.005, -0.01],
        ],
        counter(back, belly, -0.3),
        {
          dorsal: { s: 0.33, outline: 'falcate', base: 0.07, h: 0.045, col: back },
          pec: {
            s: 0.68,
            outline: 'paddle',
            base: 0.05,
            len: 0.13,
            droop: 0.3,
            sweep: 0.5,
            col: (_u, v) => (Math.abs(v) > 0.3 && Math.abs(v) < 0.6 ? C('#F0F2F2') : back),
          },
          fluke: { chord: 0.08, span: 0.25, col: back },
        },
      ),
    };
  },
  orca: () => {
    const black = C('#121417'),
      white = C('#F1F1EC'),
      grey = C('#737A80');

    const col: Colour = (s, _a, v, z) => {
      if (v < -0.3 && s > 0.3 && s < 0.9) return white; // belly

      if (s > 0.2 && s < 0.34 && v < -0.2 && Math.abs(z) > 0.3) return white; // flank patch behind

      if (s > 0.78 && s < 0.9 && v > -0.05 && v < 0.45 && Math.abs(z) > 0.55) return white; // eye patch

      if (s > 0.4 && s < 0.5 && v > 0.82) return grey; // saddle

      return black;
    };

    return {
      L: 7,
      swim: 1,
      geo: cetacean(
        7,
        [
          [0, 0.012, 0.01, 0],
          [0.1, 0.04, 0.045, 0],
          [0.35, 0.1, 0.11, 0],
          [0.62, 0.11, 0.115, 0],
          [0.86, 0.08, 0.072, -0.005],
          [1, 0.01, 0.01, -0.012],
        ],
        col,
        {
          dorsal: { s: 0.52, outline: 'tall', base: 0.1, h: 0.24, col: black },
          pec: { s: 0.72, outline: 'paddle', base: 0.09, len: 0.14, droop: 0.4, sweep: 0.3, col: black },
          fluke: { chord: 0.09, span: 0.26, col: black },
        },
      ),
    };
  },
  dolphin: () => {
    const back = C('#697580'),
      belly = C('#C8D0D5');

    return {
      L: 3,
      swim: 1,
      geo: cetacean(
        3,
        [
          [0, 0.012, 0.01, 0],
          [0.12, 0.045, 0.05, 0],
          [0.4, 0.09, 0.1, 0],
          [0.66, 0.085, 0.09, 0],
          [0.84, 0.055, 0.055, 0.008],
          [0.9, 0.025, 0.022, -0.005],
          [1, 0.012, 0.01, -0.008],
        ],
        counter(back, belly, -0.25),
        {
          dorsal: { s: 0.52, outline: 'falcate', base: 0.1, h: 0.12, col: back },
          pec: { s: 0.72, outline: 'falcate', base: 0.06, len: 0.13, droop: 0.4, sweep: 0.5, col: back },
          fluke: { chord: 0.08, span: 0.26, col: back },
        },
      ),
    };
  },
  porpoise: () => {
    const back = C('#454D54'),
      belly = C('#D7DCDE');

    return {
      L: 1.6,
      swim: 1,
      geo: cetacean(
        1.6,
        [
          [0, 0.02, 0.016, 0],
          [0.12, 0.06, 0.065, 0],
          [0.45, 0.13, 0.13, 0],
          [0.72, 0.12, 0.115, 0],
          [0.9, 0.07, 0.065, -0.005],
          [1, 0.012, 0.012, -0.01],
        ],
        counter(back, belly, -0.2),
        {
          dorsal: { s: 0.5, outline: 'triangle', base: 0.1, h: 0.08, col: back },
          pec: { s: 0.72, outline: 'paddle', base: 0.07, len: 0.12, droop: 0.4, sweep: 0.4, col: back },
          fluke: { chord: 0.08, span: 0.26, col: back },
        },
      ),
    };
  },
  seal: () => {
    const base = C('#7B8185'),
      spot = C('#50565A'),
      belly = C('#B3B7B8');

    const col: Colour = (s, a, v) => {
      const c = counter(base, belly, -0.3)(s, a, v);

      return hash2(Math.round(s * 22), Math.round(a * 4)) > 0.72 && v > -0.2 ? spot : c;
    };

    return {
      L: 2.3,
      swim: 0,
      geo: fish(
        2.3,
        [
          [0, 0.03, 0.02, 0],
          [0.15, 0.08, 0.07, 0],
          [0.45, 0.14, 0.13, 0],
          [0.72, 0.1, 0.1, 0.01],
          [0.8, 0.07, 0.075, 0.02],
          [0.92, 0.075, 0.075, 0.03],
          [1, 0.03, 0.03, 0.02],
        ],
        col,
        {
          caudal: { outline: 'paddle', chord: 0.12, span: 0.22, col: spot },
          pec: { s: 0.72, outline: 'paddle', base: 0.06, len: 0.1, droop: 0.6, sweep: 0.5, col: spot },
        },
      ),
    };
  },
  basking: () => {
    const back = C('#5C5F5B'),
      belly = C('#8D908A'),
      gill = C('#A7AAA2');

    const col: Colour = (s, a, v) =>
      s > 0.72 && s < 0.86 && v < 0.75 && Math.sin(s * 220) > 0.4 ? gill : counter(back, belly, -0.3)(s, a, v);

    return {
      L: 8,
      swim: 0,
      geo: fish(
        8,
        [
          [0, 0.01, 0.015, 0.005],
          [0.15, 0.035, 0.05, 0.005],
          [0.4, 0.075, 0.085, 0],
          [0.66, 0.085, 0.09, 0],
          [0.86, 0.075, 0.07, -0.005],
          [0.96, 0.05, 0.042, -0.01],
          [1, 0.025, 0.025, -0.012],
        ],
        col,
        {
          dorsal: { s: 0.55, outline: 'triangle', base: 0.12, h: 0.12, col: back },
          caudal: { outline: 'lunate', chord: 0.12, span: 0.3, lower: 0.6, col: back },
          pec: { s: 0.68, outline: 'triangle', base: 0.1, len: 0.15, droop: 0.3, sweep: 0.5, col: back },
        },
      ),
    };
  },
  tuna: () => {
    const back = C('#1B3560'),
      belly = C('#CDD6DD'),
      yellow = C('#E1BC31');

    const col: Colour = (s, a, v) => {
      const c = counter(back, belly, 0.05, 0.3)(s, a, v);

      return Math.abs(v) < 0.08 && s > 0.2 ? c.clone().lerp(C('#8FA6B8'), 0.5) : c;
    };

    return {
      L: 2.4,
      swim: 0,
      geo: fish(
        2.4,
        [
          [0, 0.01, 0.012, 0],
          [0.1, 0.02, 0.035, 0],
          [0.35, 0.075, 0.13, 0],
          [0.62, 0.08, 0.13, 0],
          [0.86, 0.06, 0.08, 0],
          [1, 0.008, 0.008, 0],
        ],
        col,
        {
          dorsal: { s: 0.58, outline: 'triangle', base: 0.1, h: 0.08, col: back },
          anal: { s: 0.34, outline: 'triangle', base: 0.06, h: 0.06, col: yellow },
          caudal: { outline: 'lunate', chord: 0.1, span: 0.36, col: back },
          pec: { s: 0.74, outline: 'blade', base: 0.04, len: 0.14, droop: 0.05, sweep: 0.9, col: back },
          finlets: yellow,
        },
      ),
    };
  },
  mackerel: () => {
    const back = C('#2E6B6F'),
      bar = C('#123A41'),
      belly = C('#D5DDE1');

    const col: Colour = (s, a, v) => {
      const c = counter(back, belly, 0.0, 0.2)(s, a, v);

      return v > 0.2 && Math.sin(s * 70 + v * 6) > 0.35 ? bar : c;
    };

    return {
      L: 0.35,
      swim: 0,
      geo: fish(
        0.35,
        [
          [0, 0.01, 0.012, 0],
          [0.1, 0.02, 0.03, 0],
          [0.4, 0.05, 0.08, 0],
          [0.72, 0.05, 0.075, 0],
          [1, 0.006, 0.006, 0],
        ],
        col,
        {
          dorsal: { s: 0.6, outline: 'triangle', base: 0.1, h: 0.07, col: bar },
          caudal: { outline: 'fork', chord: 0.1, span: 0.26, col: bar },
          pec: { s: 0.74, outline: 'triangle', base: 0.05, len: 0.08, droop: 0.1, sweep: 0.8, col: bar },
        },
      ),
    };
  },
  reef: () => {
    const body = C('#B8773F'),
      band = C('#7E4D27'),
      belly = C('#E3C9A0');

    const col: Colour = (s, a, v) => {
      const c = counter(body, belly, -0.3)(s, a, v);

      return Math.sin(s * 30) > 0.5 && v > -0.3 ? band : c;
    };

    return {
      L: 0.45,
      swim: 0,
      geo: fish(
        0.45,
        [
          [0, 0.012, 0.02, 0],
          [0.12, 0.03, 0.06, 0],
          [0.45, 0.07, 0.16, 0],
          [0.76, 0.06, 0.13, 0],
          [1, 0.008, 0.01, -0.01],
        ],
        col,
        {
          dorsal: { s: 0.62, outline: 'paddle', base: 0.4, h: 0.1, col: band },
          anal: { s: 0.4, outline: 'paddle', base: 0.25, h: 0.07, col: band },
          caudal: { outline: 'paddle', chord: 0.12, span: 0.22, col: band },
          pec: { s: 0.7, outline: 'paddle', base: 0.06, len: 0.1, droop: 0.2, sweep: 0.8, col: band },
        },
      ),
    };
  },
  flyingfish: () => {
    const back = C('#2B5B9C'),
      belly = C('#D9E2E9'),
      wing = C('#8FB4D6');

    return {
      L: 0.3,
      swim: 0,
      geo: fish(
        0.3,
        [
          [0, 0.01, 0.012, 0],
          [0.1, 0.02, 0.025, 0],
          [0.45, 0.05, 0.055, 0],
          [0.8, 0.04, 0.045, 0],
          [1, 0.006, 0.006, 0],
        ],
        counter(back, belly, 0, 0.2),
        {
          caudal: { outline: 'fork', chord: 0.12, span: 0.3, lower: 1.4, col: back },
          pec: { s: 0.72, outline: 'wing', base: 0.3, len: 0.5, droop: 0.05, sweep: 0.2, col: wing, wing: true },
        },
      ),
    };
  },
  jelly: () => {
    // a moon jellyfish: a translucent bell (a lathe), its four lilac rings, a fringe and four oral arms
    const pts: THREE.Vector2[] = [];

    for (let k = 0; k <= 8; k++) {
      const t = k / 8,
        a = (t * Math.PI) / 2;

      pts.push(new THREE.Vector2(Math.sin(a) * 0.15, Math.cos(a) * 0.07));
    }

    pts.push(new THREE.Vector2(0.14, -0.005), new THREE.Vector2(0.11, 0.0));
    const bell = new THREE.LatheGeometry(pts, 16).toNonIndexed();

    const p = bell.attributes.position,
      co: number[] = [];

    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        r = Math.hypot(x, z),
        a = Math.atan2(z, x);

      const ring = y > 0.03 && Math.abs(r - 0.045) < 0.02 && Math.cos(4 * a) > 0.3;
      const c = ring ? C('#C288C8') : C('#E7E2F1');
      co.push(c.r, c.g, c.b);
    }

    bell.setAttribute('color', new THREE.Float32BufferAttribute(co, 3));
    bell.computeVertexNormals();
    const parts = [bell];

    for (let k = 0; k < 4; k++) {
      // oral arms, hanging
      const a = (k * Math.PI) / 2 + 0.4,
        m = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeTranslation(0.02, 0, 0));

      parts.push(
        fin(
          [
            [0, 0],
            [0.02, -0.02],
            [0.012, -0.16],
            [-0.01, -0.12],
          ],
          m,
          C('#D9C4E0'),
        ),
      );
    }

    return {
      L: 0.3,
      swim: 2,
      geo: merge(
        parts.map((g) => {
          if (!g.attributes.normal) g.computeVertexNormals();

          return g;
        }),
      ),
    };
  },
} satisfies Record<string, () => Creature>;
