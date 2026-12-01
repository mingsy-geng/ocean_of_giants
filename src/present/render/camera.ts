// Diorama camera: orbit around a target on the sea. Right-drag or Q/E orbits, left-drag or WASD pans, wheel
// zooms. Distances are in metres (the farm is ~2.5 km across). In the underwater view the camera orbits a point near
// the seabed instead of the sea surface; a tool (drawing a survey area) can take the left drag for itself.
// Zoomed out past 9 km it turns into the chart camera: a fixed, north-up isometric view (orthographic, ~41 degrees
// down, as in Civilization's hex maps) over the whole region. There left-drag / WASD pan, the wheel zooms about the
// cursor, and zooming back in or double-clicking drops into the 3D view at that spot.
import * as THREE from 'three';
import { BOUNDS } from './map';

const MIN_DIST = 250,
  MAX_DIST = 9000,
  CHART_MIN = 3600,
  CHART_MAX = 34000,
  CHART_PITCH = 0.72,
  PUSH = 240;

type P2 = { x: number; z: number };

export type CameraMode = '3d' | 'chart';

/** A view to jump to: any of distance, yaw, pitch; to3d: leave the chart for the 3D view. */
export interface ViewGoal {
  dist?: number;
  yaw?: number;
  pitch?: number;
  to3d?: boolean;
}

/** A tool that claims the left button (drawing a survey area): true on 'down' to take the drag. */
export type LeftTool = (phase: 'down' | 'move' | 'up', e: PointerEvent) => boolean | void;

type Drag = { tool: true; button: number } | { tool?: false; x: number; y: number; button: number };

const clampXZ = (v: THREE.Vector3) => {
  v.x = THREE.MathUtils.clamp(v.x, BOUNDS.x0, BOUNDS.x1);
  v.z = THREE.MathUtils.clamp(v.z, BOUNDS.z0, BOUNDS.z1);

  return v;
};

