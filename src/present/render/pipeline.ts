// Render pipeline. Every style shares: planar reflection (the world mirrored under a clip plane), the scene
// (colour + depth) and a normal pass; then a style composite:
//   A pixel art  - half resolution (one art pixel per 2x2 screen pixels), whole-pixel ink (2 px on the shadow
//                  side), quantised to a fixed palette (key art + the concept video's sky and greys) with a light
//                  4x4 ordered dither, scaled up with nearest-neighbour
//   B diorama    - ink weighted as in the concept render (heavier in shadow and near the camera, contours over
//                  creases, growing outward, navy to slate), then a tilt-shift blur for the miniature look
//   C painterly  - anisotropic Kuwahara (structure tensor pass), soft brown lines lost in the light, paper grain
// Every style also takes a contact shade (screen-space AO, stepped as the concept's AO node) before its ink.
// Surface shading itself (the NPR tone ramps) is in world/materials.js.
// The underwater view clips everything above the sea (a clipping plane at the surface) and skips the
// reflection; objects displaced on the GPU (the seabed) bring their own material for the normal pass.
import * as THREE from 'three';
import { PALETTE_A, compositeShader, tiltShader, copyShader, sstShader, aoShader, aoBlurShader } from './npr/shaders';
import { contactShade, NPR } from './npr/materials';
import { shaderMaterial } from './npr/uniforms';
import { isMaterial, isMesh } from './views/models';
import { found } from '../../kernel';

/** What the pipeline needs from the scene it draws. */
export interface PipelineScene {
  scene: THREE.Scene;
  /** Everything that reflects in the sea (mirrored for the reflection pass). */
  world: THREE.Group;
  sea: { mesh: THREE.Mesh; uniforms: { uRes: { value: THREE.Vector2 }; tReflect: { value: THREE.Texture | null } } };
  sun: THREE.DirectionalLight;
  night: number;
  reflecting?(on: boolean): void;
}

/** A second scene the pipeline can draw instead (the chart view). */
export interface ChartScene {
  scene: THREE.Scene;
  night?: number;
}

type Cam = THREE.PerspectiveCamera | THREE.OrthographicCamera;

class Quad {
  cam: THREE.OrthographicCamera;
  mesh: THREE.Mesh;
  constructor() {
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.mesh.frustumCulled = false;
  }
  render(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget | null) {
    this.mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.mesh, this.cam);
  }
}

function rt(w: number, h: number, nearest: boolean, depth: boolean): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    minFilter: nearest ? THREE.NearestFilter : THREE.LinearFilter,
    magFilter: nearest ? THREE.NearestFilter : THREE.LinearFilter,
    depthBuffer: true,
  });

  if (depth) {
    t.depthTexture = new THREE.DepthTexture(w, h);
    t.depthTexture.type = THREE.UnsignedIntType;
  }

  return t;
}

