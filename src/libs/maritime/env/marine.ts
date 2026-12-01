// Marine life as groups (a whale, an orca pod, a school of tuna, a shoal of mackerel, the fish on a foundation...) that
// roam, dive and surface, hunt and flee, and react to what people do at sea:
//   piling noise  a group that hears a strike above its species' disturbance level flees, then keeps away while the
//                 piling lasts and some hours after; a deterrent (ADD) clears porpoises, seals and minke whales first;
//                 every strike adds to the group's noise dose, and a dose past its hearing group's onset is a TTS or
//                 PTS hearing injury, counted (noise.ts)
//   vessels       porpoises, seals, whales and shoals turn away from a vessel under way; dolphins ride her bow wave;
//                 flying fish take off ahead of her
//   structures    foundations and their scour rock are reefs: pouting and cod live on each (arriving over days),
//                 seals and porpoises forage round them, mackerel drift toward them
//   each other    orcas hunt tuna and seals; tuna drive mackerel into bait balls
// Positions are drawn metres, depths true metres, speeds real (m/s, / K on screen). Species come from content; the
// groups are MARINE components; the random stream is 'marine' (seed x 977 + 13). The view plays the brief
// surface moments (blows, breaches, leaps, glides, boils) from each group's `events`.
import type { SpeciesDef } from '../schemas';
import type { NoiseNow, SimContext } from '../context';
import { MARINE, MARINE_BOOKS, SITE, VESSEL, type MarineGroup, type P2, type Site } from '../components';
import { selAt, HEARING, ADD_RANGE, energy, dB } from './noise';
import { entry, found, lookup, wrapAngle } from '../../../kernel';

const TAU = Math.PI * 2;

/** One species in the HUD's census: its animals, how many are disturbed now, and its hearing injuries so far. */
export interface SpeciesCensus {
  label: string;
  n: number;
  disturbed: number;
  tts: number;
  pts: number;
}

const STEP = 10; // s: the longest substep

const REEF_DAYS = 2; // a new foundation's fish arrive over two days

/** A heading (rad) and a speed (m/s). */
type Course = [heading: number, speed: number];

/** The heading from a group toward a point. */
const toward = (g: MarineGroup, p: P2): number => Math.atan2(-(p.z - g.pos.z), p.x - g.pos.x);

/** How far a point is from a group. */
const distTo = (g: MarineGroup, p: P2): number => Math.hypot(p.x - g.pos.x, p.z - g.pos.z);

export class Marine {
  /** The most steps a substep takes (fewer at a year's pace, where the animals are scenery). */
  maxSteps = 30;

  constructor(private readonly ctx: SimContext) {}

  private get rand() {
    return this.ctx.rng('marine').next;
  }
  private r(a: number, b: number): number {
    return a + (b - a) * this.rand();
  }
  private ri([a, b]: [number, number]): number {
    return Math.floor(this.r(a, b + 1));
  }
  species(g: MarineGroup): SpeciesDef {
    return this.ctx.content.species[g.sp];
  }
  groups(): readonly MarineGroup[] {
    return this.ctx.store.all(MARINE);
  }
  private get K(): number {
    return this.ctx.K;
  }

  /** The groups at the start: each species' groups, then a reef on every foundation site and both substations. */
  spawnAll(): void {
    const B = this.ctx.store.resource(MARINE_BOOKS);

    for (const [sp, S] of Object.entries(this.ctx.content.species)) {
      B.harm[sp] = { tts: 0, pts: 0 };

      if (S.kind === 'reef') continue;

      for (let i = 0; i < (S.groups ?? 0); i++) this.spawn(sp);
    }

    for (const s of this.ctx.store.all(SITE)) if (!s.station) this.spawn('reef', { site: s });

    for (const st of this.ctx.store.all(SITE)) if (st.station) this.spawn('reef', { site: st, jacket: true });
  }

  /** A point of water at least `minDepth` deep, near (cx, cz) within `rad` (drawn m). */
  waterNear(cx: number, cz: number, rad: number, minDepth: number): P2 {
    for (let k = 0; k < 200; k++) {
      const a = this.r(0, TAU),
        d = rad * Math.sqrt(this.rand());

      const x = cx + Math.cos(a) * d,
        z = cz + Math.sin(a) * d;

      if (this.ctx.bathy.chartDepth(x, z) >= minDepth + 2) return { x, z };
    }

    return { x: cx, z: cz };
  }

