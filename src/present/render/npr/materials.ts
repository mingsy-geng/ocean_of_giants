// NPR materials, ported from the concept-art toolkit (tools/blender/npr.py, the Blender/EEVEE shaders of the
// turbine up-shot videos) so the game is shaded the way the concept videos are. Every surface is a
// MeshToonMaterial (for its lights, shadows and fog) whose lighting is replaced, as in Blender's graph:
//   light     the sun's N.L (with cast shadows) plus the world light (hemisphere), normalised so full noon sun
//             on a facing surface is 1 (Blender: Diffuse BSDF -> Shader to RGB / light_scale)
//   tones     a ramp of palette tones over that value (constant bands for A, eased for B and C), applied to
//             the surface colour: warm cream in the sun, cool grey in the shade, as in the concept palettes
//   tint      the shade takes the hue of the light that reached it (the sky's cyan, the sea's teal below),
//             by the style's amount; lit surfaces keep the palette tones. The time of day comes in as one
//             light tint relative to noon (golden hour, moonlight), since the concept scenes are all noon.
//   A dither  a 1-pixel checkerboard nudge at band edges;  B rim + highlight  a sky-coloured bounce on the
//   side away from the sun and a thresholded sun sheen;  C brush + edge  object-space stroke noise before
//   the ramp and darker paint toward silhouettes.
// The per-style numbers are the Blender ones (turbine_upshot.py), tones taken relative to its white turbine.
// Underwater: in the underwater view every surface below the sea is lit through the water. Sunlight reaching
// depth d has crossed d / cos(refracted sun zenith) of water, and the light back up to the eye d / (view ray's
// slope); each is attenuated per channel (red first, so the deep turns teal), and the water between adds its own
// colour. The surface light level follows the time of day and the clouds.
import * as THREE from 'three';
import { found } from '../../../kernel';

const registry = new Set<THREE.Material>();

const lin = (hex: string) => new THREE.Color(hex); // THREE.Color parses sRGB hex into linear

const rel = (hex: string, white = '#F7F7F2') => {
  const c = lin(hex),
    w = lin(white);

  return new THREE.Vector3(c.r / w.r, c.g / w.g, c.b / w.b);
};

export type StyleKey = 'A' | 'B' | 'C';

export interface StyleDef {
  stops: number[];
  tones: string[];
  ease: number;
  amb: number;
  tint: number;
  dither?: number;
  brush?: number;
  ao: { th: number; strength: number; tone: string };
  sky: { zen: string; hor: string };
  rim?: { width: number; tone: string; strength: number };
  spec?: { th: number; soft: number; color: string; strength: number };
  edge?: { tone: string; from: number; to: number };
  streaks?: number;
}

// Concept palettes (tools/blender/turbine_upshot.py PAL, sampled from the concept clips with look_match.py).
export const STYLES: Record<StyleKey, StyleDef> = {
  A: {
    stops: [0.0, 0.3, 0.62],
    tones: ['#848C93', '#C2C6CA', '#EDEFEF'],
    ease: 0,
    amb: 0.3,
    tint: 0,
    dither: 0.03,
    ao: { th: 0.9, strength: 1.0, tone: '#848C93' },
    sky: { zen: '#4C72AE', hor: '#8CB2D4' },
  },
  B: {
    stops: [0.3, 0.5, 0.68, 0.86],
    tones: ['#8F969E', '#B7BCC0', '#E2D5C6', '#F7E3C9'],
    ease: 1,
    amb: 0.45,
    tint: 0.35,
    rim: { width: 0.25, tone: '#D5E6E8', strength: 0.7 },
    spec: { th: 1.4, soft: 0.3, color: '#FFF6E6', strength: 0.5 },
    ao: { th: 0.9, strength: 0.7, tone: '#B7BCC0' },
    sky: { zen: '#79BCD6', hor: '#B8DDDC' },
  },
  C: {
    stops: [0.15, 0.3, 0.6],
    tones: ['#7A6448', '#BFA67C', '#F7E6BA'],
    ease: 1,
    amb: 0.3,
    tint: 0,
    brush: 0.25,
    edge: { tone: '#4A4038', from: 0.62, to: 0.98 },
    ao: { th: 0.9, strength: 0.7, tone: '#7A6448' },
    sky: { zen: '#5191C4', hor: '#7AB5D3' },
    streaks: 0.9,
  },
};

/** The composite's contact shade: the AO tone relative to the lit tone (per channel), its threshold and strength. */
export interface ContactShade {
  ratio: THREE.Vector3;
  th: number;
  strength: number;
}

