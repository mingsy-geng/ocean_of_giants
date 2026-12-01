// Crane lifts driven by the crane's own joints, as on a real offshore crane (a leg-encircling crane on a jack-up,
// or the revolving cranes of a crane vessel): the load hangs plumb under the boom tip and only moves because the
// crane hoists (wire length), slews (an arc about the king pin) and luffs (the radius). The joints move one after
// another with overlap, eased at every start and stop, and at creep speed for the final set-down; the hook never
// rises closer than the rigging allows to the sheave; the radius stays between the boom's steepest and flattest
// angles. Tag lines (tugger winches on the boom) turn the load with the slew and square it up for the set-down.
// Blades hang level from a yoke at their centre of gravity and go into the hub horizontally, root first, along
// their own axis; nacelles, towers and transition pieces are lowered vertically onto their flanges.
//
// Timeline over the step's progress p:  0-0.08 boom over the pick, hook down · 0.08-0.13 slings on ·
// 0.13-0.30 hoist clear · 0.30-0.68 slew, luff and hoist to the travel height · 0.68-0.90 set down (blades:
// the axial approach) · 0.90-1 hold while it is bolted.
import * as THREE from 'three';
import { clamp01, found, lerp, wrapAngle } from '../../../kernel';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const ease = (x: number) => {
  x = clamp01(x);

  return x * x * (3 - 2 * x);
};

const creep = (x: number) => {
  x = clamp01(x);

  return 1 - (1 - x) ** 3;
}; // fast approach, creeping finish

const phase = (p: number, a: number, b: number) => clamp01((p - a) / (b - a));

/** A crane on a vessel's view: its king pin (pivot), the boom's hinge, and its state. */
export interface CraneRig {
  conf: { boomL: number };
  pivot: THREE.Object3D;
  hinge: THREE.Object3D;
  yaw: number;
  luff: number;
  lift: { key: string; th: number; r: number } | null;
  updateWires(): void;
}

/** A pose a load rests at. */
export interface LoadPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

/** How a load is rigged for a lift. */
export interface LiftRig {
  key: string;
  attach: THREE.Vector3;
  rig: number;
  clear?: number;
  blade?: boolean;
  axis?: THREE.Vector3;
  approach?: number;
  spread?: number;
}

const UP = V(0, 1, 0);

export const MIN_WIRE = 6; // hook block + sheave: the hook stays this far below the tip

const MAX_LUFF = THREE.MathUtils.degToRad(84),
  MIN_LUFF = THREE.MathUtils.degToRad(15);

// ---- the crane's geometry (in the frame of the pivot's parent: the hull, or the vessel) ----
function geom(view: CraneRig) {
  const L = view.conf.boomL,
    hx = view.hinge.position.x,
    hy = view.hinge.position.y;

  return { L, hx, hy, rMin: hx + L * Math.cos(MAX_LUFF), rMax: hx + L * Math.cos(MIN_LUFF) };
}

/** A point in the crane's own terms: slew angle, radius and height relative to the king pin. */
export interface CraneJoints {
  th: number;
  r: number;
  y: number;
}

// World point -> slew angle, radius and height relative to the king pin.
export function joints(view: CraneRig, world: THREE.Vector3): CraneJoints {
  const par = found(view.pivot.parent, "the crane's mount");
  par.updateWorldMatrix(true, false);
  const v = par.worldToLocal(world.clone()).sub(view.pivot.position);

  return { th: Math.atan2(-v.z, v.x), r: Math.hypot(v.x, v.z), y: v.y };
}

export function hookWorld(view: CraneRig, th: number, r: number, y: number): THREE.Vector3 {
  return found(view.pivot.parent, "the crane's mount").localToWorld(
    V(r * Math.cos(th), y, -r * Math.sin(th)).add(view.pivot.position),
  );
}

export function tipHeight(view: CraneRig, r: number): number {
  const g = geom(view),
    c = Math.min(1, Math.max(-1, (r - g.hx) / g.L));

  return g.hy + g.L * Math.sqrt(1 - c * c);
}

