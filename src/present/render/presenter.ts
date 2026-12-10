// Presenter: builds the 3D Sea View and maps the simulation onto it every frame (the campaign's work too: the
// cranes' lifts, the decks' cargo, the jackets and their barge, the gangway, the cable chute): the sky, the sea and the seabed,
// the farm (turbines yawing into the wind, rotors at their own inflow's speed), the substations, the cables on the
// seabed, the island and the mainland with its port, the fleet, the wake field. Two view modes on top of the
// usual one: underwater (everything above the sea cut away, the seabed revealed where it has been surveyed) and the
// wake field (on or off). Game time drives the world; waves, rotors and boats animate in real time. Marine life
// (marinelife.js) and the piling with its bubble curtain (pilingview.js) are seen from above and below. The
// tide moves the land (the mainland and the island sit at -tide) and the surf breaks on the beaches (shore.js).
// It reads the game through the read model (sim/queries) and holds entity ids, never the sim's objects, so a
// load swaps the state under it; the work each vessel does is drawn by her role's work presenter (works.ts).
import * as THREE from 'three';
import { makeSea, MAX_SITES, MAX_WAKE, type SeaView } from './views/sea';
import { makeSky, type SkyView } from './views/sky';
import { makeIsland } from './views/island';
import { makeMainland, type MainlandView } from './views/region';
import { makeSeabed, type SeabedView } from './views/seabed';
import { makeCables, type CablesView } from './views/cables';
import { makeWakeView, type WakeView } from './views/wakeview';
import { WakeSplatView } from './views/wakesplatview';
import { TurbineView, useTurbine } from './views/turbine';
import { IEA15 } from '../../libs/maritime/env/wakes';
import { StationView } from './views/station';
import { VesselView, type VesselFrame } from './views/fleet';
import { PluginViews } from './registries';
import type { ModelSet, Models } from './views/models';
import { ISLAND } from './map';
import { Env } from './views/env';
import { MarineView } from './views/marinelife';
import { PilingView } from './views/pilingview';
import { VegetationView } from './views/vegetation';
import { UnderwaterFX } from './views/underwater';
import { RainView } from './views/rain';
import { NPR, type StyleDef } from './npr/materials';
import { SHORE, updateShore } from './views/shore';
import { Works, type WorksHost, scaleBlades } from './works';
import { rainIntensity, tideState } from '../../libs/maritime/env/conditions';
import { moisture, SUMMER_DOY } from '../../libs/maritime/env/moisture';
import { allCables, books, clock, crewByRole, piling, site, tow, turbineSites } from '../../game/owf/queries';
import { FARM, VESSEL, type P2, type Site, type Vessel } from '../../libs/maritime/components';
import type { SimContext } from '../../libs/maritime/context';
import type { Chart } from './chart';
import { found, isString } from '../../kernel';
import type { RenderRegistries } from './registries';
import { loadModel } from './views/models';
import { SHORE as SHORE_STATE } from '../../game/owf/components';

const UNDER_BG = new THREE.Color('#061C33');

/** A survey area on the water. */
export interface AreaRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

