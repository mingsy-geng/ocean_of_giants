// Chart view: the region as a strategic hex map, in the manner of Civilization, shown when
// the camera zooms far out (camera.js) and drawn through the same art-style composite as the 3D view. It is the
// farm's own hex grid (one cell per turbine spacing) continued over the sea and the coast. Tiles stand at terrain
// height (sea shaded by depth, beach, grass, hills, forest, towns, the port) and the moving pieces stand on them
// as oversized tokens that copy the 3D world: turbines by stage, every vessel and the barge tow, the substations
// as they are built; the selected vessel ringed, with her charted route; cables drawn by phase; the quay's stock as it is. Never fogged; lit by the hour and the
// weather like the 3D view (dawn, dusk, a moonlit night kept readable; the clouds' shadows drifting over it, and a
// dark, broken sky in a storm).
import * as THREE from 'three';
import { toon, PAL } from './npr/materials';
import { TurbineView } from './views/turbine';
import { axialToWorld, hexKey as key } from '../../libs/maritime/env/hex';
import {
  onLand,
  coastDistance,
  worldToPort,
  portToWorld,
  buildRoute,
  QUAY,
  QUAY_YAW,
  BERTHS,
  ISLAND,
  BOUNDS,
  LANDFALL,
} from './map';
import { found, mulberry32 } from '../../kernel';
import { vnoise } from './noise';
import { SITE_COLORS as SITE, CABLE_COLORS as CABLE } from '../../game/owf/content';
import { siteStage, allCables, piling, site as siteOf, turbineSites } from '../../game/owf/queries';
import type { SimContext } from '../../libs/maritime/context';
import type { Site } from '../../libs/maritime/components';
import type { Models } from './views/models';
import type { VesselView } from './views/fleet';
import type { StationView } from './views/station';
import type { Env } from './views/env';
import type { DioramaCamera } from './camera';
import type { SeaUniforms } from './views/sea';
import { isMesh } from './views/models';
import { colour, watchPalette } from '../theme/palette';

/** What the chart copies from the 3D presenter: the vessels and stations to mirror, the quay's yard, the hovered
 * and selected cells, the selection, the real time. */
export interface ChartHost {
  mainland: { port: THREE.Object3D };
  sea: { uniforms: Pick<SeaUniforms, 'uHov' | 'uSel'> };
  views: Record<string, VesselView>;
  stations: StationView[];
  selected: string | null;
  realT: number;
}

type Terrain = keyof typeof TERRAIN_TOKENS | 'sea';

interface Cell {
  q: number;
  r: number;
  x: number;
  z: number;
  land: boolean;
  inPort: boolean;
  kind?: Terrain;
  color?: THREE.Color;
  /** Its terrain's token and its hand-coloured shade, so a skin can recolour it. */
  tone?: keyof typeof TERRAIN_TOKENS;
  jitter?: number;
  site?: Site;
  top?: number;
}

interface Mirror {
  src: THREE.Object3D;
  dst: THREE.Object3D;
  a: THREE.Object3D[];
  b: THREE.Object3D[];
  scale: number;
  ship?: boolean;
}

/** A token of a world object on the chart's scene: its clone, scaled, node for node. */
function mirrorOf(scene: THREE.Scene, src: THREE.Object3D, scale: number): Mirror {
  const dst = src.clone(true),
    a: THREE.Object3D[] = [],
    b: THREE.Object3D[] = [];

  dst.scale.multiplyScalar(scale);
  scene.add(dst);
  src.traverse((o) => a.push(o));
  dst.traverse((o) => b.push(o));

  return { src, dst, a, b, scale };
}

type Phase = keyof typeof CABLE;

export const TOKEN = { turbine: 1.5, vessel: 2.2 };

const TOP = { sea: 0, beach: 12, land: 22, town: 22, forest: 22, hill: 58, port: 7.5 } satisfies Record<string, number>;

const BASE = -30;

/** A tile's radius, of the cell's, while the hex grid shows: the gap between two tiles is the grid's line. */
const GRID_GAP = 0.955;

