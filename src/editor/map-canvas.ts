// The 2D chart editor (docs/architecture.md section 9): the map seen from above, its handles dragged to
// move them. The land, the island, the harbour's basin, the banks, the farm's frame and the substations are drawn from
// the map's geometry as it is now, so an edit shows at once. Drag a handle to move it (snapped to the grid, or to a
// point near it); double-click the coast to add a point; Delete (or a right-click) takes the selected coast point
// away. Wheel to zoom; drag the open map (or right-drag anywhere) to pan. Colours come from the skin (present/theme/palette.ts).
import type { MapGeometry } from '../libs/maritime/map';
import type { PatchOp } from '../platform/content';
import type { P2 } from '../kernel';
import { colour, font, watchPalette } from '../present/theme/palette';
import { insertCoastPoint, nearestOnCoast, snap, type MapHandle, type Snapping } from './map-handles';
import { lower } from '../kernel';

export interface MapCanvasHost {
  map(): MapGeometry;
  /** Make an edit on the map (ops within it), or on a handle's own target; why not, or null. */
  edit(ops: PatchOp[], label: string, target?: string): string | null;
  /** The handles to show and drag: the map's, or the open editor's own (the layout's sites). */
  handles(): MapHandle[];
  /** A handle picked (or none): the inspector follows. */
  pick(h: MapHandle | null): void;
  /** How a dragged handle snaps (a grid, the hex grid, a depth contour; none). */
  snapping(): Snapping;
}

const R = 6;

