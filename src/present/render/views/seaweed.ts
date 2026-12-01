// The underwater plants' makings (vegetation.ts draws them): where things grow (a mask baked on the bathymetry's
// grid), the 3D plants (forest and sugar kelp, boulders), their materials (sway, legibility, the range they fold away
// beyond), the 2D sprites from the seaweed atlas, and the growth on a foundation.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toon, nprPatch, NPR, WATER_GLSL } from '../npr/materials';
import { SEABED, SEABED_GLSL } from './seabed';
import { fbm, segDist, type Bathymetry } from '../../../libs/maritime/env/bathymetry';
import { BOUNDS, HARBOUR, coastDistance, onLand, worldToPort } from '../map';
import { mulberry32, smoothstep } from '../../../kernel';
import type { SeaweedMeta } from './models';

export type Atlas = { tex: THREE.Texture; meta: SeaweedMeta };

export type Kind = 'kelp' | 'sugar' | 'rock' | 'sprite';

/** A plant to place: where, its size, turn and (sprites) atlas index and tint. */
export interface Plant {
  x: number;
  z: number;
  h: number;
  rot: number;
  k?: number;
  tint?: number;
}

export type Grow = THREE.Group & { userData: { setGrow(v: number): void } };

export const CHUNK = 1000,
  KELP_H = 2.6; // chunk size (m); the kelp meshes' true height (m)

const ATLAS = ['eelgrass', 'sugarkelp', 'forestkelp', 'oarweed', 'dulse', 'sealettuce', 'anemones', 'deadmans'];

export const S: Record<string, number> = Object.fromEntries(ATLAS.map((n, i) => [n, i]));

// Uniforms shared by every plant: time, the swell (direction, phase per metre, amplitude), the tide's lean, the
// legibility factor, and the range (focus x, z, radius) outside which plants fold away.
export const VEG = {
  uTime: { value: 0 },
  uSwellDir: { value: new THREE.Vector2(1, 0) },
  uSwellK: { value: 0.06 },
  uSwellA: { value: 0.2 },
  uLean: { value: new THREE.Vector2() },
  uMpp: { value: 0.001 },
  uRange: { value: new THREE.Vector3(0, 0, 3000) },
};

/** The growth mask: its bytes (RGBA per bathymetry cell) and the texture over them. */
export interface GrowthMask {
  data: Uint8Array;
  tex: THREE.DataTexture;
}

