// The sea's sound (on the ambience channel of the mixer, engine.ts): Web Audio, no middleware. Its own set
// (content audio.json, in audio/p02/) and the shared beds and one-shots (audio/ambience/). Starts on the first
// click or key; M mutes.
//
// The listener is the view's centre: sounds are placed by their distance from it and panned by where they sit
// across the screen; pulling the camera back quietens the detail (the sea keeps its bed).
//   above water  the sea's waves, wind and rain by the weather (the shared 'sea' mixes); near the port the quay; near a
//                town its distant murmur and the halyards of its harbour, gulls, and the church bell now and then
//                by day; at the island its seabirds. On every beach (the mainland's but the quay, the island's)
//                the surf, calm to rough by Hs, and each wave breaking or lapping on the surf's period.
//   vessels      the few nearest under way: an engine (a crew boat's own) and her bow wash, by speed; anchoring:
//                the chain running out when she lets go, the windlass while she heaves in.
//   piling       each hammer blow (the piling view's strike) as a clang, late by the sound's travel through air;
//                the bubble curtain boiling while its compressors run.
//   underwater   the surface muffled to a murmur (low-passed), the underwater bed, ships' propellers, the curtain's
//                fizz, and each blow as a pulse at its level where the listener is (noise.ts, 15 log r plus
//                absorption): outside a curtain it arrives cut by the curtain's dB and low-passed, as bubbles damp
//                the highs most. Marine life calls from the animals near the view: humpbacks, orcas, dolphins,
//                porpoises (their real clicks are ultrasonic: made audible, flagged), seals, and cod grunting on the
//                foundations' reefs.
// It reads the game through the queries each frame (the listener frame says where the view is).
import { VESSEL, piling, selAt, turbineSites } from '../../game/owf/queries';
import type { AnchorState, P2, Vessel } from '../../libs/maritime/components';
import type { NoiseNow, SimContext } from '../../libs/maritime/context';
import type { MapGeometry, SoundDef, SoundPack } from '../../game/owf/content';
import { clamp, lookup, smoothstep } from '../../kernel';

const QUAY_SEG = 6; // the coastline's segment along the quay: a wall, no surf

/** Where the listener is: the view's centre and reach, the camera's right on the sea, and the conditions. */
/** Where a point sits for the listener: its distance (m), a level (near 1, far 0) and a pan (-1 left, 1 right). */
export interface Placed {
  d: number;
  att: number;
  pan: number;
}

export interface Listener {
  focus: P2;
  dist: number;
  right: P2;
  underwater: boolean;
  night: number;
  hs: number;
  u10: number;
  rain: number;
}

/** The island's sand ring (render/views/shore.ts), for the surf there. */
export interface IsleSand {
  r0: number;
  r1: number;
}

/** What a loop or one-shot is played through. */
export interface SoundHost {
  readonly ctx: AudioContext;
  buffer(name: string): AudioBuffer | null;
}

// The beach nearest a point: the mainland's (the coastline's seaward edges but the quay) or the island's sand.
export function nearestBeach(
  map: MapGeometry,
  sand: IsleSand,
  x: number,
  z: number,
): { d: number; x: number; z: number; isle: boolean } {
  const C = map.coast;
  let best = { d: Infinity, x, z, isle: false };

  for (let i = 0; i < C.length - 3; i++) {
    if (i === QUAY_SEG) continue;

    const a = C[i],
      b = C[i + 1],
      dx = b.x - a.x,
      dz = b.z - a.z;

    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));

    const px = a.x + t * dx,
      pz = a.z + t * dz,
      d = Math.hypot(x - px, z - pz);

    if (d < best.d) best = { d, x: px, z: pz, isle: false };
  }

  const I = map.island,
    r = Math.hypot(x - I.x, z - I.z) || 1,
    ri = (sand.r0 + sand.r1) / 2,
    di = Math.abs(r - ri);

  if (di < best.d) best = { d: di, x: I.x + ((x - I.x) * ri) / r, z: I.z + ((z - I.z) * ri) / r, isle: true };

  return best;
}

const SHARED_SHOTS = { gull: 3, horn: 3, clank: 3, oystercatcher: 3 } satisfies Record<string, number>;

export const db = (x: number): number => Math.pow(10, x / 20);

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

