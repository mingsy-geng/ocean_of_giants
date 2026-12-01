// Towns after Cornish harbour towns, as a Ghibli film would paint them: the building kit (models/buildings-cornwall.glb,
// tools/blender/buildings.py) laid out the way St Ives and Mousehole grew. On the mainland, a waterfront of net lofts,
// shops and the inn behind the beach, beach huts on the sand, then terraces and cottages in rows along the coast
// stepping up green hills of hedged fields, chapels and villas higher up, the church, and engine houses on the tops.
// On the island, a harbour village on the side facing the farm, cottages ringed round a central hill with the church
// on top, the keepers' cottages by the lighthouse, an engine house on the far cliff, a lookout.
// Each building type is merged per material into one instanced mesh, so a town is a few dozen draws. Walls, doors,
// roofs, awnings and huts are white in the kit and tinted per building from pastel palettes.
// Roads join it all: on the mainland the waterfront road, a street in front of every row, the main road past the
// churches, lanes winding up the hill between the houses and the road out of town from the port's gate; on the
// island ring streets, the harbour street, lanes up to the church and the coast path. Every door off the network
// gets a track to the nearest road.
// Scale: the buildings are true size in the kit and drawn 1.8x here, so a cottage reads from the diorama's distance
// (a legibility fudge, flagged, like the old block houses at ~2.5x); the roads are widened to match (a 5 m street
// is drawn 9 m).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toon } from '../npr/materials';
import { coastAt, portToWorld, worldToPort, QUAY_YAW, onLand } from '../map';
import { entry, isNumber, mulberry32, upsert } from '../../../kernel';
import { isMesh } from './models';
import { hash2 } from '../hash2';

const LEG = 1.8;

type P2 = { x: number; z: number };

/** A building type in the kit: its footprint and its parts merged per material. */
export interface KitType {
  w: number;
  d: number;
  parts: { mat: THREE.Material; geo: THREE.BufferGeometry }[];
}

export type Kit = Map<string, KitType>;

/** A building placed in a town. */
export interface Placement {
  type: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  s?: number;
  tint: Record<TintPart, string>;
}

/** A road as a polyline, by class (main, street, lane, track, path, cable). */
export interface Road {
  cls: string;
  pts: P2[];
}

type Rand = () => number;

const PAL = {
  wall: ['#F6F1E4', '#F4EEDC', '#F6F1E4', '#EFE6CF', '#CFE3D6', '#F3D2C2', '#DCE7F0', '#F2E3A6', '#E9DDF0', '#F6F1E4'],
  door: ['#2F6F7C', '#2E4A73', '#B8433A', '#E0B347', '#3F7A4A', '#7A4E8C', '#1C2B3A', '#2F6F7C'],
  roof: ['#5B6878', '#4C5866', '#66707A', '#5B6878', '#556270', '#C8653F', '#3F7272', '#5B6878'],
  awning: ['#C9483E', '#2F6F7C', '#E0B347', '#3F7A4A', '#2E4A73'],
  hut: ['#7FB7C9', '#F2C64B', '#E98AA6', '#9CCB8A', '#F08A5D', '#B9A6E0', '#F6F1E4'],
};

const TINT = {
  wall: 'wall',
  wallB: 'wall',
  wallC: 'wall',
  door: 'door',
  roof: 'roof',
  roofB: 'roof',
  awning: 'awning',
  hut0: 'hut',
  hut1: 'hut',
  hut2: 'hut',
} satisfies Record<string, string>;

/** A kit material whose colour each building picks from a palette. */
type TintPart = keyof typeof TINT;

const isTintPart = (name: string): name is TintPart => Object.hasOwn(TINT, name);

