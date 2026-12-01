// Post-processing shaders for the three art styles (see pipeline.js).
import * as THREE from 'three';
import { uniform } from './uniforms';

// Style A palette: palette v0 plus sea, sky and shade steps from the key art (sRGB).
export const PALETTE_A = [
  // sea and haze, dark to light (the key art's teals)
  '#082F3A',
  '#0E5E6F',
  '#17808A',
  '#2A9AA0',
  '#4DB3B5',
  '#79C7C4',
  '#A8DCD6',
  '#CFE6E4',
  // whites and greys (turbines), outline navy
  '#F7F7F2',
  '#D2D7DA',
  '#9AA3AA',
  '#5B6770',
  '#1C2B3A',
  // accents: TP yellow, safety orange, roofs, sand, grass, two blue-teals (sky, hazy sea), night, alert
  '#F7C548',
  '#C9941E',
  '#F26B21',
  '#C8553D',
  '#E8D5A8',
  '#7FB26A',
  '#5FA3B4',
  '#3F8FA6',
  '#2E4A73',
  '#E03131',
  '#FFB36B',
  // in-between tones for the long gradients (sea, sky, the hazy blue-teal distance), so they band in steps
  // instead of dithering
  '#126F7C',
  '#3BA6AA',
  '#63BDBC',
  '#90D1CD',
  '#BCE1DD',
  '#E3EFEB',
  '#A3C6CD',
  '#86B1C0',
  // the concept video's pixel sky (bands, bottom to top), turbine tones and line (tools/blender/turbine_upshot.py PAL.A)
  '#8CB2D4',
  '#7FA5CD',
  '#7197C4',
  '#5E84B8',
  '#4C72AE',
  '#EDEFEF',
  '#C2C6CA',
  '#848C93',
  '#1A2130',
  // underwater: the seabed through the water, deep and dark to bright shallow sand, and the fog of war's shroud
  '#0A2328',
  '#10363A',
  '#194C47',
  '#236152',
  '#2F735A',
  '#3E8561',
  '#539869',
  '#6DAA73',
  '#8DBB82',
  '#153540',
  // and the bluer water (Dave the Diver's Blue Hole): deep navy, the seabed's blue-greens (sampled from style B's
  // renders), turquoise shallows and light shafts
  '#07213A',
  '#0B2E4F',
  '#0F4C75',
  '#1E5B65',
  '#22616A',
  '#326869',
  '#3C706A',
  '#46786C',
  '#537F6E',
  '#435A48',
  '#678B60',
  '#798E74',
  '#8D9976',
  '#A9A882',
  '#C8B88A',
  '#46AEBB',
  '#9ADBD3',
  '#C9EEE6',
];