// A looping stem: source -> gain -> pan -> its bus. Starts when its buffer has loaded; eases to each new setting.
export class Loop {
  private src: AudioBufferSourceNode | null = null;
  private g: GainNode;
  private p: StereoPannerNode;
  private level = 0;
  constructor(
    private eng: SoundHost,
    private name: string,
    bus: AudioNode,
  ) {
    const c = eng.ctx;
    this.g = c.createGain();
    this.g.gain.value = 0;
    this.p = c.createStereoPanner();
    this.g.connect(this.p).connect(bus);
  }
  set(gain: number, pan = 0, rate = 1): void {
    const e = this.eng,
      t = e.ctx.currentTime;

    if (!this.src && gain > 1e-4) {
      const buf = e.buffer(this.name);

      if (buf) {
        this.src = e.ctx.createBufferSource();
        this.src.buffer = buf;
        this.src.loop = true;
        this.src.connect(this.g);
        this.src.start(0, Math.random() * buf.duration);
      }
    }

    if (Math.abs(gain - this.level) > 1e-4) this.g.gain.setTargetAtTime(gain, t, 0.3);
    this.level = gain;
    this.p.pan.setTargetAtTime(clamp(pan, -0.9, 0.9), t, 0.2);

    if (this.src) this.src.playbackRate.setTargetAtTime(rate, t, 0.5);
  }
}

type Loops = Record<
  | 'seaCalm'
  | 'seaRough'
  | 'seaStorm'
  | 'windCalm'
  | 'windRough'
  | 'windStorm'
  | 'rain'
  | 'quayWater'
  | 'quayMoor'
  | 'quayHum'
  | 'town'
  | 'boats'
  | 'surf'
  | 'surfRough'
  | 'coastWind'
  | 'isleShore'
  | 'isleRough'
  | 'isleBirds'
  | 'curtain'
  | 'uwBed'
  | 'uwCurtain',
  Loop
>;

interface Voice {
  eng: Loop;
  ctv: Loop;
  wash: Loop;
  prop: Loop;
  id: string | null;
  seen?: boolean;
}

export class SoundScape implements SoundHost {
  ready = false;
  ctx!: AudioContext;
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Set<string>();
  private shots: Record<string, { dir: string; n: number }> = {};
  private anchors = new Map<string, AnchorState | null>();
  private timers: Record<string, number> = {};
  private master!: GainNode;
  private surfLP!: BiquadFilterNode;
  private surf!: GainNode;
  private under!: GainNode;
  private pulseLP!: BiquadFilterNode;
  private layers: Record<string, SoundDef> = {};
  private loops!: Loops;
  private voices: Voice[] = [];
  private windlass: { loop: Loop; id: string | null }[] = [];

  /** The sound folders, from the packs' assets. */
  private dir: { p02: string; shared: string; v03: string };

  constructor(
    private data: SoundPack,
    private sand: IsleSand,
    files: { p02: string; ambience: string; v03: string },
  ) {
    this.dir = { p02: `${files.p02}/`, shared: `${files.ambience}/`, v03: `${files.v03}/` };
  }

