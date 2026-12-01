// The campaign's work, drawn: the loads that ride a crane hook (a
// tower, a nacelle, a blade in its yoke, a TP, each site's jacket, the substations' jackets and topsides, a monopile),
// the quay's transporters (SPMTs) that bring each part from the laydown yard to the quay edge under a crane, and
// every vessel's work each frame. What a vessel's work looks like is a work presenter registered by her role
// (the app's `render.work` registry; the built-ins in work-roles.ts): it poses her deck cargo, her gear and any lift, and says where her crane should look.
import * as THREE from 'three';
import { craneLift, type LiftRig, type LoadPose } from './views/crane';
import { isMesh, turbinePart, PILE_RUST, type Models } from './views/models';
import { portToWorld, worldToPort } from './map';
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
import { clamp01, found, isNumber, lookup } from '../../kernel';
import type { Registry } from '../../kernel';

/** The blade yoke: rotor centre to the blade's centre of gravity (43.3 m on the 15 MW's 117 m blade;
 *  scaled with the rotor of the build pack's turbine). */
let cog = 43.3;

export const bladeCog = (): number => cog;

export function scaleBlades(D: number): void {
  cog = 43.3 * (D / 240);
}

export const SPMT_H = 2.6; // the transporters' deck height: a part rides this high on them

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
  /** Carrier's pile rolling off on its transporter. */
  mover: THREE.Group | null = null;
  private quaySpmt = new THREE.Group();
  readonly tmpA = new THREE.Object3D();
  readonly tmpB = new THREE.Object3D();
  private tmpC = new THREE.Object3D();

  constructor(
    readonly host: WorksHost,
    models: Models,
    /** Each role's work presenter, by role (the app's registry). */
    private readonly work: Registry<WorkPresenter>,
  ) {
    this.makeCarried(models);
  }

  get ctx(): SimContext {
    return this.host.ctx;
  }

  // Loads that ride a crane hook: a tower, a nacelle, a blade in its yoke, a TP; a jacket per jacket site.
  private makeCarried(models: Models): void {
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

    // a monopile lying on its side (Anvil's loadout from the quay), the size of her deck piles
    const lying = (size: THREE.Vector3, color = PILE_RUST) => {
      const len = Math.max(size.x, size.y, size.z),
        r = Math.min(...[size.x, size.y, size.z].filter((v) => v < len * 0.99)) / 2 || 4;

      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 24).rotateZ(Math.PI / 2), toonFor(color));

      const flange = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 1.06, r * 1.06, 1.2, 24).rotateZ(Math.PI / 2).translate(len / 2 - 0.6, 0, 0),
        toonFor('#3A424A'),
      );

      for (const m of [body, flange]) {
        m.castShadow = true;
        g.add(m);
      }

      g.userData.r = r;
      g.userData.len = len;

      return g;
    };

    const anvil = Object.values(h.views).find((v) => v.kind === 'fiv'),
      carrier = Object.values(h.views).find((v) => v.kind === 'barge');

    const deck0 = anvil?.deckSlots?.[0];

    if (deck0) C.monopile = lying(deck0.size);
    // Carrier's piles roll off on a self-propelled modular transporter (SPMT): a pile and the trailer under it
    const feed0 = carrier?.feederSlots?.[0];

    if (feed0) {
      const pile = lying(feed0.size),
        r = loadNum(pile, 'r'),
        len = loadNum(pile, 'len');

      const spmt = new THREE.Group();

      for (const x of [-len * 0.3, len * 0.3]) {
        // two trailers, each a deck on rows of wheels, a saddle on top
        const deck = new THREE.Mesh(new THREE.BoxGeometry(18, 1.4, r * 3.2), toonFor('#E8762C'));
        deck.position.set(x, -r - 1.4, 0);
        const wheels = new THREE.Mesh(new THREE.BoxGeometry(16, 1.2, r * 3), toonFor('#2A3038'));
        wheels.position.set(x, -r - 2.7, 0);
        const saddle = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.4, r * 2.2), toonFor('#3A424A'));
        saddle.position.set(x, -r - 0.2, 0);
        spmt.add(deck, wheels, saddle);
      }

      spmt.traverse((o) => {
        if (isMesh(o)) o.castShadow = true;
      });
      const mover = new THREE.Group();
      mover.add(pile, spmt);
      mover.userData.r = r;
      mover.visible = false;
      h.world.add(mover);
      this.mover = mover;
    }

    for (const o of Object.values(C)) {
      o.visible = false;
      h.world.add(o);
    }

    // the quay's own SPMT pair: it drives each part from the laydown yard to the quay edge under the crane
    for (let i = 0; i < 2; i++) {
      const t = new THREE.Group();
      const deck = new THREE.Mesh(new THREE.BoxGeometry(1, 1.4, 1).translate(0, -0.7, 0), toonFor('#E8762C'));
      const wheels = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.2, 0.94).translate(0, -2, 0), toonFor('#2A3038'));
      deck.castShadow = wheels.castShadow = true;
      t.add(deck, wheels);
      this.quaySpmt.add(t);
    }

    this.quaySpmt.visible = false;
    h.world.add(this.quaySpmt);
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

    if (this.mover) this.mover.visible = false;
    this.quaySpmt.visible = false;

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

  /** The quay edge abeam a vessel's crane, where a part from the laydown yard is staged for the lift: the yard is
   * 200 m and more back from the berths and the cranes reach ~150 m, so each part comes on the SPMTs. Returns the
   * pick pose moved there (and up onto the trailers), from the pose it had in the yard. */
  quayStage(v: VesselView, yardPick: LoadPose, half: number): THREE.Object3D {
    const pv = found(v.crane, `${v.id}'s crane`).pivot.getWorldPosition(new THREE.Vector3()),
      lp = worldToPort(pv.x, pv.z),
      ly = worldToPort(yardPick.position.x, yardPick.position.z);

    const lx = lp.x + Math.max(-20, Math.min(20, ly.x - lp.x)),
      w = portToWorld(lx, -Math.max(9, half + 5));

    const out = this.tmpC;
    out.quaternion.copy(yardPick.quaternion);
    out.position.set(w.x, yardPick.position.y + SPMT_H, w.z);

    return out;
  }
  /** The SPMT pair under a part at pose (standing: one trailer under its base; lying: two along its axis). */
  placeSpmt(
    pose: LoadPose,
    footY: number,
    size: number,
    lying: boolean,
    axisLen = 0,
    along: THREE.Vector3 | null = null,
  ): void {
    const g = this.quaySpmt,
      a = g.children[0],
      b = g.children[1];

    g.visible = true;
    g.position.set(pose.position.x, footY + SPMT_H, pose.position.z);

    if (!lying || !along) {
      g.quaternion.identity();
      a.position.set(0, 0, 0);
      a.scale.set(size + 4, 1, size + 4);
      b.visible = false;

      return;
    }

    const d = along.clone().setY(0).normalize();
    g.quaternion.setFromUnitVectors(V(1, 0, 0), d);
    b.visible = true;
    a.position.set(axisLen * 0.2, 0, 0);
    b.position.set(axisLen * 0.65, 0, 0);

    for (const t of [a, b]) t.scale.set(14, 1, size + 3);
  }

  /** The turbine sets' parts still on the quay [towers, nacelles, blade racks]: while Sea Giant loads, the set on
   * her crane leaves the quay part by part (its tower first, then the nacelle, then the blades). */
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

    return [n, n + (j < 1 ? 1 : 0), n + (j < 4 ? 1 : 0)];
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