// The kit: each type's parts merged per material, in the type's own frame (front toward +z).
export function makeKit(scene: THREE.Object3D): Kit {
  scene.updateMatrixWorld(true);
  const types: Kit = new Map();

  for (const root of scene.children) {
    if (!root.name.startsWith('B_')) continue;

    const inv = root.matrixWorld.clone().invert(),
      byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();

    root.traverse((o) => {
      if (!isMesh(o)) return;
      const g = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));

      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      const mat = o.material;

      if (Array.isArray(mat)) throw new Error(`town kit: '${o.name}' has more than one material`);
      const list = byMat.get(mat) ?? [];
      list.push(g.index ? g.toNonIndexed() : g);
      byMat.set(mat, list);
    });
    types.set(root.name.slice(2), {
      w: isNumber(root.userData.w) ? root.userData.w : 8,
      d: isNumber(root.userData.d) ? root.userData.d : 6,
      parts: [...byMat].map(([mat, gs]) => ({ mat, geo: mergeGeometries(gs) })),
    });
  }

  return types;
}

// Instanced meshes for a list of placements { type, x, y, z, yaw, s?, tint: { wall, door, roof, awning, hut } }.
function build(kit: Kit, placements: Placement[]): THREE.Group {
  const g = new THREE.Group(),
    byType = new Map<string, Placement[]>();

  g.userData.buildings = placements.length;

  for (const p of placements) upsert(byType, p.type, () => []).push(p);

  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    c = new THREE.Color();

  for (const [type, list] of byType) {
    const T = kit.get(type);

    if (!T) continue;

    for (const { mat, geo } of T.parts) {
      const im = new THREE.InstancedMesh(geo, mat, list.length),
        part = isTintPart(mat.name) ? mat.name : null,
        tint = part && TINT[part];

      // A roof wins over the gable walls that meet it in its own plane: from afar the depth buffer can't tell them
      // apart, and the cream walls speckled through the slates.
      if (tint === 'roof' && !mat.polygonOffset) {
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -2;
        mat.polygonOffsetUnits = -4;
        mat.needsUpdate = true;
      }

      list.forEach((p, i) => {
        const s = LEG * (p.s ?? 1);
        im.setMatrixAt(
          i,
          m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(s, s, s)),
        );

        if (part) im.setColorAt(i, c.set(p.tint[part]));
      });
      im.castShadow = im.receiveShadow = true;
      im.computeBoundingSphere(); // over its instances: a town off screen isn't drawn
      g.add(im);
    }
  }

  return g;
}

const pick = <T>(rand: Rand, a: readonly T[]): T => a[Math.floor(rand() * a.length)];

function tints(rand: Rand): Record<TintPart, string> {
  return {
    wall: pick(rand, PAL.wall),
    wallB: pick(rand, PAL.wall),
    wallC: pick(rand, PAL.wall),
    door: pick(rand, PAL.door),
    roof: pick(rand, PAL.roof),
    roofB: pick(rand, PAL.roof),
    awning: pick(rand, PAL.awning),
    hut0: pick(rand, PAL.hut),
    hut1: pick(rand, PAL.hut),
    hut2: pick(rand, PAL.hut),
  };
}

// ---- the mainland: hills of hedged fields behind the coast, and the town on them ----
// Height (m) of the ground at port-local (lx, depth inland from the beach line): rising from the grass behind the
// beach to ~30-45 m hills, flat round the port's yard and the landfall.
// Levelled pads for the onshore substation and the National Grid's (grid.js): port-local centre, half-size (m).
export const PADS = [
  { lx: 2640, d: 1330, r: 130 },
  { lx: 2240, d: 1990, r: 160 },
];

export function hillAt(lx: number, depth: number): number {
  let h = rawHill(lx, depth);

  for (const p of PADS) {
    // cut and fill to the pad's level, blending out over 120 m
    const k = smooth(1, 0, (Math.max(Math.abs(lx - p.lx), Math.abs(depth - p.d)) - p.r) / 120);

    if (k > 0) h += (rawHill(p.lx, p.d) - h) * k;
  }

  return h;
}