// ---- where things grow: a mask baked on the bathymetry's grid (r seagrass, g kelp, b rock, a deep rock life) ----
export function bakeMask(bathy: Bathymetry): GrowthMask {
  const NX = bathy.nx,
    NZ = bathy.nz,
    CELL = bathy.cell;

  const data = new Uint8Array(NX * NZ * 4);
  const arms = HARBOUR.arms;

  for (let j = 0; j < NZ; j++)
    for (let i = 0; i < NX; i++) {
      const x = BOUNDS.x0 + (i + 0.5) * CELL,
        z = BOUNDS.z0 + (j + 0.5) * CELL,
        k = j * NX + i;

      const d = bathy.truth[k];

      if (d <= 0.6 || d > 40 || onLand(x, z)) continue;
      const cd = coastDistance(x, z);

      if (cd > 3000) continue;
      // rock: the breakwaters' rubble mounds, reefs off the island and the headlands (patchy, near the shore)
      const lp = worldToPort(x, z);
      let arm = Infinity;

      for (const a of arms) for (let s = 1; s < a.length; s++) arm = Math.min(arm, segDist(lp, a[s - 1], a[s]));
      const mound = 1 - smoothstep(HARBOUR.armW / 2 + 20, HARBOUR.armW / 2 + 70, arm);
      const reef = smoothstep(0.52, 0.62, fbm(x / 700, z / 700, 41)) * (1 - smoothstep(700, 1500, cd));
      const rock = Math.max(mound, reef);
      // kelp on the rock in the light: dense to ~12 m, an open park to ~18 m
      const kelp = rock * smoothstep(1.2, 3, d) * (1 - smoothstep(10, 19, d));

      // eelgrass on sand in 1.5-10 m, in meadows
      const grass =
        (1 - rock) *
        smoothstep(1.2, 2.5, d) *
        (1 - smoothstep(7, 10.5, d)) *
        smoothstep(0.42, 0.55, fbm(x / 420, z / 420, 57)) *
        (1 - smoothstep(1500, 2500, cd));

      const deep = rock * smoothstep(14, 22, d);
      data[k * 4] = grass * 255;
      data[k * 4 + 1] = kelp * 255;
      data[k * 4 + 2] = rock * 255;
      data[k * 4 + 3] = deep * 255;
    }

  const tex = new THREE.DataTexture(data, NX, NZ, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  return { data, tex };
}

// ---- 3D plants ----
// A ribbon up a spine of points (y up), width per point, facing `side`; vertex colour lerped base -> tip; attribute
// aH is the height fraction (0 at the holdfast, 1 at the tip) for the sway.
function ribbon(
  spine: THREE.Vector3[],
  widths: number[],
  side: THREE.Vector3,
  c0: string,
  c1: string,
  H: number,
  ruffle = 0,
): THREE.BufferGeometry {
  const pos: number[] = [],
    col: number[] = [],
    aH: number[] = [],
    idx: number[] = [],
    a = new THREE.Color(c0),
    b = new THREE.Color(c1),
    c = new THREE.Color();

  spine.forEach((p, i) => {
    const t = i / (spine.length - 1),
      w = widths[i] / 2;

    for (const s of [-1, 1]) {
      const r = ruffle * Math.sin(i * 2.1 + s) * (s > 0 ? 1 : -1) * t; // a frilly edge
      pos.push(p.x + side.x * w * s, p.y, p.z + side.z * w * s + r);
      c.copy(a).lerp(b, t);
      col.push(c.r, c.g, c.b);
      aH.push(p.y / H);
    }

    if (i) {
      const q = (i - 1) * 2;
      idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(aH, 1));
  g.setIndex(idx);

  return g;
}

function tube(r0: number, r1: number, h: number, colour: string, H: number, segs = 6): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, h, segs, 3, true).translate(0, h / 2, 0);

  const n = g.attributes.position.count,
    c = new THREE.Color(colour),
    col: number[] = [],
    aH: number[] = [];

  for (let i = 0; i < n; i++) {
    col.push(c.r, c.g, c.b);
    aH.push(g.attributes.position.getY(i) / H);
  }

  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(aH, 1));

  return g;
}

const strip = (g: THREE.BufferGeometry) => {
  g = g.index ? g.toNonIndexed() : g;

  for (const k of Object.keys(g.attributes)) if (!['position', 'color', 'aH'].includes(k)) g.deleteAttribute(k);

  return g;
};

const merged = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts.map(strip));
  g.computeVertexNormals();

  return g;
};

// Forest kelp (Laminaria hyperborea, ~2.5 m): a stiff stipe, a fan of 7 dark straps from its top.
export function forestKelp() {
  const H = 2.6,
    top = 1.35,
    parts = [tube(0.05, 0.035, top, '#5A3C1E', H), tube(0.14, 0.02, 0.12, '#4A3218', H)];

  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + 0.3,
      spread = 0.25 + (0.2 * ((k * 5) % 3)) / 2,
      L = 1.1 + (0.15 * ((k * 3) % 4)) / 3;

    const dir = new THREE.Vector3(Math.cos(a) * spread, 1, Math.sin(a) * spread).normalize(),
      spine: THREE.Vector3[] = [],
      widths: number[] = [];

    for (let i = 0; i <= 6; i++) {
      const t = i / 6,
        droop = t * t * 0.35;

      spine.push(
        new THREE.Vector3(dir.x * L * t * (1 + droop), top + dir.y * L * t - droop * 0.4, dir.z * L * t * (1 + droop)),
      );
      widths.push(0.16 * Math.sin(Math.PI * (0.15 + 0.8 * t)) + 0.03);
    }

    parts.push(ribbon(spine, widths, new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)), '#6B4520', '#A57433', H));
  }

  return merged(parts);
}

// Sugar kelp (Saccharina latissima, ~3 m): a short stipe and one long golden blade with frilly edges, arching over.
export function sugarKelp() {
  const H = 3,
    spine: THREE.Vector3[] = [],
    widths: number[] = [];

  for (let i = 0; i <= 12; i++) {
    const t = i / 12,
      arch = Math.sin(t * Math.PI * 0.6) * 0.9 * t;

    spine.push(new THREE.Vector3(arch, 0.25 + t * 2.6 - arch * 0.3, 0.1 * Math.sin(t * 5)));
    widths.push(i === 0 ? 0.03 : 0.12 + 0.2 * Math.sin(Math.PI * Math.min(1, t * 1.3)));
  }

  return merged([
    tube(0.04, 0.03, 0.3, '#6E4A22', H, 5),
    ribbon(spine, widths, new THREE.Vector3(0, 0, 1), '#8E6420', '#D9A441', H, 0.06),
  ]);
}

