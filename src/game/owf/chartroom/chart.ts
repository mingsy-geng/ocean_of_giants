// The chart: the Chart Room's main screen. A top-down chart of
// the zone you pan (drag with the right button, or Space) and zoom (the wheel), with the lens over it and your design
// on it. The tools in hand draw on it as RCT's track pieces do: each stroke goes to the host as a new design, and the
// ledger answers with its deltas. Row, fill and the turbine show their price before you let go.
import type { ChartPoint } from '../content';
import {
  addGiveBack,
  clipToZone,
  addRow,
  addString,
  addTurbine,
  extendString,
  fillArea,
  modelOf,
  moveOss,
  moveTurbine,
  removeGiveBack,
  removeString,
  removeTurbines,
  segDistance,
  setExport,
  setRing,
  stringAt,
  stringRoute,
  type Design,
} from '../develop';
import type { ChartRoomRegistries, RoomHost, RoomState } from './model';
import { paintBase, paintDesign, paintFog, paintLens, toChart, toScreen, type View } from './paint';
import { colour, font } from '../../../present/theme/palette';

const HIT_PX = 10;

export class ChartView {
  readonly view: View = { cx: 0, cz: 2500, s: 0.04, w: 1, h: 1 };
  private pan: { x: number; y: number; cx: number; cz: number } | null = null;
  private space = false;
  /** A design to price before you let go (row, fill, a turbine where the pointer is). */
  pending: Design | null = null;
  onChange: () => void = () => undefined;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private host: RoomHost,
    private st: RoomState,
    private readonly reg: ChartRoomRegistries,
  ) {
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointerleave', () => {
      this.st.hover = null;
      this.pending = null;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('dblclick', () => this.finish());
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();

        const before = this.at(e),
          k = Math.exp(-e.deltaY * 0.0012);

        this.view.s = Math.max(0.004, Math.min(0.4, this.view.s * k));
        const after = this.at(e);
        this.view.cx += before.x - after.x;
        this.view.cz += before.z - after.z;
      },
      { passive: false },
    );

    // (Space pans: it must not also press the button that has the focus, such as Clear)
    const panKey = (e: KeyboardEvent) =>
      e.code === 'Space' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement);

    addEventListener(
      'keydown',
      (e) => {
        if (!panKey(e)) return;
        e.preventDefault();
        this.space = true;
      },
      { signal: host.life.signal },
    );
    addEventListener(
      'keyup',
      (e) => {
        if (e.code !== 'Space') return;

        if (panKey(e)) e.preventDefault();
        this.space = false;
      },
      { signal: host.life.signal },
    );
  }

  /** Fit the zone (with a margin) to the canvas. */
  fit(): void {
    const Z = this.host.game().D.zone,
      v = this.view,
      // (the zone fits between the lens bar and its key at the top and the hint line at the bottom)
      top = v.top ?? 0,
      avail = Math.max(100, v.h - top - 44);

    v.cx = 0;
    v.s = Math.min(v.w / (2 * Z.half_w * 1.35), avail / (2 * Z.half_h * 1.5));
    v.cz = 1500 - (top + avail / 2 - v.h / 2) / v.s;
  }

  resize(w: number, h: number): void {
    const first = this.view.w <= 1;
    this.view.w = w;
    this.view.h = h;
    this.canvas.width = Math.round(w * devicePixelRatio);
    this.canvas.height = Math.round(h * devicePixelRatio);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;

    if (first) this.fit();
  }

  private at(e: MouseEvent): ChartPoint {
    const r = this.canvas.getBoundingClientRect();

    return toChart(this.view, e.clientX - r.left, e.clientY - r.top);
  }

  /** The turbine under a point (within a few pixels), if any. */
  turbineAt(p: ChartPoint): string | null {
    const d = this.host.game().s.design,
      lim = HIT_PX / this.view.s;

    let best: string | null = null,
      bd = lim;

    for (const t of d.turbines) {
      const k = Math.hypot(t.x - p.x, t.z - p.z);

      if (k < bd) {
        bd = k;
        best = t.id;
      }
    }

    return best;
  }

  /** A chart point's place on the page (client px): where the copilot's pointer clicks it. */
  clientOf(p: ChartPoint): [number, number] {
    const r = this.canvas.getBoundingClientRect(),
      [x, y] = toScreen(this.view, p);

    return [r.left + x, r.top + y];
  }

  /** The string whose cable is under the pointer. */
  private stringAt(p: ChartPoint): string | null {
    return stringAt(this.host.game().s.design, p, HIT_PX / this.view.s);
  }

  private nearOss(p: ChartPoint): boolean {
    const o = this.host.game().s.design.oss;

    return Math.hypot(o.x - p.x, o.z - p.z) < (HIT_PX * 1.5) / this.view.s;
  }

  private spacing(): number {
    const G = this.host.game();

    return this.st.spacingD * modelOf(G.D, G.s.design).D;
  }

  private down(e: PointerEvent): void {
    // (the copilot's pointer events have no pointer behind them to capture)
    if (e.isTrusted) this.canvas.setPointerCapture(e.pointerId);

    if (e.button === 2 || e.button === 1 || this.space) {
      this.pan = { x: e.clientX, y: e.clientY, cx: this.view.cx, cz: this.view.cz };

      return;
    }

    const p = this.at(e),
      G = this.host.game(),
      d = G.s.design,
      zone = G.zone,
      st = this.st;

    switch (st.tool) {
      case 'select': {
        // a turbine first, then the substation (dragged), then a cable (its string picked), else the sea pans
        const id = this.turbineAt(p),
          oss = !id && this.nearOss(p),
          sid = id || oss ? null : this.stringAt(p);

        st.selected = id;
        st.selectedString = sid;
        st.drag = id ? { a: p, b: p, id } : oss ? { a: p, b: p, id: null, oss: true } : null;

        // the open sea pans: a left drag pans everywhere it draws nothing
        if (!id && !oss && !sid) this.pan = { x: e.clientX, y: e.clientY, cx: this.view.cx, cz: this.view.cz };
        break;
      }

      case 'turbine':
        this.host.draw(addTurbine(zone, d, p), 'a turbine');
        break;

      case 'row':
      case 'fill':
      case 'erase':
      case 'giveback':
        st.drag = { a: p, b: p, id: null };
        break;

      case 'string': {
        const id = this.turbineAt(p),
          // a first click on a string's far end carries that string on
          from = !st.stringIds.length && !st.stringFrom && id ? d.strings.find((s) => s.ids.at(-1) === id) : undefined;

        if (from) st.stringFrom = from.id;
        else if (id && !st.stringIds.includes(id)) st.stringIds.push(id);
        else if (!id && this.nearOss(p)) {
          st.stringIds = [];
          st.stringFrom = null;
        }

        break;
      }

      case 'ring': {
        const id = this.turbineAt(p),
          s = id ? d.strings.find((x) => x.ids.at(-1) === id) : null;

        if (!s) break;

        if (!st.ringFrom) st.ringFrom = s.id;
        else if (st.ringFrom !== s.id) {
          this.host.draw(setRing(d, st.ringFrom, s.id), 'a ring');
          st.ringFrom = null;
        }

        break;
      }

      case 'oss':
        this.host.draw(moveOss(zone, d, p), 'the substation');
        break;

      case 'export':
        st.exportPts.push(p);
        break;

      // a mod's tool: clicked with the chart's point
      default:
        this.reg.tools
          .get(st.tool)
          ?.click?.(p, { game: () => this.host.game(), dispatch: (cmd) => this.host.dispatch(cmd) });
    }

    this.onChange();
  }

  private move(e: PointerEvent): void {
    if (this.pan) {
      this.view.cx = this.pan.cx - (e.clientX - this.pan.x) / this.view.s;
      this.view.cz = this.pan.cz - (e.clientY - this.pan.y) / this.view.s;

      return;
    }

    const p = this.at(e),
      st = this.st;

    st.hover = p;

    if (st.drag) st.drag.b = p;
    this.pending = this.preview();
  }

  /** The design if you let go now (what the ledger prices ahead). */
  private preview(): Design | null {
    const G = this.host.game(),
      st = this.st,
      d = G.s.design;

    if (st.drag && st.tool === 'row') return addRow(G.zone, d, st.drag.a, st.drag.b, this.spacing());

    if (st.drag && st.tool === 'fill')
      return fillArea(G.zone, d, st.drag.a, st.drag.b, this.spacing(), this.spacing(), true);

    if (st.drag && st.tool === 'select' && st.drag.id) return moveTurbine(G.zone, d, st.drag.id, st.drag.b);

    if (st.drag?.oss && st.tool === 'select') return moveOss(G.zone, d, st.drag.b);

    if (st.tool === 'turbine' && st.hover) return addTurbine(G.zone, d, st.hover);

    return null;
  }

  private up(e: PointerEvent): void {
    if (this.pan) {
      // a right-click that didn't drag is a click, not a pan: it lays the string or the export
      const still = Math.hypot(e.clientX - this.pan.x, e.clientY - this.pan.y) < 5;
      this.pan = null;

      if (e.button === 2 && still && (this.st.tool === 'string' || this.st.tool === 'export')) this.finish();

      return;
    }

    const st = this.st,
      G = this.host.game(),
      d = G.s.design,
      drag = st.drag;

    st.drag = null;
    this.pending = null;

    if (e.button === 2 && (st.tool === 'string' || st.tool === 'export')) {
      this.finish();

      return;
    }

    if (!drag) return;
    const far = Math.hypot(drag.b.x - drag.a.x, drag.b.z - drag.a.z) * this.view.s > 6;

    switch (st.tool) {
      case 'select':
        if (drag.id && far) this.host.draw(moveTurbine(G.zone, d, drag.id, drag.b), `${drag.id} moved`);
        else if (drag.oss && far) this.host.draw(moveOss(G.zone, d, drag.b), 'the substation moved');
        break;

      case 'row':
        this.host.draw(addRow(G.zone, d, drag.a, far ? drag.b : drag.a, this.spacing()), 'a row');
        break;

      case 'fill':
        if (far) this.host.draw(fillArea(G.zone, d, drag.a, drag.b, this.spacing(), this.spacing(), true), 'a fill');
        break;

      case 'erase': {
        const x0 = Math.min(drag.a.x, drag.b.x),
          x1 = Math.max(drag.a.x, drag.b.x),
          z0 = Math.min(drag.a.z, drag.b.z),
          z1 = Math.max(drag.a.z, drag.b.z);

        const one = this.turbineAt(drag.a),
          ids = far
            ? d.turbines.filter((t) => t.x >= x0 && t.x <= x1 && t.z >= z0 && t.z <= z1).map((t) => t.id)
            : one
              ? [one]
              : [];

        if (ids.length) {
          this.host.draw(removeTurbines(d, ids), `${ids.length} removed`);
          break;
        }

        // a click on a cable takes its string out
        const sid = far ? null : this.stringAt(drag.a);

        if (sid) {
          this.host.draw(removeString(d, sid), `string ${sid} taken out`);
          break;
        }

        // (a click on a corridor given back, with no turbine there, takes the corridor away)
        const lane = far ? null : d.giveBack.find((g) => segDistance(drag.a, g.a, g.b) <= g.half_w);

        if (lane) this.host.draw(removeGiveBack(d, lane.id), `the ${lane.kind} corridor removed`);
        break;
      }

      case 'giveback': {
        // (a corridor is the lease's to give: cut to it, and one wholly outside is none)
        const cut = far ? clipToZone(this.host.game().zone, drag.a, drag.b) : null;

        if (cut) this.host.draw(addGiveBack(d, st.give, cut[0], cut[1], 600), `a ${st.give} corridor`);
        break;
      }

      default:
        break;
    }

    this.onChange();
  }

  /** Finish what is being clicked out: a string, or the export's route. */
  finish(): void {
    const st = this.st,
      d = this.host.game().s.design;

    if (st.tool === 'string' && st.stringFrom && st.stringIds.length)
      this.host.draw(extendString(d, st.stringFrom, st.stringIds), `string ${st.stringFrom} carried on`);
    else if (st.tool === 'string' && st.stringIds.length) this.host.draw(addString(d, st.stringIds), 'a string');

    st.stringIds = [];
    st.stringFrom = null;

    if (st.tool === 'export' && st.exportPts.length) {
      this.host.draw(setExport(d, st.exportPts), 'the export route');
      st.exportPts = [];
    }

    this.onChange();
  }

  cancel(): void {
    this.st.stringIds = [];
    this.st.stringFrom = null;
    this.st.exportPts = [];
    this.st.ringFrom = null;
    this.st.drag = null;
    this.pending = null;
  }

  render(): void {
    const c = this.canvas.getContext('2d');

    if (!c) return;

    const G = this.host.game(),
      st = this.st,
      v = this.view,
      L = this.host.ledger(),
      d = G.s.design;

    c.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    paintBase(c, v, G);
    paintLens(c, v, G, st.lens, L);
    this.reg.lenses.get(st.lens)?.paint?.(c, v, G, L); // a mod's lens draws over the chart
    paintFog(c, v, G);
    const show = (st.drag?.id || st.drag?.oss) && st.tool === 'select' && this.pending ? this.pending : d;

    paintDesign(c, v, G, show, show === d ? L : this.host.ledgerOf(show), st.lens, st.selected, st.selectedString);
    this.paintTool(c);
  }

  private paintTool(c: CanvasRenderingContext2D): void {
    const st = this.st,
      v = this.view,
      G = this.host.game();

    c.strokeStyle = colour('ink');
    c.fillStyle = colour('highlight', 0.25);
    c.lineWidth = 1.5;

    if (st.drag && (st.tool === 'fill' || st.tool === 'erase')) {
      const [x0, y0] = toScreen(v, st.drag.a),
        [x1, y1] = toScreen(v, st.drag.b);

      c.setLineDash([5, 4]);
      c.strokeRect(x0, y0, x1 - x0, y1 - y0);
      c.setLineDash([]);
    }

    // the ghosts of what a row, a fill or a turbine would add
    if (this.pending && st.tool !== 'select') {
      const have = new Set(G.s.design.turbines.map((t) => t.id));
      c.fillStyle = colour('ink', 0.35);

      for (const t of this.pending.turbines)
        if (!have.has(t.id)) {
          const [x, y] = toScreen(v, t);
          c.beginPath();
          c.arc(x, y, 5, 0, Math.PI * 2);
          c.fill();
        }
    }

    if (st.drag && st.tool === 'giveback') {
      const [x0, y0] = toScreen(v, st.drag.a),
        [x1, y1] = toScreen(v, st.drag.b);

      c.lineWidth = 600 * 2 * v.s;
      c.strokeStyle = colour('good', 0.35);
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x1, y1);
      c.stroke();
    }

    const d = G.s.design,
      T = new Map(d.turbines.map((t) => [t.id, t]));

    const from = st.stringFrom ? d.strings.find((s) => s.id === st.stringFrom) : undefined;

    if (st.tool === 'string' && (st.stringIds.length || from)) {
      // (a string carried on starts from its own cable)
      const pts = [...(from ? stringRoute(d, from) : [d.oss]), ...st.stringIds.flatMap((id) => T.get(id) ?? [])];

      if (st.hover) pts.push(st.hover);
      c.strokeStyle = colour('warn');
      c.lineWidth = 3;
      c.setLineDash([6, 4]);
      c.beginPath();
      pts.forEach((p, i) => {
        const [x, y] = toScreen(v, p);

        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      });
      c.stroke();
      c.setLineDash([]);
    }

    if (st.tool === 'export' && st.exportPts.length) {
      const pts = [d.oss, ...st.exportPts, ...(st.hover ? [st.hover] : [])];

      c.strokeStyle = colour('warn');
      c.lineWidth = 3;
      c.beginPath();
      pts.forEach((p, i) => {
        const [x, y] = toScreen(v, p);

        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      });
      c.stroke();
    }

    // the turbine tool's spacing ring: rotors to the nearest neighbour
    const hover = st.hover;

    if (st.tool === 'turbine' && hover) {
      const m = modelOf(G.D, d),
        near = d.turbines.reduce((a, t) => Math.min(a, Math.hypot(t.x - hover.x, t.z - hover.z)), Infinity),
        [x, y] = toScreen(v, hover);

      c.strokeStyle = near < 4 * m.D ? colour('x-c84a40') : colour('accent');
      c.beginPath();
      c.arc(x, y, st.spacingD * m.D * v.s, 0, Math.PI * 2);
      c.stroke();

      if (Number.isFinite(near)) {
        c.fillStyle = colour('ink');
        c.font = font('body', '700 12px');
        c.fillText(`${(near / m.D).toFixed(1)} D`, x + 10, y - 10);
      }
    }
  }
}
