// Views of the fleet: each vessel is its Blender model (models.js; local frame +x bow, port -z, y up, waterline 0)
// posed from its agent (sim/agents.js), rolling and pitching with the sea while it floats. The jack-ups stand on
// their legs, driven to the seabed where they are. For the underwater view (everything above the sea cut away) each
// hull gets a cap at the waterline, so the cut reads as a solid section, and the survey vessel shows her multibeam's
// fan of soundings down to the seabed while she runs a line.
// The working gear: the cranes of Sea Giant, Heron and Atlas, which slew, luff and hoist to hang
// a load (crane.js), with their luffing wires, hook block, slings and tugger lines; Sea Giant's deck of towers,
// nacelles and blades, and Heron's transition pieces; Beacon's walk-to-work gangway slewing onto a platform;
// Spindle's cable from her stern chute; and Atlas's jacket barge behind its tug (the tug a vessel of its own).
// A view is built from the vessel's class (content: her model, her crane, how she rolls) and holds her id; the
// presenter hands it her state each frame. Her gear (crane, deck cargo, tug, gangway, cable chute, works gear) is
// built by class from the app's gear registry (the built-ins: VESSEL_GEAR), which a plugin can extend for a new vessel.
import * as THREE from 'three';
import { toon, glow, PAL } from '../npr/materials';
import { AnchorView, type Splash } from './anchorview';
import { FpvGear, TsvGear, type DepthAt, type GearView } from './worksview';
import { VesselLights } from './vessellights';
import { ANCHOR } from '../../../libs/maritime/fleet/anchoring';
import { isMesh, namedParts, numbered, turbinePart, type Models } from './models';
import { swathReal } from '../../../libs/maritime/env/survey';
import type { CraneRig } from './crane';
import type { VesselClass } from '../../../game/owf/content';
import type { P2, Tow, Vessel } from '../../../libs/maritime/components';
import type { Registry } from '../../../kernel';
import { found } from '../../../kernel';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const AIR_GAP = 18,
  DRAFT = 7,
  PEN = 2; // jack-up: hull above the sea, keel depth, spudcan penetration

/** A unit cylinder stretched between two points (a wire, a line). */
export type Wire = THREE.Mesh<THREE.CylinderGeometry, THREE.Material>;

function line(color: THREE.ColorRepresentation = PAL.darkGrey, r = 0.35): Wire {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 6), toon(color));
  m.visible = false;

  return m;
}

// Stretch a unit cylinder between two world points.
export function span(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3): void {
  const len = a.distanceTo(b);
  mesh.visible = len > 0.5;
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
}

/** A deck item's centre and size in the model's own frame. */
export interface DeckSlot {
  c: THREE.Vector3;
  size: THREE.Vector3;
}

/** A deck slot in the world: its centre, the vessel's rotation, its size (the group's frame). */
export interface WorldSlot {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  size: THREE.Vector3;
}

/** What a vessel's view needs each frame besides her own state. */
export interface VesselFrame {
  hs: number;
  /** Real seconds. */
  t: number;
  underwater: boolean;
  depthAt: DepthAt;
  night: number;
  splash: Splash | null;
  /** Sim km per drawn km. */
  K: number;
  /** For the works gear: the frame's real dt, the camera, the view's height (px), the tide's flow. */
  view: { dt: number; cam: THREE.PerspectiveCamera; viewH: number; flow: P2 } | null;
}

// ---- the crane: pivot (slew) and hinge (luff), luffing wires, hook block, slings, tuggers ----
export class CraneGear implements CraneRig {
  yaw: number;
  luff: number;
  lift: CraneRig['lift'] = null;
  readonly rope: Wire;
  readonly hookBlock = new THREE.Group();
  readonly slings: Wire[];
  readonly tuggers: Wire[];
  private wires: Wire[];
  private anchor: THREE.Object3D | undefined;
  private tip: THREE.Object3D | undefined;