  spawn(sp: string, opt: { site?: Site; jacket?: boolean } = {}): MarineGroup {
    const S = this.ctx.content.species[sp],
      B = this.ctx.store.resource(MARINE_BOOKS),
      I = this.ctx.map.island;

    let pos: P2;

    if (opt.site) pos = { x: opt.site.x, z: opt.site.z };
    else if (S.home === 'island') pos = this.waterNear(I.x, I.z, 2600, S.minDepth);
    else if (S.transit) pos = this.waterNear(-2000, 1000, 9000, S.minDepth);
    else pos = this.waterNear(0, 0, 5000, S.minDepth);
    const id = `${sp}${B.nextId++}`;

    const n = this.ri(S.n),
      heading = this.r(-Math.PI, Math.PI),
      wantDepth = this.r(...S.depth),
      timer = this.r(0, 600),
      diveLeft = S.dive ? this.r(0, S.dive[1]) : 0,
      phase = this.r(0, 1000);

    const g: MarineGroup = {
      id,
      sp,
      n,
      pos,
      heading,
      v: S.cruise / this.K,
      depth: S.depth[0],
      wantDepth,
      mode: 'roam',
      timer,
      goal: null,
      wander: 0,
      site: opt.site?.id ?? null,
      jacket: !!opt.jacket,
      reefAge: opt.site ? 1e9 : 0,
      surf: 0,
      breaths: 0,
      nextBreath: 0,
      diveLeft,
      fear: null,
      dose: { pile: -1, e: 0 },
      harm: { tts: false, pts: false },
      rl: -Infinity,
      disturbed: false,
      cool: 0,
      prey: null,
      hunter: null,
      rider: null,
      events: [],
      phase,
    };

    if (S.transit) g.goal = this.transitGoal(g);
    this.ctx.store.spawn(`marine:${id}`);
    this.ctx.store.set(`marine:${id}`, MARINE, g);

    return g;
  }

  private transitGoal(g: MarineGroup): P2 {
    return this.waterNear(this.r(-9000, 5000), this.r(-5000, 8000), 1500, this.species(g).minDepth);
  }

  /** A moment at the surface for the view to play (kept short: nothing may be reading them). Told on the
   *  bus too, which is what the view now hears: it used to clear the list, the presentation writing the sim's state,
   *  so a game with a view and its replay without one parted. The list now stays as a headless game keeps it. */
  private emit(g: MarineGroup, type: string): void {
    if (g.events.length < 6) g.events.push({ type });
    this.ctx.events.emit('marine.surface', { group: g.id, type });
  }

  private byId(id: string | null): MarineGroup | null {
    return id ? (this.ctx.store.get(`marine:${id}`, MARINE) ?? null) : null;
  }
  private site(g: MarineGroup): Site {
    return this.ctx.store.req(found(g.site, `${g.id}'s reef`), SITE);
  }

  /** Groups of marine mammals within r (drawn m) of a point (for the piling observers). */
  mammalsWithin(x: number, z: number, r: number): SpeciesDef[] {
    return this.groups()
      .filter((g) => this.species(g).mammal && Math.hypot(g.pos.x - x, g.pos.z - z) < r)
      .map((g) => this.species(g));
  }

  /** The group nearest a point within r (drawn m), for tooltips. */
  near(x: number, z: number, r: number): MarineGroup | null {
    let best: MarineGroup | null = null,
      bd = r;

    for (const g of this.groups()) {
      const d = Math.hypot(g.pos.x - x, g.pos.z - z);

      if (d < bd && this.visibleN(g) > 0) {
        bd = d;
        best = g;
      }
    }

    return best;
  }

  /** Members to draw: the reef's fish arrive over days on a new foundation, and go with it. */
  visibleN(g: MarineGroup): number {
    if (g.sp !== 'reef') return g.n;
    const s = this.site(g);

    if (!g.jacket && (s.future || s.found < 1)) return 0;

    return Math.round(g.n * Math.min(1, g.reefAge / (REEF_DAYS * 86400)));
  }

