// Onshore, from the landfall to the grid: the export cable runs underground from the
// transition joint bay straight inland (a reinstated strip across the fields, marker posts, a link box at each
// jointing bay) to the wind farm's onshore substation (transformers with their cooling fins and bushings, shunt
// reactors, harmonic filters, the GIS hall and a control building, gantries and busbars, a fence, on a levelled
// pad); from there a short 400 kV line on steel lattice pylons to the National Grid's substation on the main line,
// which runs across the hills behind the coast on ~50 m lattice pylons (L12-like: three crossarms a side, an
// earth wire on the peak) with spans of ~360 m, conductors sagging in catenaries.
// Pylons and equipment are true size; their lattice is thin steel sections (boxes) so they ink like everything
// else; conductors are 1-pixel lines, as they read from afar.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toon, glow } from '../npr/materials';
import { coastAt, portToWorld, QUAY_YAW } from '../map';
import { hillAt, PADS, type Road } from './town';
import { isMesh } from './models';

type Mats = Record<
  | 'steel'
  | 'pad'
  | 'gravel'
  | 'bund'
  | 'tank'
  | 'ceramic'
  | 'hall'
  | 'roof'
  | 'control'
  | 'lamp'
  | 'marker'
  | 'linkbox',
  THREE.Material
>;

type Pylon = { geo: THREE.BufferGeometry; attach: THREE.Vector3[] };

export interface GridView {
  group: THREE.Group;
  update(night: number): void;
}

const P = (lx: number, depth: number) => {
  const c = coastAt(lx);

  return portToWorld(lx, c.lz - depth);
};

const groundAt = (lx: number, depth: number) => hillAt(lx, depth);

// A strut from a to b (a thin box), for the lattice.
function strut(a: THREE.Vector3, b: THREE.Vector3, w: number): THREE.BufferGeometry {
  const d = new THREE.Vector3().subVectors(b, a),
    L = d.length();

  const g = new THREE.BoxGeometry(w, L, w).translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));

  return g.translate(a.x, a.y, a.z);
}

// One L12-like double-circuit lattice pylon, in its own frame (line along x, arms along z). Returns the geometry
// and its conductor attachment points (6 phases + the earth wire).
function pylonGeo(): Pylon {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z),
    parts: THREE.BufferGeometry[] = [],
    H = 50,
    w0 = 5.5,
    w1 = 1.6;

  const half = (y: number) => w0 + (w1 - w0) * Math.min(1, y / 44);
  const levels = [0, 6, 12, 18, 24, 30, 35, 40, 44, 48];
  const corner = (y: number, sx: number, sz: number) => V(sx * half(y), y, sz * half(y));

  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] satisfies [number, number][]) {
    for (let i = 1; i < levels.length; i++)
      parts.push(strut(corner(levels[i - 1], sx, sz), corner(levels[i], sx, sz), 0.45));
  }

  for (let i = 1; i < levels.length; i++) {
    // bracing: a horizontal and a diagonal cross on each face
    const y0 = levels[i - 1],
      y1 = levels[i];

    for (const [a, b] of [
      [
        [-1, -1],
        [1, -1],
      ],
      [
        [1, -1],
        [1, 1],
      ],
      [
        [1, 1],
        [-1, 1],
      ],
      [
        [-1, 1],
        [-1, -1],
      ],
    ] satisfies [number, number][][]) {
      parts.push(strut(corner(y1, ...a), corner(y1, ...b), 0.22));
      parts.push(strut(corner(y0, ...a), corner(y1, ...b), 0.16), strut(corner(y0, ...b), corner(y1, ...a), 0.16));
    }
  }

  parts.push(strut(V(0, 48, 0), V(0, H + 3, 0), 0.4));

  // three crossarms a side (the widest in the middle), tapering to their tips
  const arms = [
      [30, 8.5],
      [38, 10.5],
      [46, 8],
    ],
    attach: THREE.Vector3[] = [];

  for (const [y, reach] of arms)
    for (const s of [-1, 1]) {
      const root = half(y);
      parts.push(
        strut(V(-root, y, s * root), V(0, y, s * reach), 0.3),
        strut(V(root, y, s * root), V(0, y, s * reach), 0.3),
      );
      parts.push(
        strut(V(-root, y + 2.5, s * root), V(0, y, s * reach), 0.2),
        strut(V(root, y + 2.5, s * root), V(0, y, s * reach), 0.2),
      );
      parts.push(strut(V(0, y, s * reach), V(0, y - 4, s * reach), 0.35)); // the insulator string
      attach.push(V(0, y - 4, s * reach));
    }

  attach.push(V(0, H + 3, 0));

  return { geo: mergeGeometries(parts), attach };
}

