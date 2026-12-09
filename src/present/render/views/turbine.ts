// A 15 MW turbine at true scale (IEA-15-240-RWT proportions, the concept-art Blender model: Foundation > Monopile,
// TPGroup; TowerGroup; NacelleGroup > RotorTilt > Rotor > Blade0-2) on a monopile with a yellow transition piece.
// The monopile reaches the seabed wherever it is (the model's tube stops 8 m under the sea) and runs on ~35 m
// into the soil, with a rock scour apron round it on the seabed (spreading as the fall-pipe vessel places it:
// sim/seabedworks.js); once the transition piece is on, a J-tube for each cable runs down the pile from the TP's
// deck and bends out at the seabed, and the cable leaves its bell-mouth in an articulated cable protection
// system over the rock and dives into the seabed at the apron's edge; the nacelle yaws into the wind on its own drive
// (the tower stays put); the rotor turns at the speed its own inflow gives, so a turbine in a wake turns slower.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toon, glow, PAL } from '../npr/materials';
import { rpm, IEA15, type TurbineModel } from '../../../libs/maritime/env/wakes';
import { sprite } from './vessellights';
import { isMaterial, isMesh, modelHub, namedParts, numbered, type Models } from './models';
import type { Site } from '../../../libs/maritime/components';
import { jacketOf, type PileJob } from '../../../game/owf/queries';
import { found } from '../../../kernel';

/** The farm's turbine (the build pack's model; else the IEA 15 MW reference): its rotor speed. */
let TURBINE: TurbineModel = IEA15;

export function useTurbine(t: TurbineModel): void {
  TURBINE = t;
}

const EMBED = 35,
  PILE_R = 5;

export const PILE_UP = 16; // a jacket's pin piles stand this far proud until driven

const JACKET_TOP = 22.7,
  JACKET_MODEL_DEPTH = 30; // oss.glb's jacket: top frame at +22.7, mudmats at -30

type Mats = Record<'red' | 'yellow' | 'rock' | 'jtube' | 'cps', THREE.Material>;

let mats: Mats | null = null;

function M(): Mats {
  mats ??= {
    red: glow(PAL.red, 2.2),
    yellow: toon(PAL.sunflower),
    rock: toon('#7F7A70'),
    jtube: toon('#E0B347'),
    cps: toon('#FFFFFF', { vertexColors: true }),
  };

  return mats;
}

// A rock apron: a low, lumpy ring of armour stone round the pile (~3x its diameter).
function scourGeo(): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(9, 17, 1.8, 28, 1, false);

  const p = g.attributes.position,
    v = new THREE.Vector3();

  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);

    const a = Math.atan2(v.z, v.x),
      r = Math.hypot(v.x, v.z);

    const bump = 0.35 * Math.sin(a * 7 + r) + 0.25 * Math.sin(a * 13 - r * 0.7);
    p.setY(i, v.y + (v.y > 0 ? bump : 0));
  }

  g.computeVertexNormals();

  return g;
}

export class TurbineView {
  readonly id: string;
  readonly group = new THREE.Group();
  private model: THREE.Group;
  private monopile: THREE.Object3D;
  private tp: THREE.Object3D;
  private tower: THREE.Object3D;
  private head: THREE.Object3D;
  private rotor: THREE.Object3D;
  private blades: THREE.Object3D[];
  private pile: THREE.Mesh;
  private scour: THREE.Mesh;
  private light: THREE.Mesh;
  private marine: THREE.Sprite;
  private buoy: THREE.Mesh;
  private angle: number;
  private site: Site;
  private bladeAngle: number[];
  /** The jacket (deep sites), its pin piles and where they stand when driven. */
  jacket?: THREE.Object3D;
  private pins: THREE.Object3D[] = [];

  /** Where its nacelle is, world (a jack-up's crane over it for a big exchange). */
  nacelleAt(v = new THREE.Vector3()): THREE.Vector3 {
    return this.head.getWorldPosition(v);
  }

