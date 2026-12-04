// What each role's work looks like, registered by role (WORK_PRESENTERS): Sea Giant's
// deck sets and lifts, Heron's TPs, Atlas's jackets, pin piles and topsides, Anvil's pile loadout and her hook on the
// hammer, Carrier's piles rolling off, Beacon's gangway, the cable layers' cables over the stern.
import * as THREE from 'three';
import { allCables, books, legPos, piling, site, turbineSites, towVessel } from '../../game/owf/queries';
import {
  bladeCog,
  SPMT_H,
  loadData,
  loadNum,
  lyingAlong,
  type WorkFrame,
  type WorkPresenter,
  type Works,
} from './works';
import { clamp01, found } from '../../kernel';
import type { Site } from '../../libs/maritime/components';
import type { StepSpec } from '../../libs/maritime/jobs/spec';
import type { VesselView } from './views/fleet';
import type { LoadPose } from './views/crane';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const smooth = (e: number) => e * e * (3 - 2 * e);

/** A part a WTIV carries. */
type Part = 'tower' | 'nacelle' | 'blade';

/** Sea Giant's deck: the parts aboard, the one in her crane, the part of a set coming aboard at the quay. */
interface WtivDeck {
  towers: number;
  nacelles: number;
  blades: number;
  /** The part in her crane at the turbine (a step's part: a tower, a nacelle, a blade). */
  lifting: string | null;
  load: { part: Part; q: number; j: number; k: number } | null;
}

/** Her deck now: the sets aboard, less what she is lifting, plus a part-built turbine's nacelle and blades (they stay
 *  on her deck until she finishes it, even after a storm call), or the loadout's count at the quay. */
function wtivDeck(w: Works, { crew: sp, st, working }: WorkFrame, s: Site | undefined): WtivDeck {
  const building = (x: { stage?: number }) => (x.stage ?? 0) >= 1 && (x.stage ?? 0) < 6;
  const pb = s && building(s) ? s : turbineSites(w.ctx).find(building);

  const stage = pb?.stage ?? 0,
    partial = !!pb;

  const lifting = working && st?.kind === 'work' && st.part ? st.part : null;

  if (working && st?.id === 'load' && st.n) {
    // loadout: tower, nacelle, three blades per set, from the quay
    const { k, j, q } = w.loadPart(sp, st);

    return {
      towers: k + (j >= 1 ? 1 : 0),
      nacelles: k + (j >= 2 ? 1 : 0),
      blades: 3 * k + Math.max(0, j - 2),
      lifting,
      load: { part: j === 0 ? 'tower' : j === 1 ? 'nacelle' : 'blade', q, j, k },
    };
  }

  return {
    towers: sp.cargo - (lifting === 'tower' ? 1 : 0),
    nacelles: sp.cargo + (partial && stage < 2 ? 1 : 0) - (lifting === 'nacelle' ? 1 : 0),
    blades: 3 * sp.cargo + (partial ? 3 - Math.max(0, stage - 2) : 0) - (lifting === 'blade' ? 1 : 0),
    lifting,
    load: null,
  };
}

/** How many of a part are on her deck. */
const countOf = (D: WtivDeck, part: string): number =>
  part === 'tower' ? D.towers : part === 'nacelle' ? D.nacelles : D.blades;

/** A part's deck slot, by its place in the stack. */
const slotOf = (v: VesselView, part: string, i: number): THREE.Group | undefined => {
  const deck = v.deck ?? {};

  return (part === 'tower' ? deck.towers : part === 'nacelle' ? deck.nacelles : deck.blades)?.[i];
};

/** The loadout at the quay: the SPMTs drive the part from its laydown yard to the quay's edge under her crane, then
 *  she lifts it from the trailers onto its slot. */
