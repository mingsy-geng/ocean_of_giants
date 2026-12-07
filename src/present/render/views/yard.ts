// The marshalling quay's yard, laid out for the transporters (SPMTs) that drive its stock to the vessels' cranes.
// A load-out lane runs the length of the quay's edge and is kept clear. Behind it, from the west end, are the
// turbine sets: each set's three blades in one stacking rack, the towers upright on their stands, the nacelles on
// their transport frames. Then come the monopiles on their saddles. Every block fills from the back and empties from
// the front (the stock is counted, and the last piece counted is the next to go), so the piece a vessel loads next
// always has a clear run to the lane, and a pile landed from the barge always has a clear run to its place.
//
// The stock is the build pack's own turbine parts, so the yard holds what the cranes lift (the port model's yard art
// is hidden). The crawler cranes are parked behind the stock, their booms over the back of the apron. The mobile
// harbour crane stands between the barge's berth and the next, clear of the piles rolling ashore.
//
// The yard works in the port's frame (lx along the quay, lz seaward, y up from the sea; the apron's top at y 4):
// its pieces are children of the port model, and the routes (spmt.ts) are planned in the same frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toon } from '../npr/materials';
import { isMesh, PILE_RUST, turbinePart, type Models } from './models';
import { BERTHS } from '../map';
import { footprint, grow, overlaps, type P2, type Rect } from '../spmt';
import { found } from '../../../kernel';

export type StockKind = 'piles' | 'towers' | 'nacelles' | 'blades';

const KINDS: readonly StockKind[] = ['piles', 'towers', 'nacelles', 'blades'];

/** The sizes the yard is laid out by: each piece's footprint in its place (x along the quay, z across it). */
export interface PartSizes {
  rack: P2;
  stand: P2;
  nacelle: P2;
  pile: P2;
}

/** A place in the yard: its centre and half-size in the port's frame. */
export interface YardSlot {
  c: P2;
  half: P2;
}

/** The yard's layout. */
export interface YardPlan {
  slots: Record<StockKind, YardSlot[]>;
  /** Where the transporters may drive: the apron, behind the bollards. */
  area: Rect;
  /** The load-out lane, the roadway along the quay's edge. */
  lane: Rect;
  /** Where the two crawler cranes are parked. */
  crawlers: [P2, P2];
}

/** Places of each kind (twelve turbine sets, twelve monopiles). */
export const SLOTS = 12;

/** The load-out lane along the quay's edge (m deep), kept clear of stock. */
export const LANE = 50;

/** The bollards along the edge: transporters keep this far back (m). */
export const EDGE = 4.5;

/** Between stored pieces: wider than a route's clearance and a cell of its grid, so each piece can drive out. */
const GAP = 5;

/** Between blocks of the yard. */
const AISLE = 15;

/**
 * The yard's layout for pieces of these sizes on an apron (port frame): rows inland of the lane, the front row's
 * pieces last in each block's count. Blade racks from the quay's west end, two columns of towers, two of nacelles,
 * two of monopiles.
 */
export function yardPlan(s: PartSizes, apron: Rect): YardPlan {
  // the row k back from the lane (0 the front), for pieces this deep
  const row = (depth: number, k: number) => -(LANE + GAP + depth / 2 + k * (depth + GAP));

  // two columns of six rows from x: index i in row (5 - i / 2), column i % 2
  const pair = (x: number, p: P2) =>
    Array.from({ length: SLOTS }, (_, i) => ({
      c: { x: x + p.x / 2 + (i % 2) * (p.x + GAP), z: row(p.z, SLOTS / 2 - 1 - Math.floor(i / 2)) },
      half: { x: p.x / 2, z: p.z / 2 },
    }));

  const x0 = apron.x0 + 6;

  // one column of racks: each the length of a blade, so it crabs straight to the lane
  const blades = Array.from({ length: SLOTS }, (_, i) => ({
    c: { x: x0 + s.rack.x / 2, z: row(s.rack.z, SLOTS - 1 - i) },
    half: { x: s.rack.x / 2, z: s.rack.z / 2 },
  }));

  const xt = x0 + s.rack.x + AISLE,
    xn = xt + 2 * s.stand.x + GAP + AISLE,
    xp = xn + 2 * s.nacelle.x + GAP + AISLE;

  const towers = pair(xt, s.stand),
    nacelles = pair(xn, s.nacelle),
    piles = pair(xp, s.pile);

  const back = (list: YardSlot[]) => Math.min(...list.map((q) => q.c.z - q.half.z));

  return {
    slots: { blades, towers, nacelles, piles },
    area: { x0: apron.x0 + 2, x1: apron.x1 - 2, z0: apron.z0 + 2, z1: -EDGE },
    lane: { x0: apron.x0 + 2, x1: apron.x1 - 2, z0: -LANE, z1: -EDGE },
    crawlers: [
      { x: xt + s.stand.x + GAP / 2, z: Math.min(back(towers), back(nacelles)) - 45 },
      { x: xp + s.pile.x + GAP / 2, z: back(piles) - 45 },
    ],
  };
}

