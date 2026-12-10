// The turbines' wakes in 3D, under the wake lens: every turbine of the farm trails the wake a lattice Boltzmann
// simulation of one rotor recorded (splats/film.ts), drawn as Gaussian splats (splats/wakesplats.ts): the tip
// vortices leaving the blades as a helix of tubes, rolling up and dissolving into the wake's mist downstream. A
// turbine that is not turning (stopped, faulted, parked out of its wind range) trails the parked film instead - the
// same rotor simulated still, its blades feathered, the wind streaming past them (a thrust coefficient of about
// 0.002: the air goes on almost as it came) - turned about its axis to where its blades stopped. A turbine selected
// (clicked) is drawn alone.
// The film is locked to each rotor's blades (its loop time follows the blades' azimuth), so the helix turns with the
// rotor, and it streams along the wind; a turbine's thrust sets how dense its wake is drawn, so a stopped or derated
// turbine's fades.
// Turbine on turbine: a wake that reaches a rotor downstream is taken in by it (what passes through the disc fades;
// that rotor's own wake goes on), and a turbine standing in another's wake (the solver's inflow below the free
// stream) trails the waked film instead - a second simulation, of a rotor 7.9 diameters behind another, whose wake
// is more turbulent and mixes out sooner - crossfaded by how deep in the wake it stands.
// Each turbine model (12, 15, 18 MW) has its films, simulated at its own proportions (hub height, the inflow's
// turbulence length, stratification and veer per diameter) in a stable marine boundary layer - warm air over a cold
// sea, the weather of the Horns Rev photographs - so the far wake flattens and spreads sideways; the Harmony farm's
// 18 MW on its 180 m hub has its own (WAKE_FILMS: a farm takes its rating's films at the nearest hub height).
// Two styles (Shift+K, or the Wakes panel): `smoke` (condensation) and `flow` (the wake coloured by how much it slows
// the wind, with the time-averaged velocity profiles on the nearest wake, as Lissaman's wake model draws them); the
// panel sets their colours and opacity (theme/wakes.ts, kept between games).
// Without the lens, the wakes the weather makes visible: when moist air lifted off a colder sea condenses in them
// (libs/maritime/env/moisture.ts), each turbine's wake is drawn white, its tip vortices and its mist each as strong
// as the moisture makes them.
// The films load the first time a wake is drawn. Under the lens every turbine gets its wake (each some twenty-five
// thousand splats, culled with its box off screen); the weather's go to the nearest few to the view's centre.
import * as THREE from 'three';
import { loadWakeFilm, type WakeFilm } from '../splats/film';
import { WakeClock, WakeSplats, makeWakeTexture, wakeProfiles, MAX_DISCS, type WakeLook } from '../splats/wakesplats';
import { NATURAL_WHITE, WAKE_PREFS, type WakePrefs } from '../../theme/wakes';
import { wakeVisibility, type Moisture, type WakeVisibility } from '../../../libs/maritime/env/moisture';
import type { Site } from '../../../libs/maritime/components';
import type { WindNow } from '../../../libs/maritime/context';
import type { TurbineView } from './turbine';

/** The turbines with films: each simulated as a pair at its own proportions (rated MW, hub height m) and drawn from
 *  `wakes/<name>-*.wsplat` - its tip vortices and its mist, in the free stream and in another's wake. The catalogue's
 *  three, and the Harmony farm's Tempest 18-260 on its 180 m hub (8.2 D apart). */
export const WAKE_FILMS = [
  { rated: 12, hub: 138, name: 't12' },
  { rated: 15, hub: 150, name: 't15' },
  { rated: 18, hub: 162, name: 't18' },
  { rated: 18, hub: 180, name: 't18-h180' },
] as const;

/** A model's films: its free-stream ones, its waked ones and its parked rotor's (still, feathered). */
export interface WakeFilmUrls {
  free: string[];
  waked: string[];
  parked: string[];
}

