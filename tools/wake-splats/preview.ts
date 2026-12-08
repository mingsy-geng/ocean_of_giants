// A wake film on the game's turbine, outside the game: /tools/wake-splats/preview.html on the dev server.
//   ?films=/wakes/a.wsplat,/wakes/b.wsplat   the films (a wake's tips and its mist)
//   ?cam=persp|side|top|front|behind   the view (orbit with the mouse)
//   ?frames=N&dt=S              advance N frames of S seconds, then stop (deterministic: for screenshots)
//   ?rpm=7.56  ?wind=0          the rotor's speed; the wind's bearing (degrees, the direction it blows to, from east)
//   ?look=key:value,...         the look's overrides (WakeLook)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadWakeFilm } from '../../src/present/render/splats/film';
import { WakeSplats, WakeClock, makeWakeTexture, type WakeLook } from '../../src/present/render/splats/wakesplats';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);

// SAFETY: preview.html has a div with the id hud
const hud = document.getElementById('hud') as HTMLDivElement;

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });

renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));

renderer.setSize(window.innerWidth, window.innerHeight);

document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();

scene.background = new THREE.Color('#9cc3d5');

scene.fog = new THREE.FogExp2('#b9d3de', 0.00011);

scene.add(new THREE.HemisphereLight('#e8f2ff', '#1d3b4f', 1.6));

const sun = new THREE.DirectionalLight('#fff3e0', 2.2);

sun.position.set(-600, 900, 400);

scene.add(sun);

const sea = new THREE.Mesh(
  new THREE.PlaneGeometry(40000, 40000).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: '#1f4e66', roughness: 0.35 }),
);

scene.add(sea);

// drawn as the game draws: into a half-float target (faint splats accumulate without 8-bit rounding), then copied out
const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
const blit = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: rt.texture }));

const blitScene = new THREE.Scene(),
  blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

blitScene.add(blit);

const fit = () => {
  const s = renderer.getDrawingBufferSize(new THREE.Vector2());
  rt.setSize(s.x, s.y);
};

fit();

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 5, 60000);
const controls = new OrbitControls(camera, renderer.domElement);

const urls = (q.get('films') ?? '/wakes/test-tips.wsplat,/wakes/test-mist.wsplat').split(',');

const [gltf, ...films] = await Promise.all([
  new GLTFLoader().loadAsync('/models/turbine-15mw.glb'),
  ...urls.map((u) => loadWakeFilm(u)),
]);

const turbine = gltf.scene;

scene.add(turbine);

const get = (n: string) => {
  const o = turbine.getObjectByName(n);

  if (!o) throw new Error(`the turbine has no ${n}`);

  return o;
};

const head = get('NacelleGroup'),
  rotor = get('Rotor'),
  blade0 = get('Blade0');

// the wind blows to `bearing` (from east, toward south positive: world x east, z south); the nacelle faces it
const bearing = THREE.MathUtils.degToRad(num('wind', 0));
const flow = { x: Math.cos(bearing), z: Math.sin(bearing) };

// the model's rotor faces +z with no yaw: turn it to face into the wind (its front toward -flow)
head.rotation.y = Math.atan2(-flow.x, -flow.z);

const NUM_KEYS = ['tube0', 'tube1', 'mist0', 'mist1', 'streak', 'mist', 'cores', 'tip', 'reach'] as const;
const look: Partial<WakeLook> = {};

for (const kv of (q.get('look') ?? '').split(',').filter(Boolean)) {
  const [k, v] = kv.split(':'),
    key = NUM_KEYS.find((n) => n === k);

  if (k === 'color') look.color = v;
  else if (key) look[key] = Number(v);
}

const wakes = films.map((f) => new WakeSplats(f, makeWakeTexture(f), look));

for (const w of wakes) scene.add(w.mesh);

const clock = new WakeClock();
const R = 120;

const hubAt = () => rotor.getWorldPosition(new THREE.Vector3());

turbine.updateMatrixWorld(true);

const hub = hubAt();

for (const w of wakes) {
  w.place(hub, flow, R);
  w.setLight(sun.position.clone().normalize(), num('light', 1));
}

// views, in the wake's frame (x downwind, y left, z up) about a point 3 D downstream
const along = new THREE.Vector3(flow.x, 0, flow.z),
  left = new THREE.Vector3(flow.z, 0, -flow.x),
  up = new THREE.Vector3(0, 1, 0);

const P = (x: number, y: number, z: number) =>
  hub
    .clone()
    .addScaledVector(along, x * R)
    .addScaledVector(left, y * R)
    .addScaledVector(up, z * R);

const views = {
  persp: [P(-3.5, 6.5, 3.2), P(4, 0, -0.3)],
  side: [P(5, 14, 0.2), P(5, 0, 0)],
  top: [P(5, 0.01, 16), P(5, 0, 0)],
  front: [P(-5, 2, 0.6), P(0, 0, 0)],
  behind: [P(14, -3, 1.5), P(0, 0, 0)],
  near: [P(-1.2, 3.2, 0.8), P(1.2, 0, 0)],
} satisfies Record<string, [THREE.Vector3, THREE.Vector3]>;

const [eye, target] = Object.entries(views).find(([k]) => k === q.get('cam'))?.[1] ?? views.persp;

camera.position.copy(eye);

controls.target.copy(target);

controls.update();

const rpm = num('rpm', 7.56);

let angle = 0,
  frames = 0,
  last = performance.now();

const fixed = q.has('frames') ? num('frames', 0) : -1,
  fdt = num('dt', 1 / 30);

const dir = new THREE.Vector3(),
  tip = new THREE.Vector3();

function advance(dt: number): void {
  angle -= (rpm / 60) * 2 * Math.PI * dt;
  rotor.rotation.z = angle;
  turbine.updateMatrixWorld(true);
  // blade 0's direction from the hub to its tip
  blade0.localToWorld(tip.set(0, 100, 0));
  dir.copy(tip).sub(hubAt()).normalize();
  const t = clock.blade(dir, flow);

  for (const w of wakes) w.set(t, 1);
}

function frame(): void {
  const now = performance.now(),
    dt = Math.min(0.1, (now - last) / 1000);

  last = now;

  if (fixed < 0) advance(dt);
  else if (frames === 0) for (let i = 0; i < fixed; i++) advance(fdt);
  frames++;
  renderer.setRenderTarget(rt);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.render(blitScene, blitCam);

  const h = films[0].header,
    n = films.reduce((a, f) => a + f.header.np, 0);

  hud.textContent = `${n} splats, loop ${h.loop} rev, C_T ${h.ct.toFixed(3)} · t ${clock.time.toFixed(3)} rev · ${(1000 * dt).toFixed(1)} ms`;

  if (fixed >= 0 && frames === 2) document.body.dataset.ready = '1';
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  fit();
});

// A clip for a video: `n` frames `dt` seconds apart, drawn and returned as JPEG data URLs (tools/snap.mjs's
// --step with a .json target saves them), the camera turned `orbit` radians about its target over the clip.
function capture(n: number, dt: number, orbit = 0): string[] {
  const out: string[] = [],
    pivot = controls.target.clone(),
    start = camera.position.clone().sub(pivot);

  for (let i = 0; i < n; i++) {
    advance(dt);
    camera.position.copy(pivot).add(start.clone().applyAxisAngle(up, (orbit * i) / Math.max(1, n - 1)));
    camera.lookAt(pivot);
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(blitScene, blitCam);
    out.push(renderer.domElement.toDataURL('image/jpeg', 0.92));
  }

  return out;
}

Object.assign(globalThis, { wakeCapture: capture });

frame();
