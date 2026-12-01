// Vessels at night: a vessel at work is an island of white LED floodlight (masts along
// her working deck, lamps on her superstructure shining down), her deck a bright slab and the light spilling onto
// the sea round her; one alongside in port has her deck lit too. Every vessel shows her navigation lights (white
// masthead and stern, red port and green starboard sidelights) when not alongside; at work she adds the vertical
// red-white-red of a vessel restricted in her ability to manoeuvre. (At anchor: the anchor light, anchorview.js.)
// Lamps are glow sprites of a fixed size on screen (they read at any distance, as real lights do); the beams and
// pools are faint additive shapes. All fade in at dusk. No real lights: the NPR shading has no place for them.
import * as THREE from 'three';
import type { Vessel } from '../../../libs/maritime/components';
import { isMesh } from './models';
import { found } from '../../../kernel';

type Additive = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

let GLOW: THREE.CanvasTexture | null = null;

function glowTex(): THREE.CanvasTexture {
  if (GLOW) return GLOW;
  const c = document.createElement('canvas');
  c.width = c.height = 64;

  const g = found(c.getContext('2d'), "the lights' canvas"),
    r = g.createRadialGradient(32, 32, 0, 32, 32, 32);

  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.18, 'rgba(255,255,255,0.9)');
  r.addColorStop(0.45, 'rgba(255,255,255,0.25)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  GLOW = new THREE.CanvasTexture(c);
  GLOW.colorSpace = THREE.SRGBColorSpace;

  return GLOW;
}

export const sprite = (color: THREE.ColorRepresentation, size: number): THREE.Sprite => {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex(),
      color,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: false,
      toneMapped: false,
      fog: false,
      transparent: true,
    }),
  );

  s.scale.setScalar(size);
  s.userData.noInk = true;
  s.renderOrder = 7;

  return s;
};

// a beam: an open cone from the lamp down to the deck, bright at the lamp and fading downward
function beam(len: number, radius: number): Additive {
  const geo = new THREE.ConeGeometry(radius, len, 14, 1, true).translate(0, -len / 2, 0);

  const mat = new THREE.ShaderMaterial({
    uniforms: { uA: { value: 0 }, uCol: { value: new THREE.Color('#EEF4FF') } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
    vertexShader:
      'varying float vY; void main() { vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: `uniform float uA; uniform vec3 uCol; varying float vY; void main() { float k = 1.0 + vY / ${len.toFixed(1)}; gl_FragColor = vec4( uCol * uA * k * k, 1.0 ); }`,
  });

  const m = new THREE.Mesh(geo, mat);
  m.userData.noInk = true;
  m.renderOrder = 6;

  return m;
}

// a pool of light: an additive ellipse, strongest in the middle
function pool(rx: number, rz: number, color: THREE.ColorRepresentation): Additive {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uA: { value: 0 }, uCol: { value: new THREE.Color(color) } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    vertexShader:
      'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader:
      'uniform float uA; uniform vec3 uCol; varying vec2 vP; void main() { float r = length( vP ); gl_FragColor = vec4( uCol * uA * smoothstep( 1.0, 0.0, r ), 1.0 ); }',
  });

  const m = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), mat);
  m.scale.set(rx, 1, rz);
  m.userData.noInk = true;
  m.renderOrder = 2;

  return m;
}

/** A vessel's working lights and navigation lights, on her model (rock: the part that rolls with the sea). */
export class VesselLights {
  private g = new THREE.Group();
  private beams: Additive[] = [];
  private lamps: THREE.Sprite[] = [];
  private deckPool: Additive;
  private sea: Additive;
  private nav = new THREE.Group();
  private ram = new THREE.Group();

  constructor(model: THREE.Object3D, rock: THREE.Object3D) {
    const box = new THREE.Box3().setFromObject(model),
      L0 = box.min.x,
      L1 = box.max.x,
      B = Math.min(box.max.z, -box.min.z);

    let deck = 6;
    model.traverse((o) => {
      if (isMesh(o) && /^Deck$|Deck$/.test(o.name)) deck = Math.max(deck, new THREE.Box3().setFromObject(o).max.y);
    });

    const top = box.max.y,
      len = L1 - L0;

    this.g.visible = false;
    rock.add(this.g);
    // floodlights on masts along both sides of the working deck (the after two thirds) and two on the superstructure
    const floods: [number, number, number][] = [];
    const mastH = deck + Math.min(14, 6 + len * 0.05);
    const xs = [0.12, 0.38, 0.62].map((f) => L0 + len * f);

    for (const x of xs) for (const s of [-1, 1]) floods.push([x, mastH, s * B * 0.85]);
    floods.push([L0 + len * 0.72, Math.min(top, deck + 16), 0]);

    for (const [x, y, z] of floods) {
      const lamp = sprite('#F4F8FF', 0.014);
      lamp.position.set(x, y, z);
      const b = beam(y - deck, Math.max(6, (y - deck) * 0.7));
      b.position.set(x, y, z * 0.6);
      this.g.add(lamp, b);
      this.lamps.push(lamp);
      this.beams.push(b);
    }

    // the lit deck, and the light spilling onto the sea round her
    this.deckPool = pool(len * 0.42, B * 0.95, '#EAF2FF');
    this.deckPool.position.set(L0 + len * 0.4, deck + 0.4, 0);
    this.sea = pool(len * 0.75, B * 2.6, '#CFE2F2');
    this.sea.position.set((L0 + L1) / 2, 0.35, 0);
    this.g.add(this.deckPool, this.sea);
    // navigation lights, and the red-white-red of restricted in her ability to manoeuvre
    const bridgeX = L0 + len * 0.72;
    const mast = sprite('#FFF6E0', 0.006);
    mast.position.set(bridgeX, top + 1, 0);
    const port = sprite('#FF3B30', 0.006);
    port.position.set(bridgeX, deck + 8, -B * 1.02);
    const star = sprite('#34E07A', 0.006);
    star.position.set(bridgeX, deck + 8, B * 1.02);
    const stern = sprite('#FFF6E0', 0.005);
    stern.position.set(L0 + 1, deck + 3, 0);
    this.nav.add(mast, port, star, stern);
    (['#FF3B30', '#FFF6E0', '#FF3B30'] as const).forEach((c, i) => {
      const s = sprite(c, 0.006);
      s.position.set(bridgeX - 3, top - 2 - i * 3, 0);
      this.ram.add(s);
    });
    rock.add(this.nav, this.ram);
    this.nav.visible = this.ram.visible = false;
  }

  /** Is she at work (on station, jacked up, laying, piling, surveying)? */
  static working(a: Vessel): boolean {
    return a.working || a.stationary || a.surveying || !!a.tool;
  }

  update(a: Vessel, night: number, t: number): void {
    const k = THREE.MathUtils.smoothstep(night, 0.25, 0.55);

    const work = VesselLights.working(a),
      alongside = !!a.alongside,
      lit = k > 0.01 && (work || alongside);

    this.g.visible = lit;
    this.nav.visible = k > 0.01 && !alongside && !a.anchor;
    this.ram.visible = k > 0.01 && work && !alongside;

    if (!lit) return;
    const f = work ? 1 : 0.55; // in port: working lights, not all of them

    for (const b of this.beams) b.material.uniforms.uA.value = 0.08 * k * f;

    for (const l of this.lamps) l.material.opacity = k * f * (0.9 + 0.1 * Math.sin(t * 13 + l.position.x));
    this.deckPool.material.uniforms.uA.value = 0.32 * k * f;
    this.sea.material.uniforms.uA.value = 0.16 * k * f;
  }
}
