// The chart panel (bottom right): the minimap (a nautical chart of the farm, or of the whole region out to the
// quay and the landfall; buff land, paper sea, ink coast), the lens bar and the camera jumps (Farm, Quay, Vessel,
// Chart). The farm's hexes by stage, cables as laid, buried and live, the vessels in play as dots (only those: the
// same rule as the board), the view as a box. Click or drag on it to look there; it switches between farm and
// region scale as the view leaves the farm. Chart flies the camera up over the whole region.
import './panels/chartpanel.css';
import { allCables, crews, inPlay, site, towVessel, turbineSites, vesselOf } from '../queries';
import type { MapGeometry } from '../content';
import { found, lookup } from '../../../kernel';
import type { P2, Site } from '../../../libs/maritime/components';
import type { Hud, Panel } from '../../../present/ui/hud';
import { LENS_NAMES, type CameraGoal } from '../../../present/ui/context';
import { closest, dataOf, mount, word } from '../../../present/ui/dom';
import { draw as drawView, html, icon } from '../../../present/ui/kit';
import { crewStatus } from './status';
import { colour } from '../../../present/theme/palette';

const INK = (): string => colour('ink');

type Rect = { x0: number; x1: number; z0: number; z1: number };

type View = P2 & CameraGoal & { width?: number };

/** The camera's jumps: the farm, the quay, the landfall, the island, and the chart (the hex map) over the region. */
export function views(map: MapGeometry) {
  return {
    farm: { x: -60, z: 300, dist: 3200, yaw: -0.42, pitch: 0.5 },
    quay: { ...map.portToWorld(40, -20), dist: 1600, yaw: map.quayYaw + 0.6, pitch: 0.36 },
    landfall: { ...map.portToWorld(2600, -40), dist: 900, yaw: map.quayYaw + 0.5, pitch: 0.45 },
    island: { x: map.island.x + 230, z: map.island.z + 560, dist: 800, yaw: 0.35, pitch: 0.38 },
    chart: { x: -5600, z: 8200, width: 27000 }, // the port, the landfall and the farm
  } satisfies Record<string, View>;
}

const STATE = (s: Site) =>
  !s.build
    ? s.fault
      ? colour('bad')
      : colour('surface-bright')
    : s.live
      ? colour('x-9fd49c')
      : (s.stage ?? 0) >= 6
        ? colour('x-c9d3d6')
        : (s.stage ?? 0) > 0
          ? colour('warn')
          : s.found > 0 || s.jkt?.set
            ? colour('highlight')
            : colour('x-cfe6e4');

export interface ChartPanel extends Panel {
  go(where: string): void;
}

const LENSES = html`<button data-lens="sea" class="on" title="Sea: all lenses off"><span class="ic">${icon('lens-sea')}</span>Sea</button>
      <button data-lens="under" title="Underwater lens (U)"><span class="ic">${icon('lens-under')}</span>Under<span class="k">U</span></button>
      <button data-lens="wake" title="Wake lens (K)"><span class="ic">${icon('lens-wake')}</span>Wake<span class="k">K</span></button>
      <button data-lens="noise" title="Noise lens (N)"><span class="ic">${icon('lens-noise')}</span>Noise<span class="k">N</span></button>
      <button data-lens="survey" title="Survey lens (Y): Ctrl+drag a box on the sea to order a survey"><span class="ic">${icon('lens-survey')}</span>Survey<span class="k">Y</span></button>`;