const EDGES = /* glsl */ `
#include <packing>
uniform sampler2D tColor, tDepth, tNormal;
uniform vec2 uRes;
uniform float uNear, uFar, uTime, uNight, uOrtho;
varying vec2 vUv;
float linZ(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return uOrtho > 0.5 ? -orthographicDepthToViewZ(d, uNear, uFar) : -perspectiveDepthToViewZ(d, uNear, uFar);
}
// The chart view (orthographic, ~60 km away) inks as if everything were 1.5 km off: close-up line weights, no
// distance fade; and a flat surface's depth runs linearly across the screen, so edges test its second difference.
const float ZCHART = 1500.0;
float zv(float z) { return uOrtho > 0.5 ? ZCHART : z; }
vec3 nrm(vec2 uv) { return texture2D(tNormal, uv).xyz * 2.0 - 1.0; }
// ---- ink weighted as in the concept renders (tools/blender/npr.py, InkShader) ----
uniform vec3 uSunView;                           // toward the sun, view space
// How sunlit the surface carrying a line is (N.L from -0.1 to 0.45, smoothed): at a silhouette, the nearer side.
float inkLit(vec2 uv, float z0, vec3 n0) {
  vec2 px = 1.5 / uRes; vec3 n = n0; float zb = z0;
  for (int i = 0; i < 4; i++) {
    vec2 o = i == 0 ? vec2(px.x, 0.0) : i == 1 ? vec2(-px.x, 0.0) : i == 2 ? vec2(0.0, px.y) : vec2(0.0, -px.y);
    float z = linZ(uv + o);
    if (z < zb * 0.96) { zb = z; n = nrm(uv + o); }
  }
  return smoothstep(-0.1, 0.45, dot(n, uSunView));
}
// Contours grow outward, so they never eat into shapes: a pixel is inked when a surface within w px lies well in
// front of it. w is fractional: under a pixel the line is lighter (coverage), up to 3 px.
float contour(vec2 uv, float w, float z0) {
  float e = 0.0;
  for (int k = 1; k <= 3; k++) {
    float cover = clamp(w - float(k) + 1.0, 0.0, 1.0);
    if (cover <= 0.0) break;
    for (int i = 0; i < 8; i++) {
      vec2 o = vec2(cos(float(i) * 0.7853982), sin(float(i) * 0.7853982)) * float(k) / uRes;
      float z = linZ(uv + o);
      if (z > 7000.0) continue;
      e = max(e, smoothstep(0.02, 0.05, (z0 - z) / z) * cover);
    }
  }
  return e;
}
// Contact shade (Blender's AO in npr.py): 2 levels around a threshold, toward the style's shade tone.
uniform sampler2D tAO;
uniform vec3 uAORatio;                           // shade tone / lit tone, per channel
uniform float uAOStr, uAOTh;
vec3 contactShade(vec3 c, vec2 uv) {
  if (uAOStr <= 0.0) return c;
  float dark = (1.0 - smoothstep(uAOTh - 0.08, uAOTh + 0.08, texture2D(tAO, uv).r)) * uAOStr;
  return mix(c, c * uAORatio, dark);
}
// Creases (interior detail): 1 px on one side, 2 px from w = 2.
float crease(vec2 uv, float w, vec3 n0, float z0) {
  if (z0 > 7000.0) return 0.0;
  vec2 px = 1.0 / uRes;
  float e = max(smoothstep(0.22, 0.4, 1.0 - dot(nrm(uv + vec2(px.x, 0.0)), n0)), smoothstep(0.22, 0.4, 1.0 - dot(nrm(uv + vec2(0.0, px.y)), n0)));
  float e2 = max(smoothstep(0.22, 0.4, 1.0 - dot(nrm(uv - vec2(px.x, 0.0)), n0)), smoothstep(0.22, 0.4, 1.0 - dot(nrm(uv - vec2(0.0, px.y)), n0)));
  return max(e * min(w, 1.0), e2 * clamp(w - 1.0, 0.0, 1.0));
}
// Edge strength at radius r px: depth jumps (silhouettes) and normal creases, faded out with distance so
// the far sea and horizon stay clean.
float edgeAt(vec2 uv, float r, float z0, vec3 n0) {
  vec2 px = r / uRes;
  float e = 0.0;
  if (uOrtho > 0.5) {
    for (int i = 0; i < 2; i++) {
      vec2 o = i == 0 ? vec2(px.x, 0.0) : vec2(0.0, px.y);
      e = max(e, smoothstep(0.02, 0.05, abs(linZ(uv + o) + linZ(uv - o) - 2.0 * z0) / ZCHART));
      e = max(e, smoothstep(0.22, 0.4, 1.0 - dot(nrm(uv + o), n0)));
      e = max(e, smoothstep(0.22, 0.4, 1.0 - dot(nrm(uv - o), n0)));
    }
    return e;
  }
  for (int i = 0; i < 4; i++) {
    vec2 o = i == 0 ? vec2(px.x, 0.0) : i == 1 ? vec2(-px.x, 0.0) : i == 2 ? vec2(0.0, px.y) : vec2(0.0, -px.y);
    float z = linZ(uv + o);
    float zn = min(z, z0);
    if (zn > 7000.0) continue;
    e = max(e, smoothstep(0.02, 0.05, abs(z - z0) / zn));
    e = max(e, smoothstep(0.22, 0.4, 1.0 - dot(nrm(uv + o), n0)));
  }
  return e;
}
// One-sided edges for the painterly style: a silhouette is inked only on the nearer object's rim and a crease
// only on one side, so a line is r wide instead of 2r.
float edgeRim(vec2 uv, float r, float z0, vec3 n0) {
  vec2 px = r / uRes;
  float e = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = i == 0 ? vec2(px.x, 0.0) : i == 1 ? vec2(-px.x, 0.0) : i == 2 ? vec2(0.0, px.y) : vec2(0.0, -px.y);
    float z = linZ(uv + o);
    if (z0 > 7000.0) continue;
    e = max(e, smoothstep(0.02, 0.05, (z - z0) / z0));                 // the neighbour lies well behind this pixel
    if (i == 0 || i == 2) e = max(e, smoothstep(0.22, 0.4, 1.0 - dot(nrm(uv + o), n0)));
  }
  return e;
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
`;

