// The piling on screen (sim/piling.js): Anvil's four deck piles, a pile upended into her gripper and lowered to the
// seabed, the hammer on its head striking, the pile going down into the soil; the bubble
// curtain's hose ring(s) on the seabed, laid and recovered behind the tug; while the compressors run, curtains of
// bubbles rising from the hose to the surface (a foaming ring on the sea above); every strike a ring of sound running
// out over the seabed, cut down where it crosses the curtain; and the zones as dashed rings, on the sea and the
// seabed: where porpoises are disturbed (orange) and the observers' 500 m zone (cream) while they watch.
// Bubbles are drawn as ~1 m clusters rising at ~2.5 m/s (real bubbles are centimetres and rise ~0.3 m/s):
// a legibility fudge, flagged.
import * as THREE from 'three';
import { toon, PAL, NPR, WATER_GLSL } from '../npr/materials';
import { PILE_RUST } from './models';
import { SEABED, SEABED_GLSL } from './seabed';
import { MITIGATION, HEARING, MMO_ZONE, PILE, radiusFor } from '../../../libs/maritime/env/noise';
import { crewByRole, piling, siteReq, type Hose, type PileJob } from '../../../game/owf/queries';
import { found } from '../../../kernel';
import type { SimContext, NoiseNow } from '../../../libs/maritime/context';
import type { Models } from './models';
import type { VesselView } from './fleet';
import type { SeaUniforms } from './sea';

interface HoseView {
  mesh: THREE.Mesh;
  set(h: Hose, t: number, camDist: number): void;
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const EMBED = 35; // as turbine.js: the pile's length in the soil

const ease = (t: number) => t * t * (3 - 2 * t);

const COLS = 170,
  PER = 12; // bubble columns per ring, bubbles per column

export class PilingView {
  private top: number;
  private pile = new THREE.Group();
  private pileBody: THREE.Mesh;
  private pileFlange: THREE.Mesh;
  private hoses: HoseView[];
  private bubbles: HoseView;
  private pulses: { t0: number; e: number }[] = [];
  private nextStrike = 0;
  private kick = 0;
  private hBox?: THREE.Box3;
  /** Where Anvil's crane hook hangs: the pile's head, then the hammer's lifting point. */
  craneTarget: THREE.Vector3 | null = null;
  /** The zones lens: draw the disturbance and observers' zones. */
  showZones = false;
  /** Each hammer strike (the sound of it: audio). */
  onStrike?: (src: NoiseNow) => void;