/** The footprints of a plan's places (for its checks). */
export const slotRect = (q: YardSlot): Rect => footprint(q.c, q.half);

// ---- the pieces ----

const MATS: Record<string, THREE.MeshToonMaterial> = {};

const mat = (c: string) => (MATS[c] ??= toon(c));

const STEEL = '#3A424A';

/** The transporters' deck height (m): a piece rides this high over the apron. */
export const SPMT_H = 2.6;

/** A stand's or a frame's height (m). */
const FOOT = 1.2;

/** A monopile lying on its side (along x), with its flange at +x: its radius and length in its userData. */
export function lyingPile(len: number, r: number, color = PILE_RUST): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 24).rotateZ(Math.PI / 2), mat(color));

  const flange = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 1.06, r * 1.06, 1.2, 24).rotateZ(Math.PI / 2).translate(len / 2 - 0.6, 0, 0),
    mat(STEEL),
  );

  for (const m of [body, flange]) {
    m.castShadow = true;
    g.add(m);
  }

  g.userData.r = r;
  g.userData.len = len;

  return g;
}

/** Boxes (w, h, d at x, y, z) as one steel mesh. */
function steel(boxes: readonly (readonly [number, number, number, number, number, number])[]): THREE.Mesh {
  const geo = mergeGeometries(
    boxes.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)),
    false,
  );

  const m = new THREE.Mesh(geo, mat(STEEL));
  m.castShadow = m.receiveShadow = true;

  return m;
}

/** A piece's box in its own frame. */
const boxOf = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);

/** A world pose. */
export interface YardPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

/** How a kind of piece sits and rides: its origin's height in the yard and on the transporters (port frame), its
 *  heading in the port's frame, and the trailers under it (offsets and half-sizes from its centre). */
export interface Carriage {
  yardY: number;
  rideY: number;
  yaw: number;
  trailers: { dx: number; hx: number; hz: number }[];
}

export class QuayYard {
  readonly plan: YardPlan;
  readonly sizes: PartSizes;
  /** A pile's radius and length (the yard's piles, and those the barge and Anvil carry). */
  readonly pile: { r: number; len: number };
  /** Each kind's carriage. */
  readonly carriage: Record<StockKind, Carriage>;
  /** The blades' poses in a rack (bottom tier first), in the rack's frame (its foot's centre). */
  readonly tiers: YardPose[];
  /** A blade's root and its centre of gravity along the rack, from the rack's centre. */
  readonly bladeRoot: number;
  /** The rack that drives a set's blades to the quay's edge, and its blades (bottom first). */
  readonly rack: THREE.Group;
  readonly rackBlades: THREE.Object3D[];
  /** The routes driven, by the works' keys (kept with the yard they were planned in). */
  readonly routes = new Map<string, P2[]>();
  /** The apron's top (port y). */
  readonly ground: number;
  private readonly items: Record<StockKind, THREE.Object3D[]>;
  private readonly counts: Record<StockKind, number> = { piles: 0, towers: 0, nacelles: 0, blades: 0 };
  private readonly statics: Rect[];