  /** Totals for the HUD: animals of each species, how many are disturbed now, hearing injuries so far. */
  census(): SpeciesCensus[] {
    const out = new Map<string, SpeciesCensus>();
    const harm = this.ctx.store.resource(MARINE_BOOKS).harm;

    for (const g of this.groups()) {
      const n = this.visibleN(g);
      let c = out.get(g.sp);

      if (!c) out.set(g.sp, (c = { label: this.species(g).label, n: 0, disturbed: 0, ...harm[g.sp] }));
      c.n += n;

      if (g.fear) c.disturbed += n;
    }

    return [...out.values()];
  }

  update(dtH: number): void {
    const dt = dtH * 3600;

    if (dt <= 0) return;

    const steps = Math.min(this.maxSteps, Math.ceil(dt / STEP)),
      h = dt / steps; // (at the top speeds a step is longer, not more steps)

    const noise = this.ctx.noiseNow();
    const B = this.ctx.store.resource(MARINE_BOOKS);
    const groups = this.groups();

    for (let s = 0; s < steps; s++) {
      B.now = this.ctx.t * 3600 - dt + (s + 1) * h;
      const hunting = groups.filter((o) => this.species(o).hunts && (o.mode === 'hunt' || o.mode === 'feed'));

      for (const g of groups) this.step(g, h, noise, hunting);
    }
  }

  // ---- one group, one substep ----
  private step(g: MarineGroup, dt: number, noise: NoiseNow | null, hunting: MarineGroup[]): void {
    const S = this.species(g),
      now = this.ctx.store.resource(MARINE_BOOKS).now;

    g.timer -= dt;
    g.cool -= dt;

    if (g.sp === 'reef') {
      const s = this.site(g);

      if (!g.jacket && (s.future || s.found < 1)) g.reefAge = 0;
      else g.reefAge += dt;
    }

    this.hear(g, dt, noise);

    // what it wants: a heading and a speed
    let want: number, speed: number;
    const fear = g.fear;

    if (fear && now > fear.until && !g.disturbed) g.fear = null;
    const threat = g.mode === 'baitball' ? null : this.threatOf(g, hunting);

    if (g.disturbed) {
      const from = found(fear, `what ${g.id} flees`);
      want = Math.atan2(-(g.pos.z - from.z), g.pos.x - from.x);
      speed = S.flee;
      g.mode = 'flee';
    } else if (threat) {
      want = Math.atan2(-(g.pos.z - threat.z), g.pos.x - threat.x);
      speed = S.flee * 0.8;
      g.mode = 'evade';
    } else {
      [want, speed] = this.intent(g, dt);

      if (g.fear) {
        // displaced: keep out of the noisy area
        const dx = g.pos.x - g.fear.x,
          dz = g.pos.z - g.fear.z,
          d = Math.hypot(dx, dz);

        if (d < g.fear.r * 1.1) {
          want = Math.atan2(-dz, dx);
          speed = S.cruise * 1.2;
        }
      }
    }

    this.avoidVessels(g, (hd, sp) => {
      want = hd;
      speed = Math.max(speed, sp);
    });

    // turn and move, staying in water deep enough and inside the map
    const rate = S.turn * (g.mode === 'flee' || g.mode === 'evade' ? 2 : 1);
    const dh = wrapAngle(want - g.heading);
    g.heading = wrapAngle(g.heading + Math.max(-rate * dt, Math.min(rate * dt, dh)));
    g.v += (speed / this.K - g.v) * Math.min(1, dt / 20);
    this.move(g, dt);
    this.vertical(g, dt);
  }

  /** Piling noise and the deterrent: flee if loud enough; count the dose. */
  private hear(g: MarineGroup, dt: number, src: NoiseNow | null): void {
    const S = this.species(g),
      H = S.hearing ? entry(HEARING, S.hearing, 'hearing group') : undefined,
      fleeing = g.disturbed;

    g.disturbed = false;
    g.rl = -Infinity;

    if (!src || !H) return;
    const r = Math.hypot(g.pos.x - src.x, g.pos.z - src.z) * this.K;
    const harm = this.ctx.store.resource(MARINE_BOOKS).harm;

    if (src.striking) {
      const rl = selAt(src, r);
      g.rl = rl;

      if (g.dose.pile !== src.pile) g.dose = { pile: src.pile, e: 0 };
      g.dose.e += energy(rl - H.w, src.rate * dt);

      const cum = dB(g.dose.e),
        n = this.visibleN(g);

      if (!g.harm.tts && cum > H.tts) {
        g.harm.tts = true;
        harm[g.sp].tts += n;
      }

      if (!g.harm.pts && cum > H.pts) {
        g.harm.pts = true;
        harm[g.sp].pts += n;
      }

      if (rl > H.disturb - (fleeing ? 6 : 0)) g.disturbed = true; // once fleeing, on to 6 dB below it
    }

    const add = S.hearing ? lookup(ADD_RANGE, S.hearing) : undefined;

    if (src.add && add && r < add * (fleeing ? 1.3 : 1)) g.disturbed = true;

    if (g.disturbed) {
      const d = r / this.K;
      g.fear = {
        x: src.x,
        z: src.z,
        r: Math.max(g.fear?.r ?? 0, d + 200 / this.K),
        until: this.ctx.store.resource(MARINE_BOOKS).now + S.returnH * 3600,
      };
    }
  }

