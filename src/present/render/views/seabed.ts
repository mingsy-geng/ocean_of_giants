// The seabed, seen in the underwater view: a grid that follows the camera, displaced in the vertex shader from the
// baked bathymetry (bathymetry.js: chart depth, true depth, sand-wave amplitude and phase) and blended by the
// survey's coverage. Surveyed seabed shows its true shape, its sand waves and its sediments; the rest shows only the
// chart's smooth depths under the fog of war (a dark shroud with the chart's hatching, shallows a little lighter, as
// the chart knows them). Shaded by the NPR materials (the art styles and the light through the water); caustics
// play over it in shallow, sunny water. The cables use the same height function (SEABED_GLSL), so they lie on it.
import * as THREE from 'three';
import { toon, nprPatch } from '../npr/materials';
import { BOUNDS } from '../map';
import type { Bathymetry } from '../../../libs/maritime/env/bathymetry';
import type { Survey } from '../../../libs/maritime/env/survey';
import { uniform } from '../npr/uniforms';

const N = 320; // grid cells per side

// Uniforms shared by the seabed, its normal pass and the cables.
// (the map's bounds and the sand waves' carrier are set by makeSeabed, before anything draws)
export const SEABED = {
  tBathy: uniform<THREE.DataTexture | null>(null),
  tCover: uniform<THREE.DataTexture | null>(null),
  uBounds: { value: new THREE.Vector4(0, 0, 1, 1) },
  uSwDir: { value: new THREE.Vector2(1, 0) },
  uSwK: { value: 0 },
  uRevealAll: { value: 0 },
  uSbCenter: { value: new THREE.Vector2() },
  uSbSize: { value: 4800 },
  uSbN: { value: N },
  uTime: { value: 0 },
  uCaustic: { value: 0 },
  tVeg: uniform<THREE.Texture | null>(null), // where plants grow (vegetation.js): r seagrass, g kelp, b rock, a deep rock life
  // piling: the pile (x, z), the bubble curtain's outer radius and its amplitude factor outside it; each hammer
  // strike's pulse (age s, energy 0..1); the disturbance and observers' zones (x, z, radius, alpha)
  uPulseC: { value: new THREE.Vector4(0, 0, 0, 1) },
  uPulseT: { value: Array.from({ length: 6 }, () => -1) },
  uPulseE: { value: Array.from({ length: 6 }, () => 0) },
  uZones: { value: [new THREE.Vector4(), new THREE.Vector4()] },
};

// Seabed height (depth, m) at a world point, blended from chart to truth by the survey (as Bathymetry.depthAt).
export const SEABED_GLSL = /* glsl */ `
uniform sampler2D tBathy, tCover;
uniform vec4 uBounds;
uniform vec2 uSwDir, uSbCenter;
uniform float uSwK, uRevealAll, uSbSize, uSbN;
vec2 sbUV( vec2 p ) { return ( p - uBounds.xy ) * uBounds.zw; }
float sbReveal( vec2 p ) { return max( uRevealAll, texture2D( tCover, sbUV( p ) ).r ); }
float sbDepth( vec2 p, float reveal ) {
  vec4 b = texture2D( tBathy, sbUV( p ) );
  float th = uSwK * dot( p, uSwDir ) + b.a;
  return mix( b.r, b.g - b.b * ( sin( th ) + 0.28 * sin( 2.0 * th ) ), reveal );
}
// the grid vertex's world point, depth, survey and normal. The baked depths are bilinear (a slope that jumps at every
// 50 m texel), so their slope is taken over 60 m either side; the sand waves' slope is exact (their derivative).
vec2 sbPoint( vec2 grid ) { return uSbCenter + vec2( grid.x, -grid.y ) * uSbSize; }
float sbBase( vec2 p, float reveal ) { vec4 b = texture2D( tBathy, sbUV( p ) ); return mix( b.r, b.g, reveal ); }
vec3 sbNormal( vec2 p, float reveal ) {
  float e = max( uSbSize / uSbN, 60.0 );
  vec2 g = vec2( sbBase( p + vec2( e, 0.0 ), reveal ) - sbBase( p - vec2( e, 0.0 ), reveal ),
                 sbBase( p + vec2( 0.0, e ), reveal ) - sbBase( p - vec2( 0.0, e ), reveal ) ) / ( 2.0 * e );   // depth slope
  vec4 b = texture2D( tBathy, sbUV( p ) );
  float th = uSwK * dot( p, uSwDir ) + b.a;
  g -= reveal * b.b * ( cos( th ) + 0.56 * cos( 2.0 * th ) ) * uSwK * uSwDir;                        // sand waves raise it
  return normalize( vec3( g.x, 1.0, g.y ) );             // height is -depth: its slope is -g
}
`;