function rawHill(lx: number, depth: number): number {
  const flat = Math.max(
    smooth(1, 0, (Math.abs(lx) - 850) / 250) * smooth(1, 0, (depth - 650) / 250), // the port
    smooth(1, 0, (Math.abs(lx - 2600) - 260) / 150) * smooth(1, 0, (depth - 380) / 200),
  ); // the landfall

  const rise = smooth(0, 1, (depth - 190) / 900) * (30 + 12 * Math.sin(lx / 520 + 1.3) + 6 * Math.sin(lx / 190));

  return 3.25 + Math.max(0, rise) * (1 - flat);
}

function smooth(a: number, b: number, t: number): number {
  const x = Math.max(0, Math.min(1, t));

  return a + (b - a) * x * x * (3 - 2 * x);
}

export function makeHills(): THREE.Mesh {
  const X0 = -4400,
    X1 = 4400,
    DX = 55,
    D0 = 186,
    D1 = 2300,
    DD = 45;

  const nx = Math.round((X1 - X0) / DX),
    nd = Math.round((D1 - D0) / DD);

  const pos: number[] = [],
    col: number[] = [],
    idx: number[] = [];

  const greens = ['#8DBB6E', '#9CC47A', '#7FAE63', '#B5C779', '#A3C98A', '#92B86C'].map((h) => new THREE.Color(h));
  const hedge = new THREE.Color('#5E8A4C');

  for (let j = 0; j <= nd; j++)
    for (let i = 0; i <= nx; i++) {
      const lx = X0 + i * DX,
        depth = D0 + j * DD,
        c = coastAt(lx),
        lz = c.lz - depth;

      const w = portToWorld(lx, lz),
        h = hillAt(lx, depth);

      pos.push(w.x, h, w.z);

      // fields: a patchwork of greens in ~220 m plots, darker along the hedges between them
      const fx = lx / 230 + 0.3 * Math.sin(depth / 170),
        fz = depth / 190 + 0.3 * Math.sin(lx / 210);

      const f = greens[Math.floor(hash2(Math.floor(fx), Math.floor(fz)) * greens.length)].clone();
      const edge = Math.min(Math.abs(fx - Math.round(fx)), Math.abs(fz - Math.round(fz)));
      f.lerp(hedge, smooth(1, 0, edge / 0.12) * smooth(0, 1, (depth - 260) / 80));
      col.push(f.r, f.g, f.b);
    }

  for (let j = 0; j < nd; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i,
        b = a + 1,
        c = a + nx + 1,
        d = c + 1;

      idx.push(a, c, b, b, c, d);
    }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, toon('#FFFFFF', { vertexColors: true, side: THREE.DoubleSide }));
  mesh.receiveShadow = true;

  return mesh;
}

// Rows of buildings along the coast: [depth inland, the types in the row, how far apart the buildings stand, how
// long a block runs before a lane, how likely a lot is built].
const ROWS: [number, string[], [number, number], number, number][] = [
  [95, ['BeachHuts'], [60, 200], 1, 0.35],
  [205, ['NetLoft', 'Shop', 'NetLoft', 'Inn', 'Shop', 'Cottage', 'NetLoft', 'Shop'], [2, 5], 6, 0.9],
  [245, ['Terrace', 'Cottage', 'Shop', 'Terrace', 'Cottage'], [2, 4], 7, 0.85],
  [285, ['Terrace', 'Cottage', 'CottageDormer', 'Terrace'], [2, 5], 6, 0.8],
  [330, ['Cottage', 'Terrace', 'CottageDormer', 'Cottage', 'Chapel'], [3, 7], 5, 0.7],
  [385, ['Cottage', 'CottageDormer', 'Terrace', 'Cottage'], [5, 12], 4, 0.55],
  [450, ['CottageDormer', 'Cottage', 'Villa', 'Cottage'], [10, 30], 3, 0.45],
  [540, ['Villa', 'CottageDormer', 'Cottage', 'Chapel'], [30, 70], 2, 0.35],
  [660, ['Cottage', 'CottageDormer', 'Villa'], [60, 160], 1, 0.3],
];