function wtivLoadout(w: Works, { crew: sp, v }: WorkFrame, D: WtivDeck, load: NonNullable<WtivDeck['load']>) {
  const obj = w.carried[load.part],
    slot = slotOf(v, load.part, countOf(D, load.part)),
    pick = w.tmpA,
    set = w.tmpB;

  if (!slot) return null;
  slot.getWorldPosition(set.position);
  slot.getWorldQuaternion(set.quaternion);

  // from the set's own place in the laydown yard: the standing tower, the nacelle, the blade rack
  const i = books(w.ctx).sets,
    yd = w.host.mainland.slot(
      load.part === 'tower' ? 'towers' : load.part === 'nacelle' ? 'nacelles' : 'blades',
      load.part === 'nacelle' ? Math.floor(i / 2) : i,
    );

  const foot = yd.position.y - yd.size.y / 2,
    blade = load.part === 'blade',
    axis = V(0, 1, 0).applyQuaternion(set.quaternion);

  pick.quaternion.copy(set.quaternion);
  pick.position.copy(yd.position).setY(foot);

  if (blade) pick.position.addScaledVector(axis.clone().setY(0), -bladeCog()).setY(yd.position.y);

  const stg = w.quayStage(v, pick, blade ? 3 : Math.max(yd.size.x, yd.size.z) / 2),
    DRIVE = 0.35;

  const size = blade ? Math.min(yd.size.x, yd.size.z, 6) : Math.max(yd.size.x, yd.size.z);

  if (load.q < DRIVE) {
    const e = clamp01(load.q / DRIVE),
      k = smooth(e);

    obj.visible = true;
    obj.quaternion.copy(pick.quaternion);
    obj.position.lerpVectors(pick.position, stg.position, k);
    obj.position.y = pick.position.y + SPMT_H * Math.min(1, e * 6);
    w.placeSpmt(obj, foot, size, blade, loadData(obj).height ?? 117, axis);

    return null;
  }

  const lq = (load.q - DRIVE) / (1 - DRIVE);

  if (lq < 0.3) w.placeSpmt(stg, foot, size, blade, loadData(obj).height ?? 117, axis);

  return w.craneLift(v, lq, stg, set, obj, w.rigFor(load.part, obj, `load:${sp.i}:${load.k}:${load.j}`));
}

/** A lift at the turbine: tower, nacelle or blade from her deck onto it. */
function wtivLift(w: Works, { v, p }: WorkFrame, D: WtivDeck, s: Site, st: StepSpec, lifting: string) {
  const turb = found(w.host.turbines.get(s.id), `the turbine at ${s.id}`),
    obj = w.carried[lifting],
    slot = slotOf(v, lifting, Math.max(0, countOf(D, lifting))),
    pick = w.tmpA,
    set = w.tmpB;

  if (!slot) return null;
  slot.getWorldPosition(pick.position);
  slot.getWorldQuaternion(pick.quaternion);

  if (lifting === 'blade') {
    // the turning gear brings the empty flange round first
    turb.gear = smooth(Math.min(1, p / 0.12));
    turb.update(0, s, w.host.night, w.host.realT, w.host.underwater);
    turb.bladeSlotPose(found(st.n, "the blade's number") - 1, set);
  } else {
    set.position.set(s.x, loadData(obj).base ?? 0, s.z);
    set.quaternion.setFromEuler(new THREE.Euler(0, lifting === 'nacelle' ? (s.yaw ?? 0) : 0, 0));
  }

  return w.craneLift(v, p, pick, set, obj, w.rigFor(lifting, obj, `${s.id}:${st.id}`));
}

// Sea Giant: deck sets, then tower, nacelle and blades onto the TP (or aboard at the quay).
const wtiv: WorkPresenter = (w, f) => {
  const { crew: sp, v, st } = f,
    s = sp.task?.site ? site(w.ctx, sp.task.site) : undefined,
    D = wtivDeck(w, f, s);

  v.setCargo?.(Math.max(0, D.towers), Math.max(0, D.nacelles), Math.max(0, D.blades));
  v.group.updateMatrixWorld(true);

  if (D.load) return wtivLoadout(w, f, D, D.load);

  return D.lifting && s && st ? wtivLift(w, f, D, s, st, D.lifting) : null;
};

// Heron: a TP from her deck onto the monopile, bolted, then away; in operations, her crane over the nacelle for a big
// exchange (a gearbox, a blade).
const tpj: WorkPresenter = (w, { crew: sp, v, st, working, p }) => {
  const s = sp.task?.site ? site(w.ctx, sp.task.site) : undefined;

  if (working && st?.id === 'exchange') {
    const at = st.site ? w.host.turbines.get(st.site)?.nacelleAt() : undefined;

    return at ?? null;
  }

  const lifting = working && st?.id === 'tp'; // (once set, the TP stands on its pile: turbine.js)
  v.setCargo?.(sp.cargo - (lifting ? 1 : 0));
  const slot = v.deck?.tps?.[Math.max(0, sp.cargo - 1)];

  if (!s || !lifting || !slot) return null;

  const obj = w.carried.tp,
    pick = w.tmpA,
    set = w.tmpB;

  v.group.updateMatrixWorld(true);
  slot.getWorldPosition(pick.position);
  slot.getWorldQuaternion(pick.quaternion);
  set.position.set(s.x, loadData(obj).base ?? 0, s.z);
  set.quaternion.identity();
  obj.visible = true;

  return w.craneLift(v, p, pick, set, obj, w.rigFor('tp', obj, `${s.id}:tp`));
};