  constructor(
    private readonly port: THREE.Object3D,
    models: Models,
  ) {
    port.updateMatrixWorld(true);
    const art = /^(Yard(Tower|TowerStand|Nacelle|Blade|Monopile|TP)\d|BladeRack\d|PileSaddle\d)/;
    const pb = this.boxIn(found(port.getObjectByName('YardMonopile0'), "the port's yard monopile"));

    port.traverse((o) => {
      if (art.test(o.name)) o.visible = false;
    });
    const apronBox = this.boxIn(found(port.getObjectByName('Apron'), "the port's apron"));
    this.ground = apronBox.max.y;
    this.pile = { len: pb.max.x - pb.min.x, r: (pb.max.y - pb.min.y) / 2 };

    // the build pack's parts: a tower, a nacelle (its long side along the quay), a blade lying root west
    const tower = turbinePart(models, 'TowerGroup'),
      nacelle = turbinePart(models, 'NacelleGroup'),
      blade = turbinePart(models, 'Blade0');

    const tb = boxOf(tower),
      nb = boxOf(nacelle),
      bb = boxOf(blade);

    const stand = Math.max(tb.max.x - tb.min.x, tb.max.z - tb.min.z) + 2;
    const nyaw = nb.max.z - nb.min.z > nb.max.x - nb.min.x ? Math.PI / 2 : 0;
    nacelle.rotation.y = nyaw;
    const nf = boxOf(nacelle);

    const nl = nf.max.x - nf.min.x + 1,
      nw = nf.max.z - nf.min.z + 1;

    // a blade along +x (its +y turned down to x), root first: tiers its thickness apart, the rack its chord deep
    const L = bb.max.y - bb.min.y,
      thick = bb.max.x - bb.min.x,
      deep = bb.max.z - bb.min.z + 3,
      tier = thick + 1.2,
      floor0 = 1.5;

    this.bladeRoot = -L / 2 - bb.min.y; // the blade's origin (its rotor centre) from the rack's centre, along x
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);

    this.tiers = [0, 1, 2].map((k) => ({
      position: new THREE.Vector3(this.bladeRoot, floor0 + k * tier + bb.max.x, -(bb.min.z + bb.max.z) / 2),
      quaternion: turn.clone(),
    }));

    this.sizes = {
      rack: { x: L + 1, z: deep },
      stand: { x: stand, z: stand },
      nacelle: { x: nl, z: nw },
      pile: { x: this.pile.len, z: 2 * this.pile.r + 1 },
    };
    this.plan = yardPlan(this.sizes, { x0: apronBox.min.x, x1: apronBox.max.x, z0: apronBox.min.z, z1: 0 });

    const g = this.ground,
      r = this.pile.r,
      pl = this.pile.len;

    const saddle = 2.5,
      pileY = saddle + r - 0.6;

    this.carriage = {
      towers: {
        yardY: g + FOOT,
        rideY: g + SPMT_H,
        yaw: 0,
        trailers: [{ dx: 0, hx: stand / 2 + 1, hz: stand / 2 + 1 }],
      },
      nacelles: {
        yardY: g + FOOT,
        rideY: g + SPMT_H,
        yaw: nyaw,
        trailers: [{ dx: 0, hx: nl * 0.35, hz: nw / 2 }],
      },
      blades: {
        yardY: g,
        rideY: g + SPMT_H,
        yaw: 0,
        trailers: [-0.32, 0.18].map((f) => ({ dx: f * L, hx: 6, hz: deep / 2 + 0.5 })),
      },
      piles: {
        yardY: g + pileY,
        rideY: g + SPMT_H + r,
        yaw: 0,
        trailers: [-0.2, 0.2].map((f) => ({ dx: f * pl, hx: 7, hz: r + 1 })),
      },
    };

    // each kind's piece in its place, from the parts
    const towerItem = new THREE.Group();
    tower.position.y = FOOT;
    towerItem.add(steel([[stand, FOOT, stand, 0, FOOT / 2, 0]]), tower);

    const nacelleItem = new THREE.Group();
    nacelle.position.y = FOOT;
    nacelleItem.add(steel([[nl * 0.7, FOOT, nw * 0.6, 0, FOOT / 2, 0]]), nacelle);

    const rackItem = this.makeRack(blade, L, deep, tier, floor0);
    const pileItem = new THREE.Group();
    const pile = lyingPile(pl, r);
    pile.position.y = pileY;
    pileItem.add(steel([-0.38, 0, 0.38].map((f) => [3, saddle, 2 * r + 1, f * pl, saddle / 2, 0] as const)), pile);