// Put the boom at slew th and radius r (clamped to the boom's luffing range).
export function setBoom(view: CraneRig, th: number, r: number): number {
  const g = geom(view);
  r = Math.min(g.rMax, Math.max(g.rMin, r));
  view.yaw = th;
  view.luff = Math.acos((r - g.hx) / g.L);
  view.pivot.rotation.y = th;
  view.hinge.rotation.z = view.luff;
  view.updateWires();

  return r;
}

export function radiusOf(view: CraneRig): number {
  const g = geom(view);

  return g.hx + g.L * Math.cos(view.luff);
}

// Yaw (about world up) of a local axis of a load in orientation q.
function yawOf(q: THREE.Quaternion, axis: THREE.Vector3) {
  const d = axis.clone().applyQuaternion(q);

  return Math.atan2(-d.z, d.x);
}

const qY = (a: number) => new THREE.Quaternion().setFromAxisAngle(UP, a);

/**
 * One frame of a lift. p: progress 0..1 of the lift step. pick / set: {position, quaternion} of the load where it
 * rests before and after. obj: the load (positioned here). o: { key (identifies this lift), attach (lift point in
 * the load's frame), rig (slings: lift point to hook), clear (height over the set point for the travel),
 * blade (axial approach), axis (the load's local axis for yaw; blades: +y), approach (m) }.
 * env: { t (real seconds), wind (m/s at the hook) } for a little pendulum sway.
 * Returns the hook and the lift point in world, the load's turn and axis, and whether it hangs in its slings: for
 * drawing the wire, the slings and the tugger lines.
 */
/** One frame of a lift, for drawing it (craneLift). */
export interface LiftFrame {
  hook: THREE.Vector3;
  attach: THREE.Vector3;
  q: THREE.Quaternion;
  axis: THREE.Vector3;
  slung: boolean;
}

