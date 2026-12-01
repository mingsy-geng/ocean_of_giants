// Sky dome: zenith-to-horizon gradient, a soft sun glow, and procedural clouds whose cover follows the
// weather (fronts bring overcast). Colours come from the time of day (see env.js).
import * as THREE from 'three';

const skyUniforms = () =>
  ({
    uZenith: { value: new THREE.Color('#5E9BC9') },
    uHorizon: { value: new THREE.Color('#CFE3E6') },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunCol: { value: new THREE.Color('#FFF1D6') },
    uCloud: { value: 0.2 },
    uCloudCol: { value: new THREE.Color('#FFFFFF') },
    uTime: { value: 0 },
    uWind: { value: new THREE.Vector2(1, 0) },
    uStreaks: { value: 0 },
  }) satisfies Record<string, THREE.IUniform>;

export interface SkyView {
  mesh: THREE.Mesh;
  uniforms: ReturnType<typeof skyUniforms>;
}

export function makeSky(): SkyView {
  const uniforms = skyUniforms();

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith, uHorizon, uSunDir, uSunCol, uCloudCol;
      uniform float uCloud, uTime, uStreaks;
      uniform vec2 uWind;
      varying vec3 vDir;
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), u.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), u.x), u.y); }
      float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * n(p); p *= 2.03; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        float e = max(d.y, 0.0);
        float g = pow(e, 0.55);
        // painted style: long horizontal brush strokes across the gradient (Blender's sky streaks)
        if (uStreaks > 0.0) g = clamp(g + (fbm(vec2(atan(d.z, d.x) * 2.5, e * 70.0)) - 0.5) * uStreaks * 0.3, 0.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, g);
        float sd = max(dot(d, uSunDir), 0.0);
        col += uSunCol * (pow(sd, 400.0) * 1.5 + pow(sd, 12.0) * 0.25);
        // clouds on a flat layer: project the view ray onto a plane
        if (d.y > 0.01) {
          vec2 p = d.xz / (d.y + 0.08) * 1.6 + uWind * uTime * 0.004;
          float c = fbm(p);
          float cover = smoothstep(1.0 - uCloud - 0.15, 1.0 - uCloud + 0.2, c);
          vec3 cc = uCloudCol * (0.88 + 0.12 * smoothstep(0.3, 0.8, fbm(p * 2.0 + 3.0)));
          col = mix(col, cc, cover * smoothstep(0.01, 0.12, d.y) * 0.9);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(40000, 32, 16), mat);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  mesh.userData.isSky = true;

  return { mesh, uniforms };
}
