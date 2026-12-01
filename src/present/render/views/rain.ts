// Rain in a storm: streaks falling through a box round the view's centre, slanted by the wind, as thick as the storm
// is severe. Intensity comes from the 10 m wind and the sea state (none below a strong breeze; a downpour in a gale,
// the tropical storm's deluge at the top), and it thickens the haze and dims the light a little. Streaks are
// camera-facing quads along the fall direction, a fixed few pixels wide; they fall faster and longer as the camera
// pulls back (legibility, flagged, like the marine snow), and are not drawn in the underwater view.
import * as THREE from 'three';

const N = 9000;

// 0 (dry) .. 1 (the worst): from the 10 m wind (m/s) and Hs (m).
export function rainIntensity(u10: number, hs: number): number {
  const s = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

  return Math.max(s(11, 24, u10), 0.8 * s(2.5, 7, hs)) ** 1.3;
}

export class RainView {
  geo: THREE.InstancedBufferGeometry;
  u = {
    uT: { value: 0 },
    uBox: { value: new THREE.Vector4() },
    uH: { value: 400 },
    uFall: { value: new THREE.Vector3(0, -1, 0) },
    uSpeed: { value: 60 },
    uLen: { value: 20 },
    uW: { value: 1.5 },
    uCol: { value: new THREE.Color('#D8E4EA') },
    uA: { value: 0.3 },
  } satisfies Record<string, THREE.IUniform>;
  mesh: THREE.Mesh;
  level = 0;
  constructor(scene: THREE.Scene) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
    geo.setIndex([0, 1, 2, 1, 3, 2]);
    const seed = new Float32Array(N * 4);

    for (let i = 0; i < N; i++) seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    geo.instanceCount = 0;
    this.geo = geo;

    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      transparent: true,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uT, uH, uSpeed, uLen, uW;
        uniform vec4 uBox;                          // centre x, z, half-size, px per metre at the centre
        uniform vec3 uFall;
        varying float vA, vY;
        void main() {
          // each drop falls from the top of the box to the sea and starts again, carried sideways by the wind
          float ph = fract( aSeed.z + uT * uSpeed / uH * ( 0.8 + 0.4 * aSeed.w ) );
          vec3 p = vec3( uBox.x + ( aSeed.x - 0.5 ) * 2.0 * uBox.z, uH * ( 1.0 - ph ), uBox.y + ( aSeed.y - 0.5 ) * 2.0 * uBox.z );
          p.xz += uFall.xz / max( -uFall.y, 0.2 ) * uH * ( ph - 0.5 );
          vec3 toCam = normalize( cameraPosition - p ), side = normalize( cross( uFall, toCam ) );
          float px = uW * distance( cameraPosition, p ) / uBox.w;             // a fixed width on screen
          vec3 wp = p + uFall * uLen * position.y + side * position.x * px;
          vA = smoothstep( 0.0, 0.08, ph ) * ( 1.0 - smoothstep( 0.9, 1.0, ph ) );
          vY = position.y;
          gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uCol;
        uniform float uA;
        varying float vA, vY;
        void main() {
          gl_FragColor = vec4( uCol, uA * vA * ( 0.35 + 0.65 * vY ) );
          #include <colorspace_fragment>
        }`,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.userData.noInk = true;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  // t real s; w: the weather now ({u10, hs, flow}); cam: the camera; focus, dist; viewH px; night 0..1
  update(
    dt: number,
    t: number,
    w: { u10: number; hs: number; flow: { x: number; z: number } },
    cam: THREE.PerspectiveCamera,
    focus: THREE.Vector3,
    dist: number,
    viewH: number,
    underwater: boolean,
    night: number,
  ): number {
    const want = underwater ? 0 : rainIntensity(w.u10, w.hs);
    this.level += (want - this.level) * Math.min(1, dt / 3); // showers build and ease off

    const r = this.level,
      u = this.u;

    this.mesh.visible = r > 0.01;

    if (!this.mesh.visible) return r;
    this.geo.instanceCount = Math.round(N * Math.min(1, 0.12 + r));
    u.uT.value = t;
    const half = THREE.MathUtils.clamp(dist * 0.9, 150, 6000);
    u.uBox.value.set(focus.x, focus.z, half, viewH / (2 * Math.tan((cam.fov * Math.PI) / 360)));
    u.uH.value = THREE.MathUtils.clamp(dist * 0.5, 60, 2500);
    u.uSpeed.value = u.uH.value * 0.9; // the fall takes ~1 s whatever the zoom
    u.uLen.value = u.uH.value * (0.05 + 0.05 * r);
    u.uW.value = 1.2 + 0.6 * r;
    const slant = Math.min(0.8, w.u10 / 30); // wind-driven rain slants downwind
    u.uFall.value.set(w.flow.x * slant, -1, w.flow.z * slant).normalize();
    u.uA.value = (0.18 + 0.3 * r) * (1 - 0.5 * night);
    u.uCol.value.set(night > 0.5 ? '#8FA2B0' : '#DCE6EC');

    return r;
  }
}
