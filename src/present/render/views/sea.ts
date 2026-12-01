// The sea: a flat plane whose look is all shading (at diorama distance, true-scale waves would be sub-pixel).
// Toon lighting on per-pixel wave normals whose steepness follows Hs; planar reflection (calm seas mirror
// the turbines, as in the key art); whitecaps above ~6 m/s; foam rings at foundations and ship wakes;
// the hex farm grid, coloured by site status; bubble curtains while piling. (the cables lie on the seabed now,
// seen in the underwater view: seabed.js. Marine life: dark shapes of large animals just under the surface, their
// splashes; round the piling, the disturbance zone and the observers' zone as dashed rings.) The surf on the
// beaches and the tide's waterline (shore.js), and the clouds' shadows drifting over it (materials.js).
import * as THREE from 'three';
import { toon, PAL, NPR, CLOUD_GLSL } from '../npr/materials';
import { uniform } from '../npr/uniforms';
import { SHORE, SHORE_GLSL, coastUniforms, coastN, FORESHORE } from './shore';

// 64 sites: a draft checked in 3D may be over the lease (FID alone refuses it); their states
// four to a vec4, so the sea takes fewer uniform vectors than 48 did
export const MAX_SITES = 64,
  MAX_WAKE = 32,
  MAX_RINGS = 4,
  MAX_SHADE = 16,
  MAX_SPLASH = 16;

