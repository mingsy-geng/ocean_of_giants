// Marine life on screen: every animal of every group (sim/marine.js), drawn as instances of its species' model
// (creatures.js). A group's members keep a formation round it that suits the species (a whale and her calf, a
// loose pod, a tight school, a shoal that mills and balls up when tuna attack it, the fish circling a foundation)
// and swim in real time while the group moves in game time (they also turn, and leap, breach and
// blow, at a natural real-time pace whatever the game's speed; only where they get to runs with the clock). The brief moments at the surface play in real time
// too: blows (a humpback's bushy 3 m cloud, a minke's faint puff), a breach, a fluke-up dive, dolphins leaping,
// flying fish gliding, tuna boiling the water, each with its splash on the sea; large animals just under the
// surface show on the sea as dark shapes.
// Legibility (flagged, like the cables): an animal is drawn at true size up close and enlarged as the camera pulls
// back, so it stays a few pixels long (a porpoise at 3 km is otherwise under a pixel); a group spreads out with it.
import * as THREE from 'three';
import { creatureMaterial } from './creatures';
import { CREATURES } from './bestiary';
import { toon } from '../npr/materials';
import { MAX_SHADE, MAX_SPLASH, type SeaUniforms } from './sea';
import { site } from '../../../game/owf/queries';
import type { SimContext } from '../../../libs/maritime/context';
import type { MarineGroup } from '../../../libs/maritime/components';
import type { Marine } from '../../../libs/maritime/env/marine';
import type { SpeciesDef } from '../../../game/owf/content';
import { entry, found, lookup } from '../../../kernel';
import { BLOW, GAP, LOOK, TURN, type Blow } from './marine-looks';

/** A surface act in progress: a breach, a fluke-up dive, a leap, a glide. */
interface Act {
  type: 'breach' | 'fluke' | 'leap' | 'glide';
  t0: number;
  dur: number;
  splashed?: boolean;
}

/** A member's place in its group's formation (body lengths: x ahead, z to starboard, y down), or round its reef. */
interface Formation {
  ox: number;
  oy: number;
  oz: number;
  sc: number;
  calf?: boolean;
  ring: number;
  ang: number;
  dir: number;
}

interface Member extends Formation {
  idx: number;
  ph: number;
  f: number;
  act: Act | null;
}

interface Kind {
  mesh: THREE.InstancedMesh;
  swim: THREE.InstancedBufferAttribute;
  /** The swim attribute's array (phase, beat, curve, wings per animal). */
  swimData: Float32Array;
  L: number;
  n: number;
  used: number;
  near: boolean;
  vis: boolean;
}

type Pose = [x: number, y: number, z: number, pitch: number, roll: number, wing: number];

const TAU = Math.PI * 2;

const V = new THREE.Vector3(),
  Q = new THREE.Quaternion(),
  SC = new THREE.Vector3(),
  E = new THREE.Euler(0, 0, 0, 'YZX'),
  MX = new THREE.Matrix4();

/** The frame's times and view, as every group is drawn. */
interface FrameTime {
  dt: number;
  t: number;
  cam: THREE.PerspectiveCamera;
  /** Metres per pixel per metre away. */
  mpp1: number;
  underwater: boolean;
}

/** A group as this frame draws it: its look, its eased depth and heading, its enlargement, its formation's frame. */
interface GroupFrame {
  g: MarineGroup;
  S: SpeciesDef;
  look: (typeof LOOK)[keyof typeof LOOK];
  k: Kind;
  at: FrameTime;
  dv: number;
  rise: number;
  turn: number;
  heading: number;
  Lg: number;
  seaD: number;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  fast: number;
  ball: number;
  mill: boolean;
}

/** An animal's place and attitude. */
interface Pose6 {
  x: number;
  y: number;
  z: number;
  h: number;
  pitch: number;
  roll: number;
}

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

let seed = 1;

const rnd = () => {
  seed = (seed * 16807) % 2147483647;

  return seed / 2147483647;
};