const SPANS: [number, number][] = [
  [-3700, -900],
  [900, 2330],
  [2880, 3900],
]; // the town west of the port, east, beyond the landfall

// The streets: the waterfront road in front of the harbour row, a street in front of each row above it, the main road
// in front of the churches' row (depth 450), lanes in front of the sparse rows high up. Lanes climb the hill at fixed
// places along each span, winding a little; the rows leave them clear. Depths inland from the beach line (m).
const WATERFRONT = 197,
  MAIN = 441,
  LANE_TOP = 651,
  LANE_CLEAR = 7;

const CHURCHES: [number, number][] = [
    [-2300, 0],
    [1700, 0.2],
  ],
  ENGINES: [number, number][] = [
    [-3300, 1150],
    [-1500, 1350],
    [1400, 1250],
    [3400, 1050],
  ];

const streetOf = (depth: number) => depth - 9; // a row's street runs 9 m in front of it

interface Lane {
  L: number;
  A: number;
  ph: number;
}

function mainlandLanes(): Lane[] {
  const rand = mulberry32(577),
    lanes: Lane[] = [];

  for (const [x0, x1] of SPANS) {
    const n = Math.max(1, Math.round((x1 - x0) / 300));

    for (let i = 0; i <= n; i++) {
      let L = x0 + ((x1 - x0) * i) / n + (i === 0 ? -14 : i === n ? 14 : (rand() - 0.5) * 90);

      for (const [c] of CHURCHES) if (Math.abs(L - c) < 50) L = c + (L < c ? -50 : 50); // not through a churchyard
      lanes.push({ L, A: 10 + rand() * 18, ph: rand() * 6.3 });
    }
  }

  return lanes;
}

// a lane's lx at a depth: it leaves the waterfront at L and winds up the hill
const laneX = (l: Lane, depth: number) =>
  l.L + l.A * (Math.sin(depth / 110 + l.ph) - Math.sin(WATERFRONT / 110 + l.ph));

export function mainlandTown(kit: Kit): Placement[] {
  const rand = mulberry32(2718),
    out: Placement[] = [],
    lanes = mainlandLanes();

  const keep = CHURCHES.map(([lx]) => ({ lx, depth: 470, r: 30 })); // the churchyards

  for (const [depth, types, gap, block, prob] of ROWS) {
    for (const [x0, x1] of SPANS) {
      let lx = x0 + rand() * 40,
        n = 0;

      while (lx < x1) {
        const type = pick(rand, types),
          T = kit.get(type);

        const wlen = (T?.w ?? 8) * LEG,
          dd = (T?.d ?? 6) * LEG,
          dep = depth + (rand() - 0.5) * 8;

        let c = coastAt(lx);

        const cs = Math.max(0.6, Math.cos(c.angle)),
          clear = (wlen / 2 + LANE_CLEAR) / cs;

        const lane = depth > WATERFRONT && lanes.find((l) => Math.abs(lx - laneX(l, dep + dd / 2)) < clear);

        if (lane) {
          lx = laneX(lane, dep + dd / 2) + clear;
          c = coastAt(lx);
        } // step over the lane

        const lz = c.lz - dep - dd / 2,
          w = portToWorld(lx, lz);

        const free = !keep.some((k) => Math.hypot(lx - k.lx, dep + dd / 2 - k.depth) < k.r + wlen / 2);

        if (rand() < prob && lx < x1 && free && onLand(w.x, w.z)) {
          out.push({
            type,
            x: w.x,
            z: w.z,
            y: hillAt(lx, dep) - 0.4,
            yaw: QUAY_YAW + c.angle + (rand() - 0.5) * 0.08,
            tint: tints(rand),
          });
        }

        n++;
        lx += (wlen + gap[0] + rand() * (gap[1] - gap[0])) / cs;

        if (n % block === 0) lx += 14 + rand() * 30; // an ope (an alley) or a garden
      }
    }
  }

  // the parish churches on the main road, engine houses on the hill tops, a lookout on the east point
  const place = (type: string, lx: number, depth: number, dyaw = 0) => {
    const c = coastAt(lx),
      w = portToWorld(lx, c.lz - depth);

    out.push({ type, x: w.x, z: w.z, y: hillAt(lx, depth) - 0.4, yaw: QUAY_YAW + c.angle + dyaw, tint: tints(rand) });
  };

  for (const [lx, dyaw] of CHURCHES) place('Church', lx, 470, dyaw);

  for (const [lx, d] of ENGINES) place('EngineHouse', lx, d, rand() * 6);
  place('Lookout', 3850, 215);

  return out;
}