// (built when the sea is made: the coastline's length comes from the map)
const PARS = (COAST_N: number): string => /* glsl */ `
${CLOUD_GLSL}
uniform float uTime, uHs, uU10, uGrid, uHexSize, uDay, uPlaced, uMarkR;
uniform vec2 uWindDir, uRes, uSel, uHov;
uniform vec3 uSunDir, uDeep, uShallow, uFoamCol, uCream, uYellow, uOrange;
uniform sampler2D tReflect;
uniform vec4 uSites[${MAX_SITES}];
uniform vec4 uSiteStates[${MAX_SITES / 4}];
float siteState(int i) { return uSiteStates[i / 4][i % 4]; }
uniform vec4 uWake[${MAX_WAKE}];
uniform vec4 uRings[${MAX_RINGS}];
uniform vec4 uShade[${MAX_SHADE}], uShadeS[${MAX_SHADE}];   // x, z, cos, sin of heading; half length, half width, alpha
uniform vec4 uSplash[${MAX_SPLASH}];                         // x, z, age 0..1, size
uniform vec4 uZones[2];                                      // x, z, radius, alpha: disturbance, observers' zone
uniform vec4 uPort, uIsle;                                    // the port's frame (x, z, cos, sin); the island (x, z, r0, run per m)
uniform vec2 uCoastPts[${COAST_N}];                          // the coastline's seaward points, port-local (lx, lz)
varying vec3 vWorldP;
${SHORE_GLSL}

// Distance (m) seaward of the waterline now, and the seaward direction: the mainland's beach (its foreshore runs
// at 1:30 from 2.2 m on the coastline; none at the quay) or the island's sand cone, whichever is nearer.
vec3 shoreDist(vec2 wp) {
  vec2 d = wp - uPort.xy, l = vec2(d.x * uPort.z - d.y * uPort.w, d.x * uPort.w + d.y * uPort.z);
  float zc = uCoastPts[0].y, k = 0.0;
  for (int i = 1; i < ${COAST_N}; i++) {
    vec2 a = uCoastPts[i - 1], b = uCoastPts[i];
    if (l.x >= a.x && l.x <= b.x) { k = (b.y - a.y) / (b.x - a.x); zc = a.y + k * (l.x - a.x); }
  }
  float sM = l.y - zc - (${FORESHORE.top.toFixed(2)} - uShTide) / ${FORESHORE.slope.toFixed(6)};
  if (l.x > ${FORESHORE.gap[0].toFixed(1)} && l.x < ${FORESHORE.gap[1].toFixed(1)}) sM = 1e5;   // the harbour: a quay wall, no beach
  vec2 gl = normalize(vec2(-k, 1.0)), gM = vec2(gl.x * uPort.z + gl.y * uPort.w, -gl.x * uPort.w + gl.y * uPort.z);
  vec2 di = wp - uIsle.xy;
  float ri = length(di), sI = ri - (uIsle.z + (2.0 - uShTide) * uIsle.w);
  return sI < sM ? vec3(sI, di / max(ri, 1.0)) : vec3(sM, gM);
}

float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y);
}
vec3 waveNormal(vec2 p, float t, float dist) {
  // slope grows with sea state; fades with distance so sub-pixel waves don't alias into stripes
  float steep = (0.02 + 0.06 * uHs) * (0.35 + 0.65 * smoothstep(5000.0, 600.0, dist));
  vec2 g = vec2(0.0);
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float a = (fi - 2.0) * 0.38;
    vec2 d = vec2(uWindDir.x * cos(a) - uWindDir.y * sin(a), uWindDir.x * sin(a) + uWindDir.y * cos(a));
    float lambda = 70.0 * pow(0.66, fi) * (1.0 + 0.23 * sin(fi * 2.3));   // ~70 m down to ~13 m, uneven
    float k = 6.2831853 / lambda;
    float w = sqrt(9.81 * k);                      // deep-water dispersion
    float fade = smoothstep(lambda * 0.004 * 250.0, lambda * 0.004 * 60.0, dist * 0.004);   // drop waves < ~4 px
    g += d * (steep / (1.0 + fi * 0.4)) * fade * cos(k * dot(d, p) - w * t + fi * 1.7);
  }
  g += (vec2(vnoise(p * 0.035 + t * 0.05), vnoise(p * 0.035 - t * 0.04 + 13.0)) - 0.5) * 0.09 * (0.3 + uHs);
  g += (vec2(vnoise(p * 0.16 + t * 0.3), vnoise(p * 0.16 - t * 0.27 + 13.0)) - 0.5) * 0.05 * (0.25 + uHs) * smoothstep(2500.0, 400.0, dist);
  return normalize(vec3(-g.x, 1.0, -g.y));
}
vec2 axialRound(vec2 qr) {
  vec3 c = vec3(qr, -qr.x - qr.y), r = floor(c + 0.5), d = abs(r - c);
  if (d.x > d.y && d.x > d.z) r.x = -r.y - r.z; else if (d.y > d.z) r.y = -r.x - r.z;
  return r.xy;
}
vec2 toAxial(vec2 p) { return vec2((0.5773503 * p.x - p.y / 3.0) / uHexSize, (0.6666667 * p.y) / uHexSize); }
vec2 axialToWorld(vec2 a) { return vec2(uHexSize * 1.7320508 * (a.x + a.y * 0.5), uHexSize * 1.5 * a.y); }
float hexInside(vec2 p) { p = abs(p); return uHexSize * 0.8660254 - max(p.x, 0.5 * p.x + 0.8660254 * p.y); }
`;

const COLOR = /* glsl */ `
#include <color_fragment>
vec2 wp = vWorldP.xz;
vec3 shore = shoreDist(wp);
if (shore.x < 0.0) discard;                                   // ashore: the beach draws here
float patchN = vnoise(wp * 0.0011 + vec2(uTime * 0.004, 0.0)) * 0.7 + vnoise(wp * 0.004) * 0.3;
diffuseColor.rgb = mix(uDeep, uShallow, 0.25 + 0.5 * patchN);
diffuseColor.rgb = mix(diffuseColor.rgb, uShWater, (1.0 - smoothstep(0.0, 280.0, shore.x)) * 0.6);   // over the sand
// the surf: crests running shoreward (phase 0 at a crest's front), breaking inside the breaker zone
float surfT = shPeriod(), surfL = shWaveLen(), surfB = 25.0 + 55.0 * uShHs;
float surfP = uShTime / surfT + shore.x / surfL + shAlong(wp);
`;