  /** Started by the audio engine on the first user gesture, into its ambience channel. */
  start(c: AudioContext, out: AudioNode): void {
    if (this.ready) return;
    this.ctx = c;
    this.master = c.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(out);
    // the surface bus goes through a low-pass: open above water, a muffled murmur below
    this.surfLP = c.createBiquadFilter();
    this.surfLP.type = 'lowpass';
    this.surfLP.frequency.value = 20000;
    this.surfLP.Q.value = 0.5;
    this.surf = c.createGain();
    this.surf.connect(this.surfLP).connect(this.master);
    this.under = c.createGain();
    this.under.gain.value = 0;
    this.under.connect(this.master);
    // the piling pulse underwater has its own low-pass: the bubble curtain between the pile and the listener
    this.pulseLP = c.createBiquadFilter();
    this.pulseLP.type = 'lowpass';
    this.pulseLP.frequency.value = 3000;
    this.pulseLP.connect(this.under);

    for (const [k, v] of Object.entries(this.data.oneshots ?? {}))
      this.shots[k] = { dir: this.dir.p02, n: v.takes?.length ?? 0 };
    this.layers = this.data.layers ?? {};

    for (const [k, n] of Object.entries(SHARED_SHOTS)) this.shots[k] = { dir: this.dir.shared, n };

    for (const k of ['wave-break', 'wave-lap']) this.shots[k] = { dir: this.dir.v03, n: 3 };
    const L = (name: string, bus: AudioNode = this.surf) => new Loop(this, name, bus);
    this.loops = {
      seaCalm: L('sea-waves-calm'),
      seaRough: L('sea-waves-rough'),
      seaStorm: L('sea-waves-storm'),
      windCalm: L('sea-wind-calm'),
      windRough: L('sea-wind-rough'),
      windStorm: L('sea-wind-storm'),
      rain: L('sea-rain-tropical'),
      quayWater: L('quay-water-calm'),
      quayMoor: L('quay-moorings'),
      quayHum: L('quay-hum'),
      town: L('town-murmur'),
      boats: L('town-halyards'),
      surf: L('landfall-surf-calm'),
      surfRough: L('landfall-surf-rough'),
      coastWind: L('coast-wind-light'),
      isleShore: L('island-shore-calm'),
      isleRough: L('island-shore-rough'),
      isleBirds: L('island-seabirds'),
      curtain: L('curtain-surface'),
      uwBed: L('underwater-bed', this.under),
      uwCurtain: L('underwater-curtain', this.under),
    };
    // a few voices for the vessels nearest the view: engine, crew-boat engine, bow wash; and propellers underwater
    this.voices = [0, 1, 2, 3].map(() => ({
      eng: L('ship-engine'),
      ctv: L('ctv-engine'),
      wash: L('bow-wash'),
      prop: L('underwater-ship', this.under),
      id: null,
    }));
    this.windlass = [0, 1].map(() => ({ loop: L('windlass'), id: null }));
    this.ready = true;
  }

  /** The decoded buffer of a stem or a one-shot take, or null while it loads (it starts loading on the first ask). */
  buffer(name: string): AudioBuffer | null {
    const b = this.buffers.get(name);

    if (b) return b;

    if (!this.loading.has(name)) {
      this.loading.add(name);

      const m = /^(.*)-(\d+)$/.exec(name),
        shot = m && this.shots[m[1]];

      const dir = shot ? shot.dir : lookup(this.layers, name) ? this.dir.p02 : this.dir.shared;
      void this.fetchBuffer(name, `${dir}${name}.ogg`);
    }

    return null;
  }

  /** Fetch and decode a sound into the buffers; a missing one is noted and stays silent. */
  private async fetchBuffer(name: string, url: string): Promise<void> {
    try {
      const r = await fetch(url);

      if (!r.ok) throw new Error(String(r.status));
      this.buffers.set(name, await this.ctx.decodeAudioData(await r.arrayBuffer()));
    } catch (e) {
      console.warn('[audio] missing', name, e instanceof Error ? e.message : e);
    }
  }

  /** A random take of a one-shot: gain (linear), pan, delay (s), bus, playback rate. */
  shot(
    name: string,
    {
      gain = 1,
      pan = 0,
      delay = 0,
      bus = this.surf,
      rate = 1,
    }: { gain?: number; pan?: number; delay?: number; bus?: AudioNode; rate?: number } = {},
  ): void {
    const s = this.shots[name];

    if (!s || gain < 1e-3) return;

    const take = `${name}-${1 + Math.floor(Math.random() * s.n)}`,
      buf = this.buffer(take);

    if (!buf) {
      for (let i = 1; i <= s.n; i++) this.buffer(`${name}-${i}`); // warm the rest

      return;
    }

    const c = this.ctx,
      src = c.createBufferSource(),
      g = c.createGain(),
      p = c.createStereoPanner();

    src.buffer = buf;
    src.playbackRate.value = rate;
    g.gain.value = gain;
    p.pan.value = clamp(pan, -0.9, 0.9);
    src.connect(g).connect(p).connect(bus);
    src.start(c.currentTime + delay);
  }

  /** Where a point sits for the listener: its distance from the view's centre, a level (near 1, far 0) and a pan. */
  place(x: number, z: number, v: Listener, ref = 1): Placed {
    const dx = x - v.focus.x,
      dz = z - v.focus.z,
      d = Math.hypot(dx, dz);

    const r0 = Math.max(120, v.dist * 0.3) * ref;

    return { d, att: 1 / (1 + (d / r0) ** 2), pan: (dx * v.right.x + dz * v.right.z) / Math.max(200, v.dist * 0.7) };
  }