export function makeChartPanel(hud: Hud): ChartPanel {
  const { ctx } = hud;

  const el = mount(hud.root, 'aside', 'chartPanel', 'paper');

  drawView(
    el,
    html`<h3>Chart <small id="mmWhere">at the farm</small><button data-hexes class="hexes hidden" title="The chart's hex grid: show or hide it (X)">Grid</button></h3>
    <canvas id="minimap" width="200" height="160"></canvas>
    <div class="lenses">${LENSES}<span class="plugin-lenses"></span></div>
    <div class="jumps"><button data-nav="farm">Farm</button><button data-nav="quay">Quay</button><button data-nav="vessel">Vessel</button><button data-nav="chart">Chart</button></div>`,
  );

  const canvas = found(el.querySelector<HTMLCanvasElement>('#minimap'), 'the minimap'),
    g = found(canvas.getContext('2d'), "the minimap's drawing"),
    where = found(el.querySelector('#mmWhere'), "the minimap's caption"),
    hexes = found(el.querySelector<HTMLElement>('[data-hexes]'), "the chart's grid button"),
    extra = el.querySelector<HTMLElement>('.plugin-lenses');

  const W = 204,
    H = 160,
    pr = Math.min(2, devicePixelRatio || 1);

  canvas.width = W * pr * 1.5;
  canvas.height = H * pr * 1.5;
  g.setTransform(pr * 1.5, 0, 0, pr * 1.5, 0, 0);

  let scale: 'farm' | 'region' = 'farm',
    drag = false,
    t = 0;

  const map = () => ctx.game().map;

  const frame = (): Rect => {
    const m = map();

    if (scale === 'farm') {
      const f = m.farmFrame,
        cx = (f.x0 + f.x1) / 2,
        cz = (f.z0 + f.z1) / 2,
        hw = (((f.z1 - f.z0) * W) / H / 2) * 1.15,
        hh = ((f.z1 - f.z0) / 2) * 1.15;

      return { x0: cx - hw, x1: cx + hw, z0: cz - hh, z1: cz + hh };
    }

    const B = m.bounds,
      cx = (B.x0 + B.x1) / 2,
      cz = (B.z0 + B.z1) / 2,
      hh = (B.z1 - B.z0) / 2,
      hw = (hh * W) / H;

    return { x0: cx - hw, x1: cx + hw, z0: cz - hh, z1: cz + hh };
  };

  const toPx = (x: number, z: number, f = frame()): [number, number] => [
    ((x - f.x0) / (f.x1 - f.x0)) * W,
    ((z - f.z0) / (f.z1 - f.z0)) * H,
  ];

  const toWorld = (px: number, py: number, f = frame()) => ({
    x: f.x0 + (px / W) * (f.x1 - f.x0),
    z: f.z0 + (py / H) * (f.z1 - f.z0),
  });

  const look = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect(),
      p = toWorld(((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H);

    ctx.camera.jumpTo(p.x, p.z);
  };

  canvas.addEventListener('pointerdown', (e) => {
    drag = true;
    canvas.setPointerCapture(e.pointerId);
    look(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag) look(e);
  });
  canvas.addEventListener('pointerup', () => {
    drag = false;
  });
  el.addEventListener('click', (e) => {
    const nav = closest(e, '[data-nav]');

    if (nav) panel.go(dataOf(nav, 'nav'));

    if (closest(e, '[data-hexes]')) ctx.app.toggleHexGrid();
    const lens = closest(e, '[data-lens]');

    const name = word(lens?.dataset.lens, [...LENS_NAMES, 'sea'] as const);

    if (name) ctx.app.setLens(name);
    else if (lens?.dataset.lens) ctx.app.setLens(lens.dataset.lens); // a plugin's lens
  });

  const panel: ChartPanel = {
    go(to) {
      const app = ctx.app,
        cam = ctx.camera;

      if (to === 'vessel') {
        if (app.sel) app.lookAt(app.sel);
        else hud.toast('Select a vessel first');

        return;
      }

      const v = lookup<View>(views(map()), to);

      if (!v) return;
      cam.following = false;

      if (to === 'chart') {
        // (Tab toggles)
        if (cam.mode === 'chart') cam.setMode('3d');
        else cam.chartAt(v.x, v.z, v.width);

        return;
      }

      cam.jumpTo(v.x, v.z, { ...v, to3d: true });
    },
    update(dt) {
      // the lens bar follows the lenses (and has a button for each a plugin adds)
      const L = ctx.app.lens,
        mine = ctx.app.pluginLenses();

      if (extra && extra.dataset.ids !== mine.map((l) => l.id).join(',')) {
        extra.dataset.ids = mine.map((l) => l.id).join(',');
        extra.replaceChildren(
          ...mine.map((l) => {
            const b = document.createElement('button');
            b.dataset.lens = l.id;
            b.title = `${l.label} (a mod's lens)`;
            b.textContent = l.label;

            return b;
          }),
        );
      }

      el.querySelectorAll<HTMLElement>('[data-lens]').forEach((b) =>
        b.classList.toggle(
          'on',
          b.dataset.lens === 'sea'
            ? !Object.values(L).some(Boolean) && !mine.some((l) => l.on)
            : LENS_NAMES.some((n) => n === b.dataset.lens && L[n]) || mine.some((l) => l.on && l.id === b.dataset.lens),
        ),
      );
      // the grid's button, on the chart only (the 3D sea has none to hide)
      hexes.classList.toggle('hidden', ctx.camera.mode !== 'chart');
      hexes.classList.toggle('on', ctx.app.hexGrid);
      t += dt;

      if (t < 0.2) return;
      t = 0;
      draw();
    },
  };

  function draw(): void {
    const game = ctx.game(),
      m = game.map,
      cam = ctx.camera,
      f0 = m.farmFrame;

    const T = cam.focus,
      inFarm =
        cam.mode !== 'chart' &&
        T.x > f0.x0 - 800 &&
        T.x < f0.x1 + 800 &&
        T.z > f0.z0 - 800 &&
        T.z < f0.z1 + 800 &&
        cam.dist < 6000;

    scale = inFarm ? 'farm' : 'region';
    where.textContent = inFarm ? 'at the farm' : 'the region';

    const f = frame(),
      px = (p: P2) => toPx(p.x, p.z, f);

    g.fillStyle = colour('x-f6f0e2');
    g.fillRect(0, 0, W, H);
    // land: the mainland and the island
    g.fillStyle = colour('x-e7d5ae');
    g.strokeStyle = INK();
    g.lineWidth = 1;
    g.beginPath();
    m.coast.forEach((p, i) => {
      const [x, y] = px(p);

      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    g.closePath();
    g.fill();
    g.stroke();

    const [ix, iy] = px(m.island),
      ir = (m.island.r / (f.x1 - f.x0)) * W;

    g.beginPath();
    g.ellipse(ix, iy, ir, ir * 0.8, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();

    // cables: a polyline up to a fraction of its length (a cable being laid)
    const path = (pts: P2[], frac = 1) => {
      const L = pts.reduce((a, p, i) => a + (i ? Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0), 0);
      let left = L * frac;
      g.beginPath();
      g.moveTo(...px(pts[0]));

      for (let i = 1; i < pts.length && left > 0; i++) {
        const a = pts[i - 1],
          b = pts[i],
          d = Math.hypot(b.x - a.x, b.z - a.z),
          k = Math.min(1, left / d);

        g.lineTo(...px({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k }));
        left -= d;
      }

      g.stroke();
    };

    for (const c of allCables(game)) {
      if (c.export && c.state === 'none') {
        // the export route: planned, then as laid
        g.strokeStyle = colour('ink', 0.35);
        g.lineWidth = 1;
        g.setLineDash([3, 3]);
        path(c.pts);
        g.setLineDash([]);

        if (c.laid > 0) {
          g.strokeStyle = colour('x-0e5e6f');
          g.lineWidth = 1.6;
          path(c.pts, c.laid);
        }

        continue;
      }

      if ((c.state === 'none' && !(c.laid > 0)) || c.state === 'damaged') continue;
      g.strokeStyle = c.live ? colour('x-e2a92e') : c.state === 'buried' ? colour('x-0e5e6f') : colour('warn');
      g.lineWidth = c.export ? 1.6 : 1;
      g.setLineDash(c.state === 'laid' ? [2, 2] : []);
      path(c.pts, c.state === 'none' ? c.laid : 1);
    }

    g.setLineDash([]);
    // sites by stage, the substations
    const hr = Math.max(1.6, ((game.size * 0.8) / (f.x1 - f.x0)) * W);

    for (const s of turbineSites(game)) {
      const [x, y] = px(s);
      g.fillStyle = STATE(s);
      g.strokeStyle = INK();
      g.lineWidth = s.build ? 1.2 : 0.6;
      g.beginPath();

      for (let k = 0; k < 6; k++) {
        const a = Math.PI / 6 + (k * Math.PI) / 3;
        g.lineTo(x + Math.cos(a) * hr, y + Math.sin(a) * hr);
      }

      g.closePath();
      g.fill();
      g.stroke();
    }

    for (const st of [site(game, 'oss'), site(game, 'rcs')]) {
      // a substation: dashed until its jacket, filled once its topside is on
      if (!st) continue;
      const [x, y] = px(st);
      g.strokeStyle = INK();
      g.lineWidth = 1;
      g.setLineDash(st.jkt?.set ? [] : [1.5, 1.5]);

      if (st.topside) {
        g.fillStyle = st.hooked ? INK() : colour('x-8a8478');
        g.fillRect(x - 2.5, y - 2.5, 5, 5);
      }

      g.strokeRect(x - 2.5, y - 2.5, 5, 5);
      g.setLineDash([]);
    }

    const [lx, ly] = px(m.landfall);
    g.fillStyle = colour('sepia');
    g.fillRect(lx - 2, ly - 2, 4, 4);
    // vessels in play
    const sel = ctx.app.sel;

    for (const c of crews(game)) {
      if (!inPlay(game, c)) continue;

      const [x, y] = px(vesselOf(game, c).pos),
        s = crewStatus(game, c).chip;

      g.fillStyle =
        s === 'call'
          ? colour('highlight')
          : s === 'work'
            ? colour('good-2')
            : s === 'wait'
              ? colour('highlight-2')
              : colour('x-8a8478');
      g.beginPath();
      g.arc(x, y, c.id === sel ? 3.6 : 2.6, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = c.id === sel ? colour('warn') : INK();
      g.lineWidth = c.id === sel ? 1.6 : 0.8;
      g.stroke();
    }

    const tw = towVessel(game);

    if (!tw.hidden) {
      const [x, y] = px(tw.pos);
      g.fillStyle = colour('x-8a8478');
      g.fillRect(x - 2, y - 2, 4, 4);
    }

    // the view: the camera's target and a box sized by its distance
    const [cx, cy] = px(cam.focus),
      half = ((cam.mode === 'chart' ? cam.chartWidth * 0.5 : cam.dist * 0.45) / (f.x1 - f.x0)) * W;

    g.strokeStyle = colour('warn');
    g.lineWidth = 1.2;
    g.strokeRect(cx - half, cy - half * 0.6, half * 2, half * 1.2);
  }

  return panel;
}
