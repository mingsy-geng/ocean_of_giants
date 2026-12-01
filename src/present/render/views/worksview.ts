// The seabed works as drawn (sim/seabedworks.js):
//  the fall-pipe vessel: her fall pipe let down through the moonpool to just above the seabed, its ROV on the end;
//    rock streaming out of it onto the scour apron in a dark shower with a puff of sediment where it lands; her
//    holds' rock heaps shrinking as she unloads;
//  the trenching support vessel: her stern A-frame swinging aft to launch the jet trencher, the trencher lowered on
//    its lift wire and then crawling along the cable on the seabed, its umbilical hanging from the A-frame, a
//    plume of fluidised sand billowing up behind it and drifting down-tide.
// Plumes and rock are soft points (a particle ring buffer each), seen in the underwater view. The trencher, the ROV
// and the rock are drawn 2x (legibility, flagged: a 10 m trencher is a speck at the diorama's distances).
import * as THREE from 'three';
import type { P2, Vessel } from '../../../libs/maritime/components';
import { found } from '../../../kernel';

const V = () => new THREE.Vector3();

type XYZ = { x: number; y: number; z: number };

export type DepthAt = (x: number, z: number) => number;

/** A vessel's working gear, drawn: updated while she is on the map, stowed while she is away. */
export interface GearView {
  update(
    a: Vessel,
    dt: number,
    t: number,
    depthAt: DepthAt,
    cam: THREE.PerspectiveCamera,
    viewH: number,
    flow: P2,
  ): void;
  stow(dt: number, cam: THREE.PerspectiveCamera, viewH: number): void;
}

// A ring buffer of soft round particles (sediment, rock): emit(p, vel, size, life); drawn with world-sized points.
export class Puffs {
  private i = 0;
  private p: Float32Array;
  private v: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private size: Float32Array;
  /** The aAge and aSize attributes' arrays, written each frame. */
  private ageAttr: Float32Array;
  private sizeAttr: Float32Array;
  private geo = new THREE.BufferGeometry();
  private mat: THREE.ShaderMaterial;
  readonly points: THREE.Points;

  constructor(
    parent: THREE.Object3D,
    private n: number,
    color: THREE.ColorRepresentation,
    opacity = 0.5,
  ) {
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.age = new Float32Array(n).fill(1e9);
    this.life = new Float32Array(n).fill(1);
    this.size = new Float32Array(n);
    const geo = this.geo;
    geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3));
    this.ageAttr = new Float32Array(n);
    this.sizeAttr = new Float32Array(n);
    geo.setAttribute('aAge', new THREE.BufferAttribute(this.ageAttr, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizeAttr, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color(color) }, uOp: { value: opacity }, uScale: { value: 800 } },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float aAge, aSize;
        uniform float uScale;
        varying float vA;
        void main() {
          vec4 mv = modelViewMatrix * vec4( position, 1.0 );
          vA = aAge < 1.0 ? ( 1.0 - aAge ) * smoothstep( 0.0, 0.08, aAge ) : 0.0;
          gl_PointSize = aAge < 1.0 ? aSize * ( 0.6 + aAge ) * uScale / max( -mv.z, 1.0 ) : 0.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uCol;
        uniform float uOp;
        varying float vA;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float r = dot( c, c );
          if ( r > 0.25 ) discard;
          gl_FragColor = vec4( uCol, uOp * vA * ( 1.0 - r * 3.0 ) );
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.userData.noInk = true;
    this.points.renderOrder = 3;
    parent.add(this.points);
  }
  emit(p: XYZ, v: XYZ, size: number, life: number): void {
    const i = this.i;
    this.i = (i + 1) % this.n;
    this.p.set([p.x, p.y, p.z], i * 3);
    this.v.set([v.x, v.y, v.z], i * 3);
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = size;
  }
  // dt s; floor(x, z): the seabed's height, where falling particles stop; viewH px for the point scale
  update(dt: number, cam: THREE.PerspectiveCamera, viewH: number, floor: DepthAt | null): void {
    const A = this.ageAttr,
      S = this.sizeAttr,
      P = this.p,
      W = this.v;

    for (let i = 0; i < this.n; i++) {
      if (this.age[i] >= 1) {
        A[i] = 1;
        continue;
      }

      this.age[i] += dt / this.life[i];
      const k = i * 3;
      P[k] += W[k] * dt;
      P[k + 1] += W[k + 1] * dt;
      P[k + 2] += W[k + 2] * dt;
      const fl = floor ? floor(P[k], P[k + 2]) : -1e9;

      if (P[k + 1] < fl) {
        P[k + 1] = fl;
        W[k + 1] = 0;
        W[k] *= 0.5;
        W[k + 2] *= 0.5;
      }

      A[i] = this.age[i];
      S[i] = this.size[i];
    }

    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAge.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.mat.uniforms.uScale.value = viewH / (2 * Math.tan((cam.fov * Math.PI) / 360));
  }
}