  constructor(
    readonly conf: NonNullable<VesselClass['crane']>,
    private model: THREE.Object3D,
    readonly pivot: THREE.Object3D,
    readonly hinge: THREE.Object3D,
    world: THREE.Object3D,
  ) {
    this.anchor = model.getObjectByName('WireAnchor');
    this.tip = model.getObjectByName('BoomTip');
    hinge.rotation.set(0, 0, 0);
    this.yaw = conf.rest.yaw;
    this.luff = conf.rest.luff;
    this.rope = line(PAL.darkGrey, 0.35);
    world.add(this.rope);
    this.wires =
      this.anchor && this.tip
        ? [-1.2, 1.2].map(() => {
            const w = line(PAL.darkGrey, 0.22);
            w.visible = true;
            model.add(w);

            return w;
          })
        : [];
    const block = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.4, 1.6).translate(0, 1.7, 0), toon(PAL.sunflower));

    const hook = new THREE.Mesh(
      new THREE.TorusGeometry(0.9, 0.3, 6, 10, Math.PI * 1.5).rotateZ(Math.PI),
      toon(PAL.darkGrey),
    );

    hook.position.y = -0.6;
    block.castShadow = true;
    this.hookBlock.add(block, hook);
    this.slings = [0, 1, 2, 3].map(() => line(PAL.darkGrey, 0.14));
    this.tuggers = [0, 1].map(() => line('#3A424A', 0.1));
    world.add(this.hookBlock, ...this.slings, ...this.tuggers);
    pivot.rotation.y = this.yaw;
    hinge.rotation.z = this.luff;
    this.updateWires();
  }

  /** Slew and luff so the boom tip hangs above `target` (world), or rest it; at crane speeds. */
  aim(target: THREE.Vector3 | null, dt: number): void {
    let yaw = this.conf.rest.yaw,
      luff = this.conf.rest.luff;

    if (target) {
      this.pivot.updateWorldMatrix(true, false);
      const local = found(this.pivot.parent, "the crane's mount").worldToLocal(target.clone()).sub(this.pivot.position);
      yaw = Math.atan2(-local.z, local.x);
      const reach = Math.hypot(local.x, local.z) - this.hinge.position.x;
      luff = Math.acos(Math.min(0.97, Math.max(0.1, reach / this.conf.boomL)));
    }

    const k = 1 - Math.exp(-dt * 1.6);
    const dy = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.yaw += dy * k;
    this.luff += (luff - this.luff) * k;
    this.pivot.rotation.y = this.yaw;
    this.hinge.rotation.z = this.luff;
    this.updateWires();
  }

  updateWires(): void {
    if (!this.wires.length || !this.anchor || !this.tip) return;
    this.model.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(this.model.matrixWorld).invert();

    const a = this.anchor.getWorldPosition(V()).applyMatrix4(inv),
      b = this.tip.getWorldPosition(V()).applyMatrix4(inv);

    // (across the boom, in the model's frame as the wires' ends are: the slew's world direction would turn with her)
    const side = V(0, 0, 1).transformDirection(this.pivot.matrixWorld).transformDirection(inv);
    this.wires.forEach((w, i) => {
      const o = side.clone().multiplyScalar(i ? 1.2 : -1.2);
      span(w, a.clone().add(o), b.clone().add(o));
    });
  }

  tipWorld(v = V()): THREE.Vector3 {
    this.hinge.updateWorldMatrix(true, false);

    return v.set(this.conf.boomL, 0, 0).applyMatrix4(this.hinge.matrixWorld);
  }

  /** Nothing planned on the hook: the block hangs a few metres under the tip (or over `loadTop`). */
  hang(loadTop: THREE.Vector3 | null): void {
    const tip = this.tipWorld();

    for (const s of [...this.slings, ...this.tuggers]) s.visible = false;
    const at = loadTop ?? tip.clone().add(V(0, -9, 0));
    this.hookBlock.position.copy(at);
    span(this.rope, tip, at.clone().add(V(0, 3.4, 0)));
  }

  /** Rigging for a planned lift: wire from the sheave to the block, slings to the load, tugger lines to a blade's yoke. */
  rig(hook: THREE.Vector3, points: THREE.Vector3[], tugs: THREE.Vector3[] | null): void {
    const tip = this.tipWorld();
    this.hookBlock.position.copy(hook);
    span(this.rope, tip, hook.clone().add(V(0, 3.4, 0)));
    this.slings.forEach((s, i) => {
      if (points[i]) span(s, hook.clone().add(V(0, -1.2, 0)), points[i]);
      else s.visible = false;
    });
    this.hinge.updateWorldMatrix(true, false);
    this.tuggers.forEach((t, i) => {
      const to = tugs?.[i];

      if (!to) {
        t.visible = false;

        return;
      }

      span(t, V(this.conf.boomL * 0.45, 0, (i ? 1 : -1) * 2.5).applyMatrix4(this.hinge.matrixWorld), to);
    });
  }

  /** Hidden: no wire, block, slings or tuggers. */
  hide(): void {
    for (const o of [this.rope, this.hookBlock, ...this.slings, ...this.tuggers]) o.visible = false;
  }
}