  constructor(
    private ctx: SimContext,
    models: Models,
    world: THREE.Object3D,
    scene: THREE.Object3D,
    /** Anvil's view as it is now (asked each frame: a vessel's view is made again when her class's model changes). */
    private anvil: () => VesselView | undefined,
  ) {
    const tube = models.turbine.getObjectByName('MonopileTube');
    this.top = tube ? new THREE.Box3().setFromObject(tube).max.y : 10; // the finished pile's head above the sea
    // the pile being handled: a unit tube scaled to its length, origin at its toe
    const body = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 1, 28).translate(0, 0.5, 0), toon(PILE_RUST));
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(5.35, 5.35, 0.8, 28), toon(PAL.grey));
    body.castShadow = flange.castShadow = true;
    this.pile.add(body, flange);
    this.pileBody = body;
    this.pileFlange = flange;
    this.pile.visible = false;
    world.add(this.pile); // (in the mirrored world: it reflects)
    this.hoses = [makeHose(), makeHose()];

    for (const h of this.hoses) scene.add(h.mesh);
    this.bubbles = makeBubbles();
    scene.add(this.bubbles.mesh);
  }

  update(dt: number, t: number, underwater: boolean, sea: SeaUniforms, camDist: number): void {
    const p = piling(this.ctx),
      src = this.ctx.noiseNow();

    this.drawJob(p.job, dt);
    this.drawStrikes(src, p.hoses, t);
    this.drawZones(src, sea);
    this.drawHoses(p.hoses, sea, t, underwater, camDist);
  }

  /** Her cargo (the piles still aboard), and the pile in hand: off the deck, upended, driven. */
  private drawJob(j: PileJob | null, dt: number): void {
    const v = this.anvil(),
      fiv = crewByRole(this.ctx, 'fiv'),
      left = fiv?.onHire ? fiv.cargo : 0;

    const out = j && ['upend', 'watch', 'soft', 'drive', 'finish'].includes(j.phase) ? 1 : 0;
    const hammer = v?.hammer;
    v?.setCargo?.(Math.max(0, left - out));

    if (hammer && v.hammerHome) hammer.position.copy(v.hammerHome);
    this.pile.visible = false;
    this.craneTarget = null; // where Anvil's crane hook hangs: the pile's head, then the hammer's
    this.kick = Math.max(0, this.kick - dt * 6);

    if (j && out && v && hammer) this.placePile(j, v, hammer, left);
  }

  private placePile(j: PileJob, v: VesselView, hammer: THREE.Object3D, left: number): void {
    const s = siteReq(this.ctx, j.site),
      depth = s.depth,
      len = depth + EMBED + this.top;

    this.pileBody.scale.y = len;
    this.pileFlange.position.y = len - 0.4;
    this.pile.visible = true;
    v.model.updateWorldMatrix(true, false); // (her hull and her rock as moved this frame, not as last drawn)

    const { root, axis } =
      j.phase === 'upend'
        ? upended(j.p, v.model.matrixWorld, left, depth)
        : { root: this.driven(j, v, hammer, { x: s.x, z: s.z, depth, len }), axis: V(0, 1, 0) };

    this.pile.position.copy(root);
    this.pile.quaternion.setFromUnitVectors(V(0, 1, 0), axis);

    // her crane: on the pile's head while it is upended off the deck and lowered (the gripper guides it), then on
    // the hammer's lifting point while it works the pile
    if (j.phase === 'upend') this.craneTarget = root.clone().addScaledVector(axis, len + 2);
    else {
      hammer.updateWorldMatrix(true, true);
      this.hBox ??= new THREE.Box3();
      this.hBox.setFromObject(hammer);
      this.craneTarget = this.hBox.getCenter(V()).setY(this.hBox.max.y + 1.5);
    }
  }

  /** Standing on the seabed, driven in as the hammer works: the pile's root, the hammer on its head. */
  private driven(
    j: PileJob,
    v: VesselView,
    hammer: THREE.Object3D,
    at: { x: number; z: number; depth: number; len: number },
  ): THREE.Vector3 {
    const root = V(at.x, -at.depth - EMBED * (j.phase === 'finish' ? 1 : j.pen), at.z);

    const head = root.clone().add(V(0, at.len, 0)),
      parent = found(hammer.parent, "the hammer's rig");

    const home = found(v.hammerHome, "the hammer's rest").clone().applyMatrix4(parent.matrixWorld);
    let hp = head.clone().add(V(0, -3 - this.kick * 0.8, 0));

    if (j.phase === 'watch') hp = home.lerp(hp, ease(Math.min(1, j.p * 1.5)));

    if (j.phase === 'finish') hp = hp.lerp(home, ease(j.p));
    hammer.position.copy(parent.worldToLocal(hp));

    return root;
  }

  /** Hammer strikes (a visual cadence: at 30 blows a minute of game time the strikes would blur at any speed), and
   *  their pulses in the seabed's shader, under the bubble curtain if one is on. */
  private drawStrikes(src: NoiseNow | null, hoses: Hose[], t: number): void {
    const U = SEABED,
      jacketSel = this.ctx.content.rules.jackets.sel750;

    if (src?.striking && t >= this.nextStrike) {
      this.nextStrike = t + (src.sel750 < (src.pin ? jacketSel : PILE.sel750) - 0.5 ? 1.8 : 1.1);
      this.kick = 1;
      this.onStrike?.(src); // the sound of it (audio.js)
      this.pulses.push({ t0: t, e: Math.pow(10, (src.sel750 - PILE.sel750) / 20) });
    }

    this.pulses = this.pulses.filter((q) => t - q.t0 < 12).slice(-6);

    const hose = src && hoses.find((h) => h.air > 0 && Math.hypot(h.x - src.x, h.z - src.z) < 60),
      outR = hose ? (hose.rings.at(-1)?.r ?? 0) : 0;

    U.uPulseC.value.set(src?.x ?? 0, src?.z ?? 0, outR, Math.pow(10, -(src?.mit ?? 0) / 20));

    for (let i = 0; i < 6; i++) {
      const q = this.pulses[i];
      U.uPulseT.value[i] = q ? t - q.t0 : -1;
      U.uPulseE.value[i] = q ? q.e : 0;
    }
  }

  /** The zones: porpoises disturbed out to here (at full energy, with the curtain as it is); the observers' zone. */
  private drawZones(src: NoiseNow | null, sea: SeaUniforms): void {
    const zones = [sea.uZones.value, SEABED.uZones.value],
      jacketSel = this.ctx.content.rules.jackets.sel750,
      watching = src?.watch ?? false;

    let dist = 0,
      zone = 0;

    if (src && this.showZones) {
      const base = src.pin ? jacketSel : PILE.sel750;
      dist =
        radiusFor({ sel750: base + (src.watch ? 0 : src.sel750 - base), mit: src.mit }, HEARING.vhf.disturb) /
        this.ctx.K;

      if (src.watch) zone = MMO_ZONE / this.ctx.K;
    }

    for (const Z of zones) {
      Z[0].set(src?.x ?? 0, src?.z ?? 0, dist, dist ? (watching ? 0.45 : 0.85) : 0);
      Z[1].set(src?.x ?? 0, src?.z ?? 0, zone, zone ? 0.9 : 0);
    }
  }

  /** Hoses on the seabed, bubbles from the active one, foam on the sea above it. */
  private drawHoses(hoses: Hose[], sea: SeaUniforms, t: number, underwater: boolean, camDist: number): void {
    const rings = sea.uRings.value;

    for (const r of rings) r.set(0, 0, 0, 0);
    let ri = 0;
    this.hoses.forEach((hv, i) => {
      const h = hoses[i];
      hv.mesh.visible = !!h && underwater;

      if (!h) return;
      hv.set(h, t, camDist);

      if (h.air > 0) for (const r of h.rings) if (ri < rings.length) rings[ri++].set(h.x, h.z, r.r, h.air);
    });
    const active = hoses.find((h) => h.air > 0);
    this.bubbles.mesh.visible = underwater && !!active;

    if (active) this.bubbles.set(active, t, camDist);
  }
}