  /** The nearest danger to run from: a hunter of this species close by. */
  private threatOf(g: MarineGroup, hunting: MarineGroup[]): P2 | null {
    for (const o of hunting) {
      if (!found(this.species(o).hunts, `what ${o.sp} hunts`).includes(g.sp)) continue;

      if (Math.hypot(o.pos.x - g.pos.x, o.pos.z - g.pos.z) < 300) return o.pos;
    }

    return null;
  }

  /** Vessels under way: most animals turn away; a vessel's avoidance radius is real metres. */
  private avoidVessels(g: MarineGroup, set: (heading: number, speed: number) => void): void {
    const R = this.species(g).vesselAvoid;

    if (!R) return;

    for (const a of this.ctx.store.all(VESSEL)) {
      if (a.v < 0.3) continue;

      const dx = g.pos.x - a.pos.x,
        dz = g.pos.z - a.pos.z,
        d = Math.hypot(dx, dz);

      if (d < R / this.K + this.ctx.cls(a).hull) {
        set(Math.atan2(-dz, dx), this.species(g).cruise * 2);
        g.mode = 'evade';

        return;
      }
    }
  }

  /** What a calm animal is up to: its species' habits. Each habit in turn may take it over: the first that does
   *  says where it heads and how fast; the rest roam. */
  private intent(g: MarineGroup, dt: number): Course {
    const S = this.species(g);
    // random walk of the heading
    g.wander = Math.max(-1, Math.min(1, g.wander + (this.rand() - 0.5) * 0.3 * Math.sqrt(dt / 10)));
    const want = g.heading + g.wander * 0.02 * dt;

    this.lookForPrey(g, S);

    return (
      this.hunt(g, S) ??
      this.feed(g, S, dt, want) ??
      this.school(g, S, want) ??
      this.bowride(g, S, dt) ??
      this.mill(g, S) ??
      this.glideOrDrift(g, S, dt) ??
      this.roam(g, S, want)
    );
  }

  /** Hunters look for prey. */
  private lookForPrey(g: MarineGroup, S: SpeciesDef): void {
    if (!S.hunts || g.cool > 0 || g.mode === 'feed') return;

    let best: MarineGroup | null = null,
      bd = g.sp === 'orca' ? 3500 : 2500;

    for (const o of this.groups())
      if (S.hunts.includes(o.sp) && this.visibleN(o) > 0) {
        const d = distTo(g, o.pos);

        if (d < bd) {
          bd = d;
          best = o;
        }
      }

    if (best) {
      g.prey = best.id;
      g.mode = 'hunt';
    }
  }

  /** On a hunt: after the prey, and a feeding frenzy once caught up. */
  private hunt(g: MarineGroup, S: SpeciesDef): Course | null {
    if (g.mode !== 'hunt' || !g.prey) return null;

    const p = found(this.byId(g.prey), `the prey of ${g.id}`),
      d = distTo(g, p.pos);

    if (d < 45) {
      // caught up: a feeding frenzy
      g.mode = 'feed';
      g.timer = this.r(900, 1800);
      p.mode = p.sp === 'mackerel' ? 'baitball' : 'scatter';
      p.timer = g.timer;
      p.hunter = g.id;
      this.emit(g, g.sp === 'tuna' ? 'boil' : 'splash');
    }

    if (d > 5000 || g.timer < -3600) {
      g.mode = 'roam';
      g.prey = null;
      g.cool = 3600;
    }

    return [toward(g, p.pos), S.cruise * 1.8];
  }