export function boulder() {
  const g = new THREE.IcosahedronGeometry(1, 0),
    p = g.attributes.position,
    col: number[] = [],
    aH: number[] = [],
    c = new THREE.Color();

  for (let i = 0; i < p.count; i++) {
    p.setY(i, p.getY(i) * 0.55 + 0.25);
    c.set('#7D786C').multiplyScalar(0.85 + (0.3 * ((i * 7) % 5)) / 4);
    col.push(c.r, c.g, c.b);
    aH.push(0);
  }

  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(aH, 1));

  return merged([g]);
}

// Place an instance on the drawn seabed, sway it and fold it away out of range or where unsurveyed. Instances carry
// only a translation (x, 0, z); rotation, size and phase come in aVeg (rot, scale, phase, stiffness).
const PLACE_GLSL = /* glsl */ `
uniform float uTime, uSwellK, uSwellA, uMpp;
uniform vec2 uSwellDir, uLean;
uniform vec3 uRange;
attribute vec4 aVeg;
attribute float aH;
float vegGate( vec2 vp, out float depth ) {
  float rv = sbReveal( vp );
  depth = sbDepth( vp, rv );
  float far = 1.0 - smoothstep( uRange.z * 0.8, uRange.z, distance( vp, uRange.xy ) );
  // thinning with distance: plants grow on screen as the camera pulls back, so fewer of them keep the cover even
  float rank = fract( sin( dot( vp, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  float keep = clamp( pow( 170.0 / distance( cameraPosition, vec3( vp.x, -depth, vp.y ) ), 2.0 ), 0.04, 1.0 );
  return smoothstep( 0.35, 0.8, rv ) * far * step( rank, keep );
}
// legibility: a plant of true height h (m) drawn at least px pixels tall (up to 6x), but never out of the water
float vegSize( float h, float px, vec3 base, float depth ) {
  float want = clamp( px * uMpp * distance( cameraPosition, base ), h, 6.0 * h );
  return min( want, max( 0.85 * depth, 0.6 * h ) );
}
// the swell rocks the plant (in shallow water most), the tide leans it; bend grows toward the tip
vec3 vegSway( vec2 vp, float depth, float h, float phase, float stiff ) {
  float w = pow( clamp( h, 0.0, 1.0 ), 1.6 ) * stiff;
  float a = uSwellA * exp( -depth / 22.0 ) * sin( uTime * 0.9 - dot( vp, uSwellDir ) * uSwellK + phase );
  vec2 d = uSwellDir * a + uLean + 0.08 * vec2( sin( uTime * 1.7 + phase * 3.0 ), cos( uTime * 1.3 + phase ) );
  return vec3( d.x, -0.15 * length( d ) * w, d.y ) * w;
}
`;

export function kelpMaterial(): THREE.MeshToonMaterial {
  const m = toon('#FFFFFF', { vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    nprPatch(sh);
    Object.assign(sh.uniforms, SEABED, VEG);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${SEABED_GLSL}\n${PLACE_GLSL}`)
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        float vCs = cos( aVeg.x ), vSn = sin( aVeg.x );
        objectNormal = vec3( vCs * objectNormal.x + vSn * objectNormal.z, objectNormal.y, -vSn * objectNormal.x + vCs * objectNormal.z );`,
      )
      .replace(
        '\tvNprObj = transformed;',
        `{
        vec2 vp = vec2( instanceMatrix[ 3 ][ 0 ], instanceMatrix[ 3 ][ 2 ] );
        float depth, gate = vegGate( vp, depth );
        float s = vegSize( ${KELP_H.toFixed(1)} * aVeg.y, 46.0, vec3( vp.x, -depth, vp.y ), depth ) / ${KELP_H.toFixed(1)} * gate;
        vec3 q = transformed * s;
        transformed = vec3( vCs * q.x + vSn * q.z, q.y, -vSn * q.x + vCs * q.z );
        transformed += vegSway( vp, depth, aH, aVeg.z, aVeg.w ) * s * 2.5;
        transformed.y -= depth;
      }
      vNprObj = transformed;`,
      );
  };

  m.customProgramCacheKey = () => 'veg-kelp';

  return m;
}

