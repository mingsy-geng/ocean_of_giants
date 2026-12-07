// The campaign's work, drawn: the loads that ride a crane hook (a
// tower, a nacelle, a blade in its yoke, a TP, each site's jacket, the substations' jackets and topsides, a monopile),
// the quay's transporters (SPMTs) that drive each piece along its route from the yard (yard.ts) to the quay's edge
// under a crane, and every vessel's work each frame. What a vessel's work looks like is a work presenter registered by her role
// (the app's `render.work` registry; the built-ins in work-roles.ts): it poses her deck cargo, her gear and any lift, and says where her crane should look.
import * as THREE from 'three';
import { craneLift, type LiftRig, type LoadPose } from './views/crane';
import { turbinePart, type Models } from './views/models';
import { lyingPile, SPMT_H, type QuayYard, type StockKind } from './views/yard';
import { planRoute, routeAt, type P2 } from './spmt';
import { toon as toonMat } from './npr/materials';
import { books, crewByRole, siteReq, tow } from '../../game/owf/queries';
import { CREW, type Crew } from '../../libs/maritime/components';
import type { SimContext } from '../../libs/maritime/context';
import type { StepSpec } from '../../libs/maritime/jobs/spec';
import type { VesselView, WorldSlot } from './views/fleet';
import type { TurbineView } from './views/turbine';
import type { StationView } from './views/station';
import type { MainlandView } from './views/region';
import type { PilingView } from './views/pilingview';
import { clamp01, found, isNumber, lerp, lookup } from '../../kernel';
import type { Registry } from '../../kernel';

/** The blade yoke: rotor centre to the blade's centre of gravity (43.3 m on the 15 MW's 117 m blade;
 *  scaled with the rotor of the build pack's turbine). */
let cog = 43.3;

export const bladeCog = (): number => cog;

export function scaleBlades(D: number): void {
  cog = 43.3 * (D / 240);
}

export { SPMT_H };

/** The trailers the quay's drives may have out at once (two under a lying piece, one under a standing one). */
const TRAILERS = 8;

/** The routes kept per yard. */
const ROUTES = 32;

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Where a turbine loadout is: set k of N, part j (0 tower, 1 nacelle, 2-4 blades) and that part's progress q. */
export interface LoadoutPlace {
  N: number;
  k: number;
  j: number;
  q: number;
}

/** What a load knows for its lift: its base and height (turbine parts), its top and the depth it stands in
 * (jackets, topsides), a pile's radius and length. */
export interface LoadData {
  base?: number;
  height?: number;
  top?: number;
  depth?: number;
  r?: number;
  len?: number;
}

/** A load's data, from what its view wrote in its userData. */
/** A number its model must give a load (its radius, its length…): its userData has it. */
export const loadNum = (o: THREE.Object3D, k: keyof LoadData): number => found(loadData(o)[k], `the load's ${k}`);

export function loadData(o: THREE.Object3D): LoadData {
  const u = o.userData,
    d: LoadData = {};

  for (const k of LOAD_KEYS) if (isNumber(u[k])) d[k] = u[k];

  return d;
}

const LOAD_KEYS = ['base', 'height', 'top', 'depth', 'r', 'len'] as const;

/** What the works read from the presenter. */
export interface WorksHost {
  readonly ctx: SimContext;
  readonly world: THREE.Group;
  readonly turbines: Map<string, TurbineView>;
  readonly stations: StationView[];
  readonly mainland: MainlandView;
  readonly piling: PilingView;
  readonly views: Record<string, VesselView>;
  readonly vessels: VesselView[];
  readonly realT: number;
  readonly night: number;
  readonly underwater: boolean;
  /** For a load's sway on the hook: real time and the wind at the hook. */
  readonly env2: { t: number; wind: number } | null;
}

/** One vessel's work this frame: her crew, her view, the step in hand, whether she is at it and how far along. */
export interface WorkFrame {
  crew: Crew;
  v: VesselView;
  st: StepSpec | undefined;
  working: boolean;
  p: number;
}

/** Poses a vessel's work; returns where her crane looks (a point), 'crane' when a lift drives it, or null (rest). */
export type WorkPresenter = (w: Works, f: WorkFrame) => THREE.Vector3 | 'crane' | null;

/** Work presenters by role. A plugin adds one for a new role. */

const TOONS: Record<string, THREE.MeshToonMaterial> = {};

const toonFor = (c: string) => (TOONS[c] ??= toonMat(c));