  /** Feeding: round the prey, splashing, until it is over. */
  private feed(g: MarineGroup, S: SpeciesDef, dt: number, want: number): Course | null {
    if (g.mode !== 'feed') return null;

    const p = this.byId(g.prey),
      now = this.ctx.store.resource(MARINE_BOOKS).now,
      course: Course = p ? [toward(g, p.pos) + Math.sin(now / 40) * 1.2, S.cruise * 1.2] : [want, S.cruise];

    if (this.rand() < dt / 25) this.emit(g, g.sp === 'tuna' ? 'boil' : 'splash');

    if (g.timer <= 0) {
      g.mode = 'roam';
      g.cool = this.r(3, 6) * 3600;

      if (p) {
        p.mode = 'roam';
        p.hunter = null;
      }

      g.prey = null;
      g.goal = null;
    }

    return course;
  }

  /** The hunted: a bait ball, or a shoal scattered. */
  private school(g: MarineGroup, S: SpeciesDef, want: number): Course | null {
    if (g.mode === 'baitball') {
      if (g.timer <= 0) g.mode = 'roam';

      return [want + 0.4, 0.3];
    }

    if (g.mode === 'scatter') {
      if (g.timer <= 0) g.mode = 'roam';

      return [g.heading + (this.rand() - 0.5), S.flee];
    }

    return null;
  }

  /** Dolphins ride a vessel's bow wave: on one while she is fast enough, or looking for one. */
  private bowride(g: MarineGroup, S: SpeciesDef, dt: number): Course | null {
    if (!S.bowride) return null;

    if (g.mode === 'bowride') {
      const a = g.rider ? this.ctx.store.get(g.rider, VESSEL) : undefined;
      const ok = a && (a.v * this.K) / 0.5144 > 5 && g.timer > 0;

      if (ok) {
        const hull = this.ctx.cls(a).hull;

        const bow = {
          x: a.pos.x + Math.cos(a.heading) * (hull + 25),
          z: a.pos.z - Math.sin(a.heading) * (hull + 25),
        };

        g.pos.x += (bow.x - g.pos.x) * Math.min(1, dt / 20);
        g.pos.z += (bow.z - g.pos.z) * Math.min(1, dt / 20);

        return [a.heading, a.v * this.K * 1.02];
      }

      g.mode = 'roam';
      g.rider = null;
      g.cool = 3600;
    } else if (g.cool <= 0) {
      for (const a of this.ctx.store.all(VESSEL)) {
        if ((a.v * this.K) / 0.5144 < 7) continue;

        if (distTo(g, a.pos) < 1500) {
          g.mode = 'bowride';
          g.rider = a.id;
          g.timer = this.r(600, 1500);
          break;
        }
      }

      if (g.mode !== 'bowride') g.cool = 300;
    }

    return null;
  }

  /** The fish of a reef mill round their foundation. */
  private mill(g: MarineGroup, S: SpeciesDef): Course | null {
    if (S.kind !== 'reef') return null;

    const s = this.site(g);

    return [distTo(g, s) > 25 ? toward(g, s) : g.heading + 0.5, S.cruise];
  }

  /** Flying fish take off ahead of a vessel or a hunter, or now and then; jellyfish drift with the tide (a slow
   *  current that turns over 12.4 h). */
  private glideOrDrift(g: MarineGroup, S: SpeciesDef, dt: number): Course | null {
    if (S.glide && g.cool <= 0) {
      const near = this.ctx.store.all(VESSEL).some((a) => a.v > 0.3 && distTo(g, a.pos) < 150 + this.ctx.cls(a).hull);

      if (near || this.rand() < dt / 900) {
        this.emit(g, 'glide');
        g.cool = this.r(20, 90);
      }
    }

    if (S.kind !== 'bloom') return null;

    const a = (this.ctx.store.resource(MARINE_BOOKS).now / (12.42 * 3600)) * TAU;
    g.pos.x += ((Math.cos(a) * 0.15) / this.K) * dt;
    g.pos.z += ((Math.sin(a * 0.7) * 0.1) / this.K) * dt;

    return [a, S.cruise];
  }

  /** Goals: whales migrate across, the rest forage (round foundations, some), seals come home to the island. */
  private roam(g: MarineGroup, S: SpeciesDef, wander: number): Course {
    if (!g.goal || distTo(g, g.goal) < 150 || g.timer <= 0) {
      g.timer = this.r(1800, 7200);
      g.goal = this.nextGoal(g, S);
    }

    g.mode = 'roam';

    if (!g.goal) return [wander, S.cruise];

    // (foraging round the spot once there)
    return distTo(g, g.goal) > 60 ? [toward(g, g.goal) + g.wander * 0.4, S.cruise] : [g.heading + 0.3, S.cruise * 0.5];
  }

