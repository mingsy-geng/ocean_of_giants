// Marine vegetation and the growth on the foundations, for the underwater view:
//  - seagrass meadows (eelgrass, Zostera marina) on sand in 1.5-10 m, within a couple of km of the shore;
//  - kelp on rock in 2-18 m: forest kelp (Laminaria hyperborea) dense to ~12 m and thinning to an open "park" below,
//    sugar kelp (Saccharina latissima) among it, and an understory of dulse, oarweed and sea lettuce. The rock: the
//    breakwaters' rubble mounds, reefs round the island and off the headlands. Deeper rock keeps only anemones, dead
//    man's fingers and red weed;
//  - on every foundation, as on North Sea monopiles: the blue-mussel belt (0-8 m) and a fuzzy turf of hydroids and
//    amphipod tubes below it (meshes), then plumose anemones and dead man's fingers (sprites) to the seabed and over
//    the scour rock.
//    Piles already in the water at the start are grown over; a pile driven during play starts as clean steel and
//    grows over in ~30 days (a time-lapse, flagged: the real community takes a few years to mature).
// The look is a mix of 3D and 2D, after Dave the Diver: the kelp, the boulders and the bands of
// growth on the piles are meshes shaded like everything else; meadows, understory and the anemones and soft corals
// on the piles and their scour rock are pixel-art sprites (textures/seaweed.png, a sprite atlas) on
// quads that face the camera, leaning back toward it, sampled nearest and without ink (they carry their own outline).
// Everything sways with the swell (more in shallow water and big seas) and leans with the tide. Far off, a baked mask
// tints the seabed where the plants are (seabed.js); near, the plants themselves draw, in 1 km chunks the frustum can
// cull. Plants stand on the seabed as drawn and only where it has been surveyed.
// Legibility (flagged, like the animals): a plant is drawn at least ~30-46 px tall, up to 6x its true size, but never
// taller than 85% of the water it stands in; the sprites on the piles likewise (true size of a clump: ~0.4 m).
import * as THREE from 'three';
import { SEABED } from './seabed';
import { BOUNDS } from '../map';
import { found, mulberry32, upsert } from '../../../kernel';
import { siteReq, turbineSites } from '../../../game/owf/queries';
import type { SimContext, WindNow } from '../../../libs/maritime/context';
import type { SeaweedMeta } from './models';
import type { TurbineView } from './turbine';
import {
  CHUNK,
  S,
  VEG,
  bakeMask,
  boulder,
  forestKelp,
  kelpMaterial,
  makeFouling,
  spriteMaterial,
  sugarKelp,
  type Atlas,
  type Grow,
  type Kind,
  type Plant,
} from './seaweed';

export { VEG, makeFouling };

// ---- the view ----
export class VegetationView {
  private atlas: Atlas;
  private group = new THREE.Group();
  private chunks: { centre: THREE.Vector3; meshes: THREE.InstancedMesh[] }[] = [];
  private counts: Record<Kind, number> = { kelp: 0, sugar: 0, rock: 0, sprite: 0 };
  /** Each foundation's growth: the site, its mesh, when its pile went in (-Infinity: before the start). */
  private fouling: { site: string; mesh: Grow; since: number | null }[] = [];
  private mpp1?: number;

  constructor(
    private ctx: SimContext,
    scene: THREE.Object3D,
    atlasTex: THREE.Texture,
    atlasMeta: SeaweedMeta,
  ) {
    this.atlas = { tex: atlasTex, meta: atlasMeta };
    this.group.visible = false;
    scene.add(this.group);
    this.plant();
  }

  /** The seabed planted again, as its depths are now (a map edit moved the coast, the island, the banks). */
  replant(): void {
    for (const c of this.chunks) for (const m of c.meshes) m.geometry.dispose();
    this.group.clear();
    this.chunks = [];
    this.counts = { kelp: 0, sugar: 0, rock: 0, sprite: 0 };
    this.plant();
  }