// A catenary between two attachment points: a parabola sagging ~3% of the span.
function sag(a: THREE.Vector3, b: THREE.Vector3, n = 14): THREE.Vector3[] {
  const out: THREE.Vector3[] = [],
    L = a.distanceTo(b),
    s = 0.03 * L;

  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push(new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3(0, -4 * s * t * (1 - t), 0)));
  }

  return out;
}

// A line of pylons through port-local waypoints [lx, depth]: pylons every ~`span` m along it, and the wires.
function line(
  points: [number, number][],
  span: number,
  pylons: THREE.Matrix4[],
  wires: THREE.Vector3[],
  pyl: Pylon,
): void {
  const pts: { lx: number; d: number }[] = [];

  for (let i = 1; i < points.length; i++) {
    const [ax, ad] = points[i - 1],
      [bx, bd] = points[i],
      a = P(ax, ad),
      b = P(bx, bd),
      L = Math.hypot(b.x - a.x, b.z - a.z),
      n = Math.max(1, Math.round(L / span));

    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      pts.push({ lx: ax + (bx - ax) * t, d: ad + (bd - ad) * t });
    }
  }

  const tops = pts.map((p, i) => {
    const w = P(p.lx, p.d),
      prev = pts[Math.max(0, i - 1)],
      next = pts[Math.min(pts.length - 1, i + 1)];

    const a = P(prev.lx, prev.d),
      b = P(next.lx, next.d),
      yaw = Math.atan2(-(b.z - a.z), b.x - a.x); // line along the pylon's x

    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(w.x, groundAt(p.lx, p.d) - 0.5, w.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(1, 1, 1),
    );

    pylons.push(m);

    return pyl.attach.map((q) => q.clone().applyMatrix4(m));
  });

  for (let i = 1; i < tops.length; i++)
    for (let k = 0; k < tops[i].length; k++) {
      const c = sag(tops[i - 1][k], tops[i][k]);

      for (let j = 1; j < c.length; j++) wires.push(c[j - 1], c[j]);
    }
}

function box(
  g: THREE.Group,
  mat: THREE.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  yaw = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  m.rotation.y = yaw;
  m.castShadow = m.receiveShadow = true;
  g.add(m);

  return m;
}