const NORMAL = /* glsl */ `
#include <normal_fragment_maps>
float camD = length(cameraPosition - vWorldP);
vec3 nW = waveNormal(wp, uTime, camD);
if (shore.x < surfB + 4.0 * surfL) {                          // the swell steepening over the sand, then the bores
  float amp = (0.05 + 0.07 * uShHs) * smoothstep(surfB + 4.0 * surfL, surfB, shore.x) * smoothstep(surfL * 250.0, surfL * 60.0, camD);
  float sl = amp * cos(6.2831853 * surfP) * (1.0 - smoothstep(surfB * 0.5, 0.0, shore.x));
  nW = normalize(nW - vec3(shore.y, 0.0, shore.z) * sl);
}
normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
`;

const FINISH = /* glsl */ `
vec3 V = normalize(cameraPosition - vWorldP);
float fres = 0.04 + 0.96 * pow(1.0 - max(dot(nW, V), 0.0), 5.0);
vec2 suv = gl_FragCoord.xy / uRes + nW.xz * (0.02 + 0.03 * uHs);
vec3 refl = texture2D(tReflect, suv).rgb * 0.4 + texture2D(tReflect, suv + vec2(0.0, 0.006)).rgb * 0.3
          + texture2D(tReflect, suv - vec2(0.0, 0.006)).rgb * 0.3;
float calm = clamp(1.25 - uHs * 0.3, 0.3, 1.0);
outgoingLight = mix(outgoingLight, refl, clamp(fres * 1.5 * calm + 0.12 * calm, 0.0, 0.7));
float cloudSh = nprCloud(wp);                                 // a cloud's shadow: the sea goes dull and dark, no glitter
outgoingLight *= 1.0 - 0.85 * cloudSh;
float sp = pow(max(dot(reflect(-uSunDir, nW), V), 0.0), 700.0);
outgoingLight += vec3(1.0, 0.96, 0.88) * step(0.3, sp) * uDay * (1.0 - cloudSh);

// large animals just under the surface: a dark, soft shape
float shade = 0.0;
for (int i = 0; i < ${MAX_SHADE}; i++) {
  vec4 a = uShade[i], b = uShadeS[i];
  if (b.z <= 0.0) continue;
  vec2 d = wp - a.xy, l = vec2(dot(d, vec2(a.z, -a.w)), dot(d, vec2(a.w, a.z)));   // along, across the body
  float e = length(l / b.xy);
  shade = max(shade, b.z * smoothstep(1.0, 0.55, e));
}
outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.42, 0.55, 0.6), shade);

float foam = 0.0;
for (int i = 0; i < ${MAX_SPLASH}; i++) {                    // splashes: a burst, then a spreading ring
  vec4 s = uSplash[i];
  if (s.w <= 0.0) continue;
  float d = length(wp - s.xy), r = s.w * (0.4 + 1.6 * s.z);
  foam += (1.0 - s.z) * (smoothstep(r, r * 0.6, d) * step(0.25 + 0.5 * s.z, vnoise(wp * 0.5 + float(i) * 7.3)) + smoothstep(s.w * 0.5, 0.0, d) * (1.0 - s.z * 2.0));
}
float cover = clamp((uU10 - 5.5) / 14.0, 0.0, 0.3);
float fn = vnoise(wp * 0.03 + uWindDir * uTime * 0.5) * 0.6 + vnoise(wp * 0.12 - uTime * 0.2) * 0.4;
foam += step(1.0 - cover, fn);
for (int i = 0; i < ${MAX_SITES}; i++) {
  if (siteState(i) < 2.0) continue;
  float d = length(wp - uSites[i].xy);
  foam += smoothstep(7.5 + uHs * 3.0, 5.4, d) * step(0.35, vnoise(wp * 0.6 + uTime)) * clamp(0.35 + uHs * 0.35, 0.0, 1.0);
}
for (int i = 0; i < ${MAX_WAKE}; i++) {
  vec4 w = uWake[i];
  if (w.w <= 0.0) continue;
  float r = 5.0 + w.z * 34.0;
  float d = length(wp - w.xy);
  foam += w.w * (1.0 - w.z) * smoothstep(r, r * 0.25, d) * step(0.3 + 0.4 * w.z, vnoise(wp * 0.22 + float(i) * 3.1));
}
for (int i = 0; i < ${MAX_RINGS}; i++) {                       // bubble curtain round a pile being driven
  vec4 rg = uRings[i];
  if (rg.w <= 0.0) continue;
  float d = abs(length(wp - rg.xy) - rg.z);
  foam += rg.w * smoothstep(9.0, 2.0, d) * step(0.3, vnoise(wp * 0.35 + uTime * 1.3 + float(i)));
}
if (shore.x < surfB * 1.4 + 20.0) {                         // the surf: white water behind each breaking crest
  float sS = shore.x, f = fract(surfP), near = smoothstep(4500.0, 1500.0, camD);
  float brk = 1.0 - smoothstep(surfB * 0.8, surfB, sS);
  float back = mix(0.1, 0.5, 1.0 - clamp(sS / surfB, 0.0, 1.0));
  float lace = step(0.25 + 0.6 * f / max(back, 0.05), vnoise(wp * 0.33 + vec2(uTime * 0.4, 0.0)) * 0.7 + vnoise(wp * 1.1) * 0.3);
  float white = brk * (1.0 - smoothstep(back * 0.5, back, f)) * mix(0.55, lace, near);
  float lip = (1.0 - smoothstep(0.0, 0.05, f)) * smoothstep(surfB * 1.4, surfB * 0.9, sS) * (1.0 - brk * 0.6);   // the crest as it tips over
  float edge = (1.0 - smoothstep(1.0, 5.0 + 5.0 * uShHs, sS)) * mix(0.7, step(0.35, vnoise(wp * 0.6 - uTime * 0.25)), near);
  foam += white + lip * mix(0.6, 1.0, near) + edge;
}
outgoingLight = mix(outgoingLight, uFoamCol * (0.35 + 0.65 * uDay), clamp(foam, 0.0, 1.0) * 0.9);

// piling: the disturbance zone (porpoises flee inside it) and the observers' 500 m zone, as dashed rings
for (int i = 0; i < 2; i++) {
  vec4 z = uZones[i];
  if (z.w <= 0.0) continue;
  vec2 d = wp - z.xy;
  float r = length(d), fwr = max(fwidth(r), 1e-3);
  float dash = step(0.45, fract(atan(d.y, d.x) * z.z / (i == 0 ? 60.0 : 18.0)));
  float ln = 1.0 - smoothstep(fwr * 1.0, fwr * 2.5, abs(r - z.z));
  outgoingLight = mix(outgoingLight, i == 0 ? vec3(1.0, 0.62, 0.32) : vec3(1.0, 0.95, 0.75), ln * dash * z.w);
}

// the hex grid on the water: the reference farm stands on it, a turbine to a cell, each cell tinted by its stage.
// A farm the player drew (uPlaced) stands where it was drawn, its cell only a label: a ring round each turbine
// where it stands, tinted the same way, and no grid
vec2 ax = axialRound(toAxial(wp));
float e = 1e9, state = -1.0, ring = 99.0;
if (uPlaced > 0.5) {
  for (int i = 0; i < ${MAX_SITES}; i++) {
    if (siteState(i) < 0.0) continue;
    float d = abs(length(wp - uSites[i].xy) - uMarkR);
    if (d < e) { e = d; state = siteState(i); }
  }
} else {
  e = hexInside(wp - axialToWorld(ax));
  for (int i = 0; i < ${MAX_SITES}; i++) if (all(equal(uSites[i].zw, ax))) state = siteState(i);
  ring = (abs(ax.x) + abs(ax.y) + abs(ax.x + ax.y)) * 0.5;
}
float fw = max(fwidth(e), 1e-3);
float line = 1.0 - smoothstep(fw * 0.6, fw * 1.9, e);
vec3 lc = uCream;
float la = ring <= 3.0 ? 0.05 : 0.0;
if (state == 1.0) { la = 0.16; }
if (state == 2.0) { la = 0.32; lc = uYellow; }
if (state == 3.0) { la = 0.7; lc = uOrange; }
if (state == 4.0) { la = 0.04; }
if (state == 5.0) { la = 0.28; lc = uCream; }
if (all(equal(ax, uHov)) && state >= 0.0) { la = 0.95; lc = vec3(1.0); outgoingLight = mix(outgoingLight, vec3(1.0), 0.07); }
if (all(equal(ax, uSel))) { la = 1.0; lc = uYellow; line = 1.0 - smoothstep(fw * 1.2, fw * 3.2, e); }
outgoingLight = mix(outgoingLight, lc * (0.4 + 0.6 * uDay), line * la * uGrid);
#include <opaque_fragment>
`;