// ---- Atlas's jacket barge behind its tug: the vessel is the barge ----

/** Where the tug lies off the barge, centre to centre: `r` away, `along` round from the barge's bow to starboard. */
interface TugPlace {
  along: number;
  r: number;
}

/** Ahead on her line under way; on a line shortened for the last hop in beside Atlas (clear of her); on the barge's
 *  starboard quarter once it is moored. */
const TUG_AHEAD: TugPlace = { along: 0, r: 230 },
  TUG_CLOSE_IN: TugPlace = { along: 0, r: 140 },
  TUG_ALONGSIDE: TugPlace = { along: Math.atan2(40, -90), r: Math.hypot(40, 90) };

/** The last hop in: she tows until the barge is this close to its mooring, then comes round alongside (by the
 *  mooring itself), the barge carrying its way; on the short line she stays astern of the mooring throughout. */
const TUG_LETS_GO = 200,
  TUG_ALONGSIDE_AT = 30;

/** How quickly (real seconds) she moves between places, so a change of mode never jumps. */
const TUG_SWING_S = 1.2;

const between = (a: TugPlace, b: TugPlace, k: number): TugPlace => ({
  along: a.along + (b.along - a.along) * k,
  r: a.r + (b.r - a.r) * k,
});

export class TugGear {
  readonly tug: THREE.Group;
  private towLine: THREE.Mesh;
  private lights: VesselLights;
  private cargoPoint: THREE.Object3D | undefined;
  /** Where she is shown (eased toward where her mode puts her). */
  private place: TugPlace = { ...TUG_AHEAD };
  /** Shown last frame (a tug coming back on the map takes her place at once). */
  private shown = false;