// A substation compound at port-local (lx, depth): a levelled pad, equipment laid out on a grid, a fence.
function substation(lx: number, depth: number, big: boolean, M: Mats) {
  const c = coastAt(lx),
    yaw = QUAY_YAW + c.angle,
    w = P(lx, depth),
    y0 = groundAt(lx, depth);

  const g = new THREE.Group();
  g.position.set(w.x, y0, w.z);
  g.rotation.y = yaw;

  const W = big ? 260 : 200,
    D = big ? 180 : 150;

  box(g, M.pad, W + 20, 3, D + 20, 0, -2.5, 0); // the pad, levelled into the hill
  box(g, M.gravel, W, 0.6, D, 0, 0.3, 0);
  // the fence
  const fence: THREE.BufferGeometry[] = [];

  for (const [x0, z0, x1, z1] of [
    [-W / 2, -D / 2, W / 2, -D / 2],
    [W / 2, -D / 2, W / 2, D / 2],
    [W / 2, D / 2, -W / 2, D / 2],
    [-W / 2, D / 2, -W / 2, -D / 2],
  ] satisfies [number, number, number, number][]) {
    fence.push(strut(new THREE.Vector3(x0, 2.6, z0), new THREE.Vector3(x1, 2.6, z1), 0.25));
    const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 8);

    for (let i = 0; i <= n; i++)
      fence.push(
        strut(
          new THREE.Vector3(x0 + ((x1 - x0) * i) / n, 0.9, z0 + ((z1 - z0) * i) / n),
          new THREE.Vector3(x0 + ((x1 - x0) * i) / n, 2.8, z0 + ((z1 - z0) * i) / n),
          0.15,
        ),
      );
  }

  const fm = new THREE.Mesh(mergeGeometries(fence), M.steel);
  g.add(fm);
  // transformers (tank, cooling fins, conservator, bushings) and reactors
  const nT = big ? 4 : 2;

  for (let i = 0; i < nT; i++) {
    const x = -W / 2 + 40 + i * 30,
      z = -D / 2 + 30;

    box(g, M.bund, 18, 0.8, 16, x, 0.6, z);
    box(g, M.tank, 10, 7, 7, x, 1.4, z);

    for (let f = 0; f < 6; f++) box(g, M.tank, 0.4, 5, 3, x - 4 + f * 1.6, 2, z + 5.2);
    const con = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 8, 10).rotateZ(Math.PI / 2), M.tank);
    con.position.set(x, 10.5, z - 2.5);
    g.add(con);

    for (let b = 0; b < 3; b++) {
      const bu = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 5, 8), M.ceramic);
      bu.position.set(x - 3 + b * 3, 11, z + 1);
      g.add(bu);
    }
  }

  if (!big)
    for (let i = 0; i < 2; i++) {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 7, 16), M.tank);
      r.position.set(-W / 2 + 110 + i * 16, 4.2, -D / 2 + 30);
      g.add(r);
    }

  // the GIS hall and the control building
  box(g, M.hall, big ? 90 : 70, 16, 26, 20, 0.6, 20);
  box(g, M.roof, big ? 91 : 71, 1.5, 27, 20, 16.6, 20);
  box(g, M.control, 30, 8, 14, W / 2 - 30, 0.6, D / 2 - 20);
  // harmonic filters / capacitor banks: rows of insulator stacks
  const stacks: THREE.BufferGeometry[] = [];

  for (let i = 0; i < (big ? 0 : 3); i++)
    for (let j = 0; j < 4; j++)
      stacks.push(new THREE.CylinderGeometry(0.6, 0.6, 7, 8).translate(-W / 2 + 20 + j * 7, 4, D / 2 - 30 - i * 9));

  if (stacks.length) g.add(new THREE.Mesh(mergeGeometries(stacks), M.ceramic));

  // gantries and busbars: steel portal frames across the yard
  const gan: THREE.BufferGeometry[] = [],
    nG = big ? 7 : 4;

  for (let i = 0; i < nG; i++) {
    const x = -W / 2 + 30 + i * ((W - 60) / (nG - 1)),
      z0 = -10,
      z1 = 30;

    for (const z of [z0, z1]) gan.push(strut(new THREE.Vector3(x, 0.6, z), new THREE.Vector3(x, 22, z), 0.8));
    gan.push(strut(new THREE.Vector3(x, 22, z0), new THREE.Vector3(x, 22, z1), 0.7));
  }

  gan.push(
    strut(new THREE.Vector3(-W / 2 + 30, 18, -10), new THREE.Vector3(W / 2 - 30, 18, -10), 0.3),
    strut(new THREE.Vector3(-W / 2 + 30, 18, 30), new THREE.Vector3(W / 2 - 30, 18, 30), 0.3),
  );
  g.add(new THREE.Mesh(mergeGeometries(gan), M.steel));
  // yard lights, for the night
  const lamps: THREE.Mesh[] = [];

  for (const [x, z] of [
    [-W / 2 + 8, -D / 2 + 8],
    [W / 2 - 8, -D / 2 + 8],
    [W / 2 - 8, D / 2 - 8],
    [-W / 2 + 8, D / 2 - 8],
    [0, 0],
  ] satisfies [number, number][]) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 6), M.lamp);
    l.position.set(x, 12, z);
    g.add(l);
    lamps.push(l);
  }

  g.traverse((o) => {
    if (isMesh(o)) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  for (const l of lamps) {
    l.castShadow = false;
    l.userData.noInk = true;
  }

  return { g, lamps, yaw, pos: w, W, D };
}

export function makeGrid(roads?: Road[]): GridView {
  const M: Mats = {
    steel: toon('#8C939A'),
    pad: toon('#A7A18F'),
    gravel: toon('#B9B3A3'),
    bund: toon('#8F8A7C'),
    tank: toon('#6F8577'),
    ceramic: toon('#C9B9A6'),
    hall: toon('#9FB3A8'),
    roof: toon('#5B6878'),
    control: toon('#EDE7D8'),
    lamp: glow('#FFC873', 1.6),
    marker: toon('#F26B21'),
    linkbox: toon('#4F7A58'),
  };

  const g = new THREE.Group();

  // the onshore export cable: from the TJB straight inland along lx ~2600 to the onshore substation
  const onss = PADS[0],
    ngs = PADS[1];

  const route: { x: number; z: number }[] = [],
    lfLx = 2600;

  for (let d = 90; d <= onss.d - 80; d += 10) route.push(P(lfLx + (onss.lx - lfLx) * (d / onss.d), d));
  roads?.push({ cls: 'cable', pts: route });
  const posts: THREE.BufferGeometry[] = [];

  for (let d = 150; d < onss.d - 80; d += 120) {
    const lx = lfLx + (onss.lx - lfLx) * (d / onss.d),
      w = P(lx + 6, d);

    posts.push(new THREE.CylinderGeometry(0.25, 0.25, 2.2, 6).translate(w.x, groundAt(lx, d) + 1.1, w.z));
  }

  const pm = new THREE.Mesh(mergeGeometries(posts), M.marker);
  pm.castShadow = true;
  g.add(pm);

  for (const d of [520, 1040]) {
    // link boxes at the jointing bays
    const lx = lfLx + (onss.lx - lfLx) * (d / onss.d),
      w = P(lx - 8, d);

    box(g, M.linkbox, 2.4, 1.6, 1.4, w.x, groundAt(lx, d) - 0.1, w.z, QUAY_YAW);
  }

  // the substations
  const a = substation(onss.lx, onss.d, false, M),
    b = substation(ngs.lx, ngs.d, true, M);

  g.add(a.g, b.g);
  const lamps = [...a.lamps, ...b.lamps];

  // pylons: the main 400 kV line behind the coast, through the National Grid substation, and the spur to ours
  const pyl = pylonGeo(),
    pylons: THREE.Matrix4[] = [],
    wires: THREE.Vector3[] = [];

  const main: [number, number][] = [];

  for (let lx = -4300; lx <= 4300; lx += 400) main.push([lx, 2000 + 90 * Math.sin(lx / 900)]);
  const west = main.filter(([lx]) => lx < ngs.lx - 180).concat([[ngs.lx - 150, ngs.d]]);
  const east: [number, number][] = [[ngs.lx + 150, ngs.d], ...main.filter(([lx]) => lx > ngs.lx + 180)];
  line(west, 360, pylons, wires, pyl);
  line(east, 360, pylons, wires, pyl);
  line(
    [
      [ngs.lx + 40, ngs.d - 110],
      [onss.lx - 10, onss.d + 100],
    ],
    340,
    pylons,
    wires,
    pyl,
  );
  const im = new THREE.InstancedMesh(pyl.geo, M.steel, pylons.length);
  pylons.forEach((m, i) => im.setMatrixAt(i, m));
  im.castShadow = true;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  g.add(im);
  const wg = new THREE.BufferGeometry().setFromPoints(wires);
  const wl = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: '#3A4148' }));
  wl.userData.noInk = true;
  g.add(wl);
  g.userData.pylons = pylons.length;

  return {
    group: g,
    update(night: number) {
      for (const l of lamps) l.visible = night > 0.3;
    },
  };
}
