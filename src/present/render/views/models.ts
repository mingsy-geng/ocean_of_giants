// Blender models from the concept-art work (tools/blender/export_gltf.py -> models/*.glb): the 15 MW
// turbine with the concept's nacelle design, and the offshore-wind fleet. Every glTF material becomes a toon
// material of the same colour (so the art-style ramps apply); window bands glow at night.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toon } from '../npr/materials';
import { Type } from '@sinclair/typebox';
import { expectSchema, found, fromJSON, upsert, type Json } from '../../../kernel';

const byName = new Map<string, THREE.MeshToonMaterial>();

// Monopiles are rust brown-red (the steel's primer and mill scale; the yellow is the transition piece's): the
// turbine's pile, Anvil's deck piles, Carrier's, the quay's and any pile on a hook.
export const PILE_RUST = '#8A3B22';

const PILE_MESH = /^(MonopileTube|Monopile\d+|FeederPile\d+|YardMonopile\d+)$/;

let rust: THREE.MeshToonMaterial | null = null;

/** The loaded models by key (the packs' `assets.models`), plus the seaweed atlas. */
export interface Models {
  [key: string]: THREE.Group;
}

export interface ModelSet {
  models: Models;
  seaweed: { tex: THREE.Texture; meta: SeaweedMeta };
}

/** The seaweed atlas's cells: each sprite's rect in the atlas (u, v, width, height). */
export interface SeaweedMeta {
  sprites: Record<string, { uv: [number, number, number, number] }>;
}

/** The seaweed atlas's file (textures/seaweed.json), as a schema: its sprites' rects. */
const SeaweedFile = Type.Object({
  sprites: Type.Record(
    Type.String(),
    Type.Object({ uv: Type.Tuple([Type.Number(), Type.Number(), Type.Number(), Type.Number()]) }),
  ),
});

/** The atlas's sprite rects from textures/seaweed.json (checked: a file that isn't one says where). */
function seaweedMetaOf(j: Json): SeaweedMeta {
  const f = expectSchema(SeaweedFile, j, 'textures/seaweed.json');

  return { sprites: Object.fromEntries(Object.entries(f.sprites).map(([k, v]) => [k, { uv: v.uv }])) };
}

function toonFor(m: THREE.MeshStandardMaterial): THREE.MeshToonMaterial {
  const k = m.name || m.uuid;

  // (glTF colours arrive linear, as three.js wants)
  return upsert(byName, k, () => {
    const t = toon(m.color.clone());
    t.name = m.name;

    return t;
  });
}

export function toonify<T extends THREE.Object3D>(root: T): T {
  root.traverse((o) => {
    if (!isMesh(o)) return;

    if (PILE_MESH.test(o.name)) {
      rust ??= toon(PILE_RUST);
      rust.name = 'pile';
      o.material = rust;
      o.castShadow = o.receiveShadow = true;

      return;
    }

    if (o.material instanceof THREE.MeshStandardMaterial) o.material = toonFor(o.material);
    o.castShadow = o.receiveShadow = true;
  });

  return root;
}

/** What the diorama loads, from the packs' assets: each model's url by key, the turbine a build pack
 *  chose (its url and hub height), and the seaweed atlas. */
export interface ModelAssets {
  models: Record<string, string>;
  turbine: { url: string; hub: number } | null;
  seaweed: { url: string; meta: string };
}

export async function loadModels(
  assets: ModelAssets,
  progress: ((done: number, n: number, key: string) => void) | null = null,
): Promise<ModelSet> {
  const loader = new GLTFLoader();
  const { turbine } = assets;

  const out: Models = {},
    files = new Map(Object.entries(assets.models)),
    n = files.size + 1;

  if (turbine) files.set('turbine', turbine.url);

  let done = 0;
  await Promise.all(
    [...files].map(async ([k, url]) => {
      out[k] = toonify((await loader.loadAsync(url)).scene);
      progress?.(++done, n, k);
    }),
  );

  if (turbine) raiseHub(out.turbine, turbine.hub);

  // the seaweed sprites (vegetation.js): a pixel-art atlas, sampled nearest, and its cells
  const [tex, meta] = await Promise.all([
    new THREE.TextureLoader().loadAsync(assets.seaweed.url),
    fetch(assets.seaweed.meta).then(async (r) => seaweedMetaOf(fromJSON(await r.text()))),
  ]);

  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter; // chunky pixels up close; mipmaps keep small ones steady
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  progress?.(n, n, 'seaweed');

  return { models: out, seaweed: { tex, meta } };
}