// Atlas: the jacket from her barge onto the seabed; then her crane over each sleeve while the pin piles go in; on a
// substation, its topside from the barge onto the jacket.
const sscv: WorkPresenter = (w, { crew: sp, v, st, working, p }) => {
  const ctx = w.ctx,
    s = sp.task?.site ? site(ctx, sp.task.site) : undefined;

  if (!s?.jacket) return null;
  const barge = w.host.views[towVessel(ctx).id];

  const fromBarge = (part: 'topside' | 'jacket') => {
    const obj = w.carried[`${part}:${s.id}`];

    if (!obj || !barge?.tug) return null;

    const pick = w.tmpA,
      set = w.tmpB;

    barge.tug.cargoWorld(pick.position);
    // a topside's legs, a jacket's mudmats on the barge's grillage
    pick.position.y += part === 'jacket' ? loadNum(obj, 'depth') : -loadNum(obj, 'base');
    pick.quaternion.copy(barge.group.quaternion);
    set.position.set(s.x, 0, s.z);
    set.quaternion.identity();

    return w.craneLift(v, p, pick, set, obj, w.rigFor(part, obj, `${s.id}:${part}`));
  };

  if (working && st?.id === 'topside') return fromBarge('topside');

  if (working && st?.id === 'jacket') return fromBarge('jacket');

  // the hammer's line into the sea over the sleeve: the leg being driven, or (repositioning) the next
  const pin = piling(ctx).pin,
    leg = pin?.site === s.id ? pin.leg : st?.id === 'reposition' ? (s.jkt?.legs ?? 0) + 1 : null;

  if (!leg || leg > 4 || !['watch', 'soft', 'drive', 'reposition'].includes(st?.id ?? '')) return null;

  const pile = s.station
      ? w.host.stations.find((x) => x.site.id === s.id)?.pins[leg - 1]
      : w.host.turbines.get(s.id)?.pinOf(leg),
    at = pile ? pileXZ(pile) : legPos(s, leg);

  return V(at.x, 4, at.z);
};

/** Where a jacket's pin pile stands (its model's geometry is in place: the node has no position of its own). It
 *  only moves up and down as it is driven: measured once. */
const pileAt = new WeakMap<THREE.Object3D, { x: number; z: number }>();

function pileXZ(pile: THREE.Object3D): { x: number; z: number } {
  let at = pileAt.get(pile);

  if (!at) {
    const c = new THREE.Box3().setFromObject(pile).getCenter(V());
    pileAt.set(pile, (at = { x: c.x, z: c.z }));
  }

  return at;
}

// Anvil: her crane upends the pile off the deck into the gripper and lowers it, then holds the hammer on the pile
// (the piling view moves the pile and the hammer; the hook follows them).
const fiv: WorkPresenter = (w, { crew: sp, v, st, working, p }) => {
  const obj = w.carried.monopile,
    slots = v.deckSlots;

  if (working && st?.id === 'load' && st.n && obj && slots) {
    // her crane loads the piles from the quay, one by one
    const N = st.n,
      x = Math.min(p * N, N - 1e-6),
      k = Math.floor(x),
      u = x - k;

    const pick = w.tmpA,
      set = w.tmpB;

    const deck = slots[Math.min(slots.length - 1, sp.cargo)];

    if (!deck) return null;

    const yd = w.host.mainland.slot('piles', books(w.ctx).stock),
      ds = v.slotWorld(deck);

    pick.position.copy(yd.position);
    pick.quaternion.copy(lyingAlong(yd));
    set.position.copy(ds.position);
    set.quaternion.copy(lyingAlong(ds));

    // the pile comes from the yard on the SPMTs to the quay edge under her crane, then she lifts it aboard
    const foot = yd.position.y - yd.size.y / 2,
      r = loadNum(obj, 'r'),
      len = loadNum(obj, 'len'),
      DRIVE = 0.3;

    const axis = V(1, 0, 0).applyQuaternion(pick.quaternion),
      stg = w.quayStage(v, pick, r + 2);

    // trailers from the pile's end
    const tail = (pose: LoadPose): LoadPose => ({
      position: pose.position.clone().addScaledVector(axis, -len / 2),
      quaternion: pose.quaternion,
    });

    if (u < DRIVE) {
      const e = clamp01(u / DRIVE),
        q = smooth(e);

      obj.visible = true;
      obj.quaternion.copy(pick.quaternion);
      obj.position.lerpVectors(pick.position, stg.position, q);
      obj.position.y = pick.position.y + SPMT_H * Math.min(1, e * 6);
      w.placeSpmt(tail(obj), foot, 2 * r, true, len, axis);

      return null;
    }

    const lq = (u - DRIVE) / (1 - DRIVE);

    if (lq < 0.3) w.placeSpmt(tail(stg), foot, 2 * r, true, len, axis);

    return w.craneLift(v, lq, stg, set, obj, w.rigFor('monopile', obj, `pileload:${sp.i}:${k}`));
  }

  return w.host.piling.craneTarget ? w.host.piling.craneTarget.clone() : null;
};