  /** The rotor's centre and blade 0's direction (hub to tip), world, for its wake (wakesplatview.ts); false while
   *  there is no whole rotor to show (going up, or drawn as a chart token). */
  rotorPose(hub: THREE.Vector3, blade: THREE.Vector3): boolean {
    if (this.token || !this.head.visible || (this.site.stage ?? 0) < 5) return false;
    this.blades[0].updateWorldMatrix(true, false);
    this.rotor.getWorldPosition(hub);
    blade.set(0, 1, 0).transformDirection(this.blades[0].matrixWorld);

    return true;
  }

  /** A jacket's pin pile, by leg (1 to 4), if this foundation is a jacket. */
  pinOf(leg: number): THREE.Object3D | undefined {
    return this.pins[leg - 1];
  }
  private pinHome: number[] = [];
  private jtubes?: THREE.Group;
  private jtube?: THREE.Mesh;
  private cps?: THREE.Mesh;
  // the stage drawn
  private found = -1;
  private stage = -1;
  private tpSet = false;
  /** The turning gear's progress (0..1) bringing the next flange round, for this frame (the presenter's lift). */
  gear: number | null = null;
  /** Drawn as a chart token: oversized, its buoy larger, no aviation light. */
  private token = false;

  constructor(site: Site, models: Models) {
    const m = M();
    this.id = site.id;
    this.group.position.set(site.x, 0, site.z);
    this.model = models.turbine.clone(true);
    const get = (n: string) => found(this.model.getObjectByName(n), `the turbine model's ${n}`);
    this.monopile = get('Monopile');
    this.tp = get('TPGroup');
    this.tower = get('TowerGroup');
    this.head = get('NacelleGroup');
    this.rotor = get('Rotor');
    this.blades = [0, 1, 2].map((k) => get(`Blade${k}`));

    // the pile below the model's tube, down to the seabed and into the soil (the seabed hides the buried part)
    const tube = this.model.getObjectByName('MonopileTube'),
      tubeMat = tube && isMesh(tube) && isMaterial(tube.material) ? tube.material : null;

    const depth = site.depth,
      len = depth + EMBED - 8;

    this.pile = new THREE.Mesh(
      new THREE.CylinderGeometry(PILE_R, PILE_R, len, 28).translate(0, -8 - len / 2, 0),
      tubeMat ?? m.yellow,
    );
    this.pile.castShadow = this.pile.receiveShadow = true;
    this.monopile.add(this.pile);
    this.scour = new THREE.Mesh(scourGeo(), m.rock);
    this.scour.position.y = -depth + 0.5;
    this.scour.receiveShadow = true;
    this.monopile.add(this.scour);
    this.light = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), m.red);
    this.light.position.set(0, modelHub(this.model) + 5.2, -10);
    this.head.add(this.light);
    // the foundation's marine light: yellow, flashing in unison across the farm (Fl Y 5 s)
    this.marine = sprite('#FFD34D', 0.007);
    this.marine.position.set(0, 21, 7);
    this.marine.visible = false;
    this.monopile.add(this.marine);
    this.buoy = new THREE.Mesh(new THREE.ConeGeometry(2.2, 6, 12).translate(0, 3, 0), m.yellow);
    this.buoy.castShadow = true;
    this.group.add(this.model, this.buoy);
    this.angle = ((((site.q ?? 0) * 7 + (site.r ?? 0) * 13 + 50) % 17) / 17) * Math.PI * 2; // deterministic
    this.site = site;
    this.bladeAngle = this.blades.map((b) => b.rotation.z);

    if (site.jacket) this.makeJacket(site, models);
    this.setStage(site);
  }

  // A jacket foundation (the later phase's deep sites): oss.glb's jacket stretched to the depth, its top frame
  // where a TP's would be, the four pin piles standing proud in their sleeves until Atlas drives them.
  private makeJacket(site: Site, models: Models): void {
    const src = found(models.oss.getObjectByName('Jacket'), "the OSS model's jacket");
    const j = (this.jacket = src.clone(true));
    // its top frame just under the tower's flange (where the TP's would be), its mudmats on the seabed
    const top = (this.tp ? new THREE.Box3().setFromObject(this.tp).max.y : 20) - 0.5;
    j.scale.y = (top + site.depth) / (JACKET_TOP + JACKET_MODEL_DEPTH);
    j.position.y = top - JACKET_TOP * j.scale.y;
    this.pins = namedParts(j, numbered('Pile', 4));
    this.pinHome = this.pins.map((p) => p.position.y);
    j.visible = false;
    this.group.add(j);
  }
  // The jacket as the sim has it: set, its pin piles driven (legs), one being driven (leg, p).
  private setJacket(jkt: NonNullable<Site['jkt']>, pin: PileJob | null): void {
    const jacket = this.jacket;

    if (!jacket) return;
    jacket.visible = jkt.set;
    this.pins.forEach((p, i) => {
      const done = jkt.grouted || i < jkt.legs,
        driving = pin && pin.leg === i + 1 && pin.phase === 'drive';

      p.position.y = this.pinHome[i] + (done ? 0 : (PILE_UP * (driving ? 1 - (pin.p ?? 0) : 1)) / jacket.scale.y);
    });
  }

  // J-tubes and cable protection toward each neighbour a cable runs to (world bearings, rad: atan2(dz, dx)).
  setCables(bearings: number[], depth: number): void {
    const m = M(),
      R = PILE_R,
      tubes: THREE.BufferGeometry[] = [],
      cps: THREE.BufferGeometry[] = [];

    // the bearing in the pile's own frame: by its world rotation only (the group's matrix may not be updated yet, and
    // with its translation in it every tube pointed the same way, out from the farm's centre)
    this.group.updateMatrixWorld(true);
    const qi = this.monopile.getWorldQuaternion(new THREE.Quaternion()).invert();

    for (const b of bearings) {
      const d = new THREE.Vector3(Math.cos(b), 0, Math.sin(b)).applyQuaternion(qi).setY(0).normalize();
      const at = (r: number, y: number) => new THREE.Vector3(d.x * r, y, d.z * r);

      const bed = -depth,
        jr = R + 0.9;

      const jt = new THREE.CatmullRomCurve3([
        at(jr, 17),
        at(jr, bed + 6),
        at(jr + 0.4, bed + 3.2),
        at(jr + 2, bed + 1.6),
        at(R + 4.5, bed + 1.3),
      ]);

      tubes.push(new THREE.TubeGeometry(jt, 40, 0.55, 8).toNonIndexed());

      const bell = new THREE.CylinderGeometry(1.1, 0.6, 1.2, 10, 1, true)
        .rotateZ(Math.PI / 2)
        .rotateY(Math.atan2(-d.z, d.x));

      const bp = at(R + 5, bed + 1.3);
      tubes.push(bell.translate(bp.x, bp.y, bp.z).toNonIndexed());

      // cable protection over the scour rock, then down into the seabed at the apron's edge
      const cp = new THREE.CatmullRomCurve3([
        at(R + 5.4, bed + 1.3),
        at(R + 9, bed + 1.9),
        at(R + 15, bed + 1.7),
        at(R + 19, bed + 0.8),
        at(R + 23, bed - 0.8),
      ]);

      const tg = new THREE.TubeGeometry(cp, 48, 0.42, 8),
        n = tg.attributes.position.count,
        col: number[] = [],
        c = new THREE.Color();

      for (let i = 0; i < n; i++) {
        // articulated half-shells: dark, an orange collar every ~2.5 m
        const u = Math.floor(i / 9) / 48;
        c.set(Math.floor(u * 30) % 3 === 0 ? '#E07A2E' : '#2A3038');
        col.push(c.r, c.g, c.b);
      }

      tg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      cps.push(tg.toNonIndexed());
    }

    const strip = (g: THREE.BufferGeometry, keep: string[]) => {
      for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k);

      return g;
    };

    const g = new THREE.Group();
    this.jtube = new THREE.Mesh(mergeGeometries(tubes.map((t) => strip(t, ['position', 'normal']))), m.jtube);
    this.cps = new THREE.Mesh(mergeGeometries(cps.map((t) => strip(t, ['position', 'normal', 'color']))), m.cps);
    this.cps.visible = false; // under the scour's water: drawn in the underwater view
    g.add(this.jtube, this.cps);
    g.traverse((x) => {
      if (isMesh(x)) {
        x.castShadow = true;
        x.receiveShadow = true;
      }
    });
    this.jtubes = g;
    this.monopile.add(g);
    this.setStage(this.site);
  }

  private setStage(site: Site): void {
    this.found = site.found;
    this.stage = site.stage ?? 0;
    this.tpSet = !!site.tpSet;
    const jk = !!site.jacket;
    this.buoy.visible = (site.future || site.found === 0) && !(jk && jacketOf(site).set);
    this.monopile.visible = !jk && !site.future && site.found >= 1;

    if (this.jtubes) this.jtubes.visible = !jk && (site.found >= 2 || !!site.tpSet); // they come with the transition piece
    this.tp.visible = !jk && (site.found >= 2 || !!site.tpSet); // set (and bolted, or not yet: a storm call)
    const stage = site.stage ?? 0;
    this.tower.visible = stage >= 1;
    this.head.visible = stage >= 2;
    this.blades.forEach((b, k) => (b.visible = stage >= 3 + k));
  }

  // Yaw from the simulation (the nacelle's own drive); the rotor turns clockwise seen from upwind at the rpm its
  // inflow gives.
  update(dt: number, site: Site, night: number, t: number, underwater = false, pin: PileJob | null = null): void {
    this.site = site;
    const stage = site.stage ?? 0;

    if (this.cps) this.cps.visible = underwater && !site.jacket;

    if (this.stage !== stage || this.found !== site.found || this.tpSet !== !!site.tpSet) this.setStage(site);

    if (site.jacket) {
      this.setJacket(jacketOf(site), pin?.site === site.id ? pin : null);
      this.buoy.visible = site.found === 0 && !jacketOf(site).set;
    }

    // the scour apron spreads and thickens as the rock goes down
    const sc = site.scour ?? 1;
    this.scour.visible = sc > 0.01;

    if (this.scour.visible)
      this.scour.scale.set(0.35 + 0.65 * Math.sqrt(sc), Math.max(0.05, sc), 0.35 + 0.65 * Math.sqrt(sc));
    this.head.rotation.y = site.yaw ?? 0;

    if (site.run) this.angle -= (rpm(TURBINE, site.u ?? 0) / 60) * 2 * Math.PI * dt;
    else if (!site.live && stage < 6) {
      // the turning gear presents the next empty flange
      const to = this.installAngle(),
        n = Math.min(2, Math.max(0, stage - 2));

      if (this.gear != null && n > 0) {
        const from = -Math.PI / 2 - this.bladeAngle[n - 1];
        this.angle = from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * this.gear;
      } else {
        const d = Math.atan2(Math.sin(to - this.angle), Math.cos(to - this.angle));
        this.angle += stage < 3 ? d : d * (1 - Math.exp(-dt * 0.9));
      }
    }

    this.gear = null;
    this.rotor.rotation.z = this.angle;
    this.light.visible = !this.token && this.head.visible && night > 0.3 && Math.floor(t) % 2 === 0;
    this.marine.visible = this.tp.visible && night > 0.3 && t % 5 < 0.7;
  }

  // During installation the empty blade root points horizontally toward the vessel (the turning gear): blade n points
  // along rotor-local (-sin, cos) of (rotor angle + its own angle).
  installAngle(): number {
    const n = Math.min(2, Math.max(0, (this.site.stage ?? 0) - 2));

    return -Math.PI / 2 - this.bladeAngle[n];
  }

  /** Make this a chart token (chart.ts): scaled up, a big buoy, no aviation light. */
  asToken(scale: number): void {
    this.group.scale.setScalar(scale);
    this.buoy.scale.setScalar(6);
    this.token = true;
    this.light.visible = false;
  }

  /** Something carried on the monopile (its growth, below the sea). */
  attachToPile(o: THREE.Object3D): void {
    this.monopile.add(o);
  }

  // World pose of blade slot k (origin at the rotor centre, blade along its +y), for the lift.
  bladeSlotPose(k: number, target = new THREE.Object3D()): THREE.Object3D {
    const b = this.blades[k];
    b.updateWorldMatrix(true, false);
    b.matrixWorld.decompose(target.position, target.quaternion, new THREE.Vector3());

    return target;
  }
}