// The mainland's roads as polylines in world x/z, with each building joined to the nearest road by a track.
export function mainlandRoads(placements: Placement[], kit: Kit): Road[] {
  const roads: Road[] = [],
    P = (lx: number, depth: number) => {
      const c = coastAt(lx);

      return portToWorld(lx, c.lz - depth);
    };

  const along = (cls: string, depth: number, a: number, b: number, wind = 0) => {
    // wind: a lane's meander (m)
    const pts: P2[] = [],
      ph = hash2(depth, a) * 6.3,
      at = (lx: number) => P(lx, depth - (wind * (1 + Math.sin(lx / 150 + ph))) / 2);

    for (let lx = a; lx < b; lx += 10) pts.push(at(lx));
    pts.push(at(b));
    roads.push({ cls, pts });
  };

  along('street', WATERFRONT, -3950, 3950); // under the port's apron where it crosses it
  along('main', MAIN, -3950, 3950);

  for (const [depth] of ROWS.slice(2))
    if (depth !== 450)
      for (const [x0, x1] of SPANS)
        along(depth >= 540 ? 'lane' : 'street', streetOf(depth), x0 - 14, x1 + 14, depth >= 540 ? 12 : 0);

  for (const l of mainlandLanes()) {
    const pts: P2[] = [];

    for (let d = WATERFRONT; d <= LANE_TOP; d += 8) pts.push(P(laneX(l, d), d));
    roads.push({ cls: 'lane', pts });
  }

  // the road out of town: from the port's gate (the apron's back edge) up over the hills inland
  const out: P2[] = [];

  for (let d = 296; d <= 2280; d += 10) out.push(P(20 + (d > 460 ? 160 * Math.sin((d - 460) / 380) : 0), d));
  roads.push({ cls: 'main', pts: out });
  // the landfall's access track (landfall.glb: 62 m west of the bay, 130 m inland) to the waterfront road
  roads.push({ cls: 'track', pts: [P(2538, 138), P(2536, 170), P(2534, WATERFRONT)] });
  connect(roads, placements, kit, 400);

  return roads;
}

export const mainlandGround = (x: number, z: number): number => {
  const l = worldToPort(x, z);

  return hillAt(l.x, coastAt(l.x).lz - l.z);
};

// Join every building whose door is off the network to the nearest road by a track, with a slight bend.
function connect(roads: Road[], placements: Placement[], kit: Kit, reach: number): void {
  const CELL = 60,
    grid = new Map<string, { p: P2; w: number }[]>(),
    key = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

  for (const r of roads)
    for (const p of r.pts)
      upsert(grid, key(p.x, p.z), () => []).push({
        p,
        w: entry(ROAD, r.cls, 'road class').w,
      });

  const nearest = (x: number, z: number) => {
    let best: P2 | null = null,
      bd = Infinity;

    const cx = Math.floor(x / CELL),
      cz = Math.floor(z / CELL),
      n = Math.ceil(reach / CELL);

    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++)
        for (const e of grid.get(`${cx + i},${cz + j}`) ?? []) {
          const d = Math.hypot(e.p.x - x, e.p.z - z) - e.w / 2;

          if (d < bd) {
            bd = d;
            best = e.p;
          }
        }

    return { p: best, d: bd };
  };

  for (const b of placements) {
    if (b.type === 'BeachHuts') continue; // on the sand

    const d = ((kit.get(b.type)?.d ?? 6) * LEG * (b.s ?? 1)) / 2 + 1.5,
      fx = Math.sin(b.yaw),
      fz = Math.cos(b.yaw);

    const door = { x: b.x + fx * d, z: b.z + fz * d },
      { p, d: gap } = nearest(door.x, door.z);

    if (!p || gap < 7 || gap > reach) continue;

    const L = Math.hypot(p.x - door.x, p.z - door.z),
      bend = (hash2(b.x, b.z) - 0.5) * 0.25 * L,
      pts: P2[] = [];

    const n = Math.max(2, Math.ceil(L / 8));

    for (let i = 0; i <= n; i++) {
      const t = i / n,
        s = Math.sin(Math.PI * t) * bend;

      pts.push({
        x: door.x + (p.x - door.x) * t - ((p.z - door.z) / L) * s,
        z: door.z + (p.z - door.z) * t + ((p.x - door.x) / L) * s,
      });
    }

    roads.push({ cls: 'track', pts });
  }
}

