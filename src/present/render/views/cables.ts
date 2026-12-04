// Subsea cables in the underwater view, lying on the seabed (every cable's state is live, so this season's
// appear as Spindle lays them, from the end she starts at; a damaged one disappears until it is laid again) (the seabed's own height function, so they follow its
// sand waves): a cable laid but not yet buried shows as itself, orange on the sand; a buried one as the line of its
// trench, dashed (its top a metre or two down); a live one's dashes run toward shore, gold, as the power flows. A
// cable being buried turns from orange to trench as the trencher passes (uBuried, sim/seabedworks.js). At a
// foundation the line stops at the scour apron's edge, where the cable comes up out of the seabed into its
// protection and the J-tube (turbine.js).
// Drawn a few pixels wide at any zoom (a real cable, ~0.2 m across, would vanish), half through the water's light
// so they stay legible, like lines on a chart.
import * as THREE from 'three';
import { SEABED, SEABED_GLSL } from './seabed';
import { NPR, WATER_GLSL } from '../npr/materials';
import type { Cable, P2 } from '../../../libs/maritime/components';

export interface CablesView {
  mesh: THREE.Mesh;
  /** `touchdown`: where a cable being laid now touches the seabed, by id (it is drawn laid up to there). */
  update(dist: number, list: readonly Cable[] | undefined, touchdown?: ReadonlyMap<string, P2>): void;
}

/** How far along a route (0 to 1, by length from its first point) a point lies, projected onto it. */
function fracAlong(pts: readonly P2[], p: P2): number {
  let total = 0,
    best = Infinity,
    at = 0;

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i],
      dx = b.x - a.x,
      dz = b.z - a.z,
      L = Math.hypot(dx, dz) || 1,
      t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (L * L))),
      d = Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);

    if (d < best) {
      best = d;
      at = total + L * t;
    }

    total += L;
  }

  return total ? at / total : 0;
}

const STEP = 8; // m between ribbon samples

const MAXC = 64,
  TRIM = 27; // cables (for the burial uniforms); m cut off at a foundation