/** The hub height a turbine model was built at (its glTF extras), else the reference's. */
export function modelHub(turbine: THREE.Object3D): number {
  let hub = 150;

  turbine.traverse((o) => {
    const h = Number(o.userData.hub_height_m);

    if (Number.isFinite(h) && h > 0) hub = h;
  });

  return hub;
}

/** A hub raised over the model's: the tower stretched from its base on the transition piece, the nacelle up. */
export function raiseHub(turbine: THREE.Object3D, hub: number): void {
  const from = modelHub(turbine),
    tower = turbine.getObjectByName('TowerGroup'),
    head = turbine.getObjectByName('NacelleGroup');

  if (!tower || !head || Math.abs(hub - from) < 0.5) return;

  const base = new THREE.Box3().setFromObject(tower).min.y,
    k = (hub - base) / (from - base);

  tower.scale.y *= k;
  tower.position.y = base - (base - tower.position.y) * k;
  head.position.y += hub - from;
  turbine.updateMatrixWorld(true);
}

/** A scene-graph object that is a mesh (`instanceof` alone would type it Mesh<any, any, any>). */
export const isMesh = (o: THREE.Object3D): o is THREE.Mesh => o instanceof THREE.Mesh;

/** A material, such as one kept in userData (which three.js types as any). */
export const isMaterial = (m: unknown): m is THREE.Material => m instanceof THREE.Material;

/** The named objects under `root`, in order, skipping any the model lacks. */
export function namedParts(root: THREE.Object3D, names: readonly string[]): THREE.Object3D[] {
  return names.flatMap((name) => root.getObjectByName(name) ?? []);
}

/** `prefix0`, `prefix1`... the names of a model's numbered parts. */
export const numbered = (prefix: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

export function setNightWindows(night: number): void {
  const w = byName.get('window');

  if (w) w.emissive.set(night > 0.35 ? '#FFC873' : '#000000').multiplyScalar(night > 0.35 ? 0.9 : 0);
}

// A part of the turbine as a movable piece whose origin is the part's base (for deck cargo and lifts).
export function turbinePart(models: Models, name: string): THREE.Group {
  const src = found(models.turbine.getObjectByName(name), `the turbine model's ${name}`);
  const inner = src.clone(true);
  // a nacelle travels with its hub but without blades: remove them (hidden objects would still count in the
  // bounding box, and 117 m blades would put the "base" ~116 m too low, floating deck nacelles in the air)
  const blades: THREE.Object3D[] = [];

  if (name !== 'Blade0')
    inner.traverse((o) => {
      if (o.name.startsWith('Blade')) blades.push(o);
    });

  for (const b of blades) b.removeFromParent();
  const box = new THREE.Box3().setFromObject(inner);
  const g = new THREE.Group();

  if (name === 'Blade0') {
    // blades keep the rotor centre as origin, pointing +y
    inner.rotation.set(0, 0, 0);
    inner.position.set(0, 0, 0);
  } else inner.position.y = -box.min.y; // tower and nacelle stand on their base
  g.add(inner);
  g.userData.base = box.min.y;
  g.userData.height = box.max.y - box.min.y;

  return g;
}

/** One model by its url, toon-shaded like the rest (a mod's vessel, loaded the first time it is needed). */
export async function loadModel(url: string): Promise<THREE.Group> {
  return toonify((await new GLTFLoader().loadAsync(url)).scene);
}