// The fall-pipe vessel's gear.
export class FpvGear implements GearView {
  private pipe: THREE.Object3D | undefined;
  private rov: THREE.Object3D | undefined;
  private rock: THREE.Object3D[];
  private stream: Puffs;
  private silt: Puffs;
  private acc = 0;

  constructor(model: THREE.Object3D, world: THREE.Object3D) {
    const get = (n: string) => model.getObjectByName(n);
    this.pipe = get('FallPipe');
    this.rov = get('FallPipeROV');
    this.rock = [get('Rock0'), get('Rock1')].filter((o): o is THREE.Object3D => !!o);

    if (this.rov) this.rov.scale.setScalar(2);
    this.stream = new Puffs(world, 700, '#3E444A', 0.9);
    this.silt = new Puffs(world, 260, '#9C8B6A', 0.35);
  }
  update(a: Vessel, dt: number, _t: number, depthAt: DepthAt, cam: THREE.PerspectiveCamera, viewH: number): void {
    // the pipe hangs from the moonpool toward where the ROV is placing rock (just off the pile), its end ~3 m up
    const k = a.pipe ?? 0;

    if (this.pipe) {
      const parent = found(this.pipe.parent, "the fall pipe's mount");
      parent.updateMatrixWorld(true);
      const top = V().setFromMatrixPosition(this.pipe.matrixWorld);

      const aim = a.dumpAt ?? { x: top.x, z: top.z },
        dd = depthAt(aim.x, aim.z);

      const end = V().set(top.x + (aim.x - top.x) * k, -(dd - 3) * k - 0.01, top.z + (aim.z - top.z) * k);

      const dir = end.clone().sub(top),
        L = dir.length();

      // the pipe points down its local -y: turn it onto the world direction, in its parent's frame
      const pq = new THREE.Quaternion();
      parent.getWorldQuaternion(pq);
      const local = dir.clone().normalize().applyQuaternion(pq.invert());
      this.pipe.quaternion.setFromUnitVectors(V().set(0, -1, 0), local);
      this.pipe.scale.set(1, Math.max(0.01, L), 1);
      this.pipe.visible = k > 0.02;

      if (this.rov) {
        this.rov.position.copy(found(this.rov.parent, "the ROV's mount").worldToLocal(end.clone()));
        this.rov.visible = k > 0.02;
      }
    }

    const d = depthAt(a.pos.x, a.pos.z);

    for (const r of this.rock) r.scale.y = Math.max(0.05, (a.rock ?? 0) / 24000);

    // rock pouring out of the pipe's mouth onto the apron, and the silt it throws up
    if (a.dumping && this.rov) {
      this.rov.updateMatrixWorld(true);
      const m = V().setFromMatrixPosition(this.rov.matrixWorld);
      this.acc += dt * 90;

      while (this.acc > 1) {
        this.acc--;
        const s = 2.5;
        this.stream.emit(
          V().set(m.x + (Math.random() - 0.5) * s, m.y - 6, m.z + (Math.random() - 0.5) * s),
          V().set((Math.random() - 0.5) * 6, -9 - Math.random() * 5, (Math.random() - 0.5) * 6),
          1.4 + Math.random(),
          1.2,
        );

        if (Math.random() < 0.25)
          this.silt.emit(
            V().set(m.x + (Math.random() - 0.5) * 14, -d + 1, m.z + (Math.random() - 0.5) * 14),
            V().set((Math.random() - 0.5) * 3, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 3),
            7 + Math.random() * 6,
            4,
          );
      }
    }

    const floor = (x: number, z: number) => -depthAt(x, z);
    this.stream.update(dt, cam, viewH, floor);
    this.silt.update(dt, cam, viewH, null);
  }
  // off the map (gone home, off hire): what she left in the water settles and clears
  stow(dt: number, cam: THREE.PerspectiveCamera, viewH: number): void {
    this.stream.update(dt, cam, viewH, null);
    this.silt.update(dt, cam, viewH, null);
  }
}

// The trenching support vessel's gear: the A-frame, the trencher (on deck, on its wire, on the seabed), the
// umbilical, the plume.
export class TsvGear implements GearView {
  private aframe: THREE.Object3D | undefined;
  private rest: number;
  private deck: THREE.Object3D | undefined;
  private tool = new THREE.Group();
  private umb: THREE.Line;
  private plume: Puffs;
  private acc = 0;