  /** Fire fn at random intervals between lo and hi seconds. */
  private every(key: string, lo: number, hi: number, dt: number, fn: () => void): void {
    this.timers[key] = (this.timers[key] ?? rnd(lo, hi)) - dt;

    if (this.timers[key] <= 0) {
      this.timers[key] = rnd(lo, hi);
      fn();
    }
  }

  update(dt: number, v: Listener, g: SimContext): void {
    if (!this.ready || this.ctx.state !== 'running') return;

    const t = this.ctx.currentTime,
      U = v.underwater,
      L = this.loops,
      map = g.map;

    const zoom = 1 - 0.7 * smoothstep(3000, 20000, v.dist); // detail fades as the camera pulls back
    this.surf.gain.setTargetAtTime(U ? 0.3 : 1, t, 0.3);
    this.surfLP.frequency.setTargetAtTime(U ? 380 : 20000, t, 0.3);
    this.under.gain.setTargetAtTime(U ? 1 : 0, t, 0.3);

    // the sea by the weather: calm -> rough -> storm on Hs, wind on the 10 m wind
    const hs = v.hs,
      rough = smoothstep(0.8, 3, hs) * (1 - smoothstep(4.5, 7, hs)),
      storm = smoothstep(4.5, 7, hs),
      calm = 1 - Math.max(rough, storm);

    const w10 = v.u10,
      wr = smoothstep(7, 14, w10) * (1 - smoothstep(18, 24, w10)),
      ws = smoothstep(18, 24, w10),
      wc = 1 - Math.max(wr, ws);

    L.seaCalm.set(db(-6) * calm);
    L.seaRough.set(db(-3) * rough);
    L.seaStorm.set(storm);
    L.windCalm.set(db(-10) * wc);
    L.windRough.set(db(-6) * wr);
    L.windStorm.set(db(-2) * ws);
    L.rain.set(db(-4) * v.rain); // the storm's rain (rain.ts), by its intensity

    // places, by how close the view's centre is
    const near = (p: P2, r0: number, r1: number) =>
      (1 - smoothstep(r0, r1, Math.hypot(p.x - v.focus.x, p.z - v.focus.z))) * zoom;

    const port = map.portToWorld(20, -150),
      qy = near(port, 600, 2200);

    L.quayWater.set(db(-7) * qy);
    L.quayMoor.set(db(-9) * qy);
    L.quayHum.set(db(-12) * qy);

    // the towns: the mainland's along the coast (the nearest of points along its spans), the island's village
    let town = 0,
      church: P2 | null = null;

    for (const lx of [-3300, -2600, -1900, -1200, 1100, 1700, 2200, 3100, 3700]) {
      const c0 = map.coastAt(lx),
        p = map.portToWorld(lx, c0.lz - 330),
        w = near(p, 500, 1800);

      if (w > town) {
        town = w;
        church = p;
      }
    }

    const isle = near(map.island, 700, 2000);

    if (isle > town) {
      town = isle;
      church = map.island;
    }

    const day = 1 - v.night;
    L.town.set(db(-10) * town * (0.45 + 0.55 * day));
    L.boats.set(db(-12) * Math.max(town, qy * 0.6));
    const lf = near(map.landfall, 500, 1600);

    // the surf on the nearest beach: calm to rough by Hs, placed where the beach is; a wave breaking (or lapping, in
    // a calm) on each of the surf's periods
    const bch = nearestBeach(map, this.sand, v.focus.x, v.focus.z),
      sw = (1 - smoothstep(150, 1500, bch.d)) * zoom,
      bq = this.place(bch.x, bch.z, v, 2);

    const sRough = smoothstep(0.6, 2.2, hs),
      sCalm = 1 - sRough,
      ms = bch.isle ? 0 : sw,
      is = bch.isle ? sw : 0;

    L.surf.set(db(-8) * ms * sCalm, bq.pan);
    L.surfRough.set(db(-6) * ms * sRough, bq.pan);
    L.isleShore.set(db(-8) * is * sCalm, bq.pan);
    L.isleRough.set(db(-6) * is * sRough, bq.pan);
    L.coastWind.set(db(-12) * Math.max(sw, isle));
    L.isleBirds.set(db(-14) * isle * day);
    const period = 7 + 1.6 * hs;

    if (!U && sw > 0.15)
      this.every('wave', period * 0.55, period * 1.25, dt, () =>
        this.shot(hs > 0.9 ? 'wave-break' : 'wave-lap', {
          gain: db(hs > 0.9 ? -9 : -11) * sw * (0.7 + 0.3 * Math.random()),
          pan: bq.pan + rnd(-0.25, 0.25),
          rate: rnd(0.93, 1.06),
        }),
      );

    if (!U) {
      if (town > 0.25 && day > 0.5 && church)
        this.every('bell', 90, 200, dt, () => {
          const q = this.place(church.x, church.z, v, 3);
          this.shot('church-bell', { gain: db(-8) * q.att * town, pan: q.pan });
        });

      if (Math.max(town, qy, isle) * day > 0.2)
        this.every('gull', 5, 16, dt, () =>
          this.shot('gull', { gain: db(-10) * Math.max(town, qy, isle), pan: rnd(-0.7, 0.7), rate: rnd(0.92, 1.08) }),
        );

      if (qy > 0.3)
        this.every('clank', 6, 20, dt, () => this.shot('clank', { gain: db(-14) * qy, pan: rnd(-0.6, 0.6) }));

      if (qy > 0.2)
        this.every('horn', 70, 180, dt, () => this.shot('horn', { gain: db(-12) * qy, pan: rnd(-0.5, 0.5) }));

      if (Math.max(lf, isle) * day > 0.3)
        this.every('oyc', 12, 40, dt, () =>
          this.shot('oystercatcher', { gain: db(-14) * Math.max(lf, isle), pan: rnd(-0.7, 0.7) }),
        );
    }

    this.vessels(v, g);
    this.piling(v, g);
    L.uwBed.set(U ? db(-4) : 0);

    if (U) this.life(dt, v, g);
  }