const A = /* glsl */ `
uniform vec3 uPalette[${PALETTE_A.length}];
float bayer4(vec2 p) {
  int x = int(mod(p.x, 4.0)), y = int(mod(p.y, 4.0));
  int i = x + y * 4;
  float m[16];
  m[0]=0.;m[1]=8.;m[2]=2.;m[3]=10.;m[4]=12.;m[5]=4.;m[6]=14.;m[7]=6.;m[8]=3.;m[9]=11.;m[10]=1.;m[11]=9.;m[12]=15.;m[13]=7.;m[14]=13.;m[15]=5.;
  for (int k = 0; k < 16; k++) if (k == i) return m[k] / 16.0 - 0.47;
  return 0.0;
}
// Pixel-art outline: ink the background pixel next to a nearer object (outside the sprite), so objects only
// a few art pixels wide keep their colour.
// Only real discontinuities count: across a flat surface (the sea at a grazing angle) 1/z changes linearly,
// so its second difference is ~0 however fast the depth runs away toward the horizon.
float outline(vec2 uv, float z0, float reach) {
  vec2 px = reach / uRes;
  float i0 = 1.0 / z0;
  for (int k = 0; k < 2; k++) {
    vec2 o = k == 0 ? vec2(px.x, 0.0) : vec2(0.0, px.y);
    float za = linZ(uv + o), zb = linZ(uv - o);
    if (uOrtho > 0.5) {                          // chart: depth is linear on flat ground, so ink a pixel only if it
      if ((z0 - 0.5 * (za + zb)) / ZCHART > 0.05) return 1.0;   // lies well behind its neighbours' mean (outside a token)
      continue;
    }
    float ia = 1.0 / za, ib = 1.0 / zb;
    float kink = abs(ia + ib - 2.0 * i0) / max(max(ia, ib), i0);
    float zn = min(za, zb);
    if (kink > 0.15 && zn < 6000.0 && (z0 - zn) / zn > 0.04) return 1.0;
  }
  return 0.0;
}
void main() {
  vec3 c = contactShade(texture2D(tColor, vUv).rgb, vUv);
  float z0 = linZ(vUv);
  // pixel ink as in the concept render: whole pixels, 2 px on the shadow side, 1 px where the sun falls
  float e = outline(vUv, z0, 1.0);
  if (e < 0.5 && uOrtho < 0.5 && inkLit(vUv, z0, nrm(vUv)) < 0.5) e = outline(vUv, z0, 2.0);
  vec3 s = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  s += bayer4(gl_FragCoord.xy) * 0.022;            // a light ordered dither: the palette's steps do most of the shading
  vec3 best = uPalette[0]; float bd = 1e9;
  for (int i = 0; i < ${PALETTE_A.length}; i++) { vec3 d = s - uPalette[i]; float dd = dot(d, d * vec3(0.9, 1.2, 0.7)); if (dd < bd) { bd = dd; best = uPalette[i]; } }
  best = mix(best, vec3(0.102, 0.129, 0.188), step(0.5, e));      // the concept's line colour, #1A2130
  gl_FragColor = vec4(pow(best, vec3(2.2)), 1.0);
}`;

const B = /* glsl */ `
void main() {
  vec3 c = contactShade(texture2D(tColor, vUv).rgb, vUv);
  float z0 = linZ(vUv);
  vec3 n0 = nrm(vUv);
  float e, lit = 0.5;
  if (uOrtho > 0.5) e = edgeAt(vUv, 1.0, z0, n0);
  else {
    // the concept's diorama ink (turbine_upshot.py, style B): contours 2.3 px on the shadow side and 0.45 of that
    // in the sun, creases 0.45 as heavy (0.8 of it in the sun), heavier near the camera ((ref / z)^0.6, 0.6-2)
    lit = inkLit(vUv, z0, n0);
    float dw = clamp(pow(700.0 / z0, 0.6), 0.6, 2.0);
    e = max(contour(vUv, 2.3 * mix(1.0, 0.45, lit) * dw, z0), crease(vUv, 2.3 * 0.45 * mix(1.0, 0.8, lit) * dw, n0, z0));
  }
  float fade = 1.0 - smoothstep(3200.0, 7000.0, zv(z0));
  vec3 ink = mix(vec3(0.0116, 0.0242, 0.0423), vec3(0.0612, 0.0666, 0.1022), lit);   // navy #1C2B3A in shadow, #46495A lit
  c = mix(c, ink, e * fade * (0.95 - 0.35 * uNight));
  gl_FragColor = vec4(c, 1.0);
}`;

