// The wake field: a sheet at hub height over the farm, coloured by the wind's speed deficit behind the operating
// turbines, evaluated per pixel by the wake model's own GLSL (sim/wakes/glsl.js) with the thrust and inflow the
// solver found for each turbine, so what is drawn is what the turbines feel. Streaks drift downwind at the local
// speed, so the slower air in a wake visibly lags. Free stream is clear; the wakes deepen from pale teal to night blue.
// Scale: the physics runs in real metres (the farm drawn at 420 m for 1900 m), so wakes are drawn at their true
// angle and relative width: slim beside the true-size rotors. Just behind each rotor a short rotor-wide "near wake"
// joins the drawn rotor to its true wake (a legibility fudge, flagged).
import * as THREE from 'three';
import { wakeGLSL, IEA15, type TurbineModel } from '../../../libs/maritime/env/wakes';
import type { Site } from '../../../libs/maritime/components';
import type { WindNow } from '../../../libs/maritime/context';

export interface WakeView {
  mesh: THREE.Mesh;
  /** dim: how much of the sheet to draw (the 3D wakes' flow style dims it, as it draws the same deficit). */
  update(
    dt: number,
    t: number,
    sites: readonly Site[],
    wind: WindNow,
    on: boolean,
    ti: number | undefined,
    dim?: number,
  ): void;
}

const MAXT = 48;

export function makeWakeView(center = { x: 0, z: 0 }, scale = 1900 / 420, T: TurbineModel = IEA15): WakeView {
  const uniforms = {
    uN: { value: 0 },
    uT: { value: Array.from({ length: MAXT }, () => new THREE.Vector4()) },
    uFlow: { value: new THREE.Vector2(1, 0) },
    uU: { value: 10 },
    uScale: { value: scale },
    uD: { value: T.D },
    uTI: { value: 0.06 },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uCentre: { value: new THREE.Vector2(center.x, center.z) },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() {
        vec4 w = modelMatrix * vec4( position, 1.0 );
        vP = w.xz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${wakeGLSL('turbogauss', MAXT)}
      uniform float uU, uTime, uFade;
      uniform vec2 uCentre;
      varying vec2 vP;
      float hash( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }
      void main() {
        float def = wakeDeficit( vP );
        // the near wake as drawn: rotor-wide for a rotor's length or so, fading into the true wake
        for ( int i = 0; i < ${MAXT}; i ++ ) {
          if ( i >= uN ) break;
          vec4 t = uT[ i ];
          if ( t.z <= 0.0 ) continue;
          vec2 d = vP - t.xy;
          float x = dot( d, uFlow ), y = d.x * uFlow.y - d.y * uFlow.x;
          if ( x <= 0.0 || x > 1.2 * uD ) continue;
          float c = ( 1.0 - sqrt( 1.0 - min( t.z, 0.999 ) ) ) * t.w;
          def = max( def, c * exp( -y * y / ( 2.0 * pow( uD * 0.27, 2.0 ) ) ) * smoothstep( 0.0, 0.12 * uD, x ) * ( 1.0 - smoothstep( 0.15 * uD, 1.2 * uD, x ) ) );
        }
        float reach = 1.0 - smoothstep( 1800.0, 3400.0, length( vP - uCentre ) );
        vec3 col = mix( vec3( 0.55, 0.86, 0.88 ), vec3( 0.12, 0.2, 0.48 ), smoothstep( 0.03, 0.35, def ) );
        float alpha = smoothstep( 0.012, 0.08, def ) * ( 0.42 + 0.3 * smoothstep( 0.08, 0.35, def ) );
        // streaks along the wind, lanes 24 m apart, drifting at the local speed: faint in the free stream, brighter
        // (and slower) in the wakes
        float q = vP.x * uFlow.y - vP.y * uFlow.x, lane = floor( q / 24.0 );
        float along = dot( vP, uFlow ), speed = uU * ( 1.0 - def ) * 22.0;
        float ph = fract( ( along - uTime * speed ) / 300.0 + hash( lane ) );
        float streak = smoothstep( 0.0, 0.04, ph ) * ( 1.0 - smoothstep( 0.1, 0.4, ph ) );
        streak *= smoothstep( 0.5, 0.1, abs( fract( q / 24.0 ) - 0.5 ) * 2.0 ) * step( 0.55, hash( lane + 7.0 ) );
        vec3 sc = mix( vec3( 0.95, 0.98, 1.0 ), vec3( 0.62, 0.7, 0.95 ), smoothstep( 0.05, 0.35, def ) );
        col = mix( col, sc, streak * 0.7 );
        alpha = max( alpha, streak * ( 0.04 + 0.5 * smoothstep( 0.04, 0.25, def ) ) );
        gl_FragColor = vec4( col, alpha * reach * uFade );
      }`,
  });

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(13000, 13000).rotateX(-Math.PI / 2), mat);
  mesh.position.set(center.x, T.hub, center.z);
  mesh.userData.noInk = true;
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  let fade = 0;

  return {
    mesh,
    // sites: the farm after a solve (x, z, ct, u, live); on: the view wanted; wind: {flow, hub}; ti: ambient turbulence
    update(dt, t, sites, wind, on, ti, dim = 1) {
      fade = THREE.MathUtils.clamp(fade + (on ? dt : -dt) * 2.5, 0, 1);
      mesh.visible = fade > 0.001;

      if (!mesh.visible) return;
      uniforms.uFade.value = fade * dim;
      uniforms.uTime.value = t;
      uniforms.uFlow.value.set(wind.flow.x, wind.flow.z);
      uniforms.uU.value = wind.hub;
      uniforms.uTI.value = ti ?? 0.06;
      uniforms.uN.value = Math.min(MAXT, sites.length);
      sites
        .slice(0, MAXT)
        .forEach((s, i) =>
          uniforms.uT.value[i].set(
            s.x,
            s.z,
            s.live ? (s.ct ?? 0) : 0,
            s.live && wind.hub > 0 ? (s.u ?? 0) / wind.hub : 0,
          ),
        );
    },
  };
}