export function makeCables(cables: readonly Cable[], ends: readonly P2[] = []): CablesView {
  const P: number[] = [],
    side: number[] = [],
    along: number[] = [],
    state: number[] = [],
    nrm: number[] = [],
    idx: number[] = [],
    cid: number[] = [],
    frac: number[] = [];

  const atEnd = (p: P2) => ends.some((e) => Math.hypot(e.x - p.x, e.z - p.z) < 1);
  cables.forEach((c, ci) => {
    const code = 0; // (the state is a uniform now: uState)
    const total = c.pts.reduce((s, p, i) => s + (i ? Math.hypot(p.x - c.pts[i - 1].x, p.z - c.pts[i - 1].z) : 0), 0);
    let s0 = 0;

    for (let k = 1; k < c.pts.length; k++) {
      let a = c.pts[k - 1],
        b = c.pts[k];

      const L0 = Math.hypot(b.x - a.x, b.z - a.z),
        ux = (b.x - a.x) / L0,
        uz = (b.z - a.z) / L0;

      const cut0 = k === 1 && atEnd(a) ? TRIM : 0,
        cut1 = k === c.pts.length - 1 && atEnd(b) ? TRIM : 0;

      a = { x: a.x + ux * cut0, z: a.z + uz * cut0 };
      b = { x: b.x - ux * cut1, z: b.z - uz * cut1 };
      s0 += cut0;

      const L = Math.hypot(b.x - a.x, b.z - a.z),
        n = Math.max(1, Math.ceil(L / STEP));

      const nx = -(b.z - a.z) / L,
        nz = (b.x - a.x) / L;

      const base = P.length / 2;

      for (let i = 0; i <= n; i++) {
        const t = i / n,
          x = a.x + (b.x - a.x) * t,
          z = a.z + (b.z - a.z) * t;

        for (const sd of [-1, 1]) {
          P.push(x, z);
          side.push(sd);
          along.push(s0 + L * t);
          state.push(code);
          nrm.push(nx, nz);
          cid.push(ci);
          frac.push((s0 + L * t) / total);
        }

        if (i) {
          const v = base + i * 2;
          idx.push(v - 2, v - 1, v, v - 1, v + 1, v);
        }
      }

      s0 += L + cut1;
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((P.length / 2) * 3), 3)); // placed in the shader
  geo.setAttribute('aP', new THREE.Float32BufferAttribute(P, 2));
  geo.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
  geo.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  geo.setAttribute('aState', new THREE.Float32BufferAttribute(state, 1));
  geo.setAttribute('aNrm', new THREE.Float32BufferAttribute(nrm, 2));
  geo.setAttribute('aCable', new THREE.Float32BufferAttribute(cid, 1));
  geo.setAttribute('aFrac', new THREE.Float32BufferAttribute(frac, 1));
  geo.setIndex(idx);

  const uniforms = {
    ...SEABED,
    uWidth: { value: 4 },
    uBuried: { value: new Float32Array(MAXC) },
    uBuryFrom: { value: new Float32Array(MAXC) },
    uState: { value: new Float32Array(MAXC) },
    uLaid: { value: new Float32Array(MAXC) },
    uUnder: NPR.uUnder,
    uWaterK: NPR.uWaterK,
    uWaterCol: NPR.uWaterCol,
    uWaterSun: NPR.uWaterSun,
    uWaterLight: NPR.uWaterLight,
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    clipping: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
    vertexShader: /* glsl */ `
      ${SEABED_GLSL}
      #include <clipping_planes_pars_vertex>
      attribute vec2 aP, aNrm;
      attribute float aSide, aAlong, aState, aCable, aFrac;
      uniform float uWidth, uBuried[ ${MAXC} ], uBuryFrom[ ${MAXC} ], uState[ ${MAXC} ], uLaid[ ${MAXC} ];
      varying float vAlong, vState, vSide;
      varying vec3 vWorld;
      void main() {
        int cj = int( aCable + 0.5 );
        float st = uState[ cj ];
        if ( st < -0.5 || aFrac > uLaid[ cj ] + 0.002 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }   // not laid (yet)
        // a few pixels wide at any distance (per vertex: in a low view the near end is much closer than the far)
        float d0 = sbDepth( aP, sbReveal( aP ) );
        float wdt = clamp( length( cameraPosition - vec3( aP.x, -d0, aP.y ) ) * 0.0035, 0.35, uWidth );
        vec2 p = aP + aNrm * aSide * wdt * 0.5;
        float d = sbDepth( p, sbReveal( p ) ) - ( st < 0.5 ? 0.6 : 0.15 );   // an exposed cable stands on the sand
        vAlong = aAlong; vState = st; vSide = aSide;
        if ( st < 0.5 ) {                                                 // being buried: the trencher's side of it
          int ci = int( aCable + 0.5 );
          float f = uBuryFrom[ ci ] > 0.5 ? 1.0 - aFrac : aFrac;
          if ( f < uBuried[ ci ] ) { vState = 1.0; d += 0.45; }
        }
        vWorld = vec3( p.x, -d, p.y );
        vec4 mvPosition = modelViewMatrix * vec4( vWorld, 1.0 );
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <clipping_planes_pars_fragment>
      uniform float uUnder, uWaterSun, uWaterLight, uTime;
      uniform vec3 uWaterK, uWaterCol;
      ${WATER_GLSL}
      varying float vAlong, vState, vSide;
      varying vec3 vWorld;
      void main() {
        #include <clipping_planes_fragment>
        vec3 c; float a = 1.0;
        if ( vState < 0.5 ) c = vec3( 0.89, 0.16, 0.02 ) * ( 0.75 + 0.25 * ( 1.0 - abs( vSide ) ) );   // laid: orange
        else {
          float dash = fract( ( vAlong + ( vState > 1.5 ? uTime * 40.0 : 0.0 ) ) / 26.0 );
          if ( dash > 0.55 ) discard;
          c = vState > 1.5 ? vec3( 1.0, 0.58, 0.07 ) : vec3( 0.9, 0.82, 0.66 );                    // live gold, buried cream
        }
        gl_FragColor = vec4( mix( nprWater( c, vWorld ), c, 0.45 ), a );   // half through the water: a map line, always legible
        #include <colorspace_fragment>
      }`,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.userData.noInk = true;
  mesh.renderOrder = 1;
  mesh.visible = false;

  return {
    mesh,
    update(_dist, list, touchdown) {
      uniforms.uWidth.value = 40; // (the width is set per vertex, capped here)
      list?.forEach((c, i) => {
        if (i >= MAXC) return;
        const laying = c.state === 'none' && (c.laid ?? 0) > 0;
        uniforms.uState.value[i] =
          c.state === 'damaged' || (c.state === 'none' && !laying)
            ? -1
            : c.state === 'buried'
              ? c.live
                ? 2
                : 1
              : laying && c.plough
                ? 1
                : 0; // (laid and ploughed in one pass: buried as it goes)

        // (the sim's laid share runs ahead of her: drawn, it reaches only to where it touches down astern of her)
        const down = touchdown?.get(c.id),
          laid = down ? Math.min(c.laid ?? 0, fracAlong(c.pts, down)) : (c.laid ?? 0);

        uniforms.uLaid.value[i] = c.state === 'none' ? laid : 1.01;
        uniforms.uBuried.value[i] = c.state === 'laid' ? (c.buried ?? 0) : 1;
        uniforms.uBuryFrom.value[i] = c.buryFrom ?? 0;
      });
    },
  };
}