// Contact shade for the composite: the AO tone relative to the lit tone (per channel), threshold, strength.
export function contactShade(style: StyleKey): ContactShade {
  const S = STYLES[style],
    a = rel(S.ao.tone),
    b = rel(found(S.tones.at(-1), "the ramp's last tone"));

  return { ratio: new THREE.Vector3(a.x / b.x, a.y / b.y, a.z / b.z), th: S.ao.th, strength: S.ao.strength };
}

// One set of uniforms shared by every NPR material (the style switches them all at once).
export const NPR = {
  uStops: { value: new THREE.Vector4() },
  uTone0: { value: new THREE.Vector3() },
  uTone1: { value: new THREE.Vector3() },
  uTone2: { value: new THREE.Vector3() },
  uTone3: { value: new THREE.Vector3() },
  uEase: { value: 1 },
  uAmbShare: { value: 0.4 },
  uSunRef: { value: 2.5 },
  uAmbRef: { value: 0.9 },
  uLightTint: { value: new THREE.Vector3(1, 1, 1) },
  uTint: { value: 0 },
  uNight: { value: 0 },
  uDither: { value: 0 },
  uBrush: { value: 0 },
  uBrushFreq: { value: new THREE.Vector3(0.6, 0.05, 0.6) },
  uEdge: { value: 0 },
  uEdgeTone: { value: new THREE.Vector3() },
  uEdgeFrom: { value: 0.62 },
  uEdgeTo: { value: 0.98 },
  uRim: { value: 0 },
  uRimTone: { value: new THREE.Vector3() },
  uRimWidth: { value: 0.25 },
  uSpec: { value: 0 },
  uSpecCol: { value: new THREE.Vector3() },
  uSpecTh: { value: 1.4 },
  uSpecSoft: { value: 0.3 },
  // underwater view: on/off, attenuation per metre (r, g, b), the water's in-scattered colour, the refracted sun's
  // cos(zenith), the light at the surface (0 night .. 1 clear noon). The water is clearer and bluer than the North
  // Sea's (a legibility fudge, and Dave the Diver's look): blue carries furthest, so the shallows read turquoise and
  // the deep blue; the seabed at 30 m keeps ~45% of its blue, ~35% of its green, ~8% of its red.
  // clouds' shadows: a drifting field of cloud over the world that takes the sun off what it covers, as
  // much as the sky's cover and the weather say (sunny spells in fair weather, a dark, broken sky in a storm)
  uCloudShade: { value: 0 },
  uCloudCover: { value: 0.3 },
  uCloudOff: { value: new THREE.Vector2() },
  uCloudScale: { value: 2400 },
  uUnder: { value: 0 },
  uWaterK: { value: new THREE.Vector3(0.028, 0.0115, 0.0085) },
  uWaterCol: { value: new THREE.Vector3(0.008, 0.08, 0.14) },
  uWaterSun: { value: 0.8 },
  uWaterLight: { value: 1 },
};

// Light through the water, for any shader that has vNprWorld and the NPR uniforms (the seabed and cables use it).
export const WATER_GLSL = /* glsl */ `
vec3 nprWater( vec3 col, vec3 wp ) {
  if ( uUnder < 0.5 || wp.y >= 0.0 ) return col;
  float d = -wp.y;
  vec3 V = normalize( cameraPosition - wp );
  float up = d / max( V.y, 0.2 ), down = d / max( uWaterSun, 0.25 );
  vec3 Tu = exp( -uWaterK * up );
  return col * exp( -uWaterK * down ) * Tu + uWaterCol * uWaterLight * ( 1.0 - Tu );
}
`;

// The clouds' shadow at a point on the ground or sea (world x, z): 0 in the sun, up to uCloudShade under a cloud.
// Three octaves of value noise (a hash that keeps its precision far from the origin), drifting with the wind.
export const CLOUD_GLSL = /* glsl */ `
uniform float uCloudShade, uCloudCover, uCloudScale;
uniform vec2 uCloudOff;
float nprH2( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float nprN2( vec2 p ) { vec2 i = floor( p ), f = fract( p ), u = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( nprH2( i ), nprH2( i + vec2( 1, 0 ) ), u.x ), mix( nprH2( i + vec2( 0, 1 ) ), nprH2( i + vec2( 1, 1 ) ), u.x ), u.y ); }
float nprCloud( vec2 xz ) {
  if ( uCloudShade <= 0.0 ) return 0.0;
  vec2 p = ( xz + uCloudOff ) / uCloudScale;
  float c = 0.55 * nprN2( p ) + 0.3 * nprN2( p * 2.13 + 5.2 ) + 0.15 * nprN2( p * 4.7 + 1.7 );
  return uCloudShade * smoothstep( 1.0 - uCloudCover - 0.08, 1.0 - uCloudCover + 0.1, c );
}
`;

