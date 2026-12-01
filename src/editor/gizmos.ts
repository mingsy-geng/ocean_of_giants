// The gizmos (docs/architecture.md section 9): the map's handles in the 3D world, dragged on the sea's
// plane. They are the 2D chart editor's handles (map-handles.ts), drawn as posts with a cap, sized to stay the same on
// screen as the camera moves, and picked on screen (the nearest within a few pixels). A drop makes the same edit the
// chart editor would.
import * as THREE from 'three';
import type { MapGeometry } from '../libs/maritime/map';
import type { PatchOp } from '../platform/content';
import type { P2 } from '../kernel';
import { colour } from '../present/theme/palette';
import { snap, type MapHandle, type Snapping } from './map-handles';

export interface GizmoHost {
  scene: THREE.Scene;
  camera: THREE.Camera;
  map(): MapGeometry;
  /** The sea's plane under a screen point. */
  groundAt(clientX: number, clientY: number): P2 | null;
  edit(ops: PatchOp[], label: string, target?: string): string | null;
  pick(h: MapHandle | null): void;
  /** The handles to show: the map's, or the open editor's own (the layout's sites). */
  handles(): MapHandle[];
  /** How a dragged handle snaps (the editor's choice). */
  snapping(): Snapping;
}

const PICK_PX = 14;

export class Gizmos {
  readonly group = new THREE.Group();
  private marks = new Map<string, THREE.Group>();
  private drag: { h: MapHandle; to: P2 } | null = null;
  selected: string | null = null;
  private post = new THREE.CylinderGeometry(0.06, 0.06, 1, 6).translate(0, 0.5, 0);
  private cap = new THREE.SphereGeometry(0.32, 12, 8).translate(0, 1.1, 0);

  constructor(private readonly host: GizmoHost) {
    this.group.visible = false;
    this.group.renderOrder = 5;
    this.group.userData.noInk = true;
    host.scene.add(this.group);
  }

  get on(): boolean {
    return this.group.visible;
  }

  set on(v: boolean) {
    this.group.visible = v;

    if (v) this.sync();
  }

  /** Put a mark at every handle (after an edit: the map has changed). */
  sync(): void {
    const seen = new Set<string>();

    for (const h of this.host.handles()) {
      seen.add(h.id);
      let g = this.marks.get(h.id);

      if (!g) {
        g = new THREE.Group();

        const mat = new THREE.MeshBasicMaterial({
          color: colour(h.kind === 'harbour' ? 'highlight' : h.kind === 'site' ? 'accent' : 'accent-2'),
          depthTest: false,
          fog: false,
        });

        g.add(new THREE.Mesh(this.post, mat), new THREE.Mesh(this.cap, mat));
        g.userData.noInk = true;

        for (const m of g.children) m.renderOrder = 5;
        this.group.add(g);
        this.marks.set(h.id, g);
      }

      const at = this.drag?.h.id === h.id ? this.drag.to : h.at;
      g.position.set(at.x, 0, at.z);
      g.userData.kind = h.kind;
    }

    for (const [id, g] of this.marks)
      if (!seen.has(id)) {
        this.group.remove(g);
        this.marks.delete(id);
      }
  }

  /** Each frame: the marks keep their size on screen; the selected one lit. */
  update(camDist: number): void {
    if (!this.on) return;
    const s = Math.max(20, camDist * 0.03);

    for (const [id, g] of this.marks) {
      const big = id === this.selected || g.userData.kind === 'harbour' ? 1.5 : g.userData.kind === 'coast' ? 0.7 : 1;
      g.scale.setScalar(s * big);
    }
  }

  private screen(p: P2, rect: DOMRect): { x: number; y: number } | null {
    const v = new THREE.Vector3(p.x, 0, p.z).project(this.host.camera);

    if (v.z > 1) return null;

    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  private hit(e: MouseEvent): MapHandle | null {
    if (!(e.target instanceof HTMLCanvasElement)) return null;
    const rect = e.target.getBoundingClientRect();

    let best: MapHandle | null = null,
      d = PICK_PX;

    for (const h of this.host.handles()) {
      const s = this.screen(h.at, rect),
        dh = s ? Math.hypot(s.x - e.clientX, s.y - e.clientY) : Infinity;

      if (dh < d) [best, d] = [h, dh];
    }

    return best;
  }

  /** The camera's left-drag tool while the gizmos are on: true if it took the event. */
  tool(phase: 'down' | 'move' | 'up', e: PointerEvent): boolean {
    if (!this.on) return false;

    if (phase === 'down') {
      const h = this.hit(e);

      if (!h) return false;
      this.selected = h.id;
      this.host.pick(h);
      this.drag = { h, to: h.at };

      return true;
    }

    const d = this.drag;

    if (!d) return false;
    const p = this.host.groundAt(e.clientX, e.clientY);

    if (p) d.to = snap(p, this.host.snapping());

    if (phase === 'up') {
      this.drag = null;

      if (Math.hypot(d.to.x - d.h.at.x, d.to.z - d.h.at.z) > 0.5)
        this.host.edit(d.h.move(d.to), `move ${d.h.label.charAt(0).toLowerCase()}${d.h.label.slice(1)}`, d.h.target);
    }

    this.sync();

    return true;
  }
}