// ---- 2D sprites: camera-facing quads from the atlas ----
// pinned: sprites fixed in their mesh's frame (the growth on a pile) rather than stood on the seabed, shown as the
// growth (uGrow) passes each one's arrival (aSprite.z)
export function spriteMaterial(atlas: THREE.Texture, meta: SeaweedMeta, pinned = false): THREE.ShaderMaterial {
  const rects = ATLAS.map((n) => new THREE.Vector4(...meta.sprites[n].uv));

  const place = pinned
    ? /* glsl */ `
        vec3 base = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
        vec2 vp = base.xz;
        float depth = -base.y;
        float s0 = aVeg.y, want = clamp( 30.0 * uMpp * distance( cameraPosition, base ), s0, 6.0 * s0 );
        float h = want * step( aSprite.z, uGrow );`
    : /* glsl */ `
        vec2 vp = vec2( instanceMatrix[ 3 ][ 0 ], instanceMatrix[ 3 ][ 2 ] );
        float depth, gate = vegGate( vp, depth );
        vec3 base = vec3( vp.x, -depth, vp.y );
        float h = vegSize( aVeg.y, 40.0, base, depth ) * gate;`;

  return new THREE.ShaderMaterial({
    uniforms: { ...NPR, ...SEABED, ...VEG, tAtlas: { value: atlas }, uRects: { value: rects }, uGrow: { value: 1 } },
    vertexShader: /* glsl */ `
      ${SEABED_GLSL}
      ${PLACE_GLSL}
      attribute vec3 aSprite;                    // atlas index, tint, arrival (pinned)
      uniform vec4 uRects[ ${ATLAS.length} ];
      uniform float uGrow;
      varying vec2 vUv;
      varying vec3 vNprWorld;
      varying float vY, vTint;
      void main() {
        ${place}
        vec3 toCam = cameraPosition - base;
        vec3 right = normalize( vec3( toCam.z, 0.0, -toCam.x ) );
        vec3 up = normalize( mix( vec3( 0.0, 1.0, 0.0 ), normalize( toCam ), 0.45 ) );   // lean back toward the eye
        float x = position.x * ( aVeg.x > 3.14159 ? -1.0 : 1.0 ), y = position.y;
        vec3 wp = base + ( right * x + up * y ) * h + vegSway( vp, depth, y, aVeg.z, aVeg.w ) * h * 2.5;
        vec4 r = uRects[ int( aSprite.x + 0.5 ) ];
        vUv = r.xy + vec2( position.x + 0.5, position.y ) * r.zw;
        vY = y; vTint = aSprite.y;
        vNprWorld = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tAtlas;
      uniform float uUnder, uWaterSun, uWaterLight, uNight;
      uniform vec3 uWaterK, uWaterCol, uLightTint;
      varying vec2 vUv;
      varying vec3 vNprWorld;
      varying float vY, vTint;
      ${WATER_GLSL}
      void main() {
        vec4 c = texture2D( tAtlas, vUv );
        if ( c.a < 0.4 ) discard;
        vec3 col = c.rgb * mix( 0.85, 1.3, vY ) * vTint;         // light from above: tips brighter
        col *= uLightTint * mix( 1.0, 0.35, uNight );
        gl_FragColor = vec4( nprWater( col, vNprWorld ), 1.0 );
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide,
  });
}

// ---- growth on a foundation (true size, the anemones and fingers enlarged) ----
function sleeve(
  R: number,
  y0: number,
  y1: number,
  bump: number,
  colours: string[],
  speck: { p: number; c: string },
  seed: number,
): THREE.BufferGeometry {
  const rand = mulberry32(seed),
    segA = 72,
    segY = Math.max(2, Math.round((y0 - y1) / 0.5));

  const g = new THREE.CylinderGeometry(R, R, y0 - y1, segA, segY, true).translate(0, (y0 + y1) / 2, 0);

  const p = g.attributes.position,
    col: number[] = [],
    aG: number[] = [],
    c = new THREE.Color(),
    pal = colours.map((h) => new THREE.Color(h));

  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i),
      a = Math.atan2(z, x);

    const top = y > y0 - 0.01,
      rag = top ? -rand() * 0.6 : 0;

    const k = 1 + (bump * (0.4 + rand())) / R;
    p.setXYZ(i, x * k, y + rag, z * k);
    c.copy(pal[Math.floor(rand() * pal.length)]);

    if (rand() < speck.p) c.set(speck.c);
    col.push(c.r, c.g, c.b);
    aG.push(0.15 + 0.85 * ((Math.sin(a * 3 + y * 0.7) + 1) / 2) * 0.6 + rand() * 0.25); // when it arrives (growth)
  }

  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aG', new THREE.Float32BufferAttribute(aG, 1));
  g.computeVertexNormals();

  return g;
}

// The growth on a monopile of radius R standing in `depth` of water, in the pile's frame (y = 0 at the sea surface):
// the mussel belt and the turf below it are sleeves (3D); the plumose anemones, dead man's fingers and red weed on
// the lower pile are pixel sprites pinned to its surface. A new pile grows over as `grow` goes 0 -> 1: the sleeves
// spread from patches, the sprites arrive one by one.
export function makeFouling(R: number, depth: number, seed: number, atlas: THREE.Texture, meta: SeaweedMeta): Grow {
  const rand = mulberry32(seed),
    g: Grow = Object.assign(new THREE.Group(), { userData: { setGrow: (_v: number) => {} } });

  const mussel = sleeve(
    R + 0.22,
    -0.2,
    -Math.min(8, depth - 2),
    0.18,
    ['#1C2230', '#26303F', '#2E3547', '#1A1E2A'],
    { p: 0.04, c: '#D9D4C6' },
    seed,
  );

  const turf = sleeve(
    R + 0.1,
    -Math.min(7.5, depth - 2.5),
    -Math.min(18, depth - 1),
    0.08,
    ['#9C7F5C', '#B8986C', '#8C6E4E', '#A5695A'],
    { p: 0.05, c: '#E7C9B8' },
    seed + 1,
  );

  const geo = mergeGeometries(
    [mussel, turf].map((q: THREE.BufferGeometry) => {
      q = q.index ? q.toNonIndexed() : q;

      for (const k of Object.keys(q.attributes)) if (!['position', 'color', 'aG'].includes(k)) q.deleteAttribute(k);

      return q;
    }),
  );

  geo.computeVertexNormals();
  const mat = toon('#FFFFFF', { vertexColors: true });
  const uGrow = { value: 1 };
  mat.onBeforeCompile = (sh) => {
    nprPatch(sh);
    sh.uniforms.uGrow = uGrow;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aG;\nuniform float uGrow;')
      .replace(
        '\tvNprObj = transformed;',
        `{
        float g = smoothstep( aG - 0.15, aG, uGrow );          // not arrived yet: shrink onto the steel
        transformed.xz = mix( normalize( transformed.xz + 1e-4 ) * ${(R - 0.02).toFixed(2)}, transformed.xz, g );
      }
      vNprObj = transformed;`,
      );
  };

  mat.customProgramCacheKey = () => 'fouling';
  const sleeves = new THREE.Mesh(geo, mat);
  sleeves.receiveShadow = true;

  // the sprites: from ~14 m (or half the depth) down to the seabed, thickest low down
  const from = Math.min(depth * 0.45, 14),
    n = Math.round(50 + depth * 2.5);

  const sp = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0),
    spriteMaterial(atlas, meta, true),
    n,
  );

  const aVeg = new Float32Array(n * 4),
    aSp = new Float32Array(n * 3),
    m4 = new THREE.Matrix4();

  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2,
      y = -(from + Math.sqrt(rand()) * (depth - from - 0.4)),
      q = rand();

    sp.setMatrixAt(i, m4.makeTranslation(Math.cos(a) * (R + 0.3), y, Math.sin(a) * (R + 0.3)));
    aVeg.set([rand() * 6.28, 0.35 + rand() * 0.25, rand() * 6.28, 0.35], i * 4);
    aSp.set(
      [q < 0.55 ? S.anemones : q < 0.85 ? S.deadmans : S.dulse, 0.9 + rand() * 0.25, 0.05 + rand() * 0.95],
      i * 3,
    );
  }

  sp.geometry.setAttribute('aVeg', new THREE.InstancedBufferAttribute(aVeg, 4));
  sp.geometry.setAttribute('aSprite', new THREE.InstancedBufferAttribute(aSp, 3));
  sp.frustumCulled = false;
  sp.userData.noInk = true;
  g.add(sleeves, sp);
  g.userData.setGrow = (v: number) => {
    uGrow.value = v;
    sp.material.uniforms.uGrow.value = v;
  };

  return g;
}