const PARS = /* glsl */ `
varying vec3 vViewPosition;
varying vec3 vNprObj;
varying vec3 vNprWorld;
uniform float uUnder, uWaterSun, uWaterLight;
uniform vec3 uWaterK, uWaterCol;
${WATER_GLSL}
${CLOUD_GLSL}
struct ToonMaterial { vec3 diffuseColor; };
uniform vec4 uStops;
uniform vec3 uTone0, uTone1, uTone2, uTone3, uLightTint, uBrushFreq, uEdgeTone, uRimTone, uSpecCol;
uniform float uEase, uAmbShare, uSunRef, uAmbRef, uTint, uNight, uDither, uBrush, uEdge, uEdgeFrom, uEdgeTo,
  uRim, uRimWidth, uSpec, uSpecTh, uSpecSoft;
vec3 nprSunRGB = vec3(0.0);
vec3 nprAmbRGB = vec3(0.0);
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
  nprSunRGB += saturate( dot( geometryNormal, directLight.direction ) ) * directLight.color;   // N.L, shadowed
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
  nprAmbRGB += irradiance;                                                                     // the world light
}
#define RE_Direct RE_Direct_Toon
#define RE_IndirectDiffuse RE_IndirectDiffuse_Toon
float nprHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float nprNoise( vec3 x ) {
  vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( nprHash( i ), nprHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( nprHash( i + vec3( 0, 1, 0 ) ), nprHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( nprHash( i + vec3( 0, 0, 1 ) ), nprHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( nprHash( i + vec3( 0, 1, 1 ) ), nprHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
float nprFbm( vec3 p ) { float a = 0.5, s = 0.0; for ( int i = 0; i < 4; i ++ ) { s += a * nprNoise( p ); p *= 2.02; a *= 0.55; } return s / 0.9; }
vec3 nprRamp( float x ) {
  if ( uEase < 0.5 ) return x < uStops.y ? uTone0 : x < uStops.z ? uTone1 : x < uStops.w ? uTone2 : uTone3;   // CONSTANT
  if ( x <= uStops.x ) return uTone0;                                                                        // EASE
  if ( x < uStops.y ) return mix( uTone0, uTone1, smoothstep( uStops.x, uStops.y, x ) );
  if ( x < uStops.z ) return mix( uTone1, uTone2, smoothstep( uStops.y, uStops.z, x ) );
  if ( x < uStops.w ) return mix( uTone2, uTone3, smoothstep( uStops.z, uStops.w, x ) );
  return uTone3;
}
`;

const SHADE = /* glsl */ `
  #if NUM_DIR_LIGHTS > 0
    vec3 nprSunDir = directionalLights[ 0 ].direction;
  #else
    vec3 nprSunDir = vec3( 0.0, 1.0, 0.0 );
  #endif
  float nprSun = luminance( nprSunRGB ) / uSunRef * ( 1.0 - nprCloud( vNprWorld.xz ) );               // under a cloud's shadow
  float nprLight = nprSun + luminance( nprAmbRGB ) / uAmbRef * uAmbShare;
  nprLight += uDither * ( mod( floor( gl_FragCoord.x ) + floor( gl_FragCoord.y ), 2.0 ) * 2.0 - 1.0 );   // A: 1-px checker
  if ( uBrush > 0.0 ) {                                                                                  // C: brush strokes
    vec3 q = vNprObj * uBrushFreq;
    nprLight += ( nprFbm( q ) - 0.5 ) * uBrush * ( 1.0 - smoothstep( 0.35, 1.2, length( fwidth( q ) ) ) );
  }
  vec3 nprCol = diffuseColor.rgb * nprRamp( nprLight );
  // Blender's tint: in the shade, the hue of the light that arrived (sky above, sea below); then the time of day
  float nprShade = 1.0 - smoothstep( uStops.x, uStops.y + 0.1, nprLight );
  vec3 nprHue = nprAmbRGB / max( luminance( nprAmbRGB ), 1e-4 );
  nprCol *= mix( vec3( 1.0 ), nprHue, nprShade * max( uTint, 0.6 * uNight ) );
  nprCol *= mix( 0.3, 1.0, smoothstep( 0.0, max( uStops.x, 0.25 ) + 0.05, nprLight ) );              // below the ramp: darker
  float nprFacing = 1.0 - abs( dot( normal, geometryViewDir ) );
  if ( uRim > 0.0 ) {                                                                                    // B: bounce rim
    vec2 away = -normalize( nprSunDir.xy + vec2( 1e-4 ) );
    float m = smoothstep( 1.0 - uRimWidth - 0.05, 1.0 - uRimWidth + 0.05, nprFacing ) * smoothstep( 0.25, 0.45, dot( normalize( normal.xy + vec2( 1e-4 ) ), away ) );
    nprCol = mix( nprCol, diffuseColor.rgb * uRimTone, m * uRim * ( 1.0 - uNight ) );
  }
  if ( uSpec > 0.0 ) {                                                                                   // B: sun sheen
    float s = pow( saturate( dot( normal, normalize( nprSunDir + geometryViewDir ) ) ), 48.0 ) * nprSun * 2.0;
    nprCol = mix( nprCol, uSpecCol, smoothstep( uSpecTh - uSpecSoft, uSpecTh + uSpecSoft, s ) * uSpec );
  }
  if ( uEdge > 0.0 ) nprCol = mix( nprCol, diffuseColor.rgb * uEdgeTone, smoothstep( uEdgeFrom, uEdgeTo, nprFacing ) * uEdge );   // C
  nprCol *= uLightTint * mix( 1.0, 0.35, uNight );                                                      // time of day
  vec3 outgoingLight = nprWater( nprCol + totalEmissiveRadiance, vNprWorld );                            // underwater view
`;