/** A turbine's films: the nearest rating's, and of those the nearest hub height's (the first if not given). */
export function wakeFilms(rated: number, hub?: number): WakeFilmUrls {
  const near = <T>(xs: readonly T[], f: (x: T) => number) =>
    xs.reduce((a, b) => (Math.abs(f(b)) < Math.abs(f(a)) ? b : a));

  const r = near(WAKE_FILMS, (f) => f.rated - rated).rated,
    m = near(
      WAKE_FILMS.filter((f) => f.rated === r),
      (f) => (hub == null ? 0 : f.hub - hub),
    ).name;

  return {
    free: [`wakes/${m}-tips.wsplat`, `wakes/${m}-mist.wsplat`],
    waked: [`wakes/${m}-waked-tips.wsplat`, `wakes/${m}-waked-mist.wsplat`],
    parked: [`wakes/${m}-parked-tips.wsplat`, `wakes/${m}-parked-mist.wsplat`],
  };
}

export type WakeStyle = WakeLook['mode'];

/** The most turbines the weather gives a wake at once (nearest the view's centre first); the lens gives every one. */
const MAX_WAKES = 3;

/** A parked rotor's wake's opacity against a turning one's at full thrust (its film draws what little it does). */
const PARKED_OPACITY = 0.9;

/** The thrust coefficient the films were made at (drawn at full density there). */
const FILM_CT = 0.78;

/** How far downstream (rotor radii) a wake is drawn in the farm (it fades over the last two), and so looks for rotors
 *  to be taken in by: the farm is drawn at 420 m for 1900 m, so a true-length wake would cross four rows. */
const REACH = 9;

type Films = { film: WakeFilm; tex: THREE.DataTexture }[];

/** A turbine's wake: its turning rotor's, or its still one's. */
export type WakeKind = 'run' | 'parked';

interface Wake {
  id: string;
  kind: WakeKind;
  /** A turning rotor's free-stream films (a parked one's: its parked films). */
  free: WakeSplats[];
  waked: WakeSplats[];
  clock: WakeClock;
  /** A parked rotor's film time (revolutions of the turning rotor's film: it streams at the wind's speed). */
  still: number;
  fade: number;
  /** The velocity profiles (the `flow` style, on the nearest wake). */
  profiles: THREE.LineSegments | null;
  /** Each film's opacity (its tips, its mist), eased toward the lens's or the weather's. */
  level: number[];
}

/** The running rotors downstream of a site, near enough its axis to take its wake in: in the wake's frame (rotor
 *  radii; fx, fz the wind's direction), nearest first. */
function downstream(running: readonly Site[], site: Site, fx: number, fz: number, radius: number) {
  return running
    .flatMap((o) => {
      const dx = o.x - site.x,
        dz = o.z - site.z,
        x = (dx * fx + dz * fz) / radius,
        y = (dx * fz - dz * fx) / radius;

      return x > 0.5 && x < REACH && Math.abs(y) < 2.2 ? [{ x, y, z: 0, r: 1 }] : [];
    })
    .sort((a, b) => a.x - b.x)
    .slice(0, MAX_DISCS);
}

/** Whether a turbine's rotor is turning (making thrust), or still: stopped, faulted, parked out of its wind range. */
export const turning = (s: Site): boolean => !!s.run && (s.ct ?? 0) > 0;

/** The turbines that trail a wake: under the lens every one standing whole - live, or installed and waiting to be
 *  commissioned - or the selected one alone, if it is one of them; the turning ones by their running wake and the
 *  still ones by their parked wake. The weather's: the few turning nearest the focus (a still rotor lifts no air to
 *  condense). Each with its kind. */
export function wakesWanted(
  sites: readonly Site[],
  o: { lens: boolean; natural: boolean; selected: string | null; focus: { x: number; z: number } },
): { site: Site; kind: WakeKind }[] {
  const standing = sites.filter((s) => !s.station && (s.live || (s.stage ?? 0) >= 6)),
    kind = (s: Site): WakeKind => (turning(s) ? 'run' : 'parked');

  if (o.lens) {
    const one = standing.find((s) => s.id === o.selected);

    return (one ? [one] : standing).map((s) => ({ site: s, kind: kind(s) }));
  }

  if (!o.natural) return [];
  const d2 = (s: Site) => (s.x - o.focus.x) ** 2 + (s.z - o.focus.z) ** 2;

  return standing
    .filter(turning)
    .sort((a, b) => d2(a) - d2(b))
    .slice(0, MAX_WAKES)
    .map((s) => ({ site: s, kind: 'run' as const }));
}