export class MarineView {
  private m: Marine;
  private kinds: Record<string, Kind> = {};
  private slots = new Map<string, Member[]>();
  private depthVis = new Map<string, number>();
  private lastLg = new Map<string, number>();
  private lastMpp = new Map<string, number>();
  private headPrev = new Map<string, number>();
  /** The heading drawn: eased in real time toward the way it goes. */
  private headVis = new Map<string, number>();
  private posPrev = new Map<string, { x: number; z: number }>();
  /** group:event -> real time of the last one shown. */
  private lastAct = new Map<string, number>();
  /** The surface moments heard since the last frame, by group (the sim tells them on its bus). */
  private heard = new Map<string, string[]>();
  private spouts: Spouts;
  private splashes: { x: number; z: number; size: number; age: number; life: number }[] = [];
  private shades: number[][] = [];

  constructor(
    private ctx: SimContext,
    scene: THREE.Object3D,
  ) {
    this.m = ctx.marine;
    ctx.events.on('marine.surface', (e) => {
      const list = this.heard.get(e.group) ?? [];

      if (list.length < 6) list.push(e.type);
      this.heard.set(e.group, list);
    });
    const counts: Record<string, number> = {};

    for (const g of this.m.groups()) counts[g.sp] = (counts[g.sp] ?? 0) + this.S(g).n[1];

    for (const [sp, n] of Object.entries(counts)) {
      const c = entry(CREATURES, sp, 'creature model')();
      const geo = c.geo;

      const swimData = new Float32Array(n * 4),
        swim = new THREE.InstancedBufferAttribute(swimData, 4);

      swim.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aSwim', swim);
      const mesh = new THREE.InstancedMesh(geo, creatureMaterial(c.L, c.swim), n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = c.L >= 2; // small fish cast no shadow worth drawing
      mesh.userData.creature = true;
      scene.add(mesh);
      this.kinds[sp] = { mesh, swim, swimData, L: c.L, n, used: 0, near: false, vis: false };
    }

    // members: each group's slots, with a formation offset (in lengths) and its own swim
    for (const g of this.m.groups()) {
      const k = this.kinds[g.sp],
        nMax = this.S(g).n[1],
        list: Member[] = [];

      for (let i = 0; i < nMax; i++)
        list.push({ idx: k.used++, ...this.formation(g, i), ph: rnd() * TAU, f: 0.85 + rnd() * 0.3, act: null });
      this.slots.set(g.id, list);
    }

    this.spouts = new Spouts(scene);
  }

  private S(g: MarineGroup): SpeciesDef {
    return this.ctx.content.species[g.sp];
  }

  // Formation slot i of a group, in body lengths (x ahead, z to starboard, y down), and a size factor.
  private formation(g: MarineGroup, i: number): Formation {
    const S = this.S(g),
      a = rnd() * TAU,
      r = Math.sqrt(rnd());

    const f = (o: Partial<Formation> & { sc: number }): Formation => ({
      ox: 0,
      oy: 0,
      oz: 0,
      ring: 0,
      ang: 0,
      dir: 1,
      ...o,
    });

    switch (S.kind) {
      case 'whale':
        return f(i === 0 ? { ox: 0, oy: 0, oz: 0, sc: 1 } : { ox: -0.3, oy: 0.12, oz: 0.8, sc: 0.42, calf: true });
      case 'pod': {
        const sp = g.sp === 'orca' ? 3 : g.sp === 'dolphin' ? 2 : 3.5;

        return f({
          ox: Math.cos(a) * r * sp * 1.6,
          oy: (rnd() - 0.5) * 0.6,
          oz: Math.sin(a) * r * sp,
          sc: 0.8 + rnd() * 0.3,
        });
      }

      case 'solo':
        return f({ ox: 0, oy: 0, oz: 0, sc: 1 });
      case 'school':
        return f({ ox: (rnd() - 0.5) * 7, oy: (rnd() - 0.5) * 1.6, oz: (rnd() - 0.5) * 4, sc: 0.8 + rnd() * 0.35 });
      case 'shoal': {
        const R = 2.2 * Math.cbrt(S.n[1]);

        const u = rnd() * 2 - 1,
          q = Math.sqrt(1 - u * u) * Math.cbrt(rnd()) * R;

        return f({ ox: Math.cos(a) * q, oy: u * R * 0.35, oz: Math.sin(a) * q, sc: 0.85 + rnd() * 0.3 });
      }

      case 'reef':
        return f({
          ring: 7 + rnd() * 9,
          ang: a,
          oy: 0.5 + rnd() * 5,
          dir: rnd() < 0.8 ? 1 : -1,
          sc: 0.8 + rnd() * 0.5,
        });
      case 'bloom':
        return f({ ox: (rnd() - 0.5) * 90, oy: (rnd() - 0.5) * 20, oz: (rnd() - 0.5) * 90, sc: 0.7 + rnd() * 0.6 });
    }

    return f({ ox: 0, oy: 0, oz: 0, sc: 1 });
  }

  // dt real s; t real time; cam the camera; viewH the viewport's height (px); sea: the sea's uniforms
  update(
    dt: number,
    t: number,
    cam: THREE.PerspectiveCamera,
    viewH: number,
    underwater: boolean,
    sea: SeaUniforms,
  ): void {
    const mpp1 = (2 * Math.tan((cam.fov * Math.PI) / 360)) / viewH; // metres per pixel per metre away

    for (const k of Object.values(this.kinds)) k.near = false;
    this.shades.length = 0;

    for (const g of this.m.groups()) this.drawGroup(g, { dt, t, cam, mpp1, underwater });

    // above the water only what breaks the surface can be seen: a species wholly below it is not drawn at all
    for (const k of Object.values(this.kinds)) {
      k.mesh.visible = underwater || k.near;
      k.mesh.instanceMatrix.needsUpdate = true;
      k.swim.needsUpdate = true;
    }

    this.spouts.update(dt, underwater);

    // the sea: silhouettes and splashes
    for (let i = 0; i < MAX_SHADE; i++) {
      const s = this.shades[i];

      const shade = sea.uShade.value,
        shadeS = sea.uShadeS.value;

      if (s) {
        shade[i].set(s[0], s[1], s[2], s[3]);
        shadeS[i].set(s[4], s[5], s[6], 0);
      } else shadeS[i].set(1, 1, 0, 0);
    }

    for (const s of this.splashes) s.age += dt / s.life;
    this.splashes = this.splashes.filter((s) => s.age < 1).slice(-MAX_SPLASH);
    const spl = sea.uSplash.value;

    for (let i = 0; i < MAX_SPLASH; i++) {
      const s = this.splashes[i];

      if (s) spl[i].set(s.x, s.z, s.age, s.size);
      else spl[i].set(0, 0, 1, 0);
    }
  }

  /** Real-time surface moments from the simulation (heard on the bus), at a natural pace. */
  private surfaceMoments(g: MarineGroup, slots: Member[], t: number): void {
    for (const type of this.heard.get(g.id) ?? []) {
      const key = `${g.id}:${type}`,
        gap = (lookup(GAP, type) ?? 4) * (0.8 + 0.4 * rnd());

      if (t - (this.lastAct.get(key) ?? -1e9) < gap) continue;
      this.lastAct.set(key, t);
      this.event(g, type, slots, t);
    }

    this.heard.delete(g.id);
  }

  /** The depth drawn, eased in real time (at high game speeds a dive would otherwise flicker), and how fast it rises. */
  private easeDepth(g: MarineGroup, dt: number) {
    let dv = this.depthVis.get(g.id) ?? g.depth;
    const dPrev = dv;
    dv += Math.max(-4 * dt, Math.min(4 * dt, g.depth - dv));
    this.depthVis.set(g.id, dv);

    return { dv, rise: dt > 0 ? (dPrev - dv) / dt : 0 };
  }

  /** The heading drawn: the way the group actually goes on screen (at speed its path in a frame sums many of the
   *  simulation's small turns), eased at the species' natural turning rate, so the bodies and the formation swing round
   *  at a believable pace however fast the clock runs (like the blades: real time, not game time); and its turning. */
  private easeHeading(g: MarineGroup, k: Kind, dt: number) {
    const pp = this.posPrev.get(g.id),
      moved = pp ? Math.hypot(g.pos.x - pp.x, g.pos.z - pp.z) : 0;

    this.posPrev.set(g.id, { x: g.pos.x, z: g.pos.z });

    const goal =
      pp && moved > 0.02 * k.L * Math.max(1, dt * 60) && moved < 5000
        ? Math.atan2(-(g.pos.z - pp.z), g.pos.x - pp.x)
        : g.heading;

    let hv = this.headVis.get(g.id) ?? g.heading;

    const dh = Math.atan2(Math.sin(goal - hv), Math.cos(goal - hv)),
      rate = (lookup(TURN, g.sp) ?? 1) * (g.mode === 'flee' || g.mode === 'evade' ? 2 : 1);

    hv += Math.max(-rate * dt, Math.min(rate * dt, dh));
    this.headVis.set(g.id, hv);
    const heading = hv;
    // turning, for the body's curve
    const hp = this.headPrev.get(g.id) ?? heading;

    const turn =
      dt > 0 ? Math.max(-1, Math.min(1, Math.atan2(Math.sin(heading - hp), Math.cos(heading - hp)) / dt)) : 0;

    this.headPrev.set(g.id, heading);

    return { heading, turn };
  }

  /** A group this frame: its members posed, swimming, and its shade on the sea. */
  private drawGroup(g: MarineGroup, at: FrameTime): void {
    const { dt, t, cam, mpp1, underwater } = at,
      S = this.S(g),
      look = entry(LOOK, g.sp, 'swim look'),
      k = this.kinds[g.sp],
      slots = found(this.slots.get(g.id), `the slots of group ${g.id}`);

    const nVis = this.m.visibleN(g);

    this.surfaceMoments(g, slots, t);

    const { dv, rise } = this.easeDepth(g, dt),
      { heading, turn } = this.easeHeading(g, k, dt);

    // enlargement for legibility, by distance to the camera
    const dx = g.pos.x - cam.position.x,
      dz = g.pos.z - cam.position.z,
      dist = Math.hypot(dx, dz, cam.position.y + dv);

    const Lg = Math.min(look.cap, Math.max(1, (look.px * mpp1 * dist) / k.L));
    this.lastLg.set(g.id, Lg);
    this.lastMpp.set(g.id, mpp1 * dist);

    const F: GroupFrame = {
      g,
      S,
      look,
      k,
      at,
      dv,
      rise,
      turn,
      heading,
      Lg,
      seaD: this.ctx.bathy.chartDepth(g.pos.x, g.pos.z),
      fx: Math.cos(heading),
      fz: -Math.sin(heading),
      rx: Math.sin(heading),
      rz: Math.cos(heading),
      fast: g.mode === 'flee' || g.mode === 'evade' || g.mode === 'hunt' ? 1.8 : 1,
      ball: g.mode === 'baitball' ? 0.45 : g.mode === 'scatter' ? 1.8 : 1,
      mill: S.kind === 'shoal' && (g.mode === 'baitball' || g.v < 0.05),
    };

    for (let i = 0; i < slots.length; i++) {
      const m = slots[i];

      if (i >= nVis) k.mesh.setMatrixAt(m.idx, ZERO);
      else this.drawMember(F, m);
    }

    if (
      !underwater &&
      (g.mode === 'baitball' || (g.sp === 'tuna' && g.mode === 'feed')) &&
      this.shades.length < MAX_SHADE
    ) {
      const R = 2.2 * Math.cbrt(S.n[1]) * k.L * Lg * 0.6;
      this.shades.push([g.pos.x, g.pos.z, 1, 0, R, R, 0.45]);
    }
  }

  /** Circling the foundation, near the seabed. */
  private reefPose(F: GroupFrame, m: Member): Pose6 {
    const { g, Lg, seaD } = F,
      { t } = F.at,
      at = site(this.ctx, g.site) ?? g.pos,
      R = m.ring * (1 + 0.25 * (Lg - 1)),
      a = m.ang + t * 0.12 * m.dir * m.f;

    const flee = g.fear ? Math.min(3, 1 + Math.hypot(g.pos.x - at.x, g.pos.z - at.z) / 40) : 1;

    const tx = -Math.sin(a) * m.dir,
      tz = Math.cos(a) * m.dir; // along the circle

    return {
      x: g.pos.x + Math.cos(a) * R * flee,
      y: -(seaD - m.oy * Math.min(2, Lg * 0.6)),
      z: g.pos.z + Math.sin(a) * R * flee,
      h: Math.atan2(-tz, tx),
      pitch: 0,
      roll: 0,
    };
  }

  /** In the group's formation: milling in a shoal or a bait ball, at the surface, a bloom drifting. */
  private swimPose(F: GroupFrame, m: Member, sc: number, spread: number): Pose6 {
    const { g, S, k, dv, rise, fx, fz, rx, rz, ball, mill } = F,
      { t } = F.at;

    let ox = m.ox,
      oz = m.oz,
      oy = m.oy,
      h = F.heading;

    if (mill) {
      // a milling shoal, a bait ball
      const a = t * (g.mode === 'baitball' ? 0.9 : 0.25) * m.f + m.ph,
        c = Math.cos(a),
        s = Math.sin(a);

      [ox, oz] = [ox * c - oz * s, ox * s + oz * c];

      const tx = fx * -oz + rx * ox,
        tz = fz * -oz + rz * ox; // swimming round the ball

      h = Math.atan2(-tz, tx);
    }

    ox *= ball;
    oz *= ball;
    oy *= ball;
    const wob = 0.15 * Math.sin(t * 0.7 * m.f + m.ph);

    const x = g.pos.x + (fx * (ox + wob) + rx * oz) * spread,
      z = g.pos.z + (fz * (ox + wob) + rz * oz) * spread;

    let y = -(dv + oy * spread * 0.5);

    if (S.dive && dv < 1.2) y = -(0.045 * k.L * sc + (m.calf ? 0.2 : 0)) + 0.15 * Math.sin(t * 0.9 + m.ph); // at the surface: back and fin break it

    if (S.surfaceFeeder) y = -0.25 * k.L * sc * 0.1;
    let pitch = Math.max(-0.5, Math.min(0.5, rise * 0.35));

    if (S.kind === 'bloom') {
      y += Math.sin(t * 0.4 + m.ph) * 1.5;
      h = m.ph;
      pitch = 0;
    }

    return { x, y, z, h, pitch, roll: 0 };
  }

  /** One animal: its pose (an act in progress takes it over), its swim, its shade on the sea. */
  private drawMember(F: GroupFrame, m: Member): void {
    const { g, S, look, k, Lg, seaD, fx, fz, fast, turn } = F,
      { dt, t, underwater } = F.at;

    const sc = m.sc * Lg,
      spread = k.L * Lg;

    const pose = S.kind === 'reef' ? this.reefPose(F, m) : this.swimPose(F, m, sc, spread),
      { h } = pose;

    let { x, y, z, pitch, roll } = pose;

    y = Math.max(y, -seaD + 0.4 + 0.06 * k.L * sc);
    // an act in progress (a leap, a breach, a glide) takes over the pose
    let wing = 0.15;

    if (m.act) {
      const A = m.act,
        p = (t - A.t0) / A.dur;

      if (p >= 1) m.act = null;
      else [x, y, z, pitch, roll, wing] = this.pose(A, p, x, y, z, fx, fz, k.L * sc, Lg);
    }

    E.set(roll, h, pitch);
    Q.setFromEuler(E);
    k.mesh.setMatrixAt(m.idx, MX.compose(V.set(x, y, z), Q, SC.set(sc, sc, sc)));

    if (y > -4 - 0.1 * k.L * sc) k.near = true;
    // swim: tail beat (faster when fleeing), the turn's curve, wing spread
    m.ph += dt * TAU * look.hz * m.f * fast;

    const sw = k.swimData,
      o = m.idx * 4;

    sw[o] = m.ph;
    sw[o + 1] = look.amp * (m.act?.type === 'glide' ? 0.2 : 1);
    sw[o + 2] = -turn * 0.8;
    sw[o + 3] = wing;

    // big animals near the surface darken the sea above them
    if (
      !underwater &&
      (S.kind === 'whale' || g.sp === 'basking' || g.sp === 'orca') &&
      -y < 10 &&
      this.shades.length < MAX_SHADE
    ) {
      this.shades.push([x, z, Math.cos(h), Math.sin(h), 0.5 * k.L * sc, 0.13 * k.L * sc, 0.5 * (1 + y / 10)]);
    }
  }

  splash(x: number, z: number, size: number, life = 2.5): void {
    this.splashes.push({ x, z, size, age: 0, life });
  }

  // A surface moment for a group: start the members' acts.
  private event(g: MarineGroup, type: string, slots: Member[], t: number): void {
    const S = this.S(g),
      k = this.kinds[g.sp],
      L = k.L;

    const lead = slots[0];
    const hv = this.headVis.get(g.id) ?? g.heading;
    const head = () => ({ x: g.pos.x + Math.cos(hv) * L * 0.35, z: g.pos.z - Math.sin(hv) * L * 0.35 });

    switch (type) {
      case 'blow': {
        const kind = S.blow;

        if (kind && (this.depthVis.get(g.id) ?? 9) < 2.5) {
          // a blow is what gives a whale away from afar: at least ~24 px tall whatever the zoom
          const p = head(),
            b = entry(BLOW, kind, 'blow'),
            sLeg = Math.max(this.lastLg.get(g.id) ?? 1, (24 * (this.lastMpp.get(g.id) ?? 0)) / b.h);

          this.spouts.emit(p.x, p.z, b, Math.min(sLeg, 12));
        }

        break;
      }

      case 'breach':
        lead.act ??= { type: 'breach', t0: t, dur: 5.5, splashed: false };
        break;
      case 'fluke':
        lead.act ??= { type: 'fluke', t0: t, dur: 4 };
        break;
      case 'leap':
        for (const m of slots)
          if (!m.act && rnd() < 0.3) m.act = { type: 'leap', t0: t + rnd() * 0.8, dur: 1.3, splashed: false };
        break;
      case 'glide':
        for (const m of slots)
          if (!m.act && rnd() < 0.7)
            m.act = { type: 'glide', t0: t + rnd() * 0.5, dur: 2 + rnd() * 1.2, splashed: false };
        break;
      case 'boil':
        for (let i = 0; i < 3; i++)
          this.splash(g.pos.x + (rnd() - 0.5) * 40, g.pos.z + (rnd() - 0.5) * 40, 5 + rnd() * 6, 1.5);
        break;
      case 'splash':
        this.splash(g.pos.x + (rnd() - 0.5) * 30, g.pos.z + (rnd() - 0.5) * 30, 8 + rnd() * 6, 2);
        break;
    }
  }

  // The pose during an act at progress p (0..1): position, pitch, roll and wing spread.
  private pose(
    A: Act,
    p: number,
    x: number,
    y: number,
    z: number,
    fx: number,
    fz: number,
    len: number,
    Lg: number,
  ): Pose {
    if (p < 0) return [x, y, z, 0, 0, 0.15];

    switch (A.type) {
      case 'breach': {
        // up out of the water, over on its side, and down
        const up = p < 0.42 ? p / 0.42 : 1 - (p - 0.42) / 0.58;

        const yy =
          -8 +
          (8 + len * 0.45) *
            Math.sin((Math.min(1, p / 0.42) * Math.PI) / 2) *
            (p < 0.42 ? 1 : Math.max(0, 1 - (p - 0.42) / 0.3));

        const pitch = p < 0.42 ? 1.25 : 1.25 * Math.max(-0.3, 1 - (p - 0.42) / 0.25);
        const roll = Math.min(1.4, p * 3);

        if (p > 0.55 && !A.splashed) {
          A.splashed = true;
          this.splash(x, z, len * 1.2, 3.5);
        }

        return [x + fx * up * len * 0.2, yy, z + fz * up * len * 0.2, pitch, roll, 0.15];
      }

      case 'fluke': {
        // a deep dive: nose down, the tail up out of the water
        const pitch = -1.25 * Math.sin((Math.min(1, p * 1.3) * Math.PI) / 2);
        const yy = -0.3 - len * 0.5 * Math.sin(pitch * -1) * Math.min(1, p * 1.5) + (p > 0.6 ? -(p - 0.6) * 12 : 0);

        return [x, yy + len * 0.08, z, pitch, 0, 0.15];
      }

      case 'leap': {
        const arc = Math.sin(Math.PI * p),
          yy = -0.8 + 3.2 * Math.min(Lg, 3) * arc;

        if (p > 0.93 && !A.splashed) {
          A.splashed = true;
          this.splash(x + fx * len * 2, z + fz * len * 2, 2.5 * Math.min(Lg, 4), 1.4);
        }

        return [x + fx * len * 2.2 * p, yy, z + fz * len * 2.2 * p, 0.95 * Math.cos(Math.PI * p), 0, 0.15];
      }

      case 'glide': {
        // launch, glide a metre or so up with the wings spread, drop in
        const rise = Math.min(1, p / 0.12),
          fall = Math.max(0, (p - 0.88) / 0.12);

        const yy = -0.3 + (1.3 * Math.min(Lg, 6) + 0.2 * Math.sin(p * 9)) * rise * (1 - fall);

        if (p > 0.95 && !A.splashed) {
          A.splashed = true;
          this.splash(x + fx * 45 * Lg * 0.3, z + fz * 45 * Lg * 0.3, 1.2 * Math.min(Lg, 6), 1);
        }

        const d = 45 * Math.min(Lg, 6) * 0.3 * p;

        return [x + fx * d, yy, z + fz * d, 0.05, 0.1 * Math.sin(p * 11), rise * (1 - fall)];
      }
    }

    return [x, y, z, 0, 0, 0.15];
  }

  // Out of the sea's reflection (the pipeline's mirrored pass): only the spray of the blows reflects.
  reflecting(on: boolean): void {
    for (const k of Object.values(this.kinds)) {
      if (on) {
        k.vis = k.mesh.visible;
        k.mesh.visible = false;
      } else k.mesh.visible = k.vis;
    }
  }

  // The group whose animals are nearest a point (for a tooltip).
  pick(x: number, z: number, r: number): MarineGroup | null {
    return this.m.near(x, z, r);
  }
}

// Whale blows: puffs of spray that rise, spread and fade (a few toon spheres each).
interface Puff {
  i: number;
  x: number;
  z: number;
  hf: number;
  h: number;
  w: number;
  age: number;
  life: number;
  dx: number;
  dz: number;
}

class Spouts {
  private n = 180;
  private mesh: THREE.InstancedMesh;
  private puffs: Puff[] = [];
  private next = 0;
  constructor(scene: THREE.Object3D) {
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), toon('#F4F7F7'), this.n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < this.n; i++) this.mesh.setMatrixAt(i, ZERO);
    scene.add(this.mesh);
  }

  // A blow: a column of spray that appears in a moment, billows (wider at the top: a humpback's is bushy, a V),
  // drifts and thins away.
  emit(x: number, z: number, b: Blow, s = 1): void {
    for (let i = 0; i < b.n; i++) {
      const hf = (i + 0.5) / b.n,
        a = rnd() * Math.PI * 2,
        spread = b.w * s * (0.15 + 0.6 * hf) * rnd();

      this.puffs.push({
        i: this.next,
        x: x + Math.cos(a) * spread,
        z: z + Math.sin(a) * spread,
        hf,
        h: b.h * s,
        w: b.w * s * (0.35 + 0.65 * hf) * (0.7 + 0.5 * rnd()),
        age: -hf * 0.08,
        life: 1.8 + rnd() * 1.0,
        dx: (rnd() - 0.5) * b.w * s,
        dz: (rnd() - 0.5) * b.w * s,
      });
      this.next = (this.next + 1) % this.n;
    }
  }

  update(dt: number, underwater: boolean): void {
    this.mesh.visible = !underwater;

    for (const p of this.puffs) {
      p.age += dt / p.life;
      const a = Math.max(0, p.age);

      if (p.age >= 1) {
        this.mesh.setMatrixAt(p.i, ZERO);
        continue;
      }

      const y = p.h * p.hf * (0.75 + 0.35 * Math.pow(a, 0.4)),
        r = p.w * (0.45 + 0.55 * Math.pow(a, 0.3)) * (1 - a * a) * (p.age < 0 ? 0 : 1);

      this.mesh.setMatrixAt(
        p.i,
        MX.compose(V.set(p.x + p.dx * a, y + 0.3, p.z + p.dz * a), Q.identity(), SC.set(r, r * 0.75, r)),
      );
    }

    this.puffs = this.puffs.filter((p) => p.age < 1);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