// The NPR lighting for a MeshToonMaterial's shader (onBeforeCompile); custom materials call it, then add their own.
export function nprPatch(shader: THREE.WebGLProgramParametersWithUniforms): void {
  Object.assign(shader.uniforms, NPR);
  shader.vertexShader = shader.vertexShader
    .replace(
      'varying vec3 vViewPosition;',
      'varying vec3 vViewPosition;\nvarying vec3 vNprObj;\nvarying vec3 vNprWorld;',
    )
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvNprObj = transformed;')
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
\tvec4 nprW = vec4( transformed, 1.0 );
\t#ifdef USE_INSTANCING
\t\tnprW = instanceMatrix * nprW;
\t#endif
\tvNprWorld = ( modelMatrix * nprW ).xyz;`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace('varying vec3 vViewPosition;', '')
    .replace('#include <lights_toon_pars_fragment>', PARS)
    .replace(
      'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
      SHADE,
    );
}

export function toon(
  color: THREE.ColorRepresentation,
  opts: THREE.MeshToonMaterialParameters = {},
): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ color, ...opts });
  m.onBeforeCompile = nprPatch;
  m.customProgramCacheKey = () => 'npr2';
  registry.add(m);

  return m;
}

// Switch every NPR material to a style's numbers (and return them, for the sky).
export function setRamp(style: StyleKey): StyleDef {
  const S = STYLES[style],
    u = NPR;

  const st = [...S.stops, 99, 99, 99].slice(0, 4),
    last = found(S.tones.at(-1), "the ramp's last tone"),
    tones = [...S.tones, last, last].slice(0, 4);

  u.uStops.value.set(st[0], st[1], st[2], st[3]);
  const toneU = [u.uTone0, u.uTone1, u.uTone2, u.uTone3];
  tones.forEach((h, i) => toneU[i].value.copy(rel(h)));
  u.uEase.value = S.ease;
  u.uAmbShare.value = S.amb;
  u.uTint.value = S.tint;
  u.uDither.value = S.dither ?? 0;
  u.uBrush.value = S.brush ?? 0;
  u.uEdge.value = S.edge ? 1 : 0;

  if (S.edge) {
    u.uEdgeTone.value.copy(rel(S.edge.tone));
    u.uEdgeFrom.value = S.edge.from;
    u.uEdgeTo.value = S.edge.to;
  }

  u.uRim.value = S.rim ? S.rim.strength : 0;

  if (S.rim) {
    u.uRimTone.value.copy(rel(S.rim.tone));
    u.uRimWidth.value = S.rim.width;
  }

  u.uSpec.value = S.spec ? S.spec.strength : 0;

  if (S.spec) {
    const c = lin(S.spec.color);
    u.uSpecCol.value.set(c.r, c.g, c.b);
    u.uSpecTh.value = S.spec.th;
    u.uSpecSoft.value = S.spec.soft;
  }

  return S;
}

export function glow(color: THREE.ColorRepresentation, intensity = 1): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(intensity),
    toneMapped: false,
    fog: false,
  });
}

export const PAL = {
  deepTeal: '#0E5E6F',
  turquoise: '#3FB8AF',
  seaFoam: '#9FE3D2',
  white: '#F7F7F2',
  orange: '#F26B21',
  sunflower: '#F7C548',
  terracotta: '#C8553D',
  cream: '#F4E9D8',
  navy: '#1C2B3A',
  slate: '#5B6770',
  green: '#6CC070',
  red: '#E03131',
  sand: '#E8D5A8',
  grey: '#9AA3AA',
  darkGrey: '#3A424A',
};