/** A parked rotor's film's speed (its revolutions a second): the wind's at its hub over the length the turning
 *  rotor's film streams in a revolution (2 pi R / its tip speed ratio). */
export const stillRate = (u: number, radius: number, tsr = 9): number =>
  (Math.max(0, u) * tsr) / (2 * Math.PI * radius);

/** How deep in another's wake a turbine stands (0..1), from its inflow against the free stream's. */
export function wakedness(u: number | undefined, hub: number): number {
  return hub > 0 && u != null ? THREE.MathUtils.clamp((1 - u / hub - 0.04) / 0.16, 0, 1) : 0;
}

export class WakeSplatView {
  readonly group = new THREE.Group();
  private free: Films | null = null;
  private waked: Films | null = null;
  private parked: Films | null = null;
  private loading = false;
  private readonly wakes = new Map<string, Wake>();
  private readonly hub = new THREE.Vector3();
  private readonly blade = new THREE.Vector3();
  /** What each wake drew last frame (for a look from outside: an agent, a test): its film time, how waked its
   *  turbine is, the rotors downstream that take it in, its opacity, and whether it is the weather's (no lens). */
  readonly drawn = new Map<
    string,
    { time: number; waked: number; discs: number; opacity: number; natural: boolean; kind: WakeKind }
  >();
  /** The player's settings (the Wakes panel): the lens's style, colours and opacity, and the weather's wakes. */
  prefs: WakePrefs = { ...WAKE_PREFS };
  /** The moisture last frame, and how visible it made the farm's wakes (nothing while the weather's are off). */
  moisture: Moisture | null = null;
  seen: WakeVisibility = { tips: 0, mist: 0 };

  constructor(
    /** The rotor's radius (m). */
    private readonly radius: number,
    /** The farm's turbine (rated MW): its model's films. */
    rated = 15,
    /** Its hub's height (m): how high the wake lifts the sea's air. */
    private readonly hubHeight = 150,
    private readonly urls = wakeFilms(rated, hubHeight),
  ) {
    this.group.name = 'wake-splats';
  }

  /** `smoke` (condensation) or `flow` (coloured by the velocity deficit, with the velocity profiles). */
  get style(): WakeStyle {
    return this.prefs.style;
  }

  set style(s: WakeStyle) {
    this.prefs.style = s;
  }

  private load(): void {
    if (this.loading) return;
    this.loading = true;

    const films = async (urls: string[]): Promise<Films> =>
      (await Promise.all(urls.map(async (u) => loadWakeFilm(u)))).map((film) => ({ film, tex: makeWakeTexture(film) }));

    films(this.urls.free)
      .then((f) => {
        this.free = f;
      })
      .catch(() => console.warn('the wake films did not load: the wake lens draws the wake field alone'));
    // (a turbine in another's wake draws the free film if there is no waked one)
    films(this.urls.waked)
      .then((f) => {
        this.waked = f;
      })
      .catch(() => console.warn('the waked wake films did not load: every wake is drawn as in the free stream'));
    films(this.urls.parked)
      .then((f) => {
        this.parked = f;
      })
      .catch(() => console.warn("the parked wake films did not load: a still rotor's wake is not drawn"));
  }

  private make(films: Films | null): WakeSplats[] {
    const out = (films ?? []).map(({ film, tex }) => new WakeSplats(film, tex));

    for (const sp of out) this.group.add(sp.mesh);

    return out;
  }