export class DioramaCamera {
  readonly camera = new THREE.PerspectiveCamera(32, 1, 5, 90000);
  readonly ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 500, 140000);
  aspect = 1;
  mode: CameraMode = '3d';
  onMode: ((mode: CameraMode) => void) | null = null;
  /** Whether the chart is off limits (the wheel stays in 3D). */
  noChart: (() => boolean) | null = null;
  readonly chart = { target: new THREE.Vector3(), width: 12000, goal: { target: new THREE.Vector3(), width: 12000 } };
  /** Wheel travel past the zoom limit before the view changes. */
  private push = 0;
  readonly target = new THREE.Vector3(-400, 30, 900);
  dist = 3000;
  /** Camera south-south-west of the farm, island top left. */
  yaw = -0.42;
  pitch = 0.5;
  readonly goal = { target: this.target.clone(), dist: this.dist, yaw: this.yaw, pitch: this.pitch };
  /** Target height: on the sea, or near the seabed underwater. */
  floorY = 30;
  /** The vessel the camera follows (her id), or false. */
  following: string | false = false;
  private keys = new Set<string>();
  private drag: Drag | null = null;
  private moved = 0;
  /** A tool claims the left button. */
  leftTool: LeftTool | null = null;
  /**
   * Real-time strategy controls: the letters are the command card's, so the arrow keys pan,
   * the view pans at the window's edge, and the middle button drags.
   */
  rtsKeys = false;
  private pointer: { x: number; y: number } | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    /** The activity's life: the camera's window listeners go with it. */
    signal?: AbortSignal,
  ) {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && this.leftTool?.('down', e)) {
        this.drag = { tool: true, button: 0 };
        this.moved = 99; // (a tool's press is never a click)
        canvas.setPointerCapture(e.pointerId);

        return;
      }

      this.drag = { x: e.clientX, y: e.clientY, button: e.button };
      this.moved = 0;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const d = this.drag;

      if (d.tool) {
        this.leftTool?.('move', e);

        return;
      }

      const dx = e.clientX - d.x,
        dy = e.clientY - d.y;

      d.x = e.clientX;
      d.y = e.clientY;
      this.moved += Math.abs(dx) + Math.abs(dy);

      if (this.mode === 'chart') {
        this.chartPan(-dx, -dy);

        return;
      }

      if (d.button === 2 || e.shiftKey) {
        this.goal.yaw -= dx * 0.005;
        this.goal.pitch = THREE.MathUtils.clamp(this.goal.pitch + dy * 0.004, 0.12, 1.4);
      } else if (d.button === 0 || (this.rtsKeys && d.button === 1)) this.pan(-dx, -dy);
    });
    canvas.addEventListener('pointerup', (e) => {
      if (this.drag?.tool) {
        this.leftTool?.('up', e);
        this.moved = 99;
      }

      this.drag = null;
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();

        if (this.mode === 'chart') {
          this.chartZoom(e);

          return;
        }

        const atMax = this.goal.dist >= MAX_DIST - 1;
        this.goal.dist = THREE.MathUtils.clamp(this.goal.dist * Math.exp(e.deltaY * 0.0012), MIN_DIST, MAX_DIST);
        this.push = atMax && e.deltaY > 0 && !this.noChart?.() ? this.push + e.deltaY : 0;

        if (this.push > PUSH) this.setMode('chart');
      },
      { passive: false },
    );
    canvas.addEventListener('dblclick', (e) => {
      if (this.mode !== 'chart') return;
      const p = this.groundAt(e.clientX, e.clientY);

      if (p) this.setMode('3d', p);
    });
    addEventListener(
      'keydown',
      (e) => {
        if (!(e.target instanceof Element && e.target.closest('input,select,textarea')))
          this.keys.add(e.key.toLowerCase());
      },
      { signal },
    );
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()), { signal });
    addEventListener('blur', () => this.keys.clear(), { signal });
    addEventListener('pointermove', (e) => (this.pointer = { x: e.clientX, y: e.clientY }), { signal });
    document.addEventListener('pointerleave', () => (this.pointer = null), { signal });
  }

  get active(): THREE.PerspectiveCamera | THREE.OrthographicCamera {
    return this.mode === 'chart' ? this.ortho : this.camera;
  }
  get focus(): THREE.Vector3 {
    return this.mode === 'chart' ? this.chart.target : this.target;
  }
  // how far the view reaches (for detail and sound): the chart's width, or the orbit's distance
  get reach(): number {
    return this.mode === 'chart' ? this.chart.width : this.dist;
  }

  pan(dx: number, dy: number): void {
    const s = this.goal.dist * 0.0011;
    const f = new THREE.Vector3(-Math.sin(this.goal.yaw), 0, -Math.cos(this.goal.yaw));
    const r = new THREE.Vector3(Math.cos(this.goal.yaw), 0, -Math.sin(this.goal.yaw));
    this.goal.target.addScaledVector(r, dx * s).addScaledVector(f, -dy * s);
    clampXZ(this.goal.target);
  }

  // Chart: screen pixels -> metres on the ground (north-up: screen right is east, screen up is north).
  chartPan(dx: number, dy: number): void {
    const s = this.chart.goal.width / Math.max(1, this.canvas.clientWidth);
    this.chart.goal.target.x += dx * s;
    this.chart.goal.target.z += (dy * s) / Math.sin(CHART_PITCH);
    clampXZ(this.chart.goal.target);
  }

  // Zoom about the cursor: the ground point under it stays put; zooming in past the closest drops into 3D there.
  chartZoom(e: WheelEvent): void {
    const c = this.chart,
      w0 = c.goal.width;

    const atMin = w0 <= CHART_MIN + 1;
    const w1 = THREE.MathUtils.clamp(w0 * Math.exp(e.deltaY * 0.0012), CHART_MIN, CHART_MAX);

    const nx = (e.clientX / this.canvas.clientWidth) * 2 - 1,
      ny = -(e.clientY / this.canvas.clientHeight) * 2 + 1;

    const k = (w0 - w1) / 2;
    c.goal.target.x += k * nx;
    c.goal.target.z -= (k * ny) / (this.aspect * Math.sin(CHART_PITCH));
    clampXZ(c.goal.target);
    c.goal.width = w1;
    this.push = atMin && e.deltaY < 0 ? this.push - e.deltaY : 0;

    if (this.push > PUSH) this.setMode('3d', this.groundAt(e.clientX, e.clientY));
  }

  // Switch between the 3D view and the chart, keeping the spot in view.
  setMode(mode: CameraMode, at: P2 | null = null): void {
    if (mode === this.mode) return;
    this.push = 0;
    this.following = false;

    if (mode === 'chart') {
      const c = this.chart,
        seen = 2 * this.dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.aspect;

      c.target.set(this.target.x, 0, this.target.z);
      c.goal.target.copy(c.target);
      c.width = THREE.MathUtils.clamp(seen, CHART_MIN, CHART_MAX);
      c.goal.width = THREE.MathUtils.clamp(c.width * 1.6, 12000, CHART_MAX);
    } else {
      const p = at ?? this.chart.target;
      this.goal.target.set(p.x, this.floorY, p.z);
      clampXZ(this.goal.target);
      this.target.copy(this.goal.target);
      this.dist = this.goal.dist = THREE.MathUtils.clamp(this.chart.width * 0.8, 1300, 6000);
      this.goal.dist *= 0.7;
    }

    this.mode = mode;
    this.onMode?.(mode);
  }
  // The chart over a region (x, z, width), or the whole map.
  chartAt(x: number, z: number, width?: number): void {
    this.setMode('chart');
    const c = this.chart;
    c.goal.target.set(x, 0, z);
    clampXZ(c.goal.target);

    if (width) c.goal.width = THREE.MathUtils.clamp(width, CHART_MIN, CHART_MAX);
  }

  // Look at (x, z): long jumps cut instead of flying; on the chart, it pans there.
  jumpTo(x: number, z: number, view: ViewGoal = {}): void {
    if (this.mode === 'chart' && !view.to3d) {
      this.chart.goal.target.set(x, 0, z);
      clampXZ(this.chart.goal.target);

      return;
    }

    if (this.mode === 'chart') this.setMode('3d', { x, z });
    this.following = false;
    const far = Math.hypot(x - this.target.x, z - this.target.z) > 3000;
    this.goal.target.set(x, this.floorY, z);
    clampXZ(this.goal.target);

    for (const k of ['dist', 'yaw', 'pitch'] as const) if (view[k] != null) this.goal[k] = view[k];

    if (far) {
      this.target.copy(this.goal.target);
      this.dist = this.goal.dist;
      this.yaw = this.goal.yaw;
      this.pitch = this.goal.pitch;
    }
  }

  // The point at height y under a screen position (the sea surface by default), or null above the horizon.
  groundAt(clientX: number, clientY: number, y = 0): THREE.Vector3 | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2((clientX / this.canvas.clientWidth) * 2 - 1, -(clientY / this.canvas.clientHeight) * 2 + 1),
      this.active,
    );
    const hit = new THREE.Vector3();

    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), hit) ? hit : null;
  }

  /** The fleet mode's pan keys, as WASD: the arrows, and the pointer at the window's edge (8 px). */
  private rtsPan(): Set<string> {
    const k = new Set<string>(),
      p = this.drag ? null : this.pointer,
      E = 8;

    const pairs = [
      ['arrowup', 'w'],
      ['arrowdown', 's'],
      ['arrowleft', 'a'],
      ['arrowright', 'd'],
    ] as const;

    for (const [arrow, key] of pairs) if (this.keys.has(arrow)) k.add(key);

    if (p) {
      if (p.y <= E) k.add('w');

      if (p.y >= innerHeight - E) k.add('s');

      if (p.x <= E) k.add('a');

      if (p.x >= innerWidth - E) k.add('d');
    }

    return k;
  }

  wasClick(): boolean {
    return this.moved < 6;
  }

  follow(pos: P2): void {
    if (this.mode === 'chart') this.chart.goal.target.set(pos.x, 0, pos.z);
    else this.goal.target.set(pos.x + 40, this.floorY, pos.z - 60);
  }

  resize(w: number, h: number): void {
    this.aspect = w / h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number): void {
    const k = this.rtsKeys ? this.rtsPan() : this.keys;

    if (['w', 'a', 's', 'd'].some((x) => k.has(x)) || this.drag?.button === 0) this.following = false;
    const a = 1 - Math.exp(-Math.max(0, dt) * 8);

    if (this.mode === 'chart') {
      const c = this.chart,
        cs = 0.6 * this.canvas.clientWidth * dt; // 60% of the view per second

      if (k.has('w')) this.chartPan(0, -cs);

      if (k.has('s')) this.chartPan(0, cs);

      if (k.has('a')) this.chartPan(-cs, 0);

      if (k.has('d')) this.chartPan(cs, 0);
      c.target.lerp(c.goal.target, a);
      c.width += (c.goal.width - c.width) * a;

      const o = this.ortho,
        hw = c.width / 2;

      o.left = -hw;
      o.right = hw;
      o.top = hw / this.aspect;
      o.bottom = -hw / this.aspect;
      o.position.set(c.target.x, Math.sin(CHART_PITCH) * 60000, c.target.z + Math.cos(CHART_PITCH) * 60000);
      o.lookAt(c.target.x, 0, c.target.z);
      o.updateProjectionMatrix();
      o.updateMatrixWorld();

      return;
    }

    const sp = this.goal.dist * 0.55 * dt;

    if (k.has('w')) this.pan(0, -sp / (this.goal.dist * 0.0011));

    if (k.has('s')) this.pan(0, sp / (this.goal.dist * 0.0011));

    if (k.has('a')) this.pan(-sp / (this.goal.dist * 0.0011), 0);

    if (k.has('d')) this.pan(sp / (this.goal.dist * 0.0011), 0);

    if (k.has('q')) this.goal.yaw += dt * 0.8;

    if (k.has('e')) this.goal.yaw -= dt * 0.8;
    this.goal.target.y += (this.floorY - this.goal.target.y) * a;
    this.target.lerp(this.goal.target, a);
    this.dist += (this.goal.dist - this.dist) * a;
    this.yaw += (this.goal.yaw - this.yaw) * a;
    this.pitch += (this.goal.pitch - this.pitch) * a;
    const c = this.camera;
    c.position.set(
      this.target.x + Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist,
      this.target.y + Math.sin(this.pitch) * this.dist,
      this.target.z + Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist,
    );
    c.lookAt(this.target);
  }
}