  constructor(
    private view: VesselView,
    models: Models,
    world: THREE.Object3D,
  ) {
    this.tug = models.ahts.clone(true);
    world.add(this.tug);
    this.towLine = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1, 5), glow('#1C2B3A', 1));
    world.add(this.towLine);
    this.cargoPoint = view.get('BargeCargo');
    this.lights = new VesselLights(this.tug, this.tug);
  }
  cargoWorld(v = V()): THREE.Vector3 {
    this.view.group.updateMatrixWorld(true);

    return this.cargoPoint ? this.cargoPoint.getWorldPosition(v) : this.view.group.getWorldPosition(v).setY(6);
  }
  setVisible(on: boolean): void {
    this.tug.visible = this.towLine.visible = on;

    if (!on) this.shown = false;
  }
  /** Where the tug belongs: ahead on her line under way, on the short line through the last hop in until the barge is
   *  nearly at its mooring, then round to alongside. */
  private placeFor(a: Vessel, tw: Pick<Tow, 'mode' | 'moor'> | undefined): TugPlace {
    if (tw?.mode === 'moored') return TUG_ALONGSIDE;

    if (tw?.mode !== 'in' || !tw.moor) return TUG_AHEAD;

    const d = Math.hypot(tw.moor.x - a.pos.x, tw.moor.z - a.pos.z),
      k = Math.max(0, Math.min(1, (d - TUG_ALONGSIDE_AT) / (TUG_LETS_GO - TUG_ALONGSIDE_AT)));

    return between(TUG_ALONGSIDE, TUG_CLOSE_IN, k);
  }
  /** The tug ahead on her line under way, alongside when moored, swinging round between (`dt`: the frame's real
   *  seconds, null to take her place at once). */
  update(
    a: Vessel,
    tw: Pick<Tow, 'mode' | 'moor'> | undefined,
    hs: number,
    t: number,
    night: number,
    dt: number | null,
  ): void {
    const want = this.placeFor(a, tw);

    // (round the starboard side, never across the barge)
    this.place = this.shown && dt != null ? between(this.place, want, 1 - Math.exp(-dt / TUG_SWING_S)) : want;
    this.shown = true;

    const { along, r } = this.place,
      towing = Math.cos(along) > 0.75;

    const h = a.heading,
      f = V(Math.cos(h), 0, -Math.sin(h)),
      starboard = V(Math.sin(h), 0, Math.cos(h));

    const at = f
      .clone()
      .multiplyScalar(r * Math.cos(along))
      .addScaledVector(starboard, r * Math.sin(along));

    this.tug.position.set(a.pos.x + at.x, 0, a.pos.z + at.z);
    this.tug.rotation.y = h;
    this.tug.rotation.x = Math.min(0.04, 0.01 * hs) * Math.sin(t * 0.9 + 3);

    if (towing)
      span(
        this.towLine,
        this.view.group.position.clone().addScaledVector(f, 64).setY(4),
        this.tug.position.clone().addScaledVector(f, -37).setY(5),
      );
    else this.towLine.visible = false;
    this.lights.update(a, night, t);
  }
  sternWorld(): THREE.Vector3 {
    return this.tug.position
      .clone()
      .add(V(-Math.cos(this.tug.rotation.y), 0, Math.sin(this.tug.rotation.y)).multiplyScalar(37));
  }
}

/** A walk-to-work gangway's telescope: the inner section slides in the outer, the rails run the whole length (each
 *  measured along the gangway from its slew ring, as modelled). */
interface Telescope {
  inner: THREE.Object3D;
  innerX: number;
  rails: THREE.Object3D;
  railsX: number;
  /** The rails' geometry, from and to (along the gangway, in their own frame). */
  from: number;
  to: number;
  /** As modelled (the reach, from the slew ring), and its stroke: the inner section's end in the outer, out to its tip. */
  rest: number;
  min: number;
  max: number;
}

function telescopeOf(inner: THREE.Object3D | undefined, rails: THREE.Object3D | undefined): Telescope | undefined {
  if (!inner || !rails || !isMesh(inner) || !isMesh(rails)) return undefined;

  inner.geometry.computeBoundingBox();
  rails.geometry.computeBoundingBox();

  const ib = found(inner.geometry.boundingBox, "the gangway's inner section"),
    rb = found(rails.geometry.boundingBox, "the gangway's rails"),
    rest = rails.position.x + rb.max.x;

  // (it may come in until the inner section's end meets the outer's, and run out until a metre is left in it)
  return {
    inner,
    innerX: inner.position.x,
    rails,
    railsX: rails.position.x,
    from: rb.min.x,
    to: rb.max.x,
    rest,
    min: rest - (ib.max.x - ib.min.x) + 2,
    max: rest + 1,
  };
}

/** Builds a vessel's gear on her view, by class. A plugin adds an entry for a new vessel. */
export type GearBuilder = (v: VesselView, models: Models, world: THREE.Object3D) => void;