  private nextGoal(g: MarineGroup, S: SpeciesDef): P2 | null {
    const I = this.ctx.map.island;

    if (S.transit) return this.transitGoal(g);

    if (S.reef && this.rand() < S.reef) {
      const sites = this.ctx.store.all(SITE).filter((s) => !s.station && s.found >= 1 && !s.future);
      const s = sites[Math.floor(this.rand() * sites.length)];

      return s ? this.waterNear(s.x, s.z, 60, S.minDepth) : null;
    }

    if (S.home === 'island') return this.waterNear(I.x, I.z, S.glide ? 2400 : 3200, S.minDepth);

    return this.waterNear(g.pos.x, g.pos.z, 3000, S.minDepth);
  }

  private move(g: MarineGroup, dt: number): void {
    if (g.mode === 'bowride') return;

    const S = this.species(g),
      b = this.ctx.bathy;

    const nx = g.pos.x + Math.cos(g.heading) * g.v * dt,
      nz = g.pos.z - Math.sin(g.heading) * g.v * dt;

    const B = this.ctx.map.bounds,
      cx = (B.x0 + B.x1) / 2,
      cz = (B.z0 + B.z1) / 2; // (inside the map, 500 m from its edges)

    if (
      b.chartDepth(nx, nz) >= S.minDepth &&
      Math.abs(nx - cx) < (B.x1 - B.x0) / 2 - 500 &&
      Math.abs(nz - cz) < (B.z1 - B.z0) / 2 - 500
    ) {
      g.pos.x = nx;
      g.pos.z = nz;

      return;
    }

    // shallows or the map's edge ahead: turn toward deeper water
    const e = 150;
    const gx = b.chartDepth(g.pos.x + e, g.pos.z) - b.chartDepth(g.pos.x - e, g.pos.z);
    const gz = b.chartDepth(g.pos.x, g.pos.z + e) - b.chartDepth(g.pos.x, g.pos.z - e);
    g.heading = Math.atan2(-gz, gx) + (this.rand() - 0.5) * 0.6;
    g.goal = null;
  }

  /** Air-breathers dive and come up to blow; fish keep their depth; everything stays above the seabed. */
  private vertical(g: MarineGroup, dt: number): void {
    const S = this.species(g),
      sea = this.ctx.bathy.chartDepth(g.pos.x, g.pos.z);

    if (S.kind === 'reef') {
      g.depth = Math.max(1, sea - 3);

      return;
    }

    if (S.dive) {
      if (g.surf > 0) {
        g.wantDepth = 0.3;
        g.nextBreath -= dt;

        if (g.nextBreath <= 0 && g.depth < 1.5) {
          this.emit(g, 'blow');

          if (S.leap && this.rand() < S.leap) this.emit(g, 'leap');
          g.breaths--;
          g.nextBreath = found(S.breathGap, `${g.sp}'s breathing`) * this.r(0.7, 1.3);

          if (g.breaths <= 0) {
            g.surf = 0;
            g.diveLeft = this.r(...S.dive);

            if (S.breach && this.rand() < S.breach) this.emit(g, 'breach');
            else if (S.kind === 'whale') this.emit(g, 'fluke');
            g.wantDepth = this.r(...S.depth);
          }
        }
      } else {
        g.diveLeft -= dt;

        if (g.diveLeft <= 0) {
          g.surf = 1;
          g.breaths = this.ri(found(S.breaths, `${g.sp}'s breaths`));
          g.nextBreath = 0;
        }
      }
    } else if (g.mode === 'baitball') g.wantDepth = 2;
    else if (g.mode === 'feed' && g.sp === 'tuna') g.wantDepth = 1.5;
    else if (this.rand() < dt / 600) g.wantDepth = this.r(...S.depth);
    const floor = Math.max(0.3, sea - Math.max(1.5, S.len * 0.4));
    const target = Math.min(g.wantDepth, floor);
    const vz = (S.kind === 'whale' ? 0.6 : 1.2) * dt;
    g.depth += Math.max(-vz, Math.min(vz, target - g.depth));
  }
}