const FRAG_PARS = /* glsl */ `
varying vec2 vSbP;
varying float vSbD, vSbR, vSbCrest, vSbAmp;
uniform vec3 uSand, uMud, uGravel, uShroud;
uniform float uTime, uCaustic;
uniform sampler2D tVeg;
uniform vec4 uBounds;
uniform vec4 uPulseC, uZones[2];
uniform float uPulseT[6], uPulseE[6];
float sbHash( vec2 p ) { vec3 q = fract( p.xyx * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float sbNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ), u = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( sbHash( i ), sbHash( i + vec2( 1, 0 ) ), u.x ), mix( sbHash( i + vec2( 0, 1 ) ), sbHash( i + vec2( 1, 1 ) ), u.x ), u.y );
}
// three rotated octaves: one octave of value noise, thresholded, makes squares aligned to its lattice
float sbFbm( vec2 p ) {
  const mat2 R = mat2( 0.8, -0.6, 0.6, 0.8 );
  float v = 0.55 * sbNoise( p );
  p = R * p * 2.03 + 11.0; v += 0.3 * sbNoise( p );
  p = R * p * 2.01 + 5.0; v += 0.15 * sbNoise( p );
  return v;
}
// stylised caustics: a warped web of bright lines, drifting
float sbCaustic( vec2 p, float t ) {
  vec2 q = p * 0.07;
  float v = 0.0;
  for ( int i = 0; i < 3; i ++ ) {
    float fi = float( i );
    q += vec2( sin( q.y * 1.7 + t * 0.6 + fi ), cos( q.x * 1.3 - t * 0.5 + fi * 2.0 ) ) * 0.6;
    v += 1.0 / ( 1.0 + 30.0 * abs( sin( q.x ) * sin( q.y ) ) );
  }
  return clamp( v / 3.0, 0.0, 1.0 );
}
`;

const COLOR = /* glsl */ `
#include <color_fragment>
{
  // sediments: clean sand on the banks and in the shallows, finer and darker mud in the deep, gravel patches
  float n1 = sbFbm( vSbP / 520.0 ), n2 = sbNoise( vSbP / 55.0 ), n3 = sbFbm( vSbP / 220.0 + 7.0 );
  vec3 c = mix( uSand, uMud, smoothstep( 0.45, 0.68, n1 ) * smoothstep( 20.0, 38.0, vSbD ) * 0.85 );
  c = mix( c, uGravel, smoothstep( 0.62, 0.74, n3 ) * 0.5 );
  c *= 0.9 + 0.14 * n2;
  c *= 1.0 + 0.12 * vSbCrest * smoothstep( 0.05, 0.4, vSbAmp );            // sand-wave crests catch the light
  // plants and rock (vegetation.js's mask): a meadow's green, grey boulders, kelp's olive-brown under the canopy
  vec4 veg = texture2D( tVeg, ( vSbP - uBounds.xy ) * uBounds.zw ) * vSbR;
  float spots = sbNoise( vSbP / 7.0 );
  c = mix( c, vec3( 0.43, 0.42, 0.37 ) * ( 0.7 + 0.5 * spots ), smoothstep( 0.2, 0.7, veg.b ) * 0.85 );
  c = mix( c, vec3( 0.2, 0.36, 0.12 ) * ( 0.75 + 0.45 * sbNoise( vSbP / 11.0 ) ), smoothstep( 0.05, 0.6, veg.r ) * 0.75 );
  c = mix( c, vec3( 0.3, 0.22, 0.1 ) * ( 0.8 + 0.4 * spots ), smoothstep( 0.1, 0.8, veg.g ) * 0.55 );
  // caustics: sunlight focused by the waves, strong in the shallows, gone by ~40 m
  c *= 1.0 + uCaustic * 1.6 * sbCaustic( vSbP, uTime ) * exp( -vSbD / 11.0 ) * vSbR * ( 1.0 - nprCloud( vSbP ) );   // none under a cloud
  diffuseColor.rgb = c;
}
`;

