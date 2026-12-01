// A vessel at anchor, as drawn (sim/anchoring.js runs the sequence): the chain from the hawse pipe at her bow, hanging
// in a catenary to where it touches down and lying along the seabed to the anchor; the anchor falling through the
// water on letting go, a splash at the bow and a puff of sediment when it bites; while she rides, the black ball in
// her fore part by day and the white all-round anchor light by night (COLREGs rule 30). She sheers a little to either
// side on her chain, a slow yaw of a few degrees (presentation only, in real time).
// Legibility (flagged): the anchor, the ball and the light are drawn 3x; the chain is a 1-pixel line.
import * as THREE from 'three';
import { toon, glow } from '../npr/materials';
import type { AnchorState, Vessel } from '../../../libs/maritime/components';

/** The sea's splash stamps: a splash at (x, z) of a size, for a life (s). */
export type Splash = (x: number, z: number, size: number, life: number) => void;

const N = 40,
  LEG = 3;

const V = () => new THREE.Vector3();

// The hanging part of a chain of length L from a hawse h metres above the seabed, anchored D metres away
// horizontally: the catenary y = a (cosh(x/a) - 1) that touches down tangentially and leaves the rest on the seabed.
// Returns the catenary's parameter a and the hanging part's horizontal span, or null when the chain is bar-tight.
function catenary(D: number, h: number, L: number): { a: number; span: number } | null {
  if (Math.hypot(D, h) >= L * 0.999) return null;

  let lo = 0.01,
    hi = 1e5;

  for (let i = 0; i < 50; i++) {
    const a = Math.sqrt(lo * hi),
      hang = Math.sqrt(h * h + 2 * h * a),
      span = a * Math.acosh(1 + h / a);

    // too slack a catenary (small a) leaves more chain than there is: raise a
    if (hang + (D - span) > L) lo = a;
    else hi = a;
  }

  const a = Math.sqrt(lo * hi);

  return { a, span: Math.min(D, a * Math.acosh(1 + h / a)) };
}

function anchorMesh(): THREE.Group {
  const m = toon('#3B4046'),
    g = new THREE.Group();

  const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.4, 6).translate(0, 1.2, 0), m);
  const crown = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.3, 0.3), m);
  const f1 = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.9, 4).translate(0, 0.45, 0), m);
  f1.position.set(0.8, 0, 0);
  f1.rotation.z = -0.5;
  const f2 = f1.clone();
  f2.position.x = -0.8;
  f2.rotation.z = 0.5;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.07, 5, 10), m);
  ring.position.y = 2.5;
  g.add(shank, crown, f1, f2, ring);
  g.scale.setScalar(LEG);

  return g;
}

export class AnchorView {
  private hawse: THREE.Vector3;
  private chain: THREE.Line;
  private anchor: THREE.Group;
  private puff: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private ball: THREE.Mesh;
  private light: THREE.Mesh;
  private seen: AnchorState | null = null;
  private bite = -1;