  /** A wake's films (its tips, its mist) at a turbine's hub, each at its level times the opacity: the lens's style
   *  and colours, or the weather's white condensation. */
  private drawFilms(
    films: WakeSplats[],
    level: number[],
    o: {
      time: number;
      opacity: number;
      flow: { x: number; z: number };
      discs: ReturnType<typeof downstream>;
      lens: boolean;
      light: { sun: THREE.Vector3; day: number };
    },
  ): void {
    const P = this.prefs;

    for (const [i, sp] of films.entries()) {
      sp.place(this.hub, o.flow, this.radius);
      sp.uniforms.uSea.value = -this.hub.y / this.radius;
      sp.setDiscs(o.discs);
      sp.uniforms.uReach.value = REACH;
      sp.setLight(o.light.sun, 0.22 + 0.78 * o.light.day);
      sp.setMode(o.lens ? P.style : 'smoke');
      sp.setColors(o.lens ? P.color : NATURAL_WHITE, P.pale, P.deep);
      sp.set(o.time, o.opacity * (level[i] ?? level[level.length - 1]));
    }
  }

  /** Each film's opacity (its tips, its mist): the lens's; without it, the weather's - white, each as strong as the
   *  moisture makes it, dimmed at night (none: nothing to draw). */
  private levels(on: boolean, moisture: Moisture | null, day: number): number[] {
    const P = this.prefs;
    this.moisture = moisture;
    this.seen = moisture && P.natural ? wakeVisibility(moisture, this.hubHeight, this.radius) : { tips: 0, mist: 0 };

    if (on) return [P.opacity, P.opacity];

    const shows = Math.max(this.seen.tips, this.seen.mist) > 0.02,
      dusk = 0.3 + 0.7 * day;

    return [this.seen.tips, this.seen.mist].map((v) => (shows ? v * P.naturalOpacity * dusk : 0));
  }

  /** A wake for each turbine wanted that has none yet (its running films, or its parked ones), fading in. */
  private spawn(want: readonly { site: Site; kind: WakeKind }[], levels: number[]): void {
    for (const { site: s, kind } of want) {
      const key = `${kind}:${s.id}`;

      if (this.wakes.has(key)) continue;
      this.wakes.set(key, {
        id: s.id,
        kind,
        free: this.make(kind === 'run' ? this.free : this.parked),
        waked: [],
        clock: new WakeClock(),
        still: 0,
        fade: 0,
        profiles: null,
        level: [...levels],
      });
    }
  }

  /** A still rotor's wake: the wind streams past its blades - the film's time runs at the wind's speed at its hub
   *  (u) - and the film is turned to where its blades stopped (a third of a turn looks the same). */
  private drawParked(
    key: string,
    w: Wake,
    dt: number,
    u: number,
    o: {
      flow: { x: number; z: number };
      discs: ReturnType<typeof downstream>;
      lens: boolean;
      light: { sun: THREE.Vector3; day: number };
      natural: boolean;
    },
  ): void {
    w.still += dt * stillRate(u, this.radius, w.free[0]?.film.header.tsr ?? 9);

    const roll = WakeClock.azimuth(this.blade, o.flow),
      opacity = w.fade * PARKED_OPACITY;

    for (const sp of w.free) sp.setRoll(roll);
    this.drawn.set(key, {
      time: w.still,
      waked: 0,
      discs: o.discs.length,
      opacity: opacity * Math.max(...w.level),
      natural: o.natural,
      kind: 'parked',
    });
    this.drawFilms(w.free, w.level, { time: w.still, opacity, ...o });
  }