  /** The vessels nearest the view: engines and bow wash by speed; propellers underwater; anchoring. */
  private vessels(v: Listener, g: SimContext): void {
    const ag = g.store.all(VESSEL),
      K = g.K;

    const moving = ag
      .filter((a) => a.v * K > 0.3 && !a.alongside)
      .map((a) => ({ a, q: this.place(a.pos.x, a.pos.z, v) }))
      .filter((o) => o.q.att > 0.01)
      .sort((x, y) => y.q.att - x.q.att)
      .slice(0, this.voices.length);

    const free = this.voices.filter((s) => !moving.some((o) => o.a.id === s.id));

    for (const o of moving) {
      let s = this.voices.find((x) => x.id === o.a.id);

      if (!s) {
        s = free.shift();

        if (!s) continue;
        s.id = o.a.id;
      }

      s.seen = true;

      const kn = (o.a.v * K) / 0.5144,
        sp = clamp(kn / 12, 0, 1.3),
        gain = o.q.att;

      const ctv = o.a.kind === 'ctv';
      s.eng.set(ctv ? 0 : db(-8) * gain * (0.5 + 0.5 * sp), o.q.pan, 0.85 + 0.2 * sp);
      s.ctv.set(ctv ? db(-9) * gain * (0.4 + 0.6 * sp) : 0, o.q.pan, 0.9 + 0.15 * sp);
      s.wash.set(db(-9) * gain * smoothstep(0.2, 1, sp), o.q.pan, 0.9 + 0.2 * sp);
      const qu = this.place(o.a.pos.x, o.a.pos.z, v, 3); // sound carries further underwater
      s.prop.set(v.underwater ? db(-8) * qu.att * (0.4 + 0.6 * sp) : 0, qu.pan, 0.9 + 0.2 * sp);
    }

    for (const s of this.voices) {
      if (!s.seen) {
        s.id = null;

        for (const l of [s.eng, s.ctv, s.wash, s.prop]) l.set(0);
      }

      s.seen = false;
    }

    // anchoring: the chain running out on letting go; the windlass while she heaves in
    const weighing: Vessel[] = [];

    for (const a of ag) {
      const an = a.anchor,
        was = this.anchors.get(a.id);

      if (an && an !== was && an.phase === 'letgo') {
        const q = this.place(a.pos.x, a.pos.z, v);
        this.shot('chain-letgo', { gain: (v.underwater ? db(-10) : db(-3)) * q.att, pan: q.pan });
      }

      this.anchors.set(a.id, an ?? null);

      if (an?.phase === 'weigh') weighing.push(a);
    }

    this.windlass.forEach((w, i) => {
      const a = weighing[i];

      if (!a) {
        w.loop.set(0);

        return;
      }

      const q = this.place(a.pos.x, a.pos.z, v);
      w.loop.set(db(-6) * q.att, q.pan);
    });
  }