// Roads as ribbons draped on the ground (ground(x, z): its height in the frame the roads are in), one mesh per kind:
// a lighter kerb or verge down each side. Higher kinds win at junctions (polygon offset), and every kind sits just
// over the ground.
const ROAD = {
  main: { w: 11, kerb: 0.12, col: '#8C8E93', edge: '#D6D0C2', off: -8 },
  street: { w: 9, kerb: 0.14, col: '#9B9891', edge: '#DDD5C2', off: -6 },
  lane: { w: 6.5, kerb: 0.2, col: '#ABA392', edge: '#6F9A58', off: -4 },
  track: { w: 4, kerb: 0.25, col: '#CDB58C', edge: '#8FB06C', off: -2 },
  path: { w: 3.6, kerb: 0.25, col: '#DCC9A0', edge: '#8FB06C', off: -2 },
  cable: { w: 9, kerb: 0.3, col: '#B8D092', edge: '#A3C77F', off: -1 }, // the onshore cable's reinstated strip (grid.js)
} satisfies Record<string, { w: number; kerb: number; col: string; edge: string; off: number }>;

export function makeRoads(roads: Road[], ground: (x: number, z: number) => number): THREE.Group {
  const g = new THREE.Group();

  for (const [cls, R] of Object.entries(ROAD)) {
    const pos: number[] = [],
      col: number[] = [],
      idx: number[] = [],
      ce = new THREE.Color(R.edge),
      cc = new THREE.Color(R.col);

    for (const { pts } of roads.filter((r) => r.cls === cls)) {
      const base = pos.length / 3;

      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)],
          b = pts[Math.min(pts.length - 1, i + 1)];

        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1,
          tx = (b.x - a.x) / l,
          tz = (b.z - a.z) / l;

        for (const [f, c] of [
          [-0.5, ce],
          [-0.5 + R.kerb, cc],
          [0.5 - R.kerb, cc],
          [0.5, ce],
        ] satisfies [number, THREE.Color][]) {
          const x = pts[i].x - tz * f * R.w,
            z = pts[i].z + tx * f * R.w;

          pos.push(x, ground(x, z) + 0.3, z);
          col.push(c.r, c.g, c.b);
        }

        if (i)
          for (let j = 0; j < 3; j++) {
            const q = base + (i - 1) * 4 + j;
            idx.push(q, q + 1, q + 4, q + 1, q + 5, q + 4);
          }
      }
    }

    if (!idx.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(
      geo,
      toon('#FFFFFF', {
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: R.off,
        polygonOffsetUnits: R.off,
      }),
    );

    mesh.receiveShadow = true;
    mesh.name = `roads-${cls}`;
    g.add(mesh);
  }

  g.userData.roads = roads.length;

  return g;
}

// ---- the island: a hill in the middle, the village round it ----
const ISLE = { cx: -40, cz: 30, h: 38, s: 170, top: 6 };