// Set a line's points. (BufferGeometry.setFromPoints reuses its buffer without shrinking it, so a shorter route
// would keep the last one's tail: grow the buffer when needed, and draw only the points given.)
function setLine(line: THREE.Line, pts: THREE.Vector3[]): void {
  let g = line.geometry,
    attr: THREE.BufferAttribute | undefined = undefined;

  const pos = g.getAttribute('position');

  if (pos instanceof THREE.BufferAttribute) attr = pos;

  if (!attr || attr.count < pts.length) {
    g.dispose();
    g = line.geometry = new THREE.BufferGeometry();
    attr = new THREE.BufferAttribute(new Float32Array(Math.max(64, pts.length * 2) * 3), 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', attr);
  }

  pts.forEach((p, i) => attr.setXYZ(i, p.x, p.y, p.z));
  attr.needsUpdate = true;
  g.setDrawRange(0, pts.length);
  g.computeBoundingSphere();
}

/** The radius of the rings round a drawn farm's turbines on the sea (drawn m): two fifths of the closest two
 *  turbines' distance, so no two rings meet, and never past a hex cell's. */
function markRadius(sites: readonly { x: number; z: number }[], cell: number): number {
  let near = Infinity;

  for (const [i, a] of sites.entries())
    for (const b of sites.slice(i + 1)) near = Math.min(near, Math.hypot(a.x - b.x, a.z - b.z));

  return Math.max(30, Math.min(0.8 * cell, 0.4 * near));
}

export class Presenter implements WorksHost {
  readonly scene = new THREE.Scene();
  /** The views and lenses plugins add (render.views, render.lenses). */
  readonly pluginViews: PluginViews;
  /** Everything that reflects in the sea. */
  readonly world = new THREE.Group();
  readonly env: Env;
  readonly sun: THREE.DirectionalLight;
  readonly sky: SkyView;
  readonly sea: SeaView;
  seabed: SeabedView;
  readonly cables: CablesView;
  readonly turbines = new Map<string, TurbineView>();
  readonly stations: StationView[];
  island: ReturnType<typeof makeIsland>;
  mainland: MainlandView;
  vessels: VesselView[];
  /** Vessels whose model is loading (a mod's). */
  private loadingModels = new Set<string>();
  /** The model each vessel's view was made with, and the file each model loaded later came from. */
  private modelOf = new Map<string, string>();
  private modelUrls = new Map<string, string>();
  readonly views: Record<string, VesselView>;
  readonly models: Models;
  readonly wake: WakeView;
  /** The running turbines' wakes in 3D, under the wake lens (the lattice Boltzmann films). */
  readonly wakeSplats: WakeSplatView;
  readonly piling: PilingView;
  readonly marine: MarineView;
  readonly vegetation: VegetationView;
  readonly works: Works;
  private waterFx: UnderwaterFX;
  private rain: RainView;
  private rainLevel = 0;
  /** The rain falling now (0..1), for the sound. */
  get rainNow(): number {
    return this.rainLevel;
  }
  private selRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  /** The selected turbine's ring, round its foot on the water. */
  private siteRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private route: THREE.Line;
  private area: THREE.LineLoop;
  private areaRect: AreaRect | null = null;
  private wakes: { x: number; z: number; age: number; s: number }[] = [];
  private wakeClock = 0;
  tide = 0;
  readonly focus = new THREE.Vector3();
  realT = 0;
  night = 0;
  underwater = false;
  selected: string | null = null;
  /** The turbine selected (its SCADA card open; under the wake lens its wake is drawn alone), or null. */
  selectedSite: string | null = null;
  env2: { t: number; wind: number } | null = null;
  /** Set by the app: the camera, the view's height (px), a fixed hour of day (?noon). */
  cam?: THREE.PerspectiveCamera;
  viewH?: number;
  fixedHour?: number;

  constructor(
    readonly ctx: SimContext,
    set: ModelSet,
    /** The roles' work and the vessels' gear, from the app's registries. */
    private readonly registries: RenderRegistries,
  ) {
    this.pluginViews = new PluginViews(registries, this.scene);
    const models = (this.models = set.models);

    // the files the boot's models came from: a pack that changes one has it loaded again
    for (const [k, r] of Object.entries(ctx.content.assets.models ?? {})) if (models[k]) this.modelUrls.set(k, r.url);
    // the build pack's turbine: its rotor speed and its blades' rigging
    const T = ctx.wakeOpts.turbine ?? IEA15;
    useTurbine(T);
    scaleBlades(T.D);
    this.scene.add(this.world);
    this.env = new Env(this.scene);
    this.sun = this.env.sun;
    this.sky = makeSky();
    this.world.add(this.sky.mesh);
    this.sea = makeSea(ctx.size);
    this.scene.add(this.sea.mesh);
    this.seabed = makeSeabed(ctx.bathy, ctx.survey);
    this.scene.add(this.seabed.mesh);

    const sites = turbineSites(ctx),
      cables = allCables(ctx),
      [oss, rcs] = [found(site(ctx, 'oss'), 'the OSS'), found(site(ctx, 'rcs'), 'the reactive compensation station')];

    this.cables = makeCables(cables, [...sites, oss, rcs]);
    this.scene.add(this.cables.mesh);

    for (const s of sites) {
      const t = new TurbineView(s, models);
      this.turbines.set(s.id, t);
      this.world.add(t.group);
      // a J-tube for each cable that runs to this site
      const same = (p: P2) => Math.abs(p.x - s.x) < 1 && Math.abs(p.z - s.z) < 1;

      const bearings = cables
        .filter((c) => !c.export && c.pts.some(same))
        .map((c) => {
          const o = found(
            c.pts.find((p) => !same(p)),
            `cable ${c.id}'s other end`,
          );

          return Math.atan2(o.z - s.z, o.x - s.x);
        });

      if (bearings.length) t.setCables(bearings, s.depth);
    }

    this.stations = [new StationView(models.oss, oss, oss.depth), new StationView(models.rcs, rcs, rcs.depth)];

    for (const st of this.stations) this.world.add(st.group);
    this.island = makeIsland(new THREE.Vector3(ISLAND.x, 0, ISLAND.z), models);
    this.world.add(this.island.group);
    this.mainland = makeMainland(models);
    this.world.add(this.mainland.group, this.mainland.floating);
    // (made as syncVessels makes them, with the model each was made with: else the first frame takes every model
    // for a changed one, and makes every view again)
    this.vessels = [];
    this.views = {};

    for (const a of ctx.store.all(VESSEL)) if (!a.onshore) this.addVessel(a, ctx.cls(a).model ?? '');
    this.wake = makeWakeView({ x: 0, z: 0 }, ctx.wakeOpts.scale, ctx.wakeOpts.turbine);
    this.scene.add(this.wake.mesh);
    const tm = ctx.wakeOpts.turbine ?? IEA15;
    this.wakeSplats = new WakeSplatView(tm.D / 2, tm.rated, tm.hub);
    this.scene.add(this.wakeSplats.group);
    // Anvil's view as it is each frame (a view is made again when her class's model changes)
    this.piling = new PilingView(ctx, models, this.world, this.scene, () => this.vessels.find((v) => v.kind === 'fiv'));
    this.works = new Works(this, models, registries.work);
    this.marine = new MarineView(ctx, this.world); // (in the mirrored world: blows and backs reflect)
    this.vegetation = new VegetationView(ctx, this.scene, set.seaweed.tex, set.seaweed.meta);
    this.vegetation.attachFouling(this.turbines);
    this.waterFx = new UnderwaterFX(this.scene);
    this.rain = new RainView(this.scene);

    // the selected vessel: a ring on the water and its route as a dashed line
    this.selRing = new THREE.Mesh(
      new THREE.RingGeometry(0.93, 1, 72).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#FFE7A8', transparent: true, opacity: 0.8, depthWrite: false, fog: false }),
    );
    this.route = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineDashedMaterial({ color: '#FFE7A8', dashSize: 40, gapSize: 25, fog: false }),
    );
    // a survey area being drawn or run: its outline on the water
    this.area = new THREE.LineLoop(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: '#9FE3D2', fog: false }),
    );

    // the selected turbine: a ring round its foot (its own colour, beside a vessel's)
    this.siteRing = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1, 72).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#A8E6FF', transparent: true, opacity: 0.8, depthWrite: false, fog: false }),
    );

    for (const o of [this.selRing, this.siteRing, this.route, this.area]) {
      o.userData.noInk = true;
      o.renderOrder = 2;
      o.visible = false;
      this.scene.add(o);
    }

    // drawn over the sea (or the seabed's sand waves)
    for (const o of [this.route, this.area]) for (const m of [o.material].flat()) m.depthTest = false;

    const u = this.sea.uniforms.uSites.value;

    if (sites.length > MAX_SITES) console.warn(`the sea marks ${MAX_SITES} of the farm's ${sites.length} sites`);
    sites.forEach((s, i) => {
      if (i < MAX_SITES) u[i].set(s.x, s.z, s.q ?? 0, s.r ?? 0);
    });

    // a farm the player drew stands where it was drawn: the sea rings each turbine there, the rings as wide as
    // its tightest spacing allows (the hex cells are only labels for it)
    const placed = ctx.scenario.farm.layout === 'custom';
    this.sea.uniforms.uPlaced.value = placed ? 1 : 0;

    if (placed) this.sea.uniforms.uMarkR.value = markRadius(sites, ctx.size);
  }

  /** The map changed (an editor's edit; `useMap` has been called with it): the views drawn from it are
   *  built again (the coast with its port and towns, the island, the seabed and its plants). The rest follows the sim
   *  each frame.
   *  (The models' clones share their geometry with the models, so only the seabed's own is disposed.) */
  rebuildMap(): void {
    for (const o of [this.mainland.group, this.mainland.floating, this.island.group]) o.removeFromParent();
    this.mainland = makeMainland(this.models);
    this.world.add(this.mainland.group, this.mainland.floating);
    this.island = makeIsland(new THREE.Vector3(ISLAND.x, 0, ISLAND.z), this.models);
    this.world.add(this.island.group);
    const shown = this.seabed.mesh.visible;
    this.seabed.mesh.removeFromParent();
    this.seabed.mesh.geometry.dispose();
    this.seabed = makeSeabed(this.ctx.bathy, this.ctx.survey);
    this.seabed.mesh.visible = shown;
    this.scene.add(this.seabed.mesh);
    this.vegetation.replant(); // the seabed's plants follow the new depths
  }

  setStyle(S: StyleDef): void {
    this.env.setStyle(S, this.sky);
  }

  /** Called around the reflection pass: marine life stays out of the mirror. */
  reflecting(on: boolean): void {
    this.marine.reflecting(on);
    SHORE.uShSign.value = on ? -1 : 1;
  }

  setUnderwater(on: boolean): void {
    this.underwater = on;
    NPR.uUnder.value = on ? 1 : 0;
    this.sky.mesh.visible = !on;
    this.sea.mesh.visible = !on;
    this.seabed.mesh.visible = on;
    this.cables.mesh.visible = on;
    this.scene.background = on ? UNDER_BG : null;
    this.showArea(this.areaRect);
  }

  private depthAt = (x: number, z: number): number => this.ctx.bathy.depthAt(x, z, this.ctx.survey.at(x, z));

  /** A polyline on the water, or underwater on the seabed (every ~30 m, as surveyed), for the route and survey area. */
  drape(pts: readonly P2[], y: number): THREE.Vector3[] {
    if (!this.underwater) return pts.map((p) => new THREE.Vector3(p.x, y, p.z));
    const out: THREE.Vector3[] = [];
    const at = (x: number, z: number) => new THREE.Vector3(x, 1 - this.depthAt(x, z), z);

    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i],
        n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 30));

      for (let k = 0; k < n; k++) out.push(at(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n));
    }

    const e = pts[pts.length - 1];
    out.push(at(e.x, e.z));

    return out;
  }

  /** dt: real seconds; camDist: the camera's distance (the seabed grid and cable widths follow it). */
  /** Vessels that came or went since (a mod's): a view for each new one (its model loaded first if no pack
   *  brought it at the start), and a gone one's view taken away. */
  private syncVessels(): void {
    const S = this.ctx.store,
      assets = this.ctx.content.assets.models ?? {};

    // a model whose file a pack (or an edit) changed: loaded again, and its vessels' views made again
    for (const [key, url] of this.modelUrls)
      if (assets[key] && assets[key].url !== url) {
        delete this.models[key];
        this.modelUrls.delete(key);
      }

    for (const id of S.ids(VESSEL)) {
      const a = S.req(id, VESSEL),
        key = this.ctx.cls(a).model ?? '',
        view = this.views[id];

      // her class's model changed (the fleet editor), or its file did: her view goes, and comes back
      if (view && (this.modelOf.get(id) !== key || !this.models[key])) this.dropVessel(view);

      if (this.views[id] || this.loadingModels.has(id) || a.onshore) continue;

      if (this.models[key]) this.addVessel(a, key);
      else {
        const url = assets[key]?.url;

        if (!url) continue;
        this.loadingModels.add(id);
        void loadModel(url).then((m) => {
          this.models[key] = m;
          this.modelUrls.set(key, url);
          this.loadingModels.delete(id);
        });
      }
    }

    for (const v of Array.from(this.vessels)) if (!S.exists(v.id)) this.dropVessel(v); // (a copy: gone views leave it)
  }

  private dropVessel(v: VesselView): void {
    this.world.remove(v.group);
    this.vessels = this.vessels.filter((x) => x !== v);
    delete this.views[v.id];
    this.modelOf.delete(v.id);
  }

  private addVessel(a: Vessel, key: string): void {
    const v = new VesselView(a, this.ctx.cls(a), this.models, this.world, this.registries.gear);
    this.vessels.push(v);
    this.views[v.id] = v;
    this.modelOf.set(v.id, key);
  }

  update(dt: number, camDist: number, wakeOn: boolean): void {
    this.syncVessels();

    const ctx = this.ctx,
      w = ctx.windNow(),
      sites = turbineSites(ctx),
      pin = piling(ctx).pin;

    this.realT += dt;
    this.pluginViews.update(dt, ctx); // the views and lenses plugins add
    this.env.update(this.fixedHour ?? clock(ctx).hour, w, this.focus, this.sky, this.sea, ctx.sun());
    this.env.drift(dt, w, { x: w.flow.x, y: w.flow.z });
    this.night = this.env.night;

    if (this.cam)
      this.rainLevel = this.rain.update(
        dt,
        this.realT,
        { ...w, flow: w.flow },
        this.cam,
        this.focus,
        camDist,
        this.viewH ?? 900,
        this.underwater,
        this.night,
      );
    const fog = this.scene.fog;

    if (fog instanceof THREE.FogExp2) {
      fog.density *= 1 + 1.6 * this.rainLevel; // rain closes the distance in

      if (this.underwater) fog.density = 0;
    }

    // caustics: a sunny, calm sea focuses the light
    this.seabed.uniforms.uCaustic.value =
      this.env.day *
      (1 - this.env.cloud) *
      THREE.MathUtils.smoothstep(this.env.elev, 5, 35) *
      (1 - Math.min(0.7, w.hs * 0.15));
    this.seabed.update(this.focus, camDist, this.realT);
    this.cables.update(
      camDist,
      allCables(ctx),
      new Map(this.vessels.flatMap((v) => (v.laying ? [[v.laying.cable, v.laying.at] as const] : []))),
    );

    const u = this.sea.uniforms;

    // the sea's hex grid by stage: later phase, foundation, turbine going up, installed, exporting
    const code = (s: Site) =>
      !s.build || s.live ? 4 : (s.stage ?? 0) >= 6 ? 5 : (s.stage ?? 0) > 0 ? 3 : s.found > 0 || s.jkt?.set ? 2 : 1;

    const state = u.uSiteStates.value;
    sites.forEach((s, i) => {
      if (i < MAX_SITES) state[i >> 2]?.setComponent(i & 3, code(s));
      found(this.turbines.get(s.id), `the turbine at ${s.id}`).update(
        dt,
        s,
        this.night,
        this.realT,
        this.underwater,
        pin,
      );
    });

    for (const st of this.stations) {
      const s = found(site(ctx, st.site.id), `site ${st.site.id}`);
      st.update(this.night, s, pin?.site === s.id ? pin : null);
    }

    const B = books(ctx);
    this.mainland.yard.setStock(B.stock, ...this.works.setsOnQuay());

    const lode = crewByRole(ctx, 'eclv'),
      lst = lode?.plan[lode.i];

    this.mainland.setLandfall(
      ctx.store.resource(SHORE_STATE),
      lode?.state === 'working' && lst?.id === 'shore',
      this.realT,
    );
    this.island.update(this.night, this.realT);
    this.mainland.update(this.night, this.realT);
    const td = tideState(ctx.t); // the tide: the land drops as the water rises
    this.tide = td.level;
    this.island.group.position.y = this.mainland.group.position.y = -td.level;
    updateShore(td.level, td.hwLevel, w.hs, this.realT, this.env.day);

    const frame: VesselFrame = {
      hs: w.hs,
      t: this.realT,
      underwater: this.underwater,
      depthAt: this.depthAt,
      night: this.night,
      splash: (x, z, size, life) => this.marine.splash(x, z, size, life),
      K: ctx.K,
      view: this.cam ? { dt, cam: this.cam, viewH: this.viewH ?? 900, flow: w.flow } : null,
    };

    const tw = tow(ctx);

    for (const v of this.vessels) v.update(ctx.store.req(v.id, VESSEL), frame, v.tug ? tw : undefined);
    this.env2 = { t: this.realT, wind: w.hook };
    this.emitWake(dt);
    u.uTime.value = this.realT;
    u.uHs.value = w.hs;
    u.uU10.value = w.u10;
    u.uWindDir.value.set(w.flow.x, w.flow.z);
    this.sky.uniforms.uTime.value = this.realT;
    this.sky.uniforms.uWind.value.set(w.flow.x, w.flow.z);
    this.wake.update(
      dt,
      this.realT,
      sites,
      w,
      wakeOn && this.wakeSplats.prefs.sheet,
      ctx.store.resource(FARM).ti,
      this.wakeSplats.style === 'flow' ? 0.4 : 1,
    );
    // the air's moisture now (the season's, the air mass's, the hour's and the weather's): the wakes it condenses
    const hour = this.fixedHour ?? clock(ctx).hour;

    const air = moisture(
      ctx.seed,
      ctx.t,
      ctx.calendar?.date(ctx.t).doy ?? SUMMER_DOY,
      hour,
      w.u10,
      rainIntensity(w.u10, w.hs),
    );

    this.wakeSplats.update(
      dt,
      this.turbines,
      sites,
      w,
      wakeOn && !this.underwater,
      this.focus,
      { sun: this.sun.position.clone().sub(this.sun.target.position).normalize(), day: this.env.day },
      this.underwater ? null : air,
      this.selectedSite,
    );
    this.piling.update(dt, this.realT, this.underwater, u, camDist);
    this.works.update(dt); // the cranes, cargo and gear (after the piling view: Anvil's hook follows it)

    if (this.cam) this.marine.update(dt, this.realT, this.cam, this.viewH ?? 900, this.underwater, u);
    this.vegetation.update(this.realT, this.focus, camDist, w, ctx.t, this.underwater, this.cam, this.viewH);

    if (this.underwater) {
      const sunDir = this.sun.position.clone().sub(this.sun.target.position).normalize();
      this.waterFx.update(this.realT, this.focus, camDist, sunDir, this.env.day * (1 - this.env.cloud));
    } else this.waterFx.update(0, this.focus, camDist, null, 0);
    this.updateSelection();
  }

  /** Foam trails behind moving vessels (the sea shader's wake stamps). */
  private emitWake(dt: number): void {
    this.wakeClock += dt;

    if (this.wakeClock > 0.22) {
      this.wakeClock = 0;

      for (const v of this.vessels)
        if (v.vessel.v > 0.3 && !v.vessel.hidden) {
          const p = v.sternWorld();
          this.wakes.push({ x: p.x, z: p.z, age: 0, s: 1 });
        }
    }

    for (const wk of this.wakes) wk.age += dt / 9;
    this.wakes = this.wakes.filter((wk) => wk.age < 1).slice(-MAX_WAKE);
    const arr = this.sea.uniforms.uWake.value;

    for (let i = 0; i < MAX_WAKE; i++) {
      const wk = this.wakes[i];

      if (wk) arr[i].set(wk.x, wk.z, wk.age, wk.s);
      else arr[i].set(0, 0, 1, 0);
    }
  }

  private updateSelection(): void {
    // the selected turbine's ring, at the water round its foundation, breathing as the vessel's does
    const s = this.selectedSite ? turbineSites(this.ctx).find((x) => x.id === this.selectedSite) : undefined,
      sr = this.siteRing;

    sr.visible = !!s;

    if (s) {
      const R = (this.ctx.wakeOpts.turbine ?? IEA15).D / 2;

      sr.position.set(s.x, this.underwater ? -0.6 : 1.2, s.z);
      sr.scale.setScalar(0.32 * R * (1 + 0.03 * Math.sin(this.realT * 4)));
      sr.material.opacity = 0.55 + 0.3 * Math.sin(this.realT * 4);
    }

    const v = this.vessels.find((x) => x.id === this.selected && !x.vessel.hidden),
      r = this.selRing;

    r.visible = !!v;
    this.route.visible = !!v?.vessel.path;

    if (!v) return;

    const a = v.vessel,
      y = this.underwater ? -0.6 : 1.2;

    r.position.set(a.pos.x, y, a.pos.z); // the ring stays at the hull, at the surface
    r.scale.setScalar(Math.hypot(v.size.x, v.size.z) * 0.55 * (1 + 0.03 * Math.sin(this.realT * 4)));
    r.material.opacity = 0.55 + 0.3 * Math.sin(this.realT * 4);

    if (a.path) {
      setLine(this.route, this.drape([a.pos, ...a.path.slice(a.wp)], y));
      this.route.computeLineDistances();
    }
  }

  /** A survey area on the water, or null to hide it. */
  showArea(rect: AreaRect | null): void {
    this.areaRect = rect;
    this.area.visible = !!rect;

    if (!rect) return;

    const c = (
      [
        [rect.x0, rect.z0],
        [rect.x1, rect.z0],
        [rect.x1, rect.z1],
        [rect.x0, rect.z1],
        [rect.x0, rect.z0],
      ] as const
    ).map(([x, z]) => ({ x, z }));

    setLine(this.area, this.drape(c, 1.5));
  }

  /** The vessel under the cursor (her pick box; on the chart, her token's), or null. */
  pickVessel(ndc: THREE.Vector2, camera: THREE.Camera, chart: Chart | null = null): string | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);

    const hit = ray.intersectObjects(
      chart ? chart.pickables() : this.vessels.filter((v) => !v.vessel.hidden).map((v) => v.pick),
      false,
    )[0];

    return hit && isString(hit.object.userData.vessel) ? hit.object.userData.vessel : null;
  }

  /** The turbine under the cursor - its tower, or its rotor - nearest the eye, or null: one with a tower up
   *  (a foundation alone is picked on the water, by pickSite). */
  pickTurbine(ndc: THREE.Vector2, camera: THREE.Camera): string | null {
    const caster = new THREE.Raycaster();
    caster.setFromCamera(ndc, camera);

    const ray = caster.ray,
      tm = this.ctx.wakeOpts.turbine ?? IEA15,
      R = tm.D / 2,
      foot = new THREE.Vector3(),
      hub = new THREE.Vector3(),
      at = new THREE.Vector3();

    let best: string | null = null,
      bd = Infinity;

    for (const s of turbineSites(this.ctx)) {
      if ((s.stage ?? 0) < 1 || !this.turbines.has(s.id)) continue;

      foot.set(s.x, 0, s.z);
      hub.set(s.x, tm.hub, s.z);

      // the tower (a generous 0.12 R round it), and the rotor's disc as a ball round the hub
      const tower = ray.distanceSqToSegment(foot, hub, at) < (0.12 * R) ** 2 ? at.distanceTo(ray.origin) : Infinity,
        rotor =
          (s.stage ?? 0) >= 3 && ray.distanceSqToPoint(hub) < R * R
            ? ray.closestPointToPoint(hub, at).distanceTo(ray.origin)
            : Infinity,
        d = Math.min(tower, rotor);

      if (d < bd) {
        bd = d;
        best = s.id;
      }
    }

    return best;
  }

  /** The farm site under the cursor: the nearest turbine within a hex's reach of the point on the sea, or null. (By
   *  distance, not by hex key: a drawn farm's sites are named T1, T2… and stand where they were drawn.) */
  pickSite(ndc: THREE.Vector2, camera: THREE.Camera): Site | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const hit = new THREE.Vector3();

    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit)) return null;

    let best: Site | null = null,
      bd = this.ctx.size;

    for (const s of turbineSites(this.ctx)) {
      const d = Math.hypot(s.x - hit.x, s.z - hit.z);

      if (d < bd) {
        best = s;
        bd = d;
      }
    }

    return best;
  }
}
