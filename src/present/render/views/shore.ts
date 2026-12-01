// The shore: the tide on the beaches, the surf and the swash. The land moves, not the sea: the mainland and the
// island sit at -tide (presenter.js), so the sea plane, the vessels, the reflection's mirror and everything offshore
// stay at y = 0, and a point on the beach is h = its world y above the water. (Offshore structures stand on the
// seabed and should move with the land too; at ±1.6 m against a 150 m tower nobody can see it.)
//   foreshore  a sand slope seaward of the mainland's coastline, 2.2 m (above spring high water) down at 1:30 to
//              -4.8 m, 210 m out; none at the quay, which is a wall. The island's sand is a cone at 1:17.5.
//   beach      dry sand above the last high water; a strand line of weed there; damp sand below it, darker toward
//              the water; the swash: each wave runs up the sand as a sheet with a lace of foam at its edge, then
//              drains back leaving it glistening, on the surf's period, varied along the shore
//   surf       (sea.js) the waves' crests shoreward through a breaker zone that widens with Hs, white water behind
//              them, foam at the waterline, the water lighter over the sand; the sea is cut at the waterline so it
//              never z-fights the gentle beach (and the beach is cut below it)
// The along-shore phase comes from the same noise on world (x, z) in both shaders, so the crest that reaches the
// sand is the one whose swash runs up it.
import * as THREE from 'three';
import { toon, nprPatch, PAL } from '../npr/materials';
import { COAST_LOCAL, QUAY, QUAY_YAW, portToWorld, ISLAND } from '../map';
import { found } from '../../../kernel';

export const FORESHORE = { top: 2.2, slope: 1 / 30, width: 210, gap: [-682, 712] }; // port-local lx of the quay gap

export const ISLE_SAND = { r0: 560, r1: 700, y0: 2, y1: -6 };

// Shared by the beaches and the sea.
export const SHORE = {
  uShTime: { value: 0 },
  uShHs: { value: 0.6 },
  uShTide: { value: 0 },
  uShHW: { value: 1 },
  uShSign: { value: 1 },
  uShDay: { value: 1 },
  uShFoam: { value: new THREE.Color(PAL.white) },
  uShWater: { value: new THREE.Color('#3FAFA6') },
};

export const SHORE_GLSL = /* glsl */ `
uniform float uShTime, uShHs, uShTide, uShHW, uShSign, uShDay;
uniform vec3 uShFoam, uShWater;
float shHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float shNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(shHash(i), shHash(i + vec2(1, 0)), u.x), mix(shHash(i + vec2(0, 1)), shHash(i + vec2(1, 1)), u.x), u.y);
}
float shPeriod() { return 7.0 + 1.6 * uShHs; }                         // the surf's period (s, animation time)
float shWaveLen() { return 22.0 + 11.0 * uShHs; }                     // crest spacing in the surf zone (m)
float shAlong(vec2 wp) { return shNoise(wp * 0.0045) * 1.6 + shNoise(wp * 0.017 + 7.0) * 0.35; }   // phase along the shore
// the swash now: how high (m, vertical) the last wave has run up the sand above the still water
float shRunup(vec2 wp) {
  float psi = fract(uShTime / shPeriod() + shAlong(wp));
  float R = (0.22 + 0.42 * uShHs) * (0.65 + 0.7 * shNoise(wp * 0.021 + 3.0));
  float up = sin(min(psi / 0.28, 1.0) * 1.5707963);                   // a quick rush up ...
  return R * (psi < 0.28 ? up : 1.0 - smoothstep(0.28, 0.95, psi));   // ... and a slower drain back
}
`;

// The beach's shading, after the NPR light: h is the height above the water now.
const BEACH = /* glsl */ `
  if (uUnder < 0.5) {
    float h = vNprWorld.y * uShSign;
    if (h < 0.0) discard;                                             // the sea draws there (no z-fight on 1:30)
    vec2 bp = vNprWorld.xz;
    float fwh = max(fwidth(h), 1e-4), near = 1.0 - smoothstep(0.05, 0.35, fwh);   // fade fine detail with distance
    float hw = uShHW - uShTide;                                       // the last high water above the water now
    float run = shRunup(bp), maxRun = (0.22 + 0.42 * uShHs) * 1.35;
    // damp sand below the last high water, darkest at the water; the swash zone wetter and glistening
    float damp = (1.0 - smoothstep(hw - 0.1, hw + 0.05, h)) * mix(0.55, 1.0, 1.0 - smoothstep(0.0, max(hw, 0.2), h));
    float washed = 1.0 - smoothstep(maxRun * 0.6, maxRun * 1.15, h);
    outgoingLight *= mix(1.0, 0.74, clamp(max(damp * 0.8, washed), 0.0, 1.0));
    outgoingLight += vec3(0.9, 0.95, 1.0) * washed * step(0.82, shNoise(bp * 0.9 + uShTime * 0.15)) * 0.08 * uShDay * near;
    // the strand line: weed and shells along the last high water, broken
    float sw = max(0.035, fwh * 1.2), sl = h - hw + 0.04 * (shNoise(bp * 0.08) - 0.5);
    float strand = (1.0 - smoothstep(sw * 0.5, sw, abs(sl))) * step(0.35, shNoise(bp * 0.25 + 11.0));
    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.42, 0.38, 0.3), strand * 0.75 * smoothstep(0.02, 0.12, hw));
    // the swash: a thin sheet of water up to the run-up, foam lace at its edge, bubbles behind (on the slope only: a
    // flat top above the beach, the coast's and the island's, stops it at its edge)
    #ifndef SH_FLAT
    if (h < run) {
      float depth = (run - h) / max(run, 0.05);
      outgoingLight = mix(outgoingLight, uShWater * (0.35 + 0.65 * uShDay), 0.32 + 0.3 * depth);
      float ew = max(0.05, fwh * 1.5);
      float edge = 1.0 - smoothstep(0.0, ew, run - h);
      float lace = step(0.42, shNoise(bp * 0.7 + vec2(uShTime * 0.3, 0.0))) * (1.0 - smoothstep(ew, ew * 6.0, run - h));
      float foam = max(edge, lace * 0.8 * near) + step(0.86, shNoise(bp * 1.7 - uShTime * 0.2)) * 0.5 * near;
      outgoingLight = mix(outgoingLight, uShFoam * (0.4 + 0.6 * uShDay), clamp(foam, 0.0, 1.0) * 0.85);
    }
    #endif
  }
  #include <opaque_fragment>
`;