export class Pipeline {
  r: THREE.WebGLRenderer;
  p: PipelineScene;
  cam: Cam;
  quad = new Quad();
  normalMat = new THREE.MeshNormalMaterial();
  clip: THREE.Plane[];
  clipAbove: THREE.Plane[];
  underwater = false;
  chart: ChartScene | null = null;
  mats = {
    A: shaderMaterial(compositeShader('A')),
    B: shaderMaterial(compositeShader('B')),
    C: shaderMaterial(compositeShader('C')),
  };
  tilt = shaderMaterial(tiltShader());
  sst = shaderMaterial(sstShader());
  copy = shaderMaterial(copyShader());
  ao = shaderMaterial(aoShader());
  aoBlur = shaderMaterial(aoBlurShader());
  style: 'A' | 'B' | 'C' = 'B';
  w = 0;
  h = 0;
  size = new THREE.Vector2(1, 1);
  main!: THREE.WebGLRenderTarget;
  norm!: THREE.WebGLRenderTarget;
  refl!: THREE.WebGLRenderTarget;
  comp!: THREE.WebGLRenderTarget;
  sstRT: THREE.WebGLRenderTarget | null = null;
  aoRT!: THREE.WebGLRenderTarget;
  aoRT2!: THREE.WebGLRenderTarget;
  aoParams!: ReturnType<typeof contactShade>;
  /** Debugging: skip passes (?skip=refl,norm,ao). */
  skipRefl = false;
  skipNorm = false;
  skipAO = false;
  constructor(renderer: THREE.WebGLRenderer, presenter: PipelineScene, camera: Cam) {
    this.r = renderer;
    this.p = presenter;
    this.cam = camera;
    this.clip = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 0.5)]; // after mirroring, keep only y <= 0
    this.clipAbove = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 0)]; // underwater view: keep only y <= 0
    this.mats.A.uniforms.uPalette.value = PALETTE_A.map((h) => new THREE.Color(h).convertLinearToSRGB());
  }

  setStyle(s: 'A' | 'B' | 'C'): void {
    this.style = s;
    this.alloc();
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.alloc();
  }

  alloc() {
    for (const t of [this.main, this.norm, this.refl, this.comp, this.sstRT, this.aoRT, this.aoRT2]) t?.dispose();
    const px = this.style === 'A' ? 2 : 1; // A renders one art pixel per 2x2 screen pixels

    const w = Math.max(1, Math.round(this.w / px)),
      h = Math.max(1, Math.round(this.h / px));

    const nearest = this.style === 'A';
    this.size = new THREE.Vector2(w, h);
    this.main = rt(w, h, nearest, true);
    this.norm = rt(w, h, nearest, false);
    const rs = this.style === 'A' ? 1 : 0.5;
    this.refl = rt(Math.round(w * rs), Math.round(h * rs), nearest, false);
    this.comp = rt(w, h, nearest, false);
    this.sstRT = this.style === 'C' ? rt(w, h, false, false) : null;
    const as = this.style === 'A' ? 1 : 0.5; // contact shade at half resolution (A is already half)
    this.aoRT = rt(Math.round(w * as), Math.round(h * as), false, false);
    this.aoRT2 = rt(Math.round(w * as), Math.round(h * as), false, false);
    this.aoParams = contactShade(this.style);
    this.p.sea.uniforms.uRes.value.copy(this.size);
    this.p.sea.uniforms.tReflect.value = this.refl.texture;
  }

  render(time: number): void {
    if (this.chart) {
      // the chart view: its own scene, no sea reflection; the hour's light, kept readable
      const night = NPR.uNight.value,
        tint = NPR.uLightTint.value.clone(),
        under = NPR.uUnder.value,
        n = this.chart.night ?? 0;

      NPR.uNight.value = n;
      NPR.uLightTint.value.lerp(new THREE.Vector3(1, 1, 1), 0.35);
      NPR.uUnder.value = 0;
      this.renderScene(this.chart.scene, this.cam);
      NPR.uNight.value = night;
      NPR.uLightTint.value.copy(tint);
      NPR.uUnder.value = under;
      this.composite(time, n);

      return;
    }

    if (this.underwater) {
      // cut away everything above the sea; no reflection to draw
      this.r.clippingPlanes = this.clipAbove;
      this.renderScene(this.p.scene, this.cam);
      this.r.clippingPlanes = [];
      this.composite(time, this.p.night);

      return;
    }

    // 1. reflection: mirror the world under the sea plane
    if (!this.skipRefl) this.renderReflection();
    this.renderScene(this.p.scene, this.cam);
    this.composite(time, this.p.night);
  }

  renderReflection() {
    const r = this.r,
      p = this.p,
      cam = this.cam;

    p.world.scale.y = -1;
    p.sea.mesh.visible = false;
    p.reflecting?.(true); // (the presenter can leave things out of the mirror)
    r.clippingPlanes = this.clip;
    r.setRenderTarget(this.refl);
    r.render(p.scene, cam); // shadows re-rendered for the mirrored world (r186 needs a fresh map)
    p.world.scale.y = 1;
    p.sea.mesh.visible = true;
    p.reflecting?.(false);
    r.clippingPlanes = [];
  }

  renderScene(scene: THREE.Scene, cam: Cam): void {
    const r = this.r;
    // 2. scene colour + depth
    r.setRenderTarget(this.main);
    r.render(scene, cam);

    // 3. normals for crease lines (no sky, no light beams)
    if (this.skipNorm) return;

    const hidden: THREE.Object3D[] = [],
      custom: [THREE.Mesh, THREE.Material][] = [];

    scene.traverse((o) => {
      if (!o.visible) return;

      if (o.userData.isSky || o.userData.noInk) {
        o.visible = false;
        hidden.push(o);
      } else if (isMaterial(o.userData.normalMaterial) && isMesh(o)) {
        o.visible = false;
        custom.push([o, o.userData.normalMaterial]);
      }
    });
    scene.overrideMaterial = this.normalMat;

    const fog = scene.fog,
      bg = scene.background;

    scene.fog = null;
    scene.background = null;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.norm);
    r.setClearColor(0x8080ff, 1);
    r.clear();
    r.render(scene, cam);
    // objects with their own normal material (displaced on the GPU), drawn into the same pass
    r.autoClear = false;

    for (const [o, normal] of custom) {
      const m = o.material;
      o.visible = true;
      o.material = normal;
      r.render(o, cam);
      o.material = m;
    }

    r.autoClear = true;
    r.setClearColor(0x000000, 1);
    r.shadowMap.autoUpdate = true;
    scene.overrideMaterial = null;
    scene.fog = fog;
    scene.background = bg;

    for (const o of hidden) o.visible = true;
  }

  composite(time: number, night: number): void {
    const r = this.r,
      cam = this.cam;

    const m = this.mats[this.style],
      u = m.uniforms;

    u.tColor.value = this.main.texture;
    u.tDepth.value = this.main.depthTexture;
    u.tNormal.value = this.norm.texture;
    u.uRes.value.copy(this.size);
    u.uNear.value = cam.near;
    u.uFar.value = cam.far;
    u.uOrtho.value = cam instanceof THREE.OrthographicCamera ? 1 : 0;
    u.uTime.value = time;
    u.uNight.value = night;
    const sun = this.p.sun; // the ink weighs lines by the sun: toward it, in view space
    u.uSunView.value.copy(sun.position).sub(sun.target.position).transformDirection(cam.matrixWorldInverse);
    // contact shade: AO from depth and normals, blurred; the 3D view only (not the chart)
    const useAO = !(cam instanceof THREE.OrthographicCamera) && !this.skipNorm && !this.skipAO;

    if (useAO) {
      const a = this.ao.uniforms,
        b = this.aoBlur.uniforms;

      a.tDepth.value = this.main.depthTexture;
      a.tNormal.value = this.norm.texture;
      a.uRes.value.set(this.aoRT.width, this.aoRT.height);
      a.uProj.value.copy(cam.projectionMatrix);
      a.uInvProj.value.copy(cam.projectionMatrixInverse);
      a.uViewToWorld.value.copy(cam.matrixWorld);
      this.quad.render(r, this.ao, this.aoRT);
      b.tAO.value = this.aoRT.texture;
      b.tDepth.value = this.main.depthTexture;
      b.uRes.value.set(this.aoRT2.width, this.aoRT2.height);
      this.quad.render(r, this.aoBlur, this.aoRT2);
    }

    u.tAO.value = this.aoRT2.texture;
    u.uAOStr.value = useAO ? this.aoParams.strength : 0;
    u.uAOTh.value = this.aoParams.th;
    u.uAORatio.value.copy(this.aoParams.ratio);

    if (this.style === 'B') {
      this.quad.render(r, m, this.comp);
      this.tilt.uniforms.tColor.value = this.comp.texture;
      this.tilt.uniforms.uRes.value.copy(this.size);
      this.quad.render(r, this.tilt, null);
    } else if (this.style === 'A') {
      this.quad.render(r, m, this.comp);
      this.copy.uniforms.tColor.value = this.comp.texture;
      this.quad.render(r, this.copy, null);
    } else {
      // C: structure tensor, then the anisotropic Kuwahara composite
      this.sst.uniforms.tColor.value = this.main.texture;
      this.sst.uniforms.uRes.value.copy(this.size);
      this.quad.render(r, this.sst, this.sstRT);
      u.tSst.value = found(this.sstRT, 'the sea-surface pass').texture;
      this.quad.render(r, m, null);
    }
  }
}