export function islandHeight(x: number, z: number): number {
  return ISLE.top + ISLE.h * Math.exp(-((x - ISLE.cx) ** 2 + (z - ISLE.cz) ** 2) / (2 * ISLE.s * ISLE.s));
}

export function makeIslandHill(): THREE.Mesh {
  const geo = new THREE.RingGeometry(0.5, 440, 72, 30).rotateX(-Math.PI / 2);

  const p = geo.attributes.position,
    col: number[] = [];

  const lo = new THREE.Color('#7FB26A'),
    hi = new THREE.Color('#9CC47A'),
    c = new THREE.Color();

  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i);

    p.setY(i, islandHeight(x, z) - ISLE.top + 0.15);
    c.copy(lo).lerp(hi, (islandHeight(x, z) - ISLE.top) / ISLE.h);
    col.push(c.r, c.g, c.b);
  }

  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, toon('#FFFFFF', { vertexColors: true }));
  mesh.position.y = ISLE.top;
  mesh.receiveShadow = true;

  return mesh;
}

// Island placements in the island's own frame (the group sits at the island's centre). `front` is the polar angle
// (x = cos, z = sin) toward the farm: the harbour village faces it.
const ISLE_ROWS: [number, number, number, string[]][] = [
  [345, 1.25, 0.056, ['Terrace', 'Cottage', 'Shop', 'Terrace', 'CottageDormer']],
  [300, 1.15, 0.064, ['Terrace', 'Cottage', 'CottageDormer', 'Terrace']],
  [255, 1.0, 0.075, ['Cottage', 'Terrace', 'CottageDormer', 'Cottage']],
  [210, 0.9, 0.09, ['Cottage', 'CottageDormer', 'Terrace']],
  [165, 0.8, 0.12, ['Cottage', 'CottageDormer', 'Villa']],
  [120, 0.7, 0.2, ['Cottage', 'CottageDormer']],
];

const ISLE_HARBOUR = 413,
  ISLE_PATH = 417,
  ISLE_RING = 17; // radii: the harbour street, the coast path; ring streets 17 m out from a row

const LIGHT = { x: 360, z: -220 };

// Lanes climb from the harbour street between the houses, the middle one to the church on the top; each ends at the
// innermost ring street it reaches.
function isleLanes(front: number): { k: number; inner: number; a: (r: number) => number }[] {
  return [-3, -2, -1, 0, 1, 2, 3].map((k) => {
    const rows = ISLE_ROWS.filter(([, span]) => span > Math.abs(k * 0.3) + 0.06);

    return {
      k,
      inner: k ? Math.min(...rows.map(([r]) => r)) + ISLE_RING : 40,
      a: (r: number) => front + k * 0.3 + 0.04 * Math.sin(r / 30 + k * 1.7),
    };
  });
}

const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