// Sand that knows the tide; flat: a level top above the beach (no swash on it).
export function beachMat(color = PAL.sand, flat = false) {
  const m = toon(color);
  m.onBeforeCompile = (sh) => {
    nprPatch(sh);
    Object.assign(sh.uniforms, SHORE);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${flat ? '#define SH_FLAT\n' : ''}` + SHORE_GLSL)
      .replace('#include <opaque_fragment>', BEACH);
  };

  m.customProgramCacheKey = () => (flat ? 'beach-flat' : 'beach');

  return m;
}

// The mainland's foreshore: the coastline (port-local, the seaward edges) offset seaward along port-local +z, at
// 1:30 from 2.2 m to -4.8 m; two strips either side of the harbour. The sea shader's waterline is the same line.
export function makeForeshore() {
  const F = FORESHORE,
    pts = COAST_LOCAL.slice(0, -2),
    zc = (lx: number): number => {
      for (let i = 1; i < pts.length; i++) {
        const [x0, z0] = pts[i - 1],
          [x1, z1] = pts[i];

        if (lx >= x0 && lx <= x1) return z0 + ((z1 - z0) * (lx - x0)) / (x1 - x0);
      }

      return found(pts.at(-1), "the profile's last point")[1];
    };

  const strip = (a: number, b: number) => {
    const xs = new Set([a, b]);

    for (const [x] of pts) if (x > a && x < b) xs.add(x);

    for (let x = Math.ceil(a / 60) * 60; x < b; x += 60) xs.add(x);

    const list = [...xs].sort((p, q) => p - q),
      pos: number[] = [],
      idx: number[] = [];

    list.forEach((lx, i) => {
      const z = zc(lx);

      for (const d of [0, F.width]) {
        const w = portToWorld(lx, z + d);
        pos.push(w.x, F.top - d * F.slope, w.z);
      }

      if (i) {
        const k = (i - 1) * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();

    if (g.attributes.normal.getY(0) < 0) {
      found(g.index, "the strip's index").array.reverse();
      g.computeVertexNormals();
    } // face up

    return g;
  };

  const mat = beachMat();
  const g = new THREE.Group();

  for (const [a, b] of [
    [pts[0][0], F.gap[0]],
    [F.gap[1], found(pts.at(-1), "the profile's last point")[0]],
  ] satisfies [number, number][]) {
    const m = new THREE.Mesh(strip(a, b), mat);
    m.receiveShadow = true;
    g.add(m);
  }

  return g;
}

// The sea shader's view of the coast: the port's frame, the coastline's seaward points, the island.
export function coastUniforms() {
  const pts = COAST_LOCAL.slice(0, -2);

  return {
    uPort: { value: new THREE.Vector4(QUAY.x, QUAY.z, Math.cos(QUAY_YAW), Math.sin(QUAY_YAW)) },
    uCoastPts: { value: pts.map(([x, z]) => new THREE.Vector2(x, z)) },
    uIsle: {
      value: new THREE.Vector4(
        ISLAND.x,
        ISLAND.z,
        ISLE_SAND.r0,
        (ISLE_SAND.r1 - ISLE_SAND.r0) / (ISLE_SAND.y0 - ISLE_SAND.y1),
      ),
    },
  };
}

/** The coastline's seaward points (the last two close the land through the hinterland). */
export const coastN = (): number => COAST_LOCAL.length - 2;

// Each frame: the tide, the last high water, the sea state, the animation clock.
export function updateShore(tideNow: number, hwLevel: number, hs: number, realT: number, day: number): void {
  SHORE.uShTide.value = tideNow;
  SHORE.uShHW.value = hwLevel;
  SHORE.uShHs.value = hs;
  SHORE.uShTime.value = realT;
  SHORE.uShDay.value = day;
}