const FOG = /* glsl */ `
{
  // fog of war over what no survey has mapped: a dark shroud with the chart's hatching and its depth contours
  // (every 5 m, heavier every 20 m), shallows a little lighter: what the chart knows, and no more
  float fow = 1.0 - smoothstep( 0.25, 0.9, vSbR );
  float hatch = step( 0.8, fract( ( gl_FragCoord.x + gl_FragCoord.y ) / 6.0 ) );
  float c5 = abs( fract( vSbD / 5.0 + 0.5 ) - 0.5 ) * 5.0, c20 = abs( fract( vSbD / 20.0 + 0.5 ) - 0.5 ) * 20.0;
  float fw = max( fwidth( vSbD ), 1e-3 );
  float contour = max( 0.45 * ( 1.0 - smoothstep( 0.0, 1.2 * fw, c5 ) ), 1.0 - smoothstep( 0.0, 1.8 * fw, c20 ) );
  vec3 shroud = uShroud * ( 0.8 + 0.5 * smoothstep( 40.0, 4.0, vSbD ) ) * ( 1.0 + 0.45 * hatch );
  shroud = mix( shroud, vec3( 0.16, 0.36, 0.42 ), contour * 0.8 );
  outgoingLight = mix( outgoingLight, shroud, fow );
  // hammer strikes: rings of sound running out over the seabed, cut down where they cross the bubble curtain
  vec2 pd = vSbP - uPulseC.xy;
  float pr = length( pd );
  for ( int i = 0; i < 6; i ++ ) {
    if ( uPulseT[ i ] < 0.0 ) continue;
    float front = uPulseT[ i ] * 375.0;                                  // sound at 1500 m/s, drawn at a quarter
    float ring = exp( -pow( ( pr - front ) / 14.0, 2.0 ) ) * uPulseE[ i ] / ( 1.0 + pr / 260.0 );
    ring *= pr > uPulseC.z ? uPulseC.w : 1.0;
    outgoingLight += vec3( 1.0, 0.78, 0.5 ) * ring * 0.55;
  }
  for ( int i = 0; i < 2; i ++ ) {                                      // the zones, dashed
    vec4 z = uZones[ i ];
    if ( z.w <= 0.0 ) continue;
    vec2 d = vSbP - z.xy;
    float r = length( d ), fwr = max( fwidth( r ), 1e-3 );
    float dash = step( 0.45, fract( atan( d.y, d.x ) * z.z / ( i == 0 ? 60.0 : 18.0 ) ) );
    float ln = 1.0 - smoothstep( fwr, fwr * 2.5, abs( r - z.z ) );
    outgoingLight = mix( outgoingLight, i == 0 ? vec3( 1.0, 0.62, 0.32 ) : vec3( 1.0, 0.95, 0.75 ), ln * dash * z.w );
  }
}
#include <opaque_fragment>
`;

export interface SeabedView {
  mesh: THREE.Mesh;
  uniforms: typeof SEABED;
  update(focus: THREE.Vector3, dist: number, t: number): void;
}