    for (const o of [towerItem, nacelleItem, rackItem, pileItem])
      o.traverse((m) => {
        if (isMesh(m)) m.castShadow = true;
      });

    const proto: Record<StockKind, THREE.Object3D> = {
      towers: towerItem,
      nacelles: nacelleItem,
      blades: rackItem,
      piles: pileItem,
    };

    const place = (k: StockKind) =>
      this.plan.slots[k].map((q) => {
        const o = proto[k].clone(true);
        o.position.set(q.c.x, g, q.c.z);
        o.visible = false;
        port.add(o);

        return o;
      });

    this.items = {
      piles: place('piles'),
      towers: place('towers'),
      nacelles: place('nacelles'),
      blades: place('blades'),
    };

    this.rack = rackItem.clone(true);
    this.rackBlades = this.rack.children.filter((c) => c.userData.tier !== undefined);
    this.rack.visible = false;
    port.add(this.rack);

    this.placeCranes();
    port.updateMatrixWorld(true);
    // what stands on the apron for good: the cranes' feet, the buildings (the booms are high over the routes)
    const fixed = /^(Crawler2?(Track|Body|Cab|Counterweight)|MHC2?(Base|Tower)|Hall|Office|OMBase|Warehouse)/;

    this.statics = port.children
      .flatMap((c) => this.partsOf(c, fixed))
      .map((o) => this.boxIn(o))
      .filter((b) => !b.isEmpty() && b.min.z < 0)
      .map((b) => ({ x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z }));
  }

  /** A rack of three blades (bottom first) on two stacking frames, its foot's centre at its origin. */
  private makeRack(blade: THREE.Group, L: number, deep: number, tier: number, floor0: number): THREE.Group {
    const g = new THREE.Group(),
      H = floor0 + 3 * tier,
      x0 = -L / 2;

    const boxes: [number, number, number, number, number, number][] = [];

    for (const f of [0.18, 0.68]) {
      const x = x0 + f * L;

      for (const s of [-1, 1]) boxes.push([0.9, H, 0.9, x, H / 2, s * (deep / 2 - 0.45)]);

      for (let k = 0; k < 3; k++) boxes.push([1.4, 0.6, deep, x, floor0 + k * tier - 0.3, 0]);
      boxes.push([1.4, 0.6, deep, x, H - 0.3, 0]);
    }

    g.add(steel(boxes));
    this.tiers.forEach((t, k) => {
      const b = blade.clone(true);
      b.position.copy(t.position);
      b.quaternion.copy(t.quaternion);
      b.userData.tier = k;
      g.add(b);
    });

    return g;
  }

  /** The crawler cranes parked behind the stock (turned about, their booms over the back of the apron); the mobile
   *  harbour crane midway between the berths either side of it, out of the barge's roll-off. */
  private placeCranes(): void {
    const parts = (re: RegExp) => this.port.children.flatMap((c) => this.partsOf(c, re));

    this.plan.crawlers.forEach((to, n) => {
      const re =
        n === 0 ? /^Crawler(Track|Body|Cab|Counterweight|Hinge)/ : /^Crawler2(Track|Body|Cab|Counterweight|Hinge)/;

      const list = parts(re),
        body = list.find((o) => o.name.endsWith('Body'));

      if (!body) return;
      const c = this.boxIn(body).getCenter(new THREE.Vector3());
      this.move(list, c, to, Math.PI);
    });

    const mhc = parts(/^MHC(Base|Tower|House|Boom)$/),
      base = mhc.find((o) => o.name === 'MHCBase');

    if (!base) return;
    const c = this.boxIn(base).getCenter(new THREE.Vector3());
    const lx = Object.values(BERTHS).map((b) => b.lx);

    const w = Math.max(...lx.filter((x) => x < c.x)),
      e = Math.min(...lx.filter((x) => x > c.x));

    if (Number.isFinite(w) && Number.isFinite(e)) this.move(mhc, c, { x: (w + e) / 2, z: c.z }, 0);
  }

  /** The objects under o (o included) whose names match, without descending into a match. */
  private partsOf(o: THREE.Object3D, re: RegExp): THREE.Object3D[] {
    return re.test(o.name) ? [o] : o.children.flatMap((c) => this.partsOf(c, re));
  }

  /** Moves objects (in the port's frame) turned by `yaw` about c and brought to `to`. */
  private move(list: THREE.Object3D[], c: THREE.Vector3, to: P2, yaw: number): void {
    const toPort = this.port.matrixWorld.clone().invert();

    const T = new THREE.Matrix4()
      .makeTranslation(to.x, 0, to.z)
      .multiply(new THREE.Matrix4().makeRotationY(yaw))
      .multiply(new THREE.Matrix4().makeTranslation(-c.x, 0, -c.z));

    for (const o of list) {
      const parent = found(o.parent, `${o.name}'s parent`);
      const inPort = toPort.clone().multiply(o.matrixWorld);
      const parentInPort = toPort.clone().multiply(parent.matrixWorld);
      const local = parentInPort.invert().multiply(T.clone().multiply(inPort));
      local.decompose(o.position, o.quaternion, o.scale);
      o.updateMatrixWorld(true);
    }
  }

  /** An object's box in the port's frame. */
  private boxIn(o: THREE.Object3D): THREE.Box3 {
    this.port.updateMatrixWorld(true);

    const toPort = this.port.matrixWorld.clone().invert(),
      b = new THREE.Box3();

    o.traverse((m) => {
      if (!isMesh(m)) return;

      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      const g = found(m.geometry.boundingBox, `${m.name}'s box`);
      b.union(g.clone().applyMatrix4(toPort.clone().multiply(m.matrixWorld)));
    });

    return b;
  }

  /** The stock on the quay: monopiles, and the turbine sets' towers, nacelles and blade racks (each counted on its
   *  own, so a loadout takes them one by one). The rack on the transporters is hidden until the works show it. */
  setStock(piles: number, towers: number, nacelles = towers, blades = towers): void {
    const n: Record<StockKind, number> = { piles, towers, nacelles, blades };

    for (const k of KINDS) {
      this.counts[k] = Math.max(0, Math.min(SLOTS, n[k]));
      this.items[k].forEach((o, i) => (o.visible = i < this.counts[k]));
    }

    this.rack.visible = false;
  }

  /** Place i of a kind (the last place when there are more pieces than places). */
  slot(kind: StockKind, i: number): YardSlot {
    const list = this.plan.slots[kind];

    return list[Math.max(0, Math.min(list.length - 1, i))];
  }

  /** What stands on the apron now (footprints in the port's frame), less one piece's own place. */
  obstacles(skip?: { kind: StockKind; i: number }): Rect[] {
    const out = [...this.statics];

    for (const k of KINDS)
      this.plan.slots[k].forEach((q, i) => {
        if (i < this.counts[k] && !(skip?.kind === k && Math.min(SLOTS - 1, skip.i) === i)) out.push(slotRect(q));
      });

    return out;
  }

  /**
   * Where a piece of half-size `half` waits on the quay's edge for a crane: on the lane's front, at x nearest `x`
   * that is clear of everything on the apron (searched along the quay, up to 120 m either side).
   */
  stage(x: number, half: P2, obstacles: readonly Rect[], margin = 2): P2 {
    const z = -(EDGE + half.z + 1.5);

    for (let d = 0; d <= 120; d += 2)
      for (const s of d ? [1, -1] : [1]) {
        const p = { x: x + s * d, z },
          f = grow(footprint(p, half), margin);

        const inside = f.x0 >= this.plan.area.x0 && f.x1 <= this.plan.area.x1;

        if (inside && !obstacles.some((o) => overlaps(f, o))) return p;
      }

    return { x, z };
  }

  /** A point of the port's frame in the world. */
  toWorld(p: P2, y: number, out = new THREE.Vector3()): THREE.Vector3 {
    this.port.updateWorldMatrix(true, false);

    return this.port.localToWorld(out.set(p.x, y, p.z));
  }

  /** A world point in the port's frame (and its height there). */
  toPort(v: THREE.Vector3): P2 & { y: number } {
    this.port.updateWorldMatrix(true, false);
    const l = this.port.worldToLocal(v.clone());

    return { x: l.x, z: l.z, y: l.y };
  }

  /** The port's turn in the world, and a yaw in the port's frame. */
  quaternion(yaw = 0): THREE.Quaternion {
    const q = this.port.getWorldQuaternion(new THREE.Quaternion());

    return yaw ? q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)) : q;
  }
}