  /** model: her model; rock: the part that rolls; group: the part placed at her position and heading. */
  constructor(
    world: THREE.Object3D,
    model: THREE.Object3D,
    rock: THREE.Object3D,
    private group: THREE.Object3D,
    private seed: number,
  ) {
    const box = new THREE.Box3().setFromObject(model);
    this.hawse = new THREE.Vector3(box.max.x * 0.9, Math.max(3, box.min.y + 8), 0); // at the bow, on deck
    this.chain = new THREE.Line(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)),
      new THREE.LineBasicMaterial({ color: '#2A2E33' }),
    );
    this.chain.frustumCulled = false;
    this.chain.userData.noInk = true;
    this.anchor = anchorMesh();
    this.puff = new THREE.Mesh(
      new THREE.SphereGeometry(1, 12, 8),
      new THREE.MeshBasicMaterial({ color: '#8C7A5A', transparent: true, opacity: 0, depthWrite: false }),
    );
    this.puff.userData.noInk = true;

    for (const o of [this.chain, this.anchor, this.puff]) {
      o.visible = false;
      world.add(o);
    }

    // the day shape and the anchor light, in her fore part (on the vessel, so they swing with her)
    const top = box.max.y;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.3 * LEG, 10, 8), toon('#15181C'));
    this.ball.position.set(box.max.x * 0.62, Math.min(top + 1, 22), 0);
    this.light = new THREE.Mesh(new THREE.SphereGeometry(0.25 * LEG, 8, 6), glow('#FFF4D6', 2.4));
    this.light.position.copy(this.ball.position);
    this.ball.visible = this.light.visible = false;
    rock.add(this.ball, this.light);
  }

  // t real s; night 0..1; underwater: the view; splash(x, z, size, life): the sea's splash stamps
  update(a: Vessel, t: number, night: number, underwater: boolean, splash: Splash | null): void {
    const an = a.anchor;
    const on = !!an;
    this.chain.visible = this.anchor.visible = on;
    this.ball.visible = on && an.phase === 'riding' && night < 0.4;
    this.light.visible = on && night >= 0.4;

    if (!an) {
      this.seen = null;
      this.puff.visible = false;

      return;
    }

    if (this.seen !== an) {
      // just let go: the splash at the bow (a new anchor)
      this.seen = an;
      this.bite = -1;
      splash?.(an.x, an.z, 6, 1.6);
    }

    // sheer: a slow yaw either side of her heading on the chain
    if (an.phase === 'riding') this.group.rotation.y += 0.07 * Math.sin(t * 0.21 + this.seed) * Math.min(1, an.t * 4);
    this.group.updateMatrixWorld(true);
    const H = this.hawse.clone().applyMatrix4(this.group.matrixWorld);

    const depth = an.depth,
      L = an.chain * an.paid;

    // the anchor: falling from the hawse until the chain out reaches the seabed, then on the bottom
    const Ay = Math.max(-depth, H.y - Math.max(L, 0.1));
    this.anchor.position.set(an.x, Ay, an.z);
    this.anchor.rotation.set(0, Math.atan2(H.x - an.x, H.z - an.z), Ay <= -depth + 0.01 ? 1.25 : 0); // lying over once it bites
    const landed = Ay <= -depth + 0.01;

    if (landed && this.bite < 0) this.bite = t;
    // the mud it raises (seen underwater)
    const pa = this.bite >= 0 ? (t - this.bite) / 3 : 1;
    this.puff.visible = underwater && pa < 1;

    if (this.puff.visible) {
      this.puff.position.set(an.x, -depth + 1, an.z);
      this.puff.scale.setScalar(2 + 10 * pa);
      this.puff.material.opacity = 0.45 * (1 - pa);
    }

    // the chain
    const p = this.chain.geometry.attributes.position,
      A = V().set(an.x, Ay, an.z);

    const dx = H.x - A.x,
      dz = H.z - A.z,
      D = Math.hypot(dx, dz),
      ux = D > 1e-3 ? dx / D : 0,
      uz = D > 1e-3 ? dz / D : 0;

    const h = H.y - Ay,
      cat = landed ? catenary(D, h, L) : null;

    for (let i = 0; i < N; i++) {
      const s = i / (N - 1);
      let x: number, y: number;

      if (!cat) {
        x = D * s;
        y = h * s;
      } // falling, or bar-tight: straight
      else {
        const lie = D - cat.span,
          xh = D * s; // the part on the seabed, then the catenary up to the hawse

        x = xh;
        y = xh <= lie ? 0 : cat.a * (Math.cosh((xh - lie) / cat.a) - 1);

        if (!Number.isFinite(y)) y = h;
      }

      p.setXYZ(i, A.x + ux * x, Ay + Math.min(y, h) + 0.2, A.z + uz * x);
    }

    p.needsUpdate = true;
  }
}