export function islandTown(kit: Kit, front: number): Placement[] {
  const rand = mulberry32(1414),
    out: Placement[] = [],
    lanes = isleLanes(front);

  const at = (type: string, r: number, a: number, face = 0) => {
    const x = Math.cos(a) * r,
      z = Math.sin(a) * r;

    out.push({ type, x, z, y: islandHeight(x, z) - 0.4, yaw: Math.atan2(x, z) + face, tint: tints(rand) }); // +z faces outward
  };

  const onLane = (type: string, r: number, a: number) => {
    const half = ((kit.get(type)?.w ?? 8) * LEG) / 2 + LANE_CLEAR;

    return lanes.some((l) => r > l.inner - 12 && Math.abs(angDiff(a, l.a(r))) * r < half);
  };

  // the village climbs the hill from its harbour, facing the farm: dense rows near the water, thinning toward the
  // church on the top; round the back, a few farms. The front of each house faces downhill.
  const rel = (a: number) => angDiff(a, front);

  for (const [r, span, step, types] of ISLE_ROWS) {
    for (let a = front - span; a <= front + span; a += step * (0.85 + rand() * 0.3)) {
      const type = pick(rand, types),
        rr = r + (rand() - 0.5) * 6;

      if (onLane(type, rr, a)) continue; // a lane between the houses

      if (Math.hypot(Math.cos(a) * r - LIGHT.x, Math.sin(a) * r - LIGHT.z) < 110) continue; // the lighthouse's corner
      at(type, rr, a);
    }
  }

  for (let k = 0; k < 12; k++) {
    // farms and cottages round the back
    const a = front + Math.PI + (rand() - 0.5) * 3.6,
      r = 140 + rand() * 230;

    if (Math.abs(rel(a)) < 1.3 || Math.hypot(Math.cos(a) * r - LIGHT.x, Math.sin(a) * r - LIGHT.z) < 110) continue;
    at(pick(rand, ['Cottage', 'CottageDormer']), r, a);
  }

  // the harbour: net lofts, shops and the inn along the shore, beach huts on the sand to either side
  const front6 = [
    'NetLoft',
    'Shop',
    'NetLoft',
    'Shop',
    'Inn',
    'Shop',
    'NetLoft',
    'Shop',
    'NetLoft',
    'Shop',
    'NetLoft',
    'Shop',
    'NetLoft',
  ];

  for (let k = -6; k <= 6; k++)
    if (!onLane(front6[k + 6], 398, front + k * 0.052)) at(front6[k + 6], 398, front + k * 0.052);

  for (const k of [-1.05, -0.8, 0.85]) at('BeachHuts', 468, front + k);
  at('Church', 20, front); // on the hilltop, its tower to the top of the middle lane
  at('Villa', 95, front + 0.9);
  at('Chapel', 250, front + 2.3);
  at('EngineHouse', 395, front + Math.PI + 0.3); // on the far cliff
  at('Lookout', 405, front - 1.5);
  const la = Math.atan2(LIGHT.z, LIGHT.x); // the keepers' cottages by the lighthouse
  at('Keepers', 380, la + 0.28);

  return out;
}

// The island's roads: ring streets in front of the rows, the harbour street along the shore, the lanes up the hill,
// and the coast path round the rest of the island (in past the lighthouse, with a spur to its door).
export function islandRoads(placements: Placement[], kit: Kit, front: number): Road[] {
  const roads: Road[] = [],
    arc = (cls: string, r: number, a0: number, a1: number, rOf: (a: number) => number = () => r) => {
      const pts: P2[] = [],
        n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * r) / 8));

      for (let i = 0; i <= n; i++) {
        const a = a0 + ((a1 - a0) * i) / n,
          rr = rOf(a);

        pts.push({ x: Math.cos(a) * rr, z: Math.sin(a) * rr });
      }

      roads.push({ cls, pts });
    };

  for (const [r, span] of ISLE_ROWS) arc('street', r + ISLE_RING, front - span - 0.03, front + span + 0.03);
  arc('street', ISLE_HARBOUR, front - 0.45, front + 0.45);

  const la = Math.atan2(LIGHT.z, LIGHT.x),
    lr = Math.hypot(LIGHT.x, LIGHT.z);

  arc(
    'path',
    ISLE_PATH,
    front + 0.45,
    front + 2 * Math.PI - 0.45,
    (a) => ISLE_PATH - (ISLE_PATH - lr + 30) * Math.exp(-(((angDiff(a, la) * lr) / 38) ** 2)),
  );
  roads.push({
    cls: 'path',
    pts: [0, 1, 2, 3].map((i) => {
      const rr = lr - 30 + i * 6;

      return { x: Math.cos(la) * rr, z: Math.sin(la) * rr };
    }),
  });

  for (const l of isleLanes(front)) {
    const pts: P2[] = [];

    for (let r = ISLE_HARBOUR; r >= l.inner; r -= 8) pts.push({ x: Math.cos(l.a(r)) * r, z: Math.sin(l.a(r)) * r });
    roads.push({ cls: 'lane', pts });
  }

  connect(roads, placements, kit, 300);

  return roads;
}

export { build as buildTown };