  /** The seabed's plants and stones from its depths, in chunks (each drawn when near). */
  private plant(): void {
    const ctx = this.ctx,
      atlasTex = this.atlas.tex,
      atlasMeta = this.atlas.meta,
      bathy = ctx.bathy,
      NX = bathy.nx,
      NZ = bathy.nz,
      CELL = bathy.cell;

    const mask = bakeMask(bathy);
    SEABED.tVeg.value?.dispose();
    SEABED.tVeg.value = mask.tex;

    const chunks = new Map<string, Record<Kind, Plant[]>>(),
      rand = mulberry32(8080);

    const put = (kind: Kind, x: number, z: number, extra: Omit<Plant, 'x' | 'z'>) => {
      const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
      const c = upsert(chunks, key, () => ({ kelp: [], sugar: [], rock: [], sprite: [] }));
      c[kind].push({ x, z, ...extra });
    };

    const sprite = (x: number, z: number, k: number, h: number) =>
      put('sprite', x, z, { k, h, rot: rand() * 6.28, tint: 0.85 + rand() * 0.3 });

    const d = mask.data;

    for (let j = 0; j < NZ; j++)
      for (let i = 0; i < NX; i++) {
        const k = (j * NX + i) * 4,
          grass = d[k] / 255,
          kelp = d[k + 1] / 255,
          rock = d[k + 2] / 255,
          deep = d[k + 3] / 255;

        if (!grass && !rock) continue;

        const x0 = BOUNDS.x0 + i * CELL,
          z0 = BOUNDS.z0 + j * CELL,
          at = (): [number, number] => [x0 + rand() * CELL, z0 + rand() * CELL];

        for (let n = Math.round(grass * (14 + 14 * rand())); n > 0; n--) {
          const [x, z] = at();
          sprite(x, z, rand() < 0.93 ? S.eelgrass : S.sealettuce, 0.9 + rand() * 0.5);
        }

        for (let n = Math.round(kelp * (2 + rand() * 4)); n > 0; n--) {
          const [x, z] = at();
          put('kelp', x, z, { h: 0.8 + rand() * 0.5, rot: rand() * 6.28 });
        }

        for (let n = Math.round(kelp * (0.5 + rand() * 2)); n > 0; n--) {
          const [x, z] = at();
          put('sugar', x, z, { h: 0.7 + rand() * 0.5, rot: rand() * 6.28 });
        }

        for (let n = Math.round(rock * (1 + rand() * 3)); n > 0; n--) {
          const [x, z] = at();
          put('rock', x, z, { h: 0.6 + rand() * 1.4, rot: rand() * 6.28 });
        }

        for (let n = Math.round(kelp * 5 * rand()); n > 0; n--) {
          const [x, z] = at(),
            r = rand();

          sprite(
            x,
            z,
            r < 0.35 ? S.dulse : r < 0.55 ? S.oarweed : r < 0.7 ? S.sealettuce : r < 0.85 ? S.forestkelp : S.sugarkelp,
            1.1 + rand() * 0.8,
          );
        }

        for (let n = Math.round(deep * 4 * rand()); n > 0; n--) {
          const [x, z] = at(),
            r = rand();

          sprite(x, z, r < 0.4 ? S.anemones : r < 0.7 ? S.deadmans : S.dulse, 0.6 + rand() * 0.4);
        }
      }

    // the scour rock round each foundation in at the start: anemones, dead man's fingers and red weed (a pile driven
    // during play gets fresh, bare rock)
    for (const s of turbineSites(ctx).filter((q) => q.found >= 1)) {
      for (let n = 0; n < 16; n++) {
        const a = rand() * 6.28,
          r = 7 + rand() * 9,
          x = s.x + Math.cos(a) * r,
          z = s.z + Math.sin(a) * r,
          q = rand();

        put('sprite', x, z, {
          k: q < 0.45 ? S.anemones : q < 0.8 ? S.deadmans : S.dulse,
          h: 0.7 + rand() * 0.4,
          rot: rand() * 6.28,
          tint: 0.9 + rand() * 0.2,
        });
      }
    }

    const geos: Record<Exclude<Kind, 'sprite'>, THREE.BufferGeometry> = {
      kelp: forestKelp(),
      sugar: sugarKelp(),
      rock: boulder(),
    };

    const kelpMat = kelpMaterial(),
      sMat = spriteMaterial(atlasTex, atlasMeta);

    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const stiff: Record<Exclude<Kind, 'sprite'>, number> = { kelp: 0.55, sugar: 1, rock: 0 };
    const m4 = new THREE.Matrix4();

    for (const [key, c] of chunks) {
      const [ci = 0, cj = 0] = key.split(',').map(Number),
        centre = new THREE.Vector3((ci + 0.5) * CHUNK, -15, (cj + 0.5) * CHUNK);

      const meshes: THREE.InstancedMesh[] = [];

      for (const kind of ['kelp', 'sugar', 'rock', 'sprite'] as const) {
        const list = c[kind];

        if (!list.length) continue;

        const im = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>(
          kind === 'sprite' ? quad : geos[kind],
          kind === 'sprite' ? sMat : kelpMat,
          list.length,
        );

        const aVeg = new Float32Array(list.length * 4),
          aSp = new Float32Array(list.length * 3);

        list.forEach((p, i) => {
          im.setMatrixAt(i, m4.makeTranslation(p.x, 0, p.z));
          aVeg.set([p.rot, p.h, (p.x * 0.013 + p.z * 0.029) % 6.28, kind === 'sprite' ? 0.7 : stiff[kind]], i * 4);

          if (kind === 'sprite') aSp.set([found(p.k, "a sprite's kind"), found(p.tint, "a sprite's tint"), 0], i * 3);
        });
        im.geometry = im.geometry.clone();
        im.geometry.setAttribute('aVeg', new THREE.InstancedBufferAttribute(aVeg, 4));

        if (kind === 'sprite') im.geometry.setAttribute('aSprite', new THREE.InstancedBufferAttribute(aSp, 3));
        im.geometry.boundingSphere = new THREE.Sphere(centre, CHUNK * 0.75 + 60);
        im.boundingSphere = im.geometry.boundingSphere;
        im.frustumCulled = true;

        if (kind === 'sprite') im.userData.noInk = true;

        if (kind !== 'sprite') {
          im.castShadow = false;
          im.receiveShadow = true;
        }

        this.counts[kind] += list.length;
        this.group.add(im);
        meshes.push(im);
      }

      this.chunks.push({ centre, meshes });
    }

    console.info('[vegetation]', JSON.stringify(this.counts));
  }