/** A pile's place: its root and the way it points. */
interface PilePose {
  root: THREE.Vector3;
  axis: THREE.Vector3;
}

/** How high a pile is lifted off the deck to clear the piles still lying there (their tops 18 m up, as modelled). */
const PILE_CLEAR = 14;

/** Off the deck, upended at the hinge, into the gripper, lowered: the pile's root and axis at `pp` of the way. Lifted
 *  clear of the piles still on deck, slewed round high over them, its foot set in the hinge with the pile out over
 *  the side (the deck piles lie between the hinge and the rest of the deck: laid inboard, it would lie across them),
 *  then swung up about the hinge. */
function upended(pp: number, M: THREE.Matrix4, left: number, depth: number): PilePose {
  const L = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(M),
    k = Math.max(0, left - 1);

  const grip = L(0, 7, 37.5),
    deckRoot = L(-32, 13, 15 - 10 * k),
    deckAxis = V(1, 0, 0).transformDirection(M);

  const hingeRoot = L(0, 9, 22),
    outboard = V(0, 0, 1).transformDirection(M),
    lift = V(0, PILE_CLEAR, 0);

  if (pp < 0.3) {
    const u = pp / 0.3;

    if (u < 0.25) return { root: deckRoot.addScaledVector(lift, ease(u / 0.25)), axis: deckAxis };

    if (u < 0.75) {
      const e = ease((u - 0.25) / 0.5);

      return { root: deckRoot.lerp(hingeRoot, e).add(lift), axis: deckAxis.lerp(outboard, e).normalize() };
    }

    return { root: hingeRoot.addScaledVector(lift, 1 - ease((u - 0.75) / 0.25)), axis: outboard };
  }

  if (pp < 0.65) {
    const e = ease((pp - 0.3) / 0.35);

    return { root: hingeRoot.lerp(grip.clone().setY(9), e), axis: outboard.lerp(V(0, 1, 0), e).normalize() };
  }

  const e = ease((pp - 0.65) / 0.35);

  return { root: grip.clone().setY(9 + (-depth - 9) * e), axis: V(0, 1, 0) };
}