// The chart's terrain from the skin's palette, read when the chart is built.
const TERRAIN_TOKENS = {
  deep: 'x-1b7482',
  mid: 'x-2c959b',
  shallow: 'x-5cb8b0',
  beach: 'x-e8d5a8',
  land: 'x-a3c77c',
  town: 'x-bfcb92',
  forest: 'x-95be73',
  hill: 'x-83aa66',
  port: 'x-cfc6b2',
};

const terrain = (k: keyof typeof TERRAIN_TOKENS): string => colour(TERRAIN_TOKENS[k]);

/** A tile's colour: its terrain's, at its own shade. */
const tileColour = (c: Cell): THREE.Color => new THREE.Color(terrain(c.tone ?? 'deep')).offsetHSL(0, 0, c.jitter ?? 0);

const N6: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, -1],
  [-1, 1],
];

export class Chart {
  readonly scene = new THREE.Scene();
  private background = new THREE.Color(colour('x-0e4652'));
  private sun = new THREE.DirectionalLight(colour('x-fff4e0'), 2.4);
  private sunDir = new THREE.Vector3(0.42, 0.78, 0.46).normalize();
  private hemi = new THREE.HemisphereLight(colour('x-ddf0f5'), colour('x-2c6e73'), 1.45);
  /** The night the pipeline draws the chart at (a moonlit night kept readable). */
  night = 0;
  /** Farm site id -> its tile's instance index. */
  private tileOf = new Map<string, number>();
  private tiles!: THREE.InstancedMesh;
  private cells: Cell[] = [];
  /** The hex grid shows (the player's setting: the app's `hexGrid`). */
  private gridShown = true;
  private siteColor = new Map<string, string>();
  private turbines = new Map<string, TurbineView>();
  private yard: [THREE.Object3D, THREE.Object3D][] = [];
  /** Vessels, the barge tow, the stations: copied from the 3D world on first update. */
  private mirrors: Mirror[] | null = null;
  private cableMesh!: THREE.InstancedMesh;
  private routeMesh!: THREE.InstancedMesh;
  private selRing!: THREE.Mesh;
  private goalRing!: THREE.Mesh;
  private goalDot!: THREE.Mesh;

  /** While this chart is the app's (aborted: replaced, or the app gone): its palette watch. */
  readonly life = new AbortController();