/** The built-in vessels' gear, by class: the `present.render` app plugin registers them. */
export const VESSEL_GEAR = {
  fpv: (v, _m, world) => (v.gear = new FpvGear(v.model, world)),
  tsv: (v, _m, world) => (v.gear = new TsvGear(v.model, world)),
  // Carrier's three piles on their saddles (shown as many as she carries)
  barge(v) {
    v.feeder = namedParts(v.model, numbered('FeederPile', 3));
    v.feederSlots = v.localSlots(v.feeder);
  },
  // four piles on deck, the hammer, the gripper (pilingview.js)
  fiv(v) {
    const piles = [0, 1, 2, 3].map((i) => [v.get(`Monopile${i}`), v.get(`MonopileFlange${i}`)] as const);
    v.deckSlots = v.localSlots(piles.map(([a]) => a));
    v.hammer = v.get('Hammer');
    v.hammerHome = v.hammer?.position.clone();
    v.setCargo = (n) =>
      piles.forEach(([a, b], i) => {
        if (a) a.visible = i < n;

        if (b) b.visible = i < n;
      });
  },
  // Sea Giant: 4 towers upright, 4 nacelles on the deck, 12 blades in two racks (hull-local, +z starboard)
  wtiv(v, models) {
    const deck = 6.3;
    const towers = [-6, 10, 26, 42].map((x) => v.cargo(turbinePart(models, 'TowerGroup'), x, deck, 9));

    const nacelles = (
      [
        [-36, -12],
        [-36, -22],
        [-1, -12],
        [-1, -22],
      ] as const
    ).map(([x, z]) => {
      const n = v.cargo(turbinePart(models, 'NacelleGroup'), x, deck, z);
      n.rotation.y = Math.PI / 2;

      return n;
    });

    const blades = Array.from({ length: 12 }, (_, i) => {
      const b = v.cargo(turbinePart(models, 'Blade0'), -57, deck + 2.5 + (i % 6) * 3.4, i < 6 ? 19 : 25.5);
      b.rotation.z = -Math.PI / 2;

      return b;
    });

    v.deck = { towers, nacelles, blades };
    v.setCargo = (t, n = 0, b = 0) => {
      towers.forEach((o, i) => (o.visible = i < t));
      nacelles.forEach((o, i) => (o.visible = i < n));
      blades.forEach((o, i) => (o.visible = i < b));
    };
  },
  // Heron: 4 TPs standing in a row, starboard of centre
  tpj(v, models) {
    const tps = [-28, -6, 16, 38].map((x) => v.cargo(turbinePart(models, 'TPGroup'), x, 6.3, 9));
    v.deck = { tps };
    v.setCargo = (n) => tps.forEach((o, i) => (o.visible = i < n));
  },
  clv: (v, _m, world) => v.addCable(0.5, world),
  eclv: (v, _m, world) => v.addCable(0.7, world),
  sov(v) {
    v.gangway = v.get('Gangway');
    v.gwRest = v.gangway?.rotation.y ?? 0;
    v.gwTelescope = telescopeOf(v.get('GangwayInner'), v.get('GangwayRails'));
  },
  tow: (v, models, world) => (v.tug = new TugGear(v, models, world)),
} satisfies Record<string, GearBuilder>;

export class VesselView {
  readonly id: string;
  /** Her class key. */
  readonly kind: string;
  /** Her state this frame (the presenter sets it before drawing). */
  vessel: Vessel;
  readonly group = new THREE.Group();
  readonly rock = new THREE.Group();
  readonly model: THREE.Group;
  readonly hull: THREE.Object3D | undefined;
  readonly legs: THREE.Object3D[];
  readonly size: THREE.Vector3;
  readonly sternX: number;
  readonly cap: THREE.Mesh;
  readonly pick: THREE.Mesh;
  readonly seed: number;
  private roll: number;
  private fan?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private anchorView?: AnchorView;
  private lights?: VesselLights;
  gear?: GearView;
  crane?: CraneGear;
  tug?: TugGear;
  // deck cargo
  setCargo?: (n: number, n2?: number, n3?: number) => void;
  deck?: { towers?: THREE.Group[]; nacelles?: THREE.Group[]; blades?: THREE.Group[]; tps?: THREE.Group[] };
  feeder?: THREE.Object3D[];
  feederSlots?: (DeckSlot | null)[];
  deckSlots?: (DeckSlot | null)[];
  hammer?: THREE.Object3D;
  hammerHome?: THREE.Vector3;
  // gangway, cable chute
  gangway?: THREE.Object3D;
  gwRest = 0;
  gwTelescope?: Telescope;
  /** Her gangway's reach now, from its slew ring (eased as it runs out and in). */
  private gwReach: number | null = null;
  /** The seabed as drawn (the last frame's). */
  private seabed: DepthAt | null = null;
  /** The cable she is laying and where it touches down now (the laid cable on the seabed runs up to there). */
  laying: { cable: string; at: P2 } | null = null;
  cable?: Wire;
  chute?: THREE.Vector3;