  /** sites: the farm now; on: the lens; focus: the view's centre (the weather's wakes go to the nearest turbines);
   *  moisture: the air's now (null: no wakes but the lens's); selected: a turbine picked (under the lens its wake is
   *  drawn alone). */
  update(
    dt: number,
    turbines: ReadonlyMap<string, TurbineView>,
    sites: readonly Site[],
    wind: WindNow,
    on: boolean,
    focus: THREE.Vector3,
    /** Toward the sun (world, unit) and the day's light (0 night .. 1 day). */
    light: { sun: THREE.Vector3; day: number } = { sun: new THREE.Vector3(0, 1, 0), day: 1 },
    moisture: Moisture | null = null,
    selected: string | null = null,
  ): void {
    const P = this.prefs,
      levels = this.levels(on, moisture, light.day),
      natural = !on && Math.max(...levels) > 0;

    if (on || natural) this.load();

    if (!this.free) return;
    const running = sites.filter(turning);

    // (a still rotor's wake waits for its films)
    const want = wakesWanted(sites, { lens: on, natural, selected, focus }).filter(
        (w) => w.kind === 'run' || this.parked,
      ),
      wanted = new Map(want.map((w) => [`${w.kind}:${w.site.id}`, w.site]));

    this.spawn(want, levels);

    const flow = { x: wind.flow.x, z: wind.flow.z },
      n = Math.hypot(flow.x, flow.z) || 1,
      fx = flow.x / n,
      fz = flow.z / n;

    // (the nearest turning wake carries the flow style's velocity profiles)
    const d2 = (s: Site) => (s.x - focus.x) ** 2 + (s.z - focus.z) ** 2,
      nearest = want
        .filter((w) => w.kind === 'run')
        .reduce<Site | null>((a, w) => (!a || d2(w.site) < d2(a) ? w.site : a), null);

    for (const [key, w] of this.wakes) {
      const s = wanted.get(key),
        t = turbines.get(w.id);

      const posed = !!t && t.rotorPose(this.hub, this.blade);
      w.fade = THREE.MathUtils.clamp(w.fade + (s && posed ? dt : -dt) * 0.8, 0, 1);
      // (the lens turned on or off over a weather's wake, or the moisture changing: each film eases to its level)
      w.level = w.level.map((l, i) => l + (levels[i] - l) * Math.min(1, 3 * dt));

      if (w.fade <= 0 && !s) {
        for (const sp of [...w.free, ...w.waked]) {
          sp.mesh.removeFromParent();
          sp.dispose();
        }

        w.profiles?.geometry.dispose();

        this.wakes.delete(key);
        this.drawn.delete(key);
        continue;
      }

      // (a wake no longer wanted - the view moved on, the turbine stopped or started, another selected - fades out
      // as it is drawn)
      const site = s ?? sites.find((o) => o.id === w.id);

      if (!posed || !site) {
        for (const sp of [...w.free, ...w.waked]) sp.set(sp.spins ? w.clock.time : w.still, 0);
        this.drawn.set(key, { time: w.clock.time, waked: 0, discs: 0, opacity: 0, natural, kind: w.kind });
        continue;
      }

      const discs = downstream(running, site, fx, fz, this.radius);

      if (w.kind === 'parked') {
        this.drawParked(key, w, dt, site.u ?? wind.hub, { flow, discs, lens: on, light, natural });
        continue;
      }

      if (this.waked && !w.waked.length) w.waked = this.make(this.waked);

      const time = w.clock.blade(this.blade, flow),
        opacity = w.fade * THREE.MathUtils.clamp((site.ct ?? 0) / FILM_CT, 0.3, 1.1),
        waked = wakedness(site.u, wind.hub),
        k = w.waked.length ? waked : 0;

      this.drawn.set(key, {
        time,
        waked,
        discs: discs.length,
        opacity: opacity * Math.max(...w.level),
        natural,
        kind: 'run',
      });

      for (const [set, o] of [
        [w.free, opacity * (1 - k)],
        [w.waked, opacity * k],
      ] as const)
        this.drawFilms(set, w.level, { time, opacity: o, flow, discs, lens: on, light });

      // the velocity profiles, on the nearest wake in the lens's `flow` style
      const show = on && P.style === 'flow' && nearest?.id === w.id;

      if (show && !w.profiles && w.free.length) {
        w.profiles = wakeProfiles(w.free[w.free.length - 1].film, 1.3, '#FFFFFF', REACH);

        if (w.profiles) w.free[0].mesh.add(w.profiles);
      }

      if (w.profiles) w.profiles.visible = show && w.free[0].mesh.visible;
    }
  }
}