  constructor(
    private ctx: SimContext,
    models: Models,
    private p: ChartHost,
    private readonly signal?: AbortSignal,
  ) {
    this.scene.background = this.background;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 3;
    this.scene.add(this.sun, this.sun.target, this.hemi);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200000, 200000), toon(colour('x-10505e'))); // shows in the gaps: hex lines
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = BASE + 1;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.buildTiles();
    this.buildTokens(models);
    this.buildRoute();
  }

  // ---- terrain ----
  private buildTiles(): void {
    const size = this.ctx.size,
      B = BOUNDS,
      sq = Math.sqrt(3) * size;

    const rand = mulberry32(99),
      noise = vnoise(mulberry32(7)),
      noise2 = vnoise(mulberry32(8));

    const cells: Cell[] = [];

    for (let r = Math.floor(B.z0 / (1.5 * size)); r <= Math.ceil(B.z1 / (1.5 * size)); r++)
      for (let q = Math.floor(B.x0 / sq - r / 2); q <= Math.ceil(B.x1 / sq - r / 2); q++) {
        const { x, z } = axialToWorld(q, r, size);
        const lp = worldToPort(x, z);
        const inPort = Math.abs(lp.x) < 720 && lp.z > -330 && lp.z < 720; // the harbour: land only behind the quay
        const land = inPort ? lp.z < -40 : onLand(x, z);
        cells.push({ q, r, x, z, land, inPort });
      }

    const isLand = new Set(cells.flatMap((c) => (c.land ? [key(c.q, c.r)] : [])));
    const ctx = this.ctx;

    for (const c of cells) {
      if (c.land) {
        const coast = N6.some(([dq, dr]) => !isLand.has(key(c.q + dq, c.r + dr)));
        const d = coastDistance(c.x, c.z);
        const island = Math.hypot(c.x - ISLAND.x, c.z - ISLAND.z) < ISLAND.r * 1.2;
        const nearQuay = Math.hypot(c.x - QUAY.x, c.z - QUAY.z) < 2600;

        const kind = c.inPort
          ? 'port'
          : island
            ? 'town'
            : coast
              ? 'beach'
              : nearQuay && rand() < 0.75
                ? 'town'
                : d > 2600 && noise(c.x, c.z) > 0.62
                  ? 'hill'
                  : noise2(c.x, c.z) > 0.58
                    ? 'forest'
                    : 'land';

        c.kind = kind;
        c.tone = kind;
      } else {
        const d = coastDistance(c.x, c.z);
        c.kind = 'sea';
        c.tone = d < 900 ? 'shallow' : d < 3800 ? 'mid' : 'deep';
        const site = siteOf(ctx, key(c.q, c.r));

        if (site && !site.station) c.site = site;
      }

      c.jitter = (rand() - 0.5) * 0.035; // hand-coloured, never flat
      c.color = tileColour(c);
      c.top = found(TOP[c.kind], `the height of a ${c.kind} tile`);
    }

    const geo = new THREE.CylinderGeometry(1, 1, 1, 6, 1).translate(0, -0.5, 0); // pointy along z, top at 0
    const mesh = new THREE.InstancedMesh(geo, toon(colour('surface-bright')), cells.length);

    cells.forEach((c, i) => {
      mesh.setColorAt(i, found(c.color, "a tile's colour"));

      if (c.site) this.tileOf.set(c.site.id, i);
    });
    mesh.receiveShadow = true; // tokens cast onto the tiles; tiles don't cast (no acne at wide zoom)
    this.tiles = mesh;
    this.cells = cells;
    this.placeTiles();
    // a skin changed: the tiles take its palette (while this is the app's chart, and the app is up)
    watchPalette(() => this.recolour(), AbortSignal.any([this.life.signal, this.signal ?? this.life.signal]));
    this.scene.add(mesh);

    // trees on forest tiles, houses on town tiles
    const m = new THREE.Matrix4();

    const trees = cells
      .filter((c) => c.kind === 'forest')
      .flatMap((c) => Array.from({ length: 5 }, () => ({ c, a: rand() * 6.28, r: 40 + rand() * 120 })));

    const houses = cells
      .filter((c) => c.kind === 'town')
      .flatMap((c) => Array.from({ length: 4 }, () => ({ c, a: rand() * 6.28, r: 30 + rand() * 120, t: rand() * 3 })));

    const treeMesh = new THREE.InstancedMesh(
      new THREE.ConeGeometry(32, 90, 7).translate(0, 45, 0),
      toon(colour('x-4e8b57')),
      Math.max(1, trees.length),
    );

    trees.forEach((t, i) => {
      const s = 0.8 + ((i * 37) % 10) / 20;
      m.makeScale(s, s, s).setPosition(
        t.c.x + Math.cos(t.a) * t.r,
        found(t.c.top, "a tile's height"),
        t.c.z + Math.sin(t.a) * t.r,
      );
      treeMesh.setMatrixAt(i, m);
    });
    treeMesh.count = trees.length;

    const wall = new THREE.InstancedMesh(
      new THREE.BoxGeometry(34, 22, 28).translate(0, 11, 0),
      toon(PAL.cream),
      Math.max(1, houses.length),
    );

    const roof = new THREE.InstancedMesh(
      new THREE.ConeGeometry(27, 17, 4).rotateY(Math.PI / 4).translate(0, 30.5, 0),
      toon(PAL.terracotta),
      Math.max(1, houses.length),
    );

    const q = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      one = new THREE.Vector3(1, 1, 1);

    houses.forEach((h, i) => {
      m.compose(
        new THREE.Vector3(h.c.x + Math.cos(h.a) * h.r, h.c.top, h.c.z + Math.sin(h.a) * h.r),
        q.setFromAxisAngle(up, h.t),
        one,
      );
      wall.setMatrixAt(i, m);
      roof.setMatrixAt(i, m);
    });
    wall.count = roof.count = houses.length;

    for (const o of [treeMesh, wall, roof]) {
      o.castShadow = true;
      o.receiveShadow = true;
      this.scene.add(o);
    }

    // the island's lighthouse
    const lh = new THREE.Group();

    for (let i = 0; i < 4; i++) {
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(17 - i * 2, 19 - i * 2, 30, 12),
        toon(i % 2 ? PAL.white : PAL.red),
      );

      seg.position.y = 15 + i * 30;
      seg.castShadow = true;
      lh.add(seg);
    }

    lh.position.set(ISLAND.x + 360, TOP.beach, ISLAND.z - 220);
    this.scene.add(lh);
  }

  // ---- pieces ----
  private buildTokens(models: Models): void {
    for (const s of turbineSites(this.ctx)) {
      const t = new TurbineView(s, models);
      t.asToken(TOKEN.turbine);
      this.turbines.set(s.id, t);
      this.scene.add(t.group);
    }

    // the port, its laydown yard mirroring the quay's stock
    const port = models.port.clone(true);
    port.position.set(QUAY.x, TOP.port - 4 + 0.6, QUAY.z); // apron top just above the port tiles
    port.rotation.y = QUAY_YAW;
    this.scene.add(port);
    const src = this.p.mainland.port;

    if (src)
      port.traverse((o) => {
        if (o.name.startsWith('Yard')) {
          const s = src.getObjectByName(o.name);

          if (s) this.yard.push([s, o]);
        }
      });
    const land = models.landfall.clone(true);
    land.position.set(LANDFALL.x, TOP.beach - 3, LANDFALL.z);
    land.rotation.y = LANDFALL.yaw;
    land.scale.setScalar(2.5);
    this.scene.add(land);
    this.cableMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 3, 1), toon(colour('surface-bright')), 768);
    this.cableMesh.count = 0;
    this.scene.add(this.cableMesh);
    // the selected vessel: a ring round her token, and her charted route as dashes marching to a ring at its end
    const lit = (c: string) => new THREE.MeshBasicMaterial({ color: c, fog: false });
    this.routeMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lit(colour('x-ffd25a')), 900);
    this.routeMesh.count = 0;
    this.routeMesh.frustumCulled = false;
    this.selRing = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 64).rotateX(-Math.PI / 2), lit(colour('x-ffe7a8')));
    this.goalRing = new THREE.Mesh(new THREE.RingGeometry(0.62, 1, 48).rotateX(-Math.PI / 2), lit(colour('x-ffd25a')));
    this.goalDot = new THREE.Mesh(new THREE.CircleGeometry(0.3, 24).rotateX(-Math.PI / 2), lit(colour('ink')));

    for (const o of [this.selRing, this.goalRing, this.goalDot]) {
      o.visible = false;
      o.renderOrder = 3;
    }

    this.scene.add(this.routeMesh, this.selRing, this.goalRing, this.goalDot);
  }

  // The sea route from the farm to the port, as a dashed line on the chart.
  private buildRoute(): void {
    const pts = buildRoute({ x: -2200, z: 2100 }).pts,
      dashes: { x: number; z: number; h: number }[] = [];

    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i],
        len = Math.hypot(b.x - a.x, b.z - a.z);

      for (let d = 60; d < len - 60; d += 300)
        dashes.push({
          x: a.x + (b.x - a.x) * (d / len),
          z: a.z + (b.z - a.z) * (d / len),
          h: Math.atan2(-(b.z - a.z), b.x - a.x),
        });
    }

    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(170, 3, 38),
      toon(PAL.cream),
      Math.max(1, dashes.length),
    );

    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      one = new THREE.Vector3(1, 1, 1);

    dashes.forEach((d, i) => {
      m.compose(new THREE.Vector3(d.x, 1.5, d.z), q.setFromAxisAngle(up, d.h), one);
      mesh.setMatrixAt(i, m);
    });
    mesh.count = dashes.length;
    this.scene.add(mesh);
  }

  // ---- per frame ----
  // The light of the hour and the weather (env.js), kept readable: a moonlit night is dim and blue, not black.
  light(env: Env): void {
    const day = env.day,
      cloud = env.cloud,
      night = 1 - day;

    this.sun.intensity = 2.4 * (0.3 + 0.7 * day) * (1 - 0.45 * (cloud - 0.12));
    this.sun.color.copy(env.sun.color);
    this.hemi.intensity = 1.45 * (0.55 + 0.45 * day) * (1 - 0.2 * (cloud - 0.12));
    this.hemi.color
      .set(colour('x-ddf0f5'))
      .lerp(new THREE.Color(colour('x-7e93b8')), night * 0.7)
      .lerp(new THREE.Color(colour('x-b9c3c8')), (cloud - 0.12) * 0.6);
    this.background
      .set(colour('x-0e4652'))
      .lerp(new THREE.Color(colour('x-071f29')), night * 0.8)
      .lerp(new THREE.Color(colour('x-2f4b52')), (cloud - 0.12) * 0.5 * day);
    this.night = Math.min(0.5, night); // (the pipeline draws the chart at this much night)
  }
  /** The skin changed: every tile takes the new palette at its own shade (the farm's sites take theirs again on the
   *  next frame). */
  recolour(): void {
    this.cells.forEach((c, i) => {
      c.color = tileColour(c);
      this.tiles.setColorAt(i, c.color);
    });
    this.siteColor.clear();

    if (this.tiles.instanceColor) this.tiles.instanceColor.needsUpdate = true;
  }

  /** Show the hex grid (the tiles a little apart, the floor between them drawn as its lines), or hide it (the tiles
   *  meet edge to edge, so the map reads as land and sea alone). */
  showGrid(on: boolean): void {
    if (on === this.gridShown) return;
    this.gridShown = on;
    this.placeTiles();
  }

  /** Each tile at its place and height; apart (the grid) or edge to edge. */
  private placeTiles(): void {
    const m = new THREE.Matrix4(),
      R = this.ctx.size * (this.gridShown ? GRID_GAP : 1);

    this.cells.forEach((c, i) => {
      const top = found(c.top, "a tile's height");
      m.makeScale(R, top - BASE, R).setPosition(c.x, top, c.z);
      this.tiles.setMatrixAt(i, m);
    });
    this.tiles.instanceMatrix.needsUpdate = true;
    this.tiles.computeBoundingSphere(); // (for the culling: the tiles grew or shrank)
  }

  update(dt: number, cam: DioramaCamera): void {
    this.updateSites(dt);
    this.mirror();
    this.updateCables();
    this.updateRoute(cam.chart.width);

    for (const [s, d] of this.yard) d.visible = s.visible;

    // shadows cover what the chart shows
    const c = cam.chart,
      s = this.sun.shadow.camera,
      hw = c.width * 0.85;

    this.sun.target.position.set(c.target.x, 0, c.target.z);
    this.sun.position.copy(this.sunDir).multiplyScalar(40000).add(this.sun.target.position);

    if (s.right !== hw) {
      Object.assign(s, { left: -hw, right: hw, top: hw, bottom: -hw, near: 100, far: 90000 });
      s.updateProjectionMatrix();
    }
  }

  private updateSites(dt: number): void {
    const u = this.p.sea.uniforms,
      hov = u.uHov.value,
      sel = u.uSel.value,
      pin = piling(this.ctx).pin;

    for (const s of turbineSites(this.ctx)) {
      const t = this.turbines.get(s.id);

      if (t) t.update(dt, s, this.night, this.p.realT, false, pin?.site === s.id ? pin : null);
      const i = this.tileOf.get(s.id);

      if (i == null) continue;
      let col = colour(SITE[siteStage(s)]);

      if (s.q === sel.x && s.r === sel.y) col = colour('x-ffe08a');
      else if (s.q === hov.x && s.r === hov.y) col = colour('surface-bright');

      if (this.siteColor.get(s.id) !== col) {
        this.siteColor.set(s.id, col);
        this.tiles.setColorAt(i, new THREE.Color(col));
        found(this.tiles.instanceColor, "the tiles' colours").needsUpdate = true;
      }
    }
  }

  // Tokens copy the 3D world node for node: every vessel (jack-up legs, cranes, cargo, gear), the barge tow, the two
  // stations (jacket, piles, topside). Vessels at the quay sit further out, so the oversized hulls clear the quay.
  private mirror(): void {
    const p = this.p;

    // in step with the world: a vessel spawned since (a mod loaded live) gets a token, one gone
    // loses it
    const ships = Object.values(p.views).map((v) => v.group),
      srcs = [...ships, ...p.stations.map((st) => st.group)],
      had = this.mirrors ?? [];

    if (!this.mirrors || had.length !== srcs.length || had.some((m, i) => m.src !== srcs[i])) {
      const old = new Map(had.map((m) => [m.src, m]));

      this.mirrors = srcs.map(
        (g, i) =>
          old.get(g) ??
          (i < ships.length ? { ...mirrorOf(this.scene, g, TOKEN.vessel), ship: true } : mirrorOf(this.scene, g, 1.6)),
      );

      for (const m of had) if (!this.mirrors.includes(m)) this.scene.remove(m.dst);
    }

    for (const m of this.mirrors) {
      for (let i = 1; i < m.a.length && i < m.b.length; i++) {
        const s = m.a[i],
          d = m.b[i];

        d.position.copy(s.position);
        d.quaternion.copy(s.quaternion);
        d.scale.copy(s.scale);
        d.visible = s.visible;
      }

      m.dst.position.copy(m.src.position);
      m.dst.quaternion.copy(m.src.quaternion);
      m.dst.visible = m.src.visible;

      if (m.ship) {
        for (const b of Object.values(BERTHS)) {
          const d = Math.hypot(m.src.position.x - b.x, m.src.position.z - b.z);
          const out = (1 - THREE.MathUtils.smoothstep(d, 0, 500)) * (TOKEN.vessel - 1) * 48; // half-width with legs ~47 m

          if (out > 0) {
            const a = portToWorld(0, out),
              o = portToWorld(0, 0);

            m.dst.position.x += a.x - o.x;
            m.dst.position.z += a.z - o.z;
          }
        }
      }
    }
  }

  // The selected vessel's charted route (as the 3D view's dashed line): from her token along the waypoints still ahead
  // to where she is bound. Sized to the zoom so it reads at any scale; the dashes march toward the end.
  private updateRoute(W: number): void {
    const id = this.p.selected,
      v = id ? this.p.views[id] : undefined,
      a = v?.vessel,
      mesh = this.routeMesh;

    const mine = v && this.mirrors?.find((m) => m.src === v.group);
    const on = !!(a && !a.hidden && mine);
    this.selRing.visible = on;
    mesh.count = 0;
    this.goalRing.visible = this.goalDot.visible = false;

    if (!a || !mine) return;

    const y = 16,
      from = mine.dst.position,
      size = Math.max(W * 0.016, 160);

    this.selRing.position.set(from.x, y, from.z);
    this.selRing.scale.setScalar(size * (1 + 0.06 * Math.sin(this.p.realT * 4)));

    if (!a.path || a.wp >= a.path.length) return;
    const pts = [{ x: from.x, z: from.z }, ...a.path.slice(a.wp)];

    const dash = W * 0.009,
      gap = W * 0.006,
      thick = W * 0.0022,
      period = dash + gap;

    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      p = new THREE.Vector3(),
      sc = new THREE.Vector3();

    const phase = (this.p.realT * W * 0.012) % period; // the dashes march toward the end

    let n = 0,
      S = 0; // S: distance along the route to this leg

    for (let i = 1; i < pts.length; i++) {
      const A = pts[i - 1],
        B = pts[i],
        L = Math.hypot(B.x - A.x, B.z - A.z);

      if (L < 1) continue;

      const ux = (B.x - A.x) / L,
        uz = (B.z - A.z) / L;

      q.setFromAxisAngle(up, Math.atan2(-uz, ux));

      for (let k = Math.floor((S - phase) / period); n < mesh.instanceMatrix.count; k++) {
        const ds = k * period + phase;

        if (ds >= S + L) break;

        const d0 = Math.max(S, ds) - S,
          d1 = Math.min(S + L, ds + dash) - S; // (a dash round a corner is cut in two)

        if (d1 - d0 > 1) {
          const c = (d0 + d1) / 2;
          mesh.setMatrixAt(n++, m.compose(p.set(A.x + ux * c, y, A.z + uz * c), q, sc.set(d1 - d0, 2, thick)));
        }
      }

      S += L;
    }

    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    const g = pts[pts.length - 1];
    this.goalRing.visible = this.goalDot.visible = true;
    this.goalRing.position.set(g.x, y, g.z);
    this.goalRing.scale.setScalar(size * 0.7);
    this.goalDot.position.set(g.x, y + 0.5, g.z);
    this.goalDot.scale.setScalar(size * 0.7);
  }

  // The vessel tokens' pick boxes (cloned from the 3D views), for clicking on the chart.
  pickables(): THREE.Object3D[] {
    if (!this.mirrors) return [];
    const out: THREE.Object3D[] = [];

    for (const m of this.mirrors)
      if (m.dst.visible)
        m.dst.traverse((o) => {
          if (isMesh(o) && o.userData.vessel) out.push(o);
        });

    return out;
  }

  // Cables as flat bars on the chart, by phase: planned (a thin line), laid and exposed (orange), buried
  // (dark teal), live (gold), damaged (red). A cable being laid shows its laid part over the planned line (a plough's
  // export cable is buried as it goes); one being buried shows the trencher's progress from the end it started at;
  // an end already pulled in to its J-tube (or ashore) carries a small pad.
  private updateCables(): void {
    const mesh = this.cableMesh,
      m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      c = new THREE.Color(),
      v = new THREE.Vector3(),
      sc = new THREE.Vector3();

    let n = 0;
    const MAXN = mesh.instanceMatrix.count;

    const bar = (x: number, z: number, len: number, w: number, ang: number, col: string, y = 1.8) => {
      if (n >= MAXN) return;
      m.compose(v.set(x, y, z), q.setFromAxisAngle(up, ang), sc.set(len, 1, w));
      mesh.setMatrixAt(n, m);
      mesh.setColorAt(n, c.set(col));
      n++;
    };

    for (const cb of allCables(this.ctx)) {
      const pts = cb.pts,
        segL = pts.map((p, i) => (i ? Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0)),
        total = segL.reduce((a, b) => a + b, 0);

      // the part of the route from fraction f0 to f1, as bars
      const span = (f0: number, f1: number, phase: Phase) => {
        if (f1 - f0 < 1e-4) return;

        const w = phase === 'planned' ? 14 : cb.export ? 44 : 34,
          y = phase === 'planned' ? 1.6 : 1.8 + (phase === 'live' ? 0.2 : 0);

        let s0 = 0;

        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1],
            b = pts[i],
            L = segL[i],
            s1 = s0 + L,
            from = Math.max(f0 * total, s0),
            to = Math.min(f1 * total, s1);

          if (to - from > 1) {
            const ta = (from - s0) / L,
              tb = (to - s0) / L,
              ax = a.x + (b.x - a.x) * ta,
              az = a.z + (b.z - a.z) * ta,
              bx = a.x + (b.x - a.x) * tb,
              bz = a.z + (b.z - a.z) * tb;

            bar((ax + bx) / 2, (az + bz) / 2, to - from, w, Math.atan2(-(bz - az), bx - ax), colour(CABLE[phase]), y);
          }

          s0 = s1;
        }
      };

      const laying = cb.state === 'none' && (cb.laid ?? 0) > 0;

      if (cb.state === 'damaged') span(0, 1, 'damaged');
      else if (cb.live) span(0, 1, 'live');
      else if (cb.state === 'buried') span(0, 1, 'buried');
      else if (cb.state === 'laid') {
        // exposed, or being buried from one end
        const b = Math.min(1, cb.buried ?? 0);

        if ((cb.buryFrom ?? 0) > 0.5) {
          span(0, 1 - b, 'laid');
          span(1 - b, 1, 'buried');
        } else {
          span(0, b, 'buried');
          span(b, 1, 'laid');
        }
      } else if (laying) {
        span(0, cb.laid, cb.plough ? 'buried' : 'laid');
        span(cb.laid, 1, 'planned');
      } else span(0, 1, 'planned');

      // the ends pulled in, while the cable is still in progress
      if (!cb.live && cb.state !== 'buried') {
        const ends = cb.export
          ? [cb.ends?.a && pts[0], cb.ends?.b && pts.at(-1)]
          : [(cb.pulledA || cb.state === 'laid') && pts[0], cb.state === 'laid' && pts.at(-1)];

        for (const e of ends) if (e) bar(e.x, e.z, 90, 90, 0, colour('ink'), 2.4);
      }
    }

    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;

    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}