  constructor(vessel: Vessel, cls: VesselClass, models: Models, world: THREE.Object3D, gear: Registry<GearBuilder>) {
    this.id = vessel.id;
    this.kind = vessel.kind;
    this.vessel = vessel;
    this.roll = cls.roll ?? 1;
    this.group.add(this.rock);
    this.model = models[cls.model ?? ''].clone(true);
    this.rock.add(this.model);
    this.hull = this.get('Hull');
    this.legs = namedParts(this.model, numbered('Leg', 4));

    const box = new THREE.Box3().setFromObject(this.model),
      size = box.getSize(V()),
      ctr = box.getCenter(V());

    this.size = size;
    this.sternX = box.min.x;
    // waterline cap: the hull's footprint (pointed at the bow), drawn in the underwater view only
    const hb = new THREE.Box3();
    this.model.traverse((o) => {
      if (isMesh(o) && o.name.includes('Hull')) hb.union(new THREE.Box3().setFromObject(o));
    });

    if (hb.isEmpty()) hb.copy(box);

    const L0 = hb.min.x,
      L1 = hb.max.x,
      B = Math.min(hb.max.z, -hb.min.z) * 0.98,
      bow = L1 - B * 1.6;

    const sh = new THREE.Shape();
    sh.moveTo(L0 + 2, -B);
    sh.lineTo(bow, -B);
    sh.quadraticCurveTo(L1, -B * 0.5, L1, 0);
    sh.quadraticCurveTo(L1, B * 0.5, bow, B);
    sh.lineTo(L0 + 2, B);
    sh.quadraticCurveTo(L0, B, L0, B - 2);
    sh.lineTo(L0, -B + 2);
    sh.quadraticCurveTo(L0, -B, L0 + 2, -B);
    this.cap = new THREE.Mesh(new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2), toon('#3A424A'));
    this.cap.position.y = -0.15;
    this.cap.visible = false;
    this.rock.add(this.cap);

    if (vessel.kind === 'survey') {
      // the multibeam's fan: transducer to the seabed, across the track
      const g = new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.Float32BufferAttribute([0, 0, 0, 0, -1, -0.5, 0, -1, 0.5], 3),
      );