// Carrier: her piles shown as many as she carries; unloading, each rolls off on a transporter to its saddle on the
// quay (the last one first).
const barge: WorkPresenter = (w, { crew: sp, v, st, working, p }) => {
  const feeder = v.feeder,
    slots = v.feederSlots;

  if (!feeder || !slots) return null;
  const unloading = !!(working && st?.id === 'unload' && st.n);

  const N = st?.n ?? 0,
    x = unloading ? Math.min(p * N, N - 1e-6) : 0,
    k = Math.floor(x),
    u = x - k;

  const aboard = unloading ? N - k - 1 : sp.cargo;
  feeder.forEach((o, i) => (o.visible = i < aboard));
  const m = w.mover;

  if (!m) return null;
  m.visible = unloading;
  const fs = slots[Math.min(slots.length - 1, N - k - 1)];

  if (!unloading || !fs) return null;

  const from = v.slotWorld(fs),
    to = w.host.mainland.slot('piles', books(w.ctx).stock);

  const lift = 1.2;

  const a = from.position.clone(),
    b = to.position.clone();

  const along = smooth(clamp01((u - 0.12) / 0.76));
  m.position.lerpVectors(a, b, along);
  m.position.y =
    u < 0.12
      ? a.y + lift * smooth(u / 0.12)
      : u > 0.88
        ? b.y + lift * (1 - smooth((u - 0.88) / 0.12))
        : a.y + (b.y - a.y) * along + lift;
  m.quaternion.slerpQuaternions(lyingAlong(from), lyingAlong(to), along); // it turns as it is driven round

  return null;
};

/** A turbine's transition-piece platform: its radius and its deck's height (as modelled). */
const TP_PLATFORM = { r: 9.2, y: 20.4 };

/** The topside's footprint and lowest deck, world (a substation's topside doesn't move: measured once). */
const topsideBox = new WeakMap<THREE.Object3D, THREE.Box3>();

// Beacon: the gangway onto the platform for walk-to-work (commissioning, repairs): it lands on the platform's edge
// nearest its slew ring, a substation topside's or a turbine's transition piece's.
const sov: WorkPresenter = (w, { v, st, working }) => {
  const s = working && st?.gangway ? site(w.ctx, st.gangway) : undefined,
    ring = v.gangway?.getWorldPosition(V());

  if (!s || !ring) {
    v.setGangway(null);

    return null;
  }

  const topside = s.station ? w.host.stations.find((x) => x.site.id === s.id)?.topside : undefined;

  if (topside) {
    let b = topsideBox.get(topside);

    if (!b) topsideBox.set(topside, (b = new THREE.Box3().setFromObject(topside)));
    v.setGangway(
      V(Math.max(b.min.x, Math.min(b.max.x, ring.x)), b.min.y + 4, Math.max(b.min.z, Math.min(b.max.z, ring.z))),
    );

    return null;
  }

  const d = Math.hypot(ring.x - s.x, ring.z - s.z) || 1,
    k = TP_PLATFORM.r / d;

  v.setGangway(V(s.x + (ring.x - s.x) * k, TP_PLATFORM.y, s.z + (ring.z - s.z) * k));

  return null;
};

// The cable layers: Spindle's cable to the structure in a pull-in, astern while she lays; Lodestar's export cable
// ashore to the duct's exit off the beach, into the J-tube at a substation, astern as she lays and ploughs.
const cableLayer =
  (pullAt: (id: string, end: 'a' | 'b' | undefined, n: number) => number | null): WorkPresenter =>
  (w, { v, st, working }) => {
    const c = working && st?.cable ? allCables(w.ctx).find((x) => x.id === st.cable) : undefined;

    if (!c || !st) {
      v.setCable(null);

      return null;
    }

    const at = pullAt(st.id, st.end, c.pts.length);

    if (at !== null) v.setCable('pull', c.pts[at]);
    else if (st.id === 'lay') v.setCable('lay', undefined, c.id);
    else v.setCable(null);

    return null;
  };

const clv = cableLayer((id) => (id === 'pull1' ? 0 : id === 'pull2' ? 1 : null));

const eclv = cableLayer((id, end, n) => (id === 'shore' ? 1 : id === 'pull' ? (end === 'a' ? 0 : n - 1) : null));

/** The built-in roles' work, by role: the `present.render` app plugin registers them. */
export const WORK_PRESENTERS = { wtiv, tpj, sscv, fiv, barge, sov, clv, eclv } satisfies Record<string, WorkPresenter>;
