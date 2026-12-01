// The water itself in the underwater view, after Dave the Diver: light shafts slanting down
// from the surface along the refracted sun, and a vignette into deep blue at the frame's edges. With the
// vegetation's pixel sprites, the caustics on the seabed (seabed.js) and the bluer water (materials.js: the
// attenuation and the water's colour keep blue longest, so shallows read turquoise and the deep blue).
// Shafts are camera-facing ribbons round their own axis, each fading in and out and moving on, drawn wider as the
// camera pulls back (legibility). Each stands on its own patch of sea, in a world grid round the view (cells a power
// of two in size, by the zoom): they stay where they are as the view pans, and fade out at the view's edge.
// (No marine snow: a box of points round the view's centre panned with the camera read
// as a starfield at the game's distances, where real snow, millimetres across, is invisible.)
import * as THREE from 'three';
import { SEABED, SEABED_GLSL } from './seabed';

const BEAMS = 56;

function beams() {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
  geo.setIndex([0, 1, 2, 1, 3, 2]);
  const seed = new Float32Array(BEAMS * 4);

  for (let i = 0; i < BEAMS; i++) seed.set([i % 8, Math.floor(i / 8), 0, 0.5 + Math.random()], i * 4); // an 8 x 7 grid
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  geo.instanceCount = BEAMS;

  const uniforms = {
    ...SEABED,
    uT: { value: 0 },
    uFocus: { value: new THREE.Vector3() },
    uR: { value: 500 },
    uW: { value: 10 },
    uC: { value: 128 },
    uDir: { value: new THREE.Vector3(0, -1, 0) },
    uStrength: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      ${SEABED_GLSL}
      attribute vec4 aSeed;                       // its cell in the grid round the view (2), -, width factor
      uniform float uT, uR, uW, uC;
      uniform vec3 uFocus, uDir;
      varying vec2 vUv;
      varying float vLife;
      float h1( float n ) { return fract( sin( n * 91.7 ) * 43758.5453 ); }
      float h2( vec2 c ) { return fract( sin( dot( c, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
      void main() {
        vec2 cell = floor( uFocus.xz / uC ) + aSeed.xy - vec2( 3.5, 3.0 );   // a patch of sea, fixed in the world
        float hc = h2( cell ), per = 7.0 + 6.0 * hc;
        float cyc = uT / per + hc * 10.0, k = floor( cyc );
        vec2 top = ( cell + vec2( h1( k * 1.3 + hc * 37.0 ), h1( k * 2.1 + hc * 53.0 ) ) ) * uC;
        vLife = sin( 3.14159 * fract( cyc ) )                    // fade in, then out, then on to another spot in its patch
              * smoothstep( uR * 1.3, uR * 0.85, length( top - uFocus.xz ) );
        float depth = max( sbDepth( top, sbReveal( top ) ), 2.0 );
        float len = depth / max( -uDir.y, 0.3 );
        vec3 p0 = vec3( top.x, 0.0, top.y ), axis = uDir;
        vec3 side = normalize( cross( axis, cameraPosition - p0 ) );
        float w = uW * aSeed.w * ( 1.0 + 0.6 * position.y );    // spreading a little as it goes down
        vec3 wp = p0 + axis * len * position.y + side * position.x * w;
        vUv = vec2( position.x + 0.5, position.y );
        gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform float uStrength, uT;
      varying vec2 vUv;
      varying float vLife;
      void main() {
        float across = sin( 3.14159 * vUv.x );
        float down = pow( 1.0 - vUv.y, 1.4 ) * smoothstep( 0.0, 0.08, vUv.y ) + 0.25 * smoothstep( 0.2, 0.0, vUv.y );
        float shimmer = 0.75 + 0.25 * sin( uT * 2.3 + vUv.x * 9.0 + vUv.y * 4.0 );
        float a = across * across * down * vLife * shimmer * uStrength;
        gl_FragColor = vec4( vec3( 0.72, 0.95, 1.0 ) * a, a );
      }`,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.userData.noInk = true;

  return { mesh, uniforms };
}

// A full-frame vignette into the deep blue (drawn last into the scene, before the style's composite).
function vignette() {
  const uniforms = { uAmount: { value: 0.5 } };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: /* glsl */ `
      uniform float uAmount;
      varying vec2 vP;
      void main() {
        float r = length( vP * vec2( 1.0, 0.8 ) );
        float a = smoothstep( 0.55, 1.35, r ) * uAmount + 0.18 * smoothstep( 0.2, 1.0, -vP.y ) * uAmount;
        gl_FragColor = vec4( 0.02, 0.09, 0.2, a );
        #include <colorspace_fragment>
      }`,
  });

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 999;
  mesh.userData.noInk = true;

  return { mesh, uniforms };
}

export class UnderwaterFX {
  group: THREE.Group;
  beams: ReturnType<typeof beams>;
  vig: ReturnType<typeof vignette>;
  constructor(scene: THREE.Scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.beams = beams();
    this.vig = vignette();
    this.group.add(this.beams.mesh, this.vig.mesh);
    scene.add(this.group);
  }

  // t real s; focus the view's centre; dist the camera's distance; sun: toward the sun (world), null above the water;
  // light: 0..1 how much sunlight reaches the water (day, clear sky)
  update(t: number, focus: THREE.Vector3, dist: number, sun: THREE.Vector3 | null, light: number): void {
    this.group.visible = sun != null;

    if (!sun) return;
    const b = this.beams.uniforms;
    b.uT.value = t;
    b.uFocus.value.copy(focus);
    b.uR.value = Math.max(80, dist * 0.75);
    b.uC.value = 2 ** Math.round(Math.log2(b.uR.value / 3)); // the grid's cells: a power of two, by the zoom
    b.uW.value = THREE.MathUtils.clamp(dist * 0.045, 4, 90);

    // the sun's ray refracted at the surface (Snell, n = 1.33), pointing down
    const el = Math.max(0.05, sun.y),
      hor = Math.hypot(sun.x, sun.z) || 1;

    const s = Math.sqrt(1 - el * el) / 1.33,
      c = Math.sqrt(1 - s * s);

    b.uDir.value.set((-sun.x / hor) * s, -c, (-sun.z / hor) * s);
    b.uStrength.value = 0.35 * light;
  }
}