      this.fan = new THREE.Mesh(
        g,
        new THREE.MeshBasicMaterial({
          color: '#9FE3D2',
          transparent: true,
          opacity: 0.3,
          side: THREE.DoubleSide,
          depthWrite: false,
          fog: false,
        }),
      );
      this.fan.userData.noInk = true;
      this.fan.visible = false;
      this.group.add(this.fan);
    }

    // an invisible box round the hull to click on
    this.pick = new THREE.Mesh(
      new THREE.BoxGeometry(size.x, Math.min(size.y, 60), size.z),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.pick.position.set(ctr.x, 15, ctr.z);
    this.pick.userData.vessel = vessel.id; // (Atlas's barge has her own card: Shire, on Atlas's orders)
    this.pick.userData.noInk = true;
    this.group.add(this.pick);
    world.add(this.group);
    this.seed = vessel.id.length * 1.7;

    if (ANCHOR.kinds.includes(vessel.kind))
      this.anchorView = new AnchorView(world, this.model, this.rock, this.group, this.seed);

    if (vessel.kind !== 'tow') this.lights = new VesselLights(this.model, this.rock);

    const pivot = this.get('CranePivot'),
      hinge = this.get('BoomHinge');

    if (cls.crane && pivot && hinge) this.crane = new CraneGear(cls.crane, this.model, pivot, hinge, world);
    gear.get(vessel.kind)?.(this, models, world);
  }

  get(name: string): THREE.Object3D | undefined {
    return this.model.getObjectByName(name);
  }

  addCable(r: number, world: THREE.Object3D): void {
    this.cable = line('#1C2B3A', r);
    world.add(this.cable);
    this.chute = V(-77, 2, 0);
  }

  /** Centres and sizes of deck items in the model's own frame (measured with the vessel at the origin). */
  localSlots(list: readonly (THREE.Object3D | undefined)[]): (DeckSlot | null)[] {
    const g = this.group,
      pos = g.position.clone(),
      rot = g.rotation.y;

    g.position.set(0, 0, 0);
    g.rotation.set(0, 0, 0);
    g.updateMatrixWorld(true);
    const inv = this.model.matrixWorld.clone().invert();

    const out = list.map((o) => {
      if (!o) return null;
      const b = new THREE.Box3().setFromObject(o);

      return { c: b.getCenter(V()).applyMatrix4(inv), size: b.getSize(V()) };
    });

    g.position.copy(pos);
    g.rotation.y = rot;
    g.updateMatrixWorld(true);

    return out;
  }
  /** A deck slot in the world (sizes are in the group's frame). */
  slotWorld(slot: DeckSlot): WorldSlot {
    this.model.updateWorldMatrix(true, false);

    return {
      position: this.model.localToWorld(slot.c.clone()),
      quaternion: this.group.getWorldQuaternion(new THREE.Quaternion()),
      size: slot.size,
    };
  }

  /** Deck cargo: a part placed on her hull. */
  cargo(part: THREE.Group, x: number, y: number, z: number): THREE.Group {
    part.position.set(x, y, z);
    (this.hull ?? this.model).add(part);

    return part;
  }

  /** legLower 0..1: legs from transit to the seabed; hullRaise 0..1: hull out of the water; depth: the seabed here. */
  setJack(legLower: number, hullRaise: number, depth: number): void {
    if (!this.hull) return;
    this.hull.position.y = hullRaise * (AIR_GAP + DRAFT);
    const drop = -(depth + PEN) + 10;

    for (const l of this.legs) l.position.y = hullRaise > 0 ? drop : legLower * drop;
  }

  update(a: Vessel, f: VesselFrame, tw?: Pick<Tow, 'mode' | 'moor'>): void {
    this.vessel = a;
    const { hs, t, underwater, depthAt, night, splash, view } = f;
    this.seabed = depthAt;
    this.group.visible = !a.hidden;
    this.tug?.setVisible(!a.hidden);

    if (a.hidden) {
      if (this.cable) this.cable.visible = false;
      this.crane?.hide();

      if (this.gear && view) this.gear.stow(view.dt, view.cam, view.viewH);

      return;
    }

    if (this.crane) this.crane.hookBlock.visible = true;
    this.group.position.set(a.pos.x, 0, a.pos.z);
    this.group.rotation.y = a.heading;

    const j = a.jack ?? 0,
      jacked = !!this.hull && j > 0.5;

    if (this.legs.length) this.setJack(Math.min(1, j * 2), Math.max(0, j * 2 - 1), depthAt(a.pos.x, a.pos.z));
    const k = jacked ? 0 : Math.min(0.04, 0.01 * hs) * this.roll;
    this.rock.rotation.x = k * Math.sin(t * 0.9 + this.seed);
    this.rock.rotation.z = k * 0.5 * Math.sin(t * 0.63 + 1 + this.seed);
    this.cap.visible = underwater && !(jacked && this.hull.position.y > 0);
    this.anchorView?.update(a, t, night, underwater, splash);
    this.lights?.update(a, underwater ? 0 : night, t);

    if (this.gear && view) this.gear.update(a, view.dt, t, depthAt, view.cam, view.viewH, view.flow);

    if (this.fan) {
      const on = underwater && a.surveying && a.v > 0.05;
      this.fan.visible = on;

      if (on) {
        const d = depthAt(a.pos.x, a.pos.z),
          w = swathReal(d) / f.K; // the dual-head fan: 10x the depth across

        const p = this.fan.geometry.attributes.position;
        p.setXYZ(0, 0, -4.5, 0);
        p.setXYZ(1, 0, -d, -w / 2);
        p.setXYZ(2, 0, -d, w / 2);
        p.needsUpdate = true;
        this.fan.material.opacity = 0.18 + 0.14 * (0.5 + 0.5 * Math.sin(t * 6));
      }
    }

    this.tug?.update(a, tw, hs, t, underwater ? 0 : night, view?.dt ?? null);
  }

  /** The gangway slews onto a platform (target, world: where it lands) during walk-to-work, running out or in to
   *  reach it as far as its stroke allows; home after, as modelled. */
  setGangway(target: THREE.Vector3 | null): void {
    const gw = this.gangway;

    if (!gw) return;

    const T = this.gwTelescope;
    let reach = T?.rest ?? 0;

    if (target) {
      gw.updateWorldMatrix(true, false);
      const local = found(gw.parent, "the gangway's mount").worldToLocal(target.clone()).sub(gw.position);

      const want = Math.atan2(-local.z, local.x),
        d = Math.atan2(Math.sin(want - gw.rotation.y), Math.cos(want - gw.rotation.y));

      gw.rotation.y += d * 0.1;

      if (T) reach = Math.max(T.min, Math.min(T.max, Math.hypot(local.x, local.z)));
    } else gw.rotation.y += (this.gwRest - gw.rotation.y) * 0.05;

    if (!T) return;

    // (out or in as she slews)
    this.gwReach = this.gwReach == null ? T.rest : this.gwReach + (reach - this.gwReach) * 0.1;

    const k = (this.gwReach - (T.railsX + T.from)) / (T.to - T.from);

    T.inner.position.x = T.innerX + (this.gwReach - T.rest);
    T.rails.scale.x = k;
    T.rails.position.x = T.railsX + T.from - k * T.from;
  }

  /** Spindle's cable: from the stern chute to the structure in a pull-in, down to the seabed astern while she lays
   *  (`cable`: the one she lays, whose laid length runs up to where it touches down). */
  setCable(mode: 'pull' | 'lay' | null, end?: P2, cable?: string): void {
    this.laying = null;

    if (!this.cable || !this.chute) return;
    this.cable.visible = false;

    if (!mode) return;
    this.group.updateMatrixWorld(true);
    const chute = this.chute.clone().applyMatrix4(this.model.matrixWorld);

    if (mode === 'pull' && end) span(this.cable, chute, V(end.x, -4, end.z));

    if (mode === 'lay') {
      // to where it touches down astern, on the seabed as drawn
      const down = chute.clone().addScaledVector(V(-1, 0, 0).transformDirection(this.group.matrixWorld), 45);

      span(this.cable, chute, down.setY(this.seabed ? 0.5 - this.seabed(down.x, down.z) : -18));

      if (cable) this.laying = { cable, at: { x: down.x, z: down.z } };
    }
  }

  sternWorld(): THREE.Vector3 {
    if (this.tug) return this.tug.sternWorld();
    this.group.updateMatrixWorld(true);

    return V(this.sternX, 0, 0).applyMatrix4(this.group.matrixWorld);
  }
}

// A navigation buoy (yellow special mark) for work sites not started yet.
export function makeBuoy(scale = 1): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.ConeGeometry(2.4, 6, 12).translate(0, 3, 0), toon(PAL.sunflower));
  const cross = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.5, 0.5).translate(0, 7, 0), toon(PAL.sunflower));
  body.castShadow = true;
  g.add(body, cross);
  g.scale.setScalar(scale);

  return g;
}