// A hose ring on the seabed (two rings at most): a ribbon along the laid arc, draped by the seabed's own height;
// its nozzles light up while air flows.
function makeHose(): HoseView {
  const SEG = 160,
    P: number[] = [],
    A: number[] = [],
    Sd: number[] = [],
    K: number[] = [],
    idx: number[] = [];

  for (let k = 0; k < 2; k++)
    for (let i = 0; i <= SEG; i++) {
      for (const sd of [-1, 1]) {
        P.push(0, 0, 0);
        A.push(i / SEG);
        Sd.push(sd);
        K.push(k);
      }

      if (i) {
        const v = (k * (SEG + 1) + i) * 2;
        idx.push(v - 2, v - 1, v, v - 1, v + 1, v);
      }
    }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('aA', new THREE.Float32BufferAttribute(A, 1));
  geo.setAttribute('aSide', new THREE.Float32BufferAttribute(Sd, 1));
  geo.setAttribute('aRing', new THREE.Float32BufferAttribute(K, 1));
  geo.setIndex(idx);

  const uniforms = {
    ...SEABED,
    uC: { value: new THREE.Vector2() },
    uR: { value: new THREE.Vector2() },
    uA0: { value: new THREE.Vector2() },
    uSpan: { value: new THREE.Vector2() },
    uW: { value: 2 },
    uAir: { value: 0 },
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
      attribute float aA, aSide, aRing;
      uniform vec2 uC, uR, uA0, uSpan;
      uniform float uW;
      varying vec3 vW;
      varying float vArc;
      void main() {
        float R = aRing < 0.5 ? uR.x : uR.y, a = ( aRing < 0.5 ? uA0.x : uA0.y ) + aA * ( aRing < 0.5 ? uSpan.x : uSpan.y );
        vec2 dir = vec2( cos( a ), sin( a ) ), p = uC + dir * ( R + aSide * uW * 0.5 );
        float d = sbDepth( p, sbReveal( p ) ) - 0.4;
        vW = vec3( p.x, -d, p.y );
        vArc = a * R;
        vec4 mvPosition = modelViewMatrix * vec4( vW, 1.0 );
        gl_Position = R > 0.0 ? projectionMatrix * mvPosition : vec4( 2.0, 2.0, 2.0, 1.0 );
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <clipping_planes_pars_fragment>
      uniform float uUnder, uWaterSun, uWaterLight, uAir, uTime;
      uniform vec3 uWaterK, uWaterCol;
      ${WATER_GLSL}
      varying vec3 vW;
      varying float vArc;
      void main() {
        #include <clipping_planes_fragment>
        vec3 c = vec3( 0.2, 0.22, 0.25 );                                    // the hose
        float nz = step( 0.8, fract( vArc / 3.0 ) );                          // nozzles every ~3 m
        c = mix( c, vec3( 0.95, 0.75, 0.3 ), nz * 0.6 );
        c = mix( c, vec3( 0.9, 1.0, 1.0 ), nz * uAir * ( 0.6 + 0.4 * sin( uTime * 9.0 + vArc ) ) );
        gl_FragColor = vec4( mix( nprWater( c, vW ), c, 0.4 ), 1.0 );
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
    set(h, _t, camDist) {
      uniforms.uC.value.set(h.x, h.z);

      const r0 = h.rings[0],
        r1 = h.rings[1];

      uniforms.uR.value.set(r0.r, r1 ? r1.r : 0);
      uniforms.uA0.value.set(r0.a, r1 ? r1.a : 0);
      uniforms.uSpan.value.set(r0.span, r1 ? r1.span : 0);
      uniforms.uW.value = THREE.MathUtils.clamp(camDist * 0.0025, 1.2, 14);
      uniforms.uAir.value = h.air;
    },
  };
}

// The bubble curtain: columns of bubbles rising from the hose's nozzles to the surface, spreading as they rise.
function makeBubbles(): HoseView {
  const n = 2 * COLS * PER,
    aB = new Float32Array(n * 4);

  let o = 0;

  for (let k = 0; k < 2; k++)
    for (let c = 0; c < COLS; c++)
      for (let b = 0; b < PER; b++) {
        aB[o++] = k;
        aB[o++] = (c + Math.random() * 0.6) / COLS;
        aB[o++] = b / PER + Math.random() * 0.08;
        aB[o++] = Math.random();
      }

  const geo = new THREE.InstancedBufferGeometry(),
    plane = new THREE.PlaneGeometry(1, 1);

  geo.setIndex(plane.index);

  for (const k of ['position', 'normal', 'uv']) geo.setAttribute(k, plane.getAttribute(k));
  geo.instanceCount = n;
  geo.setAttribute('aB', new THREE.InstancedBufferAttribute(aB, 4));

  const uniforms = {
    ...SEABED,
    uC: { value: new THREE.Vector2() },
    uRing: { value: new THREE.Vector4() },
    uA0: { value: new THREE.Vector2() },
    uAir: { value: 0 },
    uSize: { value: 1 },
    uUnder: NPR.uUnder,
    uWaterK: NPR.uWaterK,
    uWaterCol: NPR.uWaterCol,
    uWaterSun: NPR.uWaterSun,
    uWaterLight: NPR.uWaterLight,
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    clipping: true,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      ${SEABED_GLSL}
      #include <clipping_planes_pars_vertex>
      attribute vec4 aB;                     // ring, angle (0..1 of a turn), rise phase, jitter
      uniform vec2 uC, uA0;
      uniform vec4 uRing;                    // radii, laid spans
      uniform float uAir, uSize, uTime;
      varying vec2 vUv;
      varying vec3 vW;
      varying float vA;
      void main() {
        float R = aB.x < 0.5 ? uRing.x : uRing.y, span = aB.x < 0.5 ? uRing.z : uRing.w, a0 = aB.x < 0.5 ? uA0.x : uA0.y;
        float a = aB.y * 6.2831853;
        if ( R <= 0.0 || a > span || uAir <= 0.0 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
        vec2 base = uC + vec2( cos( a0 + a ), sin( a0 + a ) ) * R;
        float d = sbDepth( base, sbReveal( base ) );
        float h = fract( aB.z + uTime * ( 2.0 + aB.w ) / max( d, 6.0 ) );         // 0 at the nozzle .. 1 at the surface
        vec2 wob = vec2( sin( uTime * 2.3 + aB.w * 31.0 ), cos( uTime * 1.9 + aB.w * 17.0 ) ) * ( 0.4 + 2.4 * h );
        vW = vec3( base.x + wob.x, -d * ( 1.0 - h ), base.y + wob.y );
        float size = uSize * ( 0.45 + 0.9 * h ) * ( 0.7 + 0.6 * fract( aB.w * 7.3 ) ) * min( 1.0, uAir * 1.5 );
        vec4 mvPosition = viewMatrix * vec4( vW, 1.0 );
        mvPosition.xy += ( uv - 0.5 ) * size;
        vUv = uv;
        vA = uAir * smoothstep( 0.0, 0.06, h ) * ( 1.0 - smoothstep( 0.92, 1.0, h ) );
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <clipping_planes_pars_fragment>
      uniform float uUnder, uWaterSun, uWaterLight;
      uniform vec3 uWaterK, uWaterCol;
      ${WATER_GLSL}
      varying vec2 vUv;
      varying vec3 vW;
      varying float vA;
      void main() {
        #include <clipping_planes_fragment>
        float r = length( vUv - 0.5 ) * 2.0;
        if ( r > 1.0 ) discard;
        float rim = smoothstep( 0.6, 0.85, r ) * ( 1.0 - smoothstep( 0.93, 1.0, r ) );
        float hl = 1.0 - smoothstep( 0.0, 0.2, length( vUv - vec2( 0.37, 0.63 ) ) );
        vec3 c = mix( vec3( 0.72, 0.92, 0.96 ), vec3( 1.0 ), max( rim, hl ) );
        gl_FragColor = vec4( mix( nprWater( c, vW ), c, 0.5 ), ( 0.1 + 0.75 * rim + 0.6 * hl ) * vA );
        #include <colorspace_fragment>
      }`,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.userData.noInk = true;
  mesh.renderOrder = 4;
  mesh.visible = false;

  return {
    mesh,
    set(h, _t, camDist) {
      uniforms.uC.value.set(h.x, h.z);

      const r0 = h.rings[0],
        r1 = h.rings[1];

      uniforms.uRing.value.set(r0.r, r1 ? r1.r : 0, r0.span, r1 ? r1.span : 0);
      uniforms.uA0.value.set(r0.a, r1 ? r1.a : 0);
      uniforms.uAir.value = h.air;
      uniforms.uSize.value = THREE.MathUtils.clamp(camDist * 0.0022, 0.7, 10);
    },
  };
}

export { MITIGATION };