  /** Piling: the curtain's roar or fizz while the air runs; strikes arrive through strike(). */
  private piling(v: Listener, g: SimContext): void {
    const h = piling(g).hoses.find((x) => x.air > 0),
      L = this.loops;

    if (!h?.air) {
      L.curtain.set(0);
      L.uwCurtain.set(0);

      return;
    }

    const q = this.place(h.x, h.z, v, 1.5),
      air = h.air;

    L.curtain.set(v.underwater ? 0 : db(-8) * q.att * air, q.pan);
    const qu = this.place(h.x, h.z, v, 3);
    L.uwCurtain.set(v.underwater ? db(-6) * qu.att * air : 0, qu.pan);
  }

  /** One hammer blow (from the piling view, in step with the drawing). */
  strike(src: NoiseNow, v: Listener, g: SimContext): void {
    if (!this.ready || this.ctx.state !== 'running') return;

    const q = this.place(src.x, src.z, v, 2),
      K = g.K,
      e = db(src.sel750 - 178); // soft start: quieter blows

    if (!v.underwater) {
      this.shot('pile-strike', {
        gain: db(-2) * q.att * e,
        pan: q.pan,
        delay: Math.min(3, (q.d * K) / 340),
        rate: rnd(0.95, 1.05),
      });

      return;
    }

    // underwater: the level where the listener is (real metres), and the curtain between if the listener is outside it
    const r = q.d * K,
      sel = selAt(src, r),
      h = piling(g).hoses.find((x) => x.air > 0);

    const ring = h ? Math.max(...h.rings.map((x) => x.r)) : 0,
      outside = r > ring * K * 0.9 && src.mit > 0;

    const gain = db(clamp((sel - 176) * 0.9, -45, 4));
    const cut = outside ? clamp(3200 * Math.pow(10, -src.mit / 14), 180, 3200) : 3200; // 15 dB DBBC: ~270 Hz
    this.pulseLP.frequency.setTargetAtTime(cut, this.ctx.currentTime, 0.05);
    this.shot('pile-pulse', {
      gain,
      pan: q.pan,
      delay: Math.min(2, r / 1500),
      bus: this.pulseLP,
      rate: rnd(0.95, 1.05),
    });
  }

  /** Marine life calls, underwater, from animals near the view (and cod on the reefs). */
  private life(dt: number, v: Listener, g: SimContext): void {
    const S = {
      humpback: ['humpback', 18, 40, 4],
      minke: ['humpback', 30, 70, 3],
      orca: ['orca', 7, 18, 2],
      dolphin: ['dolphin', 4, 11, 1.5],
      porpoise: ['porpoise', 5, 14, 1],
      seal: ['seal', 10, 26, 1],
    } satisfies Record<string, [string, number, number, number]>;

    const groups = g.marine.groups();

    for (const [sp, [shot, lo, hi, ref]] of Object.entries(S)) {
      let bq: { att: number; pan: number } | null = null;

      for (const m of groups)
        if (m.sp === sp) {
          const q = this.place(m.pos.x, m.pos.z, v, ref);

          if (!bq || q.att > bq.att) bq = q;
        }

      if (!bq || bq.att < 0.03) continue;
      const q = bq;
      this.every(`call-${sp}`, lo, hi, dt, () =>
        this.shot(shot, {
          gain: db(-6) * q.att,
          pan: q.pan,
          bus: this.under,
          rate: sp === 'minke' ? 1.25 : rnd(0.94, 1.06),
        }),
      );
    }

    // cod grunting on the nearest foundation's reef (a pile in the water), when close
    let sq: { att: number; pan: number } | null = null;

    for (const s of turbineSites(g))
      if (s.found >= 1) {
        const q = this.place(s.x, s.z, v);

        if (!sq || q.att > sq.att) sq = q;
      }

    if (sq && sq.att > 0.2) {
      const q = sq;
      this.every('cod', 4, 12, dt, () =>
        this.shot('cod-grunt', { gain: db(-10) * q.att, pan: q.pan, bus: this.under }),
      );
    }
  }
}