export class MapCanvas {
  private scale = 0.02;
  private cx = 0;
  private cz = 0;
  private drag: { h: MapHandle; to: P2 } | null = null;
  private pan: { x: number; y: number; cx: number; cz: number } | null = null;
  private hover: string | null = null;
  selected: string | null = null;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly host: MapCanvasHost,
    signal: AbortSignal,
  ) {
    const on = <K extends keyof HTMLElementEventMap>(t: K, fn: (e: HTMLElementEventMap[K]) => void): void =>
      canvas.addEventListener(t, fn, { signal });

    watchPalette(() => this.draw(), signal); // (a skin worn: the map in its colours)

    on('pointerdown', (e) => this.down(e));
    on('pointermove', (e) => this.move(e));
    on('pointerup', (e) => this.up(e));
    on('dblclick', (e) => this.dbl(e));
    on('contextmenu', (e) => e.preventDefault());
    on('wheel', (e) => this.wheel(e));
    canvas.tabIndex = 0;
    this.fit();
  }

  /** Frame the whole map. */
  fit(): void {
    const B = this.host.map().bounds,
      w = this.canvas.width || 600,
      h = this.canvas.height || 400;

    this.scale = Math.min(w / (B.x1 - B.x0), h / (B.z1 - B.z0)) * 0.95;
    this.cx = (B.x0 + B.x1) / 2;
    this.cz = (B.z0 + B.z1) / 2;
    this.draw();
  }

  /** Frame some points (a tab's handles: the farm's turbines, a plan's points), with a margin. */
  frame(points: readonly P2[], margin = 900): void {
    if (!points.length) return;

    const xs = points.map((p) => p.x),
      zs = points.map((p) => p.z),
      x0 = Math.min(...xs) - margin,
      x1 = Math.max(...xs) + margin,
      z0 = Math.min(...zs) - margin,
      z1 = Math.max(...zs) + margin;

    this.scale = Math.min((this.canvas.width || 600) / (x1 - x0), (this.canvas.height || 400) / (z1 - z0));
    this.cx = (x0 + x1) / 2;
    this.cz = (z0 + z1) / 2;
    this.draw();
  }

  /** Centre on a point (an item picked in the outliner). */
  centre(p: P2): void {
    this.cx = p.x;
    this.cz = p.z;
    this.draw();
  }

  private sx = (x: number): number => (x - this.cx) * this.scale + this.canvas.width / 2;

  private sz = (z: number): number => (z - this.cz) * this.scale + this.canvas.height / 2;

  private world(e: MouseEvent): P2 {
    const r = this.canvas.getBoundingClientRect(),
      kx = this.canvas.width / r.width,
      ky = this.canvas.height / r.height;

    return {
      x: ((e.clientX - r.left) * kx - this.canvas.width / 2) / this.scale + this.cx,
      z: ((e.clientY - r.top) * ky - this.canvas.height / 2) / this.scale + this.cz,
    };
  }

  private handles(): MapHandle[] {
    return this.host.handles();
  }

  private hit(p: P2): MapHandle | null {
    const near = (R + 3) / this.scale;

    let best: MapHandle | null = null,
      d = near;

    for (const h of this.handles()) {
      const dh = Math.hypot(h.at.x - p.x, h.at.z - p.z);

      if (dh < d) [best, d] = [h, dh];
    }

    return best;
  }

  private snapped(h: MapHandle, p: P2): P2 {
    const others = this.handles()
      .filter((o) => o.id !== h.id)
      .map((o) => o.at);

    return snap(p, { ...this.host.snapping(), points: others, near: (R * 1.5) / this.scale });
  }

  private down(e: PointerEvent): void {
    this.canvas.focus();

    if (e.button !== 0) {
      this.pan = { x: e.clientX, y: e.clientY, cx: this.cx, cz: this.cz };
      this.canvas.setPointerCapture(e.pointerId);

      return;
    }

    const h = this.hit(this.world(e));
    this.selected = h?.id ?? null;
    this.host.pick(h);

    if (h) this.drag = { h, to: h.at };
    // the open map pans: a left drag pans everywhere it moves nothing
    else this.pan = { x: e.clientX, y: e.clientY, cx: this.cx, cz: this.cz };
    this.canvas.setPointerCapture(e.pointerId);

    this.draw();
  }

  private move(e: PointerEvent): void {
    if (this.pan) {
      const r = this.canvas.getBoundingClientRect(),
        k = this.canvas.width / r.width / this.scale;

      this.cx = this.pan.cx - (e.clientX - this.pan.x) * k;
      this.cz = this.pan.cz - (e.clientY - this.pan.y) * k;
      this.draw();

      return;
    }

    const p = this.world(e);

    if (this.drag) {
      this.drag.to = this.snapped(this.drag.h, p);
      this.draw();

      return;
    }

    const id = this.hit(p)?.id ?? null;

    if (id !== this.hover) {
      this.hover = id;
      this.canvas.style.cursor = id ? 'grab' : 'crosshair';
      this.draw();
    }
  }

  private up(e: PointerEvent): void {
    if (this.pan) {
      this.pan = null;

      if (e.button === 2 && this.selected?.startsWith('coast:')) this.removeSelected();

      return;
    }

    const d = this.drag;
    this.drag = null;

    if (d && Math.hypot(d.to.x - d.h.at.x, d.to.z - d.h.at.z) > 0.5)
      this.host.edit(d.h.move(d.to), `move ${lower(d.h.label)}`, d.h.target);

    this.draw();
  }

  /** Double-click on the coast: a new point there. */
  private dbl(e: MouseEvent): void {
    const map = this.host.map(),
      p = this.world(e),
      on = nearestOnCoast(map, p);

    if (Math.hypot(on.at.x - p.x, on.at.z - p.z) * this.scale > 10) return;
    this.host.edit(insertCoastPoint(map, on.edge, on.at), 'add a coast point');
  }

  /** Take the selected handle away, if it can go (Delete, the editor's; a right-click on a coast point): whether
   *  it did. */
  removeSelected(): boolean {
    const h = this.handles().find((x) => x.id === this.selected);

    if (!h?.remove) return false;
    this.host.edit(h.remove(), `remove ${lower(h.label)}`, h.target);
    this.selected = null;
    this.host.pick(null);

    return true;
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const before = this.world(e);
    this.scale *= Math.exp(-e.deltaY * 0.0015);
    this.scale = Math.max(0.002, Math.min(1, this.scale));
    const after = this.world(e);
    this.cx += before.x - after.x;
    this.cz += before.z - after.z;
    this.draw();
  }

  /** Draw the map as it is now (and a dragged handle where it would go). */
  draw(): void {
    const c = this.canvas.getContext('2d');

    if (!c) return;

    const map = this.host.map(),
      W = this.canvas.width,
      H = this.canvas.height;

    c.fillStyle = colour('x-dde6e2');
    c.fillRect(0, 0, W, H);

    // the banks (shoals), as ellipses along their axis
    c.fillStyle = colour('x-9fc3e6', 0.5);

    for (const b of map.def.bathymetry.banks) {
      c.beginPath();
      c.ellipse(
        this.sx(b.x),
        this.sz(b.z),
        b.half * this.scale,
        Math.max(3, b.lee * this.scale * 2),
        Math.atan2(b.axis[1], b.axis[0]),
        0,
        Math.PI * 2,
      );
      c.fill();
    }

    // the land: the mainland's coast, closed through the hinterland, and the island
    const land = (pts: P2[]): void => {
      c.beginPath();
      pts.forEach((p, i) => (i ? c.lineTo(this.sx(p.x), this.sz(p.z)) : c.moveTo(this.sx(p.x), this.sz(p.z))));
      c.closePath();
    };

    c.fillStyle = colour('x-efe3c9');
    c.strokeStyle = colour('ink', 0.7);
    c.lineWidth = 1.5;
    land(this.preview(map));
    c.fill();
    c.stroke();
    c.beginPath();
    c.arc(this.sx(map.island.x), this.sz(map.island.z), Math.max(0, map.island.r * this.scale), 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // the harbour's basin and breakwaters, in the port's frame
    const H0 = map.def.harbour;
    c.strokeStyle = colour('ink', 0.85);
    c.lineWidth = 2;

    for (const arm of H0.arms) {
      c.beginPath();
      arm.forEach(([lx, lz], i) => {
        const p = map.portToWorld(lx, lz);

        if (i) c.lineTo(this.sx(p.x), this.sz(p.z));
        else c.moveTo(this.sx(p.x), this.sz(p.z));
      });
      c.stroke();
    }

    // the farm's frame, the export path, the substations
    const F = map.farmFrame;
    c.setLineDash([6, 5]);
    c.strokeStyle = colour('accent', 0.8);
    c.lineWidth = 1.2;
    c.strokeRect(this.sx(F.x0), this.sz(F.z0), (F.x1 - F.x0) * this.scale, (F.z1 - F.z0) * this.scale);
    c.setLineDash([]);
    c.strokeStyle = colour('cable-buried', 0.9);
    c.beginPath();
    map.exportPath.forEach((p, i) => (i ? c.lineTo(this.sx(p.x), this.sz(p.z)) : c.moveTo(this.sx(p.x), this.sz(p.z))));
    c.stroke();

    // the handles
    c.font = font('body', '700 10px');

    for (const h of this.handles()) {
      const at = this.drag?.h.id === h.id ? this.drag.to : h.at,
        x = this.sx(at.x),
        y = this.sz(at.z),
        sel = h.id === this.selected,
        hov = h.id === this.hover;

      c.fillStyle = sel ? colour('highlight') : h.kind === 'coast' ? colour('surface-bright') : colour(KIND[h.kind]);
      c.strokeStyle = colour('ink');
      c.lineWidth = sel || hov ? 2.5 : 1.2;
      c.beginPath();

      if (h.kind === 'coast') c.rect(x - R + 2, y - R + 2, (R - 2) * 2, (R - 2) * 2);
      else c.arc(x, y, h.kind === 'harbour' ? R + 2 : R, 0, Math.PI * 2);

      c.fill();
      c.stroke();

      if (h.kind !== 'coast' && (sel || hov || h.kind === 'harbour' || this.scale > 0.05)) {
        c.fillStyle = colour('ink');
        c.fillText(h.label, x + R + 3, y + 3);
      }
    }
  }

  /** The coast as it would be with the dragged point moved (drawn while dragging). */
  private preview(map: MapGeometry): P2[] {
    const d = this.drag;

    if (!d || d.h.kind !== 'coast') return map.coast;
    const i = Number(d.h.id.split(':')[1]);

    return map.coast.map((p, j) => (j === i ? d.to : p));
  }
}

/** Each kind of handle's colour token. */
const KIND = {
  harbour: 'highlight',
  berth: 'accent-2',
  mooring: 'accent',
  anchorage: 'x-9fc3e6',
  island: 'good',
  oss: 'warn',
  landfall: 'bad',
  coast: 'surface-bright',
  bank: 'x-7e93b8',
  site: 'accent',
} satisfies Record<MapHandle['kind'], string>;