export class Works {
  readonly carried: Record<string, THREE.Group> = {};
  /** Carrier's pile rolling ashore on its transporters. */
  readonly mover: THREE.Group;
  /** The quay's trailers, handed out each frame to the drives under way. */
  private readonly trailers: THREE.Group[] = [];
  private trailersOut = 0;
  readonly tmpA = new THREE.Object3D();
  readonly tmpB = new THREE.Object3D();

  constructor(
    readonly host: WorksHost,
    models: Models,
    /** Each role's work presenter, by role (the app's registry). */
    private readonly work: Registry<WorkPresenter>,
  ) {
    this.mover = this.makeCarried(models);
  }

  get ctx(): SimContext {
    return this.host.ctx;
  }

  /** The quay's yard (made again with the mainland when the map changes). */
  get yard(): QuayYard {
    return this.host.mainland.yard;
  }

  // Loads that ride a crane hook: a tower, a nacelle, a blade in its yoke, a TP; a jacket per jacket site.
  private makeCarried(models: Models): THREE.Group {
    const h = this.host,
      C = this.carried;

    C.tower = turbinePart(models, 'TowerGroup');
    C.nacelle = turbinePart(models, 'NacelleGroup');
    C.blade = turbinePart(models, 'Blade0');
    C.tp = turbinePart(models, 'TPGroup');
    const yoke = new THREE.Group();

    const bar = (w: number, ht: number, d: number, x: number, y: number, z: number, c: string) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, ht, d), toonFor(c));
      m.position.set(x, y, z);
      m.castShadow = true;
      yoke.add(m);
    };

    for (const [x, z] of [
      [-3.2, -3.2],
      [3.2, -3.2],
      [-3.2, 3.2],
      [3.2, 3.2],
    ] as const)
      bar(1.2, 11, 1.2, x, 0, z, '#F7C548');
    bar(7.6, 1.4, 7.6, 0, 5, 0, '#3A424A');
    bar(7.6, 1.4, 7.6, 0, -5, 0, '#3A424A');
    yoke.position.set(0, bladeCog(), 0);
    C.blade.add(yoke);

    for (const [id, t] of h.turbines) {
      // the site's own jacket, stretched to its depth
      if (!t.jacket) continue;

      const g = new THREE.Group(),
        j = t.jacket.clone(true);

      j.visible = true;
      g.add(j);
      g.userData.depth = siteReq(h.ctx, id).depth;
      g.userData.top = new THREE.Box3().setFromObject(j).max.y;
      C[`jacket:${id}`] = g;
    }

    for (const sv of h.stations) {
      // the substations' jackets and topsides
      const id = sv.site.id,
        jg = new THREE.Group(),
        j = sv.jacket.clone(true);

      j.visible = true;
      jg.add(j);
      jg.userData.depth = sv.site.depth;
      jg.userData.top = new THREE.Box3().setFromObject(j).max.y;
      C[`jacket:${id}`] = jg;

      if (!sv.topside) continue;

      const tg = new THREE.Group(),
        tp = sv.topside.clone(true);

      tp.visible = true;
      tg.add(tp);
      const b = new THREE.Box3().setFromObject(tp);
      tg.userData.top = b.max.y;
      tg.userData.base = b.min.y;
      C[`topside:${id}`] = tg;
    }

    // a monopile lying on its side, as the yard keeps them: the one Anvil's crane lifts from the quay, and the one
    // rolling ashore from Carrier
    const pile = this.yard.pile;
    C.monopile = lyingPile(pile.len, pile.r);
    const mover = lyingPile(pile.len, pile.r);
    mover.visible = false;
    h.world.add(mover);

    for (const o of Object.values(C)) {
      o.visible = false;
      h.world.add(o);
    }

    // the quay's trailers: a deck on rows of wheels, scaled to each piece's footprint
    for (let i = 0; i < TRAILERS; i++) {
      const t = new THREE.Group();
      const deck = new THREE.Mesh(new THREE.BoxGeometry(1, 1.4, 1).translate(0, -0.7, 0), toonFor('#E8762C'));
      const wheels = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.2, 0.94).translate(0, -2, 0), toonFor('#2A3038'));
      deck.castShadow = wheels.castShadow = true;
      t.add(deck, wheels);
      t.visible = false;
      h.world.add(t);
      this.trailers.push(t);
    }

    return mover;
  }

  /** A planned crane lift (crane.js) and its rigging: slings to the lift points, tugger lines to a blade's yoke. */
  craneLift(v: VesselView, p: number, pick: LoadPose, set: LoadPose, obj: THREE.Object3D, o: LiftRig): 'crane' {
    const crane = found(v.crane, `${v.id}'s crane`);
    obj.visible = true;
    const r = craneLift(crane, p, pick, set, obj, o, this.host.env2);

    let pts: THREE.Vector3[] = [],
      tugs: THREE.Vector3[] | null = null;

    if (r.slung) {
      if (o.blade) {
        pts = [-2.8, 2.8].map((d) =>
          r.attach
            .clone()
            .addScaledVector(r.axis, d)
            .add(V(0, 5.5, 0)),
        );
        tugs = [-5, 5].map((d) => r.attach.clone().addScaledVector(r.axis, d));
      } else {
        const sp = o.spread ?? 3;
        pts = (
          [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ] as const
        ).map(([a, b]) =>
          V(a * sp, 0, b * sp)
            .applyQuaternion(r.q)
            .add(r.attach),
        );
      }
    }

    crane.rig(r.hook, pts, tugs);

    return 'crane';
  }
  /** How a part is rigged for its lift. */
  rigFor(part: string, obj: THREE.Object3D, key: string): LiftRig {
    const d = loadData(obj),
      h = d.height ?? 20;

    if (part === 'blade') return { key, blade: true, attach: V(0, bladeCog(), 0), rig: 11, approach: 8 };

    if (part === 'jacket') return { key, attach: V(0, d.top, 0), rig: 10, clear: 15, spread: 8 };

    if (part === 'topside') return { key, attach: V(0, d.top, 0), rig: 14, clear: 12, spread: 12 };

    if (part === 'monopile')
      return {
        key,
        attach: V(0, d.r, 0),
        rig: 9,
        clear: 6,
        spread: Math.min(14, found(d.len, "the pile's length") * 0.3),
      };
    const spread = lookup({ tower: 2.6, nacelle: 4, tp: 3 }, part) ?? 3;

    return { key, attach: V(0, h, 0), rig: part === 'tp' ? 5 : 6, clear: 10, spread };
  }

  /** Every vessel's work this frame (after the piling view: Anvil's hook follows it). */
  update(dt: number): void {
    const ctx = this.ctx;

    for (const o of Object.values(this.carried)) o.visible = false;

    this.mover.visible = false;

    for (const t of this.trailers) t.visible = false;
    this.trailersOut = 0;

    for (const v of this.host.vessels) {
      if (v.vessel.hidden) continue;
      const crew = ctx.store.get(v.id, CREW);
      let top: THREE.Vector3 | 'crane' | null = null;

      if (crew) {
        const st = crew.plan[crew.i],
          working = crew.state === 'working' && !!st,
          p = working ? clamp01(crew.progress / st.hours) : 0;

        top = this.work.get(crew.role)?.(this, { crew, v, st, working, p }) ?? null;
      } else if (v.tug) this.towCargo(v);
      const crane = v.crane;

      if (!crane || top === 'crane') continue;
      crane.lift = null;
      crane.aim(top, dt);
      crane.hang(top);
    }
  }

  /**
   * The route a piece drives from its place in the yard (place i of its kind) to the quay's edge under a vessel's
   * crane, planned the first time it is asked for under `key` (the drive) and kept, so the piece keeps to it however
   * the yard changes round it. Its stage is abeam her crane's king pin (a blade rack's: its blades' centre of gravity
   * there), or straight in front of the piece when that is within 20 m, wherever the edge is clear.
   */
  route(v: VesselView, kind: StockKind, i: number, key: string): P2[] {
    const y = this.yard,
      pv = y.toPort(found(v.crane, `${v.id}'s crane`).pivot.getWorldPosition(V())),
      id = `${key}|${kind}:${i}|${Math.round(pv.x)}`,
      hit = y.routes.get(id);

    if (hit) return hit;

    const q = y.slot(kind, i),
      obstacles = y.obstacles({ kind, i });

    const ideal = pv.x - (kind === 'blades' ? y.bladeRoot + bladeCog() : 0);
    const to = y.stage(ideal + Math.max(-20, Math.min(20, q.c.x - ideal)), q.half, obstacles);

    return this.keep(
      id,
      planRoute({ from: q.c, to, half: q.half, obstacles, area: y.plan.area, lane: y.plan.lane }) ?? [q.c, to],
    );
  }

  /** A route kept under its drive's key (the oldest let go past a few dozen). */
  keep(key: string, pts: P2[]): P2[] {
    const r = this.yard.routes;
    r.set(key, pts);

    for (const k of r.keys()) {
      if (r.size <= ROUTES) break;
      r.delete(k);
    }

    return pts;
  }

  /**
   * A piece at e (0..1) of its drive: the trailers come under it and take it up (the first 8%), then drive the route
   * and stop at its end. The yard's rack is placed in the port's frame, any other piece in the world.
   */
  ride(obj: THREE.Object3D, kind: StockKind, route: readonly P2[], e: number): void {
    const y = this.yard,
      c = y.carriage[kind];

    const up = clamp01(e / 0.08),
      p = routeAt(route, (e - 0.08) / 0.92),
      h = lerp(c.yardY, c.rideY, up * up * (3 - 2 * up));

    obj.visible = true;

    if (obj === y.rack) obj.position.set(p.x, h, p.z);
    else {
      y.toWorld(p, h, obj.position);
      obj.quaternion.copy(y.quaternion(c.yaw));
    }

    this.trailersAt(kind, p, h);
  }

  /** A piece's pose on the trailers at the end of its route (its pick, for the crane). */
  staged(kind: StockKind, route: readonly P2[]): LoadPose {
    const y = this.yard,
      c = y.carriage[kind];

    return { position: y.toWorld(route[route.length - 1], c.rideY), quaternion: y.quaternion(c.yaw) };
  }

  /** The trailers under a piece whose centre is at p, its origin at height h (port frame). */
  trailersAt(kind: StockKind, p: P2, h: number): void {
    const y = this.yard,
      c = y.carriage[kind],
      top = h - (c.rideY - (y.ground + SPMT_H)),
      q = y.quaternion();

    for (const t of c.trailers) {
      const o = this.trailers[this.trailersOut++];

      if (!o) return;
      o.visible = true;
      y.toWorld({ x: p.x + t.dx, z: p.z }, top, o.position);
      o.quaternion.copy(q);
      o.scale.set(2 * t.hx, 1, 2 * t.hz);
    }
  }

  /** The turbine sets' parts still in the yard [towers, nacelles, blade racks]: while Sea Giant loads, the set on
   * her crane leaves it part by part (its tower first, then the nacelle, then its rack of blades on the trailers). */
  setsOnQuay(): [number, number, number] {
    const ctx = this.ctx,
      sp = crewByRole(ctx, 'wtiv'),
      st = sp?.plan[sp.i],
      n = books(ctx).sets;

    if (!(
      sp?.state === 'working' &&
      st?.id === 'load' &&
      st.n &&
      Number(st.rt?.picked ?? 0) > Number(st.rt?.landed ?? 0)
    ))
      return [n, n, n];
    const j = this.loadPart(sp, st).j;

    return [n, n + (j < 1 ? 1 : 0), n + (j < 2 ? 1 : 0)];
  }
  /** The loadout's place: set k of N, part j (0 tower, 1 nacelle, 2-4 blades) and its progress q. */
  loadPart(sp: Crew, st: StepSpec): LoadoutPlace {
    const N = st.n ?? 1,
      p = clamp01(sp.progress / st.hours),
      x = Math.min(p * N, N - 1e-6),
      k = Math.floor(x),
      u = x - k,
      marks = [0, 0.35, 0.55, 0.7, 0.85, 1];

    const j = Math.max(
      0,
      marks.findIndex((m, i) => u >= m && u < marks[i + 1]),
    );

    return { N, k, j, q: (u - marks[j]) / (marks[j + 1] - marks[j]) };
  }

  /** The piece riding on its barge (a jacket or a topside, before Atlas lifts it). */
  towCargo(v: VesselView): void {
    const ctx = this.ctx,
      tw = tow(ctx),
      pc = tw.piece;

    if (!pc || tw.cargo <= 0) return;
    const s = siteReq(ctx, pc.site);

    if (pc.kind === 'jacket' ? s.jkt?.set : s.topside) return;

    const at = crewByRole(ctx, 'sscv'),
      st = at?.plan[at.i];

    if (at?.state === 'working' && st?.id === pc.kind && at.task?.site === s.id) return; // on the hook
    const obj = this.carried[`${pc.kind}:${s.id}`];

    if (!obj) return;
    found(v.tug, `${v.id}'s tow`).cargoWorld(obj.position);
    obj.position.y += pc.kind === 'jacket' ? loadNum(obj, 'depth') : -loadNum(obj, 'base');
    obj.quaternion.copy(v.group.quaternion);
    obj.visible = true;
  }
}

/** The orientation of a pile lying in a slot ({ quaternion, size } in the slot's frame): along its longer side. */
export function lyingAlong(slot: WorldSlot): THREE.Quaternion {
  const q = slot.quaternion.clone();

  return slot.size.z > slot.size.x ? q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.PI / 2)) : q;
}