  constructor(model: THREE.Object3D, world: THREE.Object3D) {
    const get = (n: string) => model.getObjectByName(n);
    this.aframe = get('AFrame');
    this.rest = this.aframe?.rotation.z ?? 0;
    this.deck = get('Trencher');

    // a copy of the trencher to put in the water (its parts are built round the deck position)
    if (this.deck) {
      // its parts sit round the node's origin, at its skids
      const c = this.deck.clone(true);
      c.position.set(0, 0, 0);
      c.rotation.set(0, 0, 0);
      this.tool.add(c);
      this.tool.scale.setScalar(2);
    }

    this.tool.visible = false;
    world.add(this.tool);
    this.umb = new THREE.Line(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(24 * 3), 3)),
      new THREE.LineBasicMaterial({ color: '#E0B347' }),
    );
    this.umb.frustumCulled = false;
    this.umb.userData.noInk = true;
    this.umb.visible = false;
    world.add(this.umb);
    this.plume = new Puffs(world, 500, '#A89572', 0.4);
  }
  update(
    a: Vessel,
    dt: number,
    t: number,
    depthAt: DepthAt,
    cam: THREE.PerspectiveCamera,
    viewH: number,
    flow: P2,
  ): void {
    const tool = a.tool,
      down = tool?.down ?? 0;

    // the A-frame swings aft over the stern to launch, and back when she has the trencher aboard
    if (this.aframe) this.aframe.rotation.z = this.rest + (0.7 - this.rest) * Math.min(1, down * 2.5);
    const deployed = !!tool && down > 0.15;

    if (this.deck) this.deck.visible = !deployed;
    this.tool.visible = deployed;
    this.umb.visible = deployed;

    if (!deployed || !this.aframe) {
      this.plume.update(dt, cam, viewH, null);

      return;
    }

    this.aframe.updateMatrixWorld(true);
    const tip = V().set(0, 17, 0).applyMatrix4(this.aframe.matrixWorld);

    const d = depthAt(tool.x, tool.z),
      k = Math.min(1, (down - 0.15) / 0.85);

    // hanging under the A-frame's tip, then lowered to the seabed where the tool works
    const hang = tip.clone().setY(tip.y - 6),
      bed = V().set(tool.x, -d, tool.z);

    this.tool.position.copy(hang.lerp(bed, k));
    this.tool.rotation.y = tool.heading;

    if (tool.jetting) this.tool.position.y += 0.15 * Math.sin(t * 9); // it crawls and shudders

    // the umbilical: a sagging curve from the A-frame's tip down to the tool
    const p = this.umb.geometry.attributes.position,
      A = tip,
      B = this.tool.position.clone().setY(this.tool.position.y + 6);

    for (let i = 0; i < 24; i++) {
      const s = i / 23,
        x = A.x + (B.x - A.x) * s,
        z = A.z + (B.z - A.z) * s;

      const y = A.y + (B.y - A.y) * s - Math.sin(Math.PI * s) * Math.min(20, 0.25 * A.distanceTo(B));
      p.setXYZ(i, x, y, z);
    }

    p.needsUpdate = true;

    // the plume: fluidised sand boiling up from the swords behind the tool, carried down-tide
    if (tool.jetting) {
      this.acc += dt * 35;
      const back = V().set(-Math.cos(tool.heading), 0, Math.sin(tool.heading));

      while (this.acc > 1) {
        this.acc--;
        this.plume.emit(
          V().set(
            tool.x + back.x * 9 + (Math.random() - 0.5) * 6,
            -d + 1.5,
            tool.z + back.z * 9 + (Math.random() - 0.5) * 6,
          ),
          V().set(
            flow.x * 1.5 + (Math.random() - 0.5) * 2,
            1 + Math.random() * 2.5,
            flow.z * 1.5 + (Math.random() - 0.5) * 2,
          ),
          9 + Math.random() * 8,
          6,
        );
      }
    }

    this.plume.update(dt, cam, viewH, null);
  }
  // off the map (gone home, off hire): the trencher is aboard and the plume she left settles and clears (frozen
  // where it was, it would be a dust bowl left over after the burial)
  stow(dt: number, cam: THREE.PerspectiveCamera, viewH: number): void {
    this.tool.visible = this.umb.visible = false;

    if (this.deck) this.deck.visible = true;
    this.plume.update(dt, cam, viewH, null);
  }
}