export function makeSeabed(bathy: Bathymetry, survey: Survey): SeabedView {
  const NX = bathy.nx,
    NZ = bathy.nz;

  SEABED.uBounds.value.set(BOUNDS.x0, BOUNDS.z0, 1 / (BOUNDS.x1 - BOUNDS.x0), 1 / (BOUNDS.z1 - BOUNDS.z0));
  SEABED.uSwDir.value.set(bathy.sandWaves.dir[0], bathy.sandWaves.dir[1]);
  SEABED.uSwK.value = bathy.sandWaves.k;
  // baked bathymetry: r chart depth, g true depth, b sand-wave amplitude, a sand-wave phase (half floats, bilinear)
  const data = new Uint16Array(NX * NZ * 4);

  for (let k = 0; k < NX * NZ; k++) {
    data[k * 4] = THREE.DataUtils.toHalfFloat(bathy.chart[k]);
    data[k * 4 + 1] = THREE.DataUtils.toHalfFloat(bathy.truth[k]);
    data[k * 4 + 2] = THREE.DataUtils.toHalfFloat(bathy.amp[k]);
    data[k * 4 + 3] = THREE.DataUtils.toHalfFloat(bathy.phase[k]);
  }

  const tBathy = new THREE.DataTexture(data, NX, NZ, THREE.RGBAFormat, THREE.HalfFloatType);
  const tCover = new THREE.DataTexture(survey.cov, survey.nx, survey.nz, THREE.RedFormat, THREE.UnsignedByteType);

  for (const t of [tBathy, tCover]) {
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false;
    t.needsUpdate = true;
  }

  SEABED.tBathy.value = tBathy;
  SEABED.tCover.value = tCover;

  const lin = (h: string) => {
    const c = new THREE.Color(h);

    return new THREE.Vector3(c.r, c.g, c.b);
  };

  const own = {
    uSand: { value: lin('#D9C398') },
    uMud: { value: lin('#8F8A74') },
    uGravel: { value: lin('#8A8276') },
    uShroud: { value: lin('#0C2A36') },
  };

  const mat = toon('#FFFFFF');
  mat.onBeforeCompile = (sh) => {
    nprPatch(sh);
    Object.assign(sh.uniforms, SEABED, own);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\n${SEABED_GLSL}\nvarying vec2 vSbP;\nvarying float vSbD, vSbR, vSbCrest, vSbAmp;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `
        vec2 sbP = sbPoint( position.xy );
        float sbR = sbReveal( sbP );
        float sbD = sbDepth( sbP, sbR );
        vec3 objectNormal = sbNormal( sbP, sbR );`,
      )
      .replace(
        'vNprObj = transformed;',
        `transformed = vec3( sbP.x, -sbD, sbP.y );
        vNprObj = transformed;
        vSbP = sbP; vSbD = sbD; vSbR = sbR;
        { vec4 b = texture2D( tBathy, sbUV( sbP ) ); vSbAmp = b.b * sbR; vSbCrest = sin( uSwK * dot( sbP, uSwDir ) + b.a ); }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <opaque_fragment>', FOG);
  };

  mat.customProgramCacheKey = () => 'seabed-p02';

  const geo = new THREE.PlaneGeometry(1, 1, N, N);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.userData.normalMaterial = normalMaterial(); // the pipeline's normal pass draws it displaced
  mesh.visible = false;

  let uploaded = -1,
    lastUpload = 0;

  return {
    mesh,
    uniforms: SEABED,
    // Follow the camera: the grid covers ~4x the viewing distance (in steps of 1.5x), centred on the focus and snapped
    // to its own spacing so the seabed doesn't swim as the view pans.
    update(focus: THREE.Vector3, dist: number, t: number) {
      const k = Math.round(Math.log(Math.max(1, dist * 4) / 4800) / Math.log(1.5));

      const size = THREE.MathUtils.clamp(4800 * 1.5 ** k, 4800, 36000),
        step = size / N;

      SEABED.uSbSize.value = size;
      SEABED.uSbCenter.value.set(Math.round(focus.x / step) * step, Math.round(focus.z / step) * step);
      SEABED.uTime.value = t;

      if (survey.version !== uploaded && t - lastUpload > 0.25) {
        tCover.needsUpdate = true;
        uploaded = survey.version;
        lastUpload = t;
      }
    },
  };
}

// The normal pass (pipeline.js) overrides every material with MeshNormalMaterial, which would draw a flat grid: the
// seabed brings its own, displaced the same way.
function normalMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: SEABED,
    clipping: true,
    vertexShader: /* glsl */ `
      ${SEABED_GLSL}
      #include <clipping_planes_pars_vertex>
      varying vec3 vN;
      void main() {
        vec2 p = sbPoint( position.xy );
        float r = sbReveal( p );
        vN = normalize( normalMatrix * sbNormal( p, r ) );
        vec4 mvPosition = modelViewMatrix * vec4( p.x, -sbDepth( p, r ), p.y, 1.0 );
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <clipping_planes_pars_fragment>
      varying vec3 vN;
      void main() {
        #include <clipping_planes_fragment>
        gl_FragColor = vec4( normalize( vN ) * 0.5 + 0.5, 1.0 );
      }`,
  });
}