  // The foundations' growth: added to each turbine's pile; grown over if the pile was in at the start.
  attachFouling(turbines: Map<string, TurbineView>): void {
    this.fouling = [];

    for (const [id, t] of turbines) {
      const s = siteReq(this.ctx, id);
      const f = makeFouling(5, s.depth, 1000 + this.fouling.length * 7, this.atlas.tex, this.atlas.meta);
      f.visible = false;
      t.attachToPile(f);
      this.fouling.push({ site: id, mesh: f, since: s.found >= 1 ? -Infinity : null });
    }
  }

  // dt real s; t real time; focus: the view's centre; dist: the camera's distance; w: the wind now; hours: sim time
  update(
    t: number,
    focus: THREE.Vector3,
    dist: number,
    w: WindNow,
    hours: number,
    underwater: boolean,
    cam?: THREE.PerspectiveCamera,
    viewH?: number,
  ): void {
    if (cam) this.mpp1 = (2 * Math.tan((cam.fov * Math.PI) / 360)) / (viewH ?? 900); // metres per pixel per metre away
    this.group.visible = underwater;
    const u = VEG;
    u.uTime.value = t;
    u.uSwellDir.value.set(w.flow.x, w.flow.z);
    u.uSwellA.value = 0.1 + 0.12 * Math.min(4, w.hs);
    const tide = Math.sin((2 * Math.PI * hours) / 12.42); // flood and ebb along the coast
    u.uLean.value.set(0.8 * tide * 0.22, 0.6 * tide * 0.22);
    u.uMpp.value = this.mpp1 ?? 0.001;
    const range = Math.max(900, dist * 2.2);
    u.uRange.value.set(focus.x, focus.z, range);

    for (const c of this.chunks) {
      const far = Math.hypot(c.centre.x - focus.x, c.centre.z - focus.z) > range + CHUNK;

      for (const m of c.meshes) m.visible = !far;
    }

    for (const f of this.fouling) {
      const foundation = siteReq(this.ctx, f.site).found;

      if (f.since === null && foundation >= 1) f.since = hours; // driven during play: clean steel
      f.mesh.visible = underwater && foundation >= 1;
      f.mesh.userData.setGrow(f.since === null ? 0 : Math.min(1, (hours - f.since) / (30 * 24)));
    }
  }
}