export function craneLift(
  view: CraneRig,
  p: number,
  pick: LoadPose,
  set: LoadPose,
  obj: THREE.Object3D,
  o: LiftRig,
  env: { t: number; wind: number } | null | undefined,
): LiftFrame {
  const axis = o.axis ?? (o.blade ? V(0, 1, 0) : V(1, 0, 0));

  if (!view.lift || view.lift.key !== o.key) view.lift = { key: o.key, th: view.yaw, r: radiusOf(view) };
  const start = view.lift;
  // where the hook must be to hold the load at its pick and set poses
  const attachAt = (pose: LoadPose) => o.attach.clone().applyQuaternion(pose.quaternion).add(pose.position);

  const hookPick = attachAt(pick).add(V(0, o.rig, 0)),
    hookSet = attachAt(set).add(V(0, o.rig, 0));

  const a1 = axis.clone().applyQuaternion(set.quaternion).setY(0).normalize();
  const hookStand = o.blade ? hookSet.clone().addScaledVector(a1, o.approach ?? 8) : hookSet;

  const J0 = joints(view, hookPick),
    J1 = joints(view, hookStand),
    JS = joints(view, hookSet);

  const ceiling = (r: number) => tipHeight(view, r) - MIN_WIRE;
  const yA = Math.min(J0.y + 22, ceiling(J0.r)); // hoisted clear of the deck
  const yT = o.blade ? J1.y : Math.max(yA, JS.y + (o.clear ?? 0)); // travel height (blades: at hub height)

  // joints over the timeline
  let th: number,
    r: number,
    y: number,
    air = 1;

  const dth = (a: number, b: number) => a + wrapAngle(b - a);

  if (p < 0.13) {
    // boom over the pick, hook down, slings on
    const e = ease(phase(p, 0, 0.08));
    th = lerp(start.th, dth(start.th, J0.th), e);
    r = lerp(start.r, J0.r, e);
    y = J0.y;
    air = 0;
  } else if (p < 0.3) {
    // hoist clear
    th = J0.th;
    r = J0.r;
    y = lerp(J0.y, yA, ease(phase(p, 0.13, 0.3)));
    air = phase(p, 0.13, 0.2);
  } else if (p < 0.68) {
    // slew, luff and hoist, overlapping
    const es = ease(phase(p, 0.3, 0.68)),
      el = ease(phase(p, 0.36, 0.68)),
      eh = ease(phase(p, 0.3, 0.56));

    th = lerp(J0.th, dth(J0.th, J1.th), es);
    r = lerp(J0.r, J1.r, el);
    y = lerp(yA, yT, eh);
  } else if (p < 0.9) {
    // set down, creeping at the end
    const e = creep(phase(p, 0.68, 0.9));

    if (o.blade) {
      th = lerp(J1.th, dth(J1.th, JS.th), e);
      r = lerp(J1.r, JS.r, e);
      y = lerp(J1.y, JS.y, e);
    } else {
      th = J1.th;
      r = J1.r;
      y = lerp(yT, JS.y, e);
    }

    air = 1 - phase(p, 0.84, 0.9);
  } else {
    th = JS.th;
    r = JS.r;
    y = JS.y;
    air = 0;
  }

  r = setBoom(view, th, r);
  y = Math.min(y, ceiling(r));
  const wire = tipHeight(view, r) - y;

  // tag lines: the load turns with the slew, from its pick heading to its set heading; blades level, rolled into the hub's pitch
  const psi0 = yawOf(pick.quaternion, axis),
    psi1 = yawOf(set.quaternion, axis);

  const alpha0 = wrapAngle(psi0 - J0.th),
    alpha1 = wrapAngle(psi1 - J1.th);

  // the tuggers turn the load relative to the boom by dA; of the equivalent turns, the one with the least turning
  // relative to the boom plus in the world (a load is never spun round more than it must be)
  const dTh = wrapAngle(J1.th - J0.th),
    dA0 = wrapAngle(alpha1 - alpha0);

  const dA = [dA0, dA0 - 2 * Math.PI, dA0 + 2 * Math.PI].reduce((b, x) =>
    Math.abs(x) + Math.abs(dTh + x) < Math.abs(b) + Math.abs(dTh + b) ? x : b,
  );

  const eTag = ease(phase(p, 0.3, 0.66));
  let psi: number;

  if (p < 0.3) psi = psi0;
  else if (p < 0.68) psi = th + alpha0 + dA * eTag;
  else psi = psi1;
  const rollEnd = qY(psi0 - psi1).multiply(set.quaternion); // the set orientation turned back to the pick heading
  const q = qY(psi - psi0).multiply(pick.quaternion.clone().slerp(rollEnd, eTag));

  if (p >= 0.9) q.copy(set.quaternion);

  // a little pendulum in the wind while airborne (tag lines keep it small); period of a pendulum of this wire length
  const hook = hookWorld(view, th, r, y);

  if (air > 0 && env) {
    const w = Math.sqrt(9.81 / Math.max(wire + o.rig, 5));
    const amp = Math.min(0.8, 0.05 * (env.wind || 0)) * air;
    hook.x += amp * Math.sin(env.t * w);
    hook.z += amp * 0.4 * Math.sin(env.t * w * 1.3 + 1);
  }

  const attach = hook.clone().add(V(0, -o.rig, 0));
  obj.quaternion.copy(q);
  obj.position.copy(attach).sub(o.attach.clone().applyQuaternion(q));

  if (p >= 0.9) obj.position.copy(set.position);

  if (p < 0.13) {
    obj.position.copy(pick.position);
    obj.quaternion.copy(pick.quaternion);
  }

  return {
    hook:
      p < 0.13 ? hookWorld(view, th, r, lerp(tipHeight(view, r) - MIN_WIRE, J0.y, ease(phase(p, 0.02, 0.1)))) : hook,
    attach: attachAt({ position: obj.position, quaternion: obj.quaternion }),
    q,
    axis: axis.clone().applyQuaternion(q),
    slung: p >= 0.08 && p < 0.97,
  };
}