const C = /* glsl */ `
// Anisotropic Kuwahara, as Blender's compositor node in the concept render (turbine_upshot.py: Anisotropic,
// size 3, sharpness 0.6, eccentricity 1.2), after Kyprianidis et al., "Anisotropic Kuwahara Filtering with
// Polynomial Weighting Functions" (2011). The structure tensor (sstShader, one pass) is smoothed here and
// gives each pixel an orientation and anisotropy; the filter then averages 8 sectors of an ellipse stretched
// along the local structure and weights them by how uniform they are, so shading turns into brush strokes
// that follow edges instead of square blocks.
uniform sampler2D tSst;
const float KR = 3.0, KQ = 8.0, KALPHA = 1.0 / 1.2;   // radius (px, Blender size 3), sharpness, 1 / eccentricity
vec3 kuwahara(vec2 uv) {
  vec2 px = 1.0 / uRes;
  // smoothed tensor (a 3x3 tent over the bilinear texture ~ a Gaussian of 2 px)
  vec3 g = vec3(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++)
    g += texture2D(tSst, uv + vec2(float(i), float(j)) * px * 1.5).xyz * (i == 0 && j == 0 ? 0.25 : (i == 0 || j == 0) ? 0.125 : 0.0625);
  float E = g.x, F = g.y, G = g.z, D = sqrt((G - E) * (G - E) + 4.0 * F * F);
  float l1 = 0.5 * (G + E + D), l2 = 0.5 * (G + E - D);
  vec2 t = vec2(l1 - E, -F);
  t = length(t) > 1e-6 ? normalize(t) : vec2(0.0, 1.0);
  float phi = -atan(t.y, t.x);
  float A = l1 + l2 > 1e-6 ? (l1 - l2) / (l1 + l2) : 0.0;
  float a = KR * clamp((KALPHA + A) / KALPHA, 0.1, 2.0), b = KR * clamp(KALPHA / (KALPHA + A), 0.1, 2.0);
  float cp = cos(phi), sp = sin(phi);
  mat2 SR = mat2(0.5 / a, 0.0, 0.0, 0.5 / b) * mat2(cp, -sp, sp, cp);
  int mx = int(sqrt(a * a * cp * cp + b * b * sp * sp)), my = int(sqrt(a * a * sp * sp + b * b * cp * cp));
  const float ZETA = 2.0 / KR, ZC = 0.58;
  float eta = (0.1 + cos(ZC)) / (sin(ZC) * sin(ZC));
  vec4 m[8]; vec3 s[8];
  for (int k = 0; k < 8; k++) { m[k] = vec4(0.0); s[k] = vec3(0.0); }
  for (int j = -8; j <= 8; j++) {
    if (j < -my || j > my) continue;
    for (int i = -8; i <= 8; i++) {
      if (i < -mx || i > mx) continue;
      vec2 v = SR * vec2(float(i), float(j));
      if (dot(v, v) > 0.25) continue;
      vec3 c = texture2D(tColor, uv + vec2(float(i), float(j)) * px).rgb;
      float w[8];
      float sum = 0.0, z;
      float vxx = ZETA - eta * v.x * v.x, vyy = ZETA - eta * v.y * v.y;
      z = max(0.0, v.y + vxx); w[0] = z * z; z = max(0.0, -v.x + vyy); w[2] = z * z;
      z = max(0.0, -v.y + vxx); w[4] = z * z; z = max(0.0, v.x + vyy); w[6] = z * z;
      vec2 v2 = 0.7071068 * vec2(v.x - v.y, v.x + v.y);
      vxx = ZETA - eta * v2.x * v2.x; vyy = ZETA - eta * v2.y * v2.y;
      z = max(0.0, v2.y + vxx); w[1] = z * z; z = max(0.0, -v2.x + vyy); w[3] = z * z;
      z = max(0.0, -v2.y + vxx); w[5] = z * z; z = max(0.0, v2.x + vyy); w[7] = z * z;
      for (int k = 0; k < 8; k++) sum += w[k];
      float gw = exp(-3.125 * dot(v, v)) / max(sum, 1e-6);
      for (int k = 0; k < 8; k++) { float wk = w[k] * gw; m[k] += vec4(c * wk, wk); s[k] += c * c * wk; }
    }
  }
  vec4 o = vec4(0.0);
  for (int k = 0; k < 8; k++) {
    if (m[k].w <= 0.0) continue;
    vec3 mu = m[k].rgb / m[k].w, var = abs(s[k] / m[k].w - mu * mu);
    float wk = 1.0 / (1.0 + pow(1000.0 * (var.r + var.g + var.b), 0.5 * KQ));
    o += vec4(mu * wk, wk);
  }
  return o.w > 0.0 ? o.rgb / o.w : texture2D(tColor, uv).rgb;
}
void main() {
  vec3 c = contactShade(kuwahara(vUv), vUv);
  float z0 = linZ(vUv);
  vec3 n0 = nrm(vUv);
  float wob = vnoise(vUv * uRes / 18.0 + uTime * 0.05);
  float e = uOrtho > 0.5 ? edgeAt(vUv, 0.6 + 0.6 * wob, z0, n0) : edgeRim(vUv, 1.0 + 1.0 * wob, z0, n0);   // fine, wavering lines
  // the concept's painted ink: lost in the light (0.12 of the weight), found in shadow; soft brown #4A4038 in
  // shadow to a light ochre #9C8563 in the sun, alpha 0.9
  float lit = uOrtho > 0.5 ? 0.5 : inkLit(vUv, z0, n0);
  float fade = 1.0 - smoothstep(2500.0, 6500.0, zv(z0));
  vec3 ink = mix(vec3(0.0685, 0.0513, 0.0395), vec3(0.3325, 0.2346, 0.1248), lit);
  c = mix(c, ink, e * mix(1.0, 0.12, lit) * fade * 0.9);
  float grain = vnoise(vUv * uRes / 2.5) * 0.6 + vnoise(vUv * uRes / 9.0) * 0.4;
  c *= 0.93 + 0.08 * grain;                                           // paper
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function compositeShader(style: 'A' | 'B' | 'C') {
  return {
    uniforms: {
      tColor: uniform<THREE.Texture | null>(null),
      tDepth: uniform<THREE.Texture | null>(null),
      tNormal: uniform<THREE.Texture | null>(null),
      uRes: uniform(new THREE.Vector2(1, 1)),
      uNear: { value: 1 },
      uFar: { value: 1000 },
      uTime: { value: 0 },
      uNight: { value: 0 },
      uOrtho: { value: 0 },
      uPalette: uniform<THREE.Color[]>([]),
      uSunView: { value: new THREE.Vector3(0, 1, 0) },
      tSst: uniform<THREE.Texture | null>(null),
      tAO: uniform<THREE.Texture | null>(null),
      uAORatio: { value: new THREE.Vector3(1, 1, 1) },
      uAOStr: { value: 0 },
      uAOTh: { value: 0.9 },
    },
    vertexShader: VERT,
    fragmentShader: EDGES + (style === 'A' ? A : style === 'B' ? B : C),
    depthTest: false,
    depthWrite: false,
  };
}

// Contact shading (Blender's Ambient Occlusion node in npr.py: corners darken to the shade tone in two levels).
// Screen-space AO from the depth and normal passes: 12 samples in the hemisphere over each pixel's view-space
// normal, rotated per pixel, within a radius that grows with distance (3 m close up, as in the concept renders,
// up to 14 m far out, so a corner still reads as a few pixels); the sea itself (y < 2.5 m) takes none.
export function aoShader() {
  const kernel = [];
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  for (let i = 0; i < 12; i++) {
    const v = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 0.85 + 0.15).normalize();
    const s = i / 12;
    kernel.push(v.multiplyScalar(0.15 + 0.85 * s * s));
  }

  return {
    uniforms: {
      tDepth: uniform<THREE.Texture | null>(null),
      tNormal: uniform<THREE.Texture | null>(null),
      uRes: { value: new THREE.Vector2(1, 1) },
      uProj: { value: new THREE.Matrix4() },
      uInvProj: { value: new THREE.Matrix4() },
      uViewToWorld: { value: new THREE.Matrix4() },
      uKernel: { value: kernel },
    },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDepth, tNormal; uniform vec2 uRes; uniform mat4 uProj, uInvProj, uViewToWorld;
      uniform vec3 uKernel[12];
      varying vec2 vUv;
      vec3 viewPos(vec2 uv, float d) { vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
      void main() {
        float d = texture2D(tDepth, vUv).x;
        if (d >= 1.0) { gl_FragColor = vec4(1.0); return; }
        vec3 P = viewPos(vUv, d);
        if ((uViewToWorld * vec4(P, 1.0)).y < 2.5 || -P.z > 7000.0) { gl_FragColor = vec4(1.0); return; }   // the sea, the far
        vec3 N = normalize(texture2D(tNormal, vUv).xyz * 2.0 - 1.0);
        float a = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        vec3 rv = vec3(cos(a), sin(a), 0.0);
        vec3 T = normalize(rv - N * dot(rv, N)), B = cross(N, T);
        mat3 TBN = mat3(T, B, N);
        float R = clamp(-P.z * 0.012, 3.0, 14.0), occ = 0.0;
        for (int i = 0; i < 12; i++) {
          vec3 Q = P + TBN * uKernel[i] * R;
          vec4 c = uProj * vec4(Q, 1.0);
          vec2 q = c.xy / c.w * 0.5 + 0.5;
          if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) continue;
          float sd = texture2D(tDepth, q).x;
          if (sd >= 1.0) continue;
          float sz = viewPos(q, sd).z;
          occ += step(Q.z + 0.03 * R, sz) * smoothstep(0.0, 1.0, R / abs(P.z - sz));
        }
        gl_FragColor = vec4(vec3(1.0 - occ / 12.0), 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
  };
}

// 4x4 depth-aware blur of the AO (smooths the per-pixel rotation without bleeding across silhouettes).
export function aoBlurShader() {
  return {
    uniforms: {
      tAO: uniform<THREE.Texture | null>(null),
      tDepth: uniform<THREE.Texture | null>(null),
      uRes: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tAO, tDepth; uniform vec2 uRes; varying vec2 vUv;
      void main() {
        float z0 = texture2D(tDepth, vUv).x, s = 0.0, w = 0.0;
        for (int j = -2; j < 2; j++) for (int i = -2; i < 2; i++) {
          vec2 uv = vUv + (vec2(float(i), float(j)) + 0.5) / uRes;
          float k = exp(-abs(texture2D(tDepth, uv).x - z0) * 4000.0);
          s += texture2D(tAO, uv).r * k; w += k;
        }
        gl_FragColor = vec4(vec3(s / max(w, 1e-4)), 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
  };
}

// Structure tensor for the painterly Kuwahara: Sobel derivatives of the colour, (fx.fx, fx.fy, fy.fy).
export function sstShader() {
  return {
    uniforms: { tColor: uniform<THREE.Texture | null>(null), uRes: uniform(new THREE.Vector2(1, 1)) },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tColor; uniform vec2 uRes; varying vec2 vUv;
      vec3 at(float x, float y) { return texture2D(tColor, vUv + vec2(x, y) / uRes).rgb; }
      void main() {
        vec3 fx = (-1.0 * at(-1.0, -1.0) - 2.0 * at(-1.0, 0.0) - 1.0 * at(-1.0, 1.0) + at(1.0, -1.0) + 2.0 * at(1.0, 0.0) + at(1.0, 1.0)) / 4.0;
        vec3 fy = (-1.0 * at(-1.0, -1.0) - 2.0 * at(0.0, -1.0) - 1.0 * at(1.0, -1.0) + at(-1.0, 1.0) + 2.0 * at(0.0, 1.0) + at(1.0, 1.0)) / 4.0;
        gl_FragColor = vec4(dot(fx, fx), dot(fx, fy), dot(fy, fy), 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
  };
}

export function tiltShader() {
  return {
    uniforms: { tColor: uniform<THREE.Texture | null>(null), uRes: uniform(new THREE.Vector2(1, 1)) },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tColor; uniform vec2 uRes; varying vec2 vUv;
      void main() {
        float b = smoothstep(0.2, 0.5, abs(vUv.y - 0.52)) * 5.0;       // blur top and bottom bands
        vec2 px = b / uRes;
        vec3 c = texture2D(tColor, vUv).rgb * 0.2;
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.785398;
          c += texture2D(tColor, vUv + vec2(cos(a), sin(a)) * px).rgb * 0.06
             + texture2D(tColor, vUv + vec2(cos(a + 0.39), sin(a + 0.39)) * px * 0.5).rgb * 0.04;
        }
        float vig = smoothstep(1.15, 0.45, length((vUv - 0.5) * vec2(1.1, 1.0)));
        c *= 0.86 + 0.14 * vig;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
    depthTest: false,
    depthWrite: false,
  };
}

export function copyShader() {
  return {
    uniforms: { tColor: uniform<THREE.Texture | null>(null) },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `uniform sampler2D tColor; varying vec2 vUv;
      void main() { gl_FragColor = texture2D(tColor, vUv); 
      #include <colorspace_fragment>
      }`,
    depthTest: false,
    depthWrite: false,
  };
}