function seaUniforms(hexSize: number) {
  const c = (h: string) => new THREE.Color(h);

  return {
    uTime: { value: 0 },
    uHs: { value: 0.6 },
    uU10: { value: 5 },
    uGrid: { value: 1 },
    uHexSize: { value: hexSize },
    /** 1: the farm stands where the player drew it (a ring round each turbine), not on the hex grid. */
    uPlaced: { value: 0 },
    /** Those rings' radius (drawn m). */
    uMarkR: { value: 150 },
    uDay: { value: 1 },
    uWindDir: { value: new THREE.Vector2(1, 0) },
    uRes: { value: new THREE.Vector2(1, 1) },
    uSel: { value: new THREE.Vector2(99, 99) },
    uHov: { value: new THREE.Vector2(99, 99) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uDeep: { value: c('#0F6A76') },
    uShallow: { value: c('#2B9C9C') },
    uFoamCol: { value: c(PAL.white) },
    uCream: { value: c(PAL.cream) },
    uYellow: { value: c(PAL.sunflower) },
    uOrange: { value: c(PAL.orange) },
    tReflect: uniform<THREE.Texture | null>(null),
    uSites: { value: Array.from({ length: MAX_SITES }, () => new THREE.Vector4(0, 0, 99, 99)) },
    uSiteStates: { value: Array.from({ length: MAX_SITES / 4 }, () => new THREE.Vector4(-1, -1, -1, -1)) },
    uWake: { value: Array.from({ length: MAX_WAKE }, () => new THREE.Vector4(0, 0, 1, 0)) },
    uRings: { value: Array.from({ length: MAX_RINGS }, () => new THREE.Vector4()) },
    uShade: { value: Array.from({ length: MAX_SHADE }, () => new THREE.Vector4()) },
    uShadeS: { value: Array.from({ length: MAX_SHADE }, () => new THREE.Vector4()) },
    uSplash: { value: Array.from({ length: MAX_SPLASH }, () => new THREE.Vector4()) },
    uZones: { value: [new THREE.Vector4(), new THREE.Vector4()] },
    ...coastUniforms(),
    ...SHORE,
    uCloudShade: NPR.uCloudShade,
    uCloudCover: NPR.uCloudCover,
    uCloudOff: NPR.uCloudOff,
    uCloudScale: NPR.uCloudScale,
  } satisfies Record<string, THREE.IUniform>;
}

export type SeaUniforms = ReturnType<typeof seaUniforms>;

export interface SeaView {
  mesh: THREE.Mesh;
  uniforms: SeaUniforms;
}

export function makeSea(hexSize: number): SeaView {
  const uniforms = seaUniforms(hexSize);
  const mat = toon('#1B8A90');
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldP;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARS(coastN()))
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <opaque_fragment>', FINISH);
  };

  mat.customProgramCacheKey = () => 'sea-p03b';
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  mesh.userData.isSea = true;

  return { mesh, uniforms };
}
