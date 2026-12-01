// Painting the Chart Room's chart: the sea and the coast in the HUD's cream and
// navy, the zone and its fog, the lens over it as SimCity's data maps, the charted marks (the lane, the reef, the
// wreck, the radar), and the player's design: turbines, strings, rings, the substation, the export and the corridors.
import type { ChartPoint } from '../content';
import {
  birdsAt,
  cellCentre,
  depthAt,
  exportRoute,
  groundAt,
  hasCpt,
  mappedCluster,
  potsAt,
  ringLink,
  stringRoute,
  trawlAt,
  type DevGame,
  type Design,
  type Ledger,
} from '../develop';
import type { Lens } from './model';
import { colour, mix, font } from '../../../present/theme/palette';

export interface View {
  cx: number;
  cz: number;
  /** Pixels per metre. */
  s: number;
  w: number;
  h: number;
  /** The height the lens bar and its key cover at the top: labels and the rose keep below it. */
  top?: number;
}

export const toScreen = (v: View, p: ChartPoint): [number, number] => [
  (p.x - v.cx) * v.s + v.w / 2,
  (p.z - v.cz) * v.s + v.h / 2,
];

export const toChart = (v: View, x: number, y: number): ChartPoint => ({
  x: (x - v.w / 2) / v.s + v.cx,
  z: (y - v.h / 2) / v.s + v.cz,
});

// The chart's colours come from the skin (present/theme/palette.ts), read when drawn.
const INK = (): string => colour('ink'),
  SEA = (): string => colour('x-dde6e2'),
  LAND = (): string => colour('x-efe3c9'),
  TEAL = (): string => colour('accent'),
  RED = (): string => colour('x-c84a40'),
  SUN = (): string => colour('highlight');

const GROUND_TOKENS = { sand: 'x-9fd08a', clay: 'x-e7d27a', dense: 'x-c9b86a', boulders: 'x-eb9a4a', rock: 'x-d0574a' };

const GROUND_COL = (k: keyof typeof GROUND_TOKENS): string => colour(GROUND_TOKENS[k]);

function path(c: CanvasRenderingContext2D, v: View, pts: readonly ChartPoint[]): void {
  c.beginPath();
  pts.forEach((p, i) => {
    const [x, y] = toScreen(v, p);

    if (i) c.lineTo(x, y);
    else c.moveTo(x, y);
  });
}

/** The sea, the coast, the towns, the landfall and the port's direction. */
export function paintBase(c: CanvasRenderingContext2D, v: View, G: DevGame): void {
  placed.length = 0;
  const Z = G.D.zone;
  c.fillStyle = SEA();
  c.fillRect(0, 0, v.w, v.h);
  // the land: south of the coast line
  path(c, v, Z.coast);

  const last = toScreen(v, Z.coast[Z.coast.length - 1]),
    first = toScreen(v, Z.coast[0]);

  c.lineTo(last[0], v.h + 4000);
  c.lineTo(first[0], v.h + 4000);
  c.closePath();
  c.fillStyle = LAND();
  c.fill();
  path(c, v, Z.coast);
  c.strokeStyle = INK();
  c.lineWidth = 2;
  c.stroke();
  // depth contours, faint: a chart's look
  c.font = font('body', '11px');

  for (const p of [...Z.views, Z.landfall]) {
    const [x, y] = toScreen(v, p);
    c.fillStyle = INK();
    c.beginPath();
    c.arc(x, y, 4, 0, Math.PI * 2);
    c.fill();
    c.fillText(p.name, x + 7, y + 4);
  }

  // the reef and the wreck, as charted
  const [rx, ry] = toScreen(v, Z.reef);
  c.fillStyle = colour('x-785a3c', 0.18);
  c.beginPath();
  c.arc(rx, ry, Z.reef.sd * 1.3 * v.s, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = colour('x-6b5236');
  c.fillText(`✳ ${Z.reef.name}`, rx - 30, ry);
  const [wx, wy] = toScreen(v, Z.wreck);
  c.fillText(`⚓ ${Z.wreck.name}`, wx - 20, wy);
  // the lane, faint unless its lens is on
  laneBand(c, v, Z.lane.a, Z.lane.b, Z.lane.half_w, colour('ink', 0.07));
}

function laneBand(c: CanvasRenderingContext2D, v: View, a: ChartPoint, b: ChartPoint, hw: number, fill: string): void {
  const L = Math.hypot(b.x - a.x, b.z - a.z),
    nx = (-(b.z - a.z) / L) * hw,
    nz = ((b.x - a.x) / L) * hw;

  path(c, v, [
    { x: a.x + nx, z: a.z + nz },
    { x: b.x + nx, z: b.z + nz },
    { x: b.x - nx, z: b.z - nz },
    { x: a.x - nx, z: a.z - nz },
  ]);
  c.closePath();
  c.fillStyle = fill;
  c.fill();
}

/** The lens over the zone's cells (and, for some, the sea round it). */
export function paintLens(c: CanvasRenderingContext2D, v: View, G: DevGame, lens: Lens, L: Ledger): void {
  const z = G.zone,
    Z = G.D.zone,
    k = G.s.known,
    cs = Z.cell * v.s;

  for (let i = 0; i < z.cols * z.rows; i++) {
    const p = cellCentre(z, i),
      [x, y] = toScreen(v, { x: p.x - Z.cell / 2, z: p.z - Z.cell / 2 });

    let col: string | null = null;

    switch (lens) {
      case 'ground': {
        const g = groundAt(z, p);

        // mapped: boulders and rock show on the surface; what lies under sediment only a CPT can tell
        if (k.geo[i] && (g === 'boulders' || g === 'rock' || hasCpt(G.D, k, p))) col = GROUND_COL(g);
        else if (k.geo[i]) col = colour('x-9fd08a', 0.55);
        break;
      }

      case 'depth': {
        const d = depthAt(z, p),
          t = Math.max(0, Math.min(1, (d - 25) / 35));

        col = d > Z.depth.monopile_max ? colour('x-283c78', 0.55 + t * 0.3) : colour('x-3c6ea0', 0.12 + t * 0.5);
        break;
      }

      case 'birds': {
        const b = birdsAt(z, p, Math.min(1, k.birds / 24));
        col = colour('x-c8503c', Math.min(0.75, b / 6));
        break;
      }

      case 'fishing': {
        const t = trawlAt(z, p),
          q = potsAt(z, p);

        col = t > q ? colour('warn', Math.min(0.7, t * 0.75)) : colour('x-7846a0', Math.min(0.6, q * 0.6));
        break;
      }

      case 'cables':
        if (k.geo[i] && z.sandwave[i]) col = colour('highlight-2', 0.55);
        break;

      default:
        break;
    }

    if (col) {
      c.fillStyle = col;
      c.fillRect(x, y, cs + 0.5, cs + 0.5);
    }
  }

  if (lens === 'shipping') {
    laneBand(c, v, Z.lane.a, Z.lane.b, Z.lane.half_w, colour('accent', 0.28));
    laneBand(c, v, Z.radar.a, Z.radar.b, Z.radar.half_w, colour('x-7846a0', 0.18));
    label(c, v, Z.lane.b, `⛴ ${Z.lane.name}`);
    label(c, v, { x: Z.radar.a.x, z: -5000 }, `📡 ${Z.radar.name}`);
  }

  if (lens === 'sealife') {
    const [rx, ry] = toScreen(v, Z.reef);
    c.fillStyle = colour('accent-2', 0.35);
    c.beginPath();
    c.arc(rx, ry, Z.reef.sd * 1.6 * v.s, 0, Math.PI * 2);
    c.fill();

    // the piling's noise: ~5 km round each foundation (a bubble curtain halves it)
    const curtain = G.s.consent.concerns.porpoise.answered.includes('curtain');
    c.fillStyle = colour('bad', 0.05);

    for (const t of L.turbines) {
      const [x, y] = toScreen(v, t);
      c.beginPath();
      c.arc(x, y, (curtain ? 2500 : 5000) * v.s, 0, Math.PI * 2);
      c.fill();
    }
  }

  if (lens === 'view')
    for (const t of Z.views) {
      const [x, y] = toScreen(v, t);
      Z.rings_km.forEach((km, i) => {
        c.strokeStyle = [colour('x-c84a40', 0.9), colour('warn', 0.8), colour('ink', 0.45)][i];
        c.setLineDash(i === 2 ? [6, 6] : []);
        c.lineWidth = 2;
        c.beginPath();
        c.arc(x, y, km * 1000 * v.s, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
      });
    }

  if (lens === 'cables' || lens === 'ground')
    for (const cl of z.contacts) {
      if (!mappedCluster(G, cl.i)) continue;
      const inv = k.investigated.includes(cl.i);

      cl.pts.forEach((p, j) => {
        const [x, y] = toScreen(v, p);
        const uxo = inv && cl.uxo.includes(j);

        c.fillStyle = uxo ? RED() : inv ? colour('ink', 0.25) : colour('ink', 0.7);
        c.fillRect(x - (uxo ? 2.5 : 1.5), y - (uxo ? 2.5 : 1.5), uxo ? 5 : 3, uxo ? 5 : 3);
      });
      label(
        c,
        v,
        { x: cl.x + 300, z: cl.z - 400 },
        `cluster ${cl.i + 1}${inv ? (cl.uxo.length ? ` · ${cl.uxo.length} UXO` : ' · clear') : ' · ?'}`,
      );
    }

  if (lens === 'ground')
    for (const p of k.cpts) {
      const [x, y] = toScreen(v, p);
      c.strokeStyle = INK();
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(x, y, Math.max(5, G.D.costs.cpt_m * v.s), 0, Math.PI * 2);
      c.stroke();
    }
}

/** The labels drawn this frame (paintBase clears them): a label kept on the canvas, and off the others. */
const placed: { x: number; y: number; w: number }[] = [];

function label(c: CanvasRenderingContext2D, v: View, p: ChartPoint, text: string): void {
  const [px, py] = toScreen(v, p);
  c.font = font('body', '11px');

  const w = c.measureText(text).width,
    x = Math.max(4, Math.min(v.w - w - 4, px));

  let y = Math.max((v.top ?? 0) + 13, Math.min(v.h - 4, py));

  // a label over another steps down a line (twice at most), else it waits for a closer zoom
  for (let k = 0; k < 3; k++) {
    const hit = placed.some((q) => Math.abs(q.y - y) < 12 && x < q.x + q.w + 4 && q.x < x + w + 4);

    if (!hit) {
      placed.push({ x, y, w });
      c.fillStyle = INK();
      c.fillText(text, x, y);

      return;
    }

    y += 13;
  }
}

/** The fog over what no survey has mapped, and the zone's edge. */
export function paintFog(c: CanvasRenderingContext2D, v: View, G: DevGame): void {
  const z = G.zone,
    Z = G.D.zone,
    cs = Z.cell * v.s;

  c.fillStyle = colour('surface', 0.62);

  for (let i = 0; i < z.cols * z.rows; i++) {
    if (G.s.known.geo[i]) continue;

    const p = cellCentre(z, i),
      [x, y] = toScreen(v, { x: p.x - Z.cell / 2, z: p.z - Z.cell / 2 });

    c.fillRect(x, y, cs + 0.5, cs + 0.5);
  }

  // the fog's hatching: a chart's "unsurveyed"
  c.save();
  c.beginPath();

  for (let i = 0; i < z.cols * z.rows; i++) {
    if (G.s.known.geo[i]) continue;

    const p = cellCentre(z, i),
      [x, y] = toScreen(v, { x: p.x - Z.cell / 2, z: p.z - Z.cell / 2 });

    c.rect(x, y, cs + 0.5, cs + 0.5);
  }

  c.clip();
  c.strokeStyle = colour('sepia', 0.18);
  c.lineWidth = 1;
  c.beginPath();

  for (let k = -v.h; k < v.w; k += 9) {
    c.moveTo(k, 0);
    c.lineTo(k + v.h, v.h);
  }

  c.stroke();
  c.restore();

  const [x0, y0] = toScreen(v, { x: -Z.half_w, z: -Z.half_h }),
    [x1, y1] = toScreen(v, { x: Z.half_w, z: Z.half_h });

  c.strokeStyle = INK();
  c.lineWidth = 2;
  c.setLineDash([10, 6]);
  c.strokeRect(x0, y0, x1 - x0, y1 - y0);
  c.setLineDash([]);
  c.font = font('display', '700 13px');
  c.fillStyle = INK();
  c.fillText(`${Z.name} · ${Z.capacity_mw} MW lease`, x0 + 6, y0 - 8);
}

/** The player's design: corridors, the export, strings and rings, the substation, the turbines, the issues. */
export function paintDesign(
  c: CanvasRenderingContext2D,
  v: View,
  G: DevGame,
  d: Design,
  L: Ledger,
  lens: Lens,
  selected: string | null,
  selectedString: string | null = null,
): void {
  for (const g of d.giveBack) {
    const col = {
      fishing: colour('good', 0.3),
      shipping: colour('accent', 0.22),
      birds: colour('highlight', 0.32),
    }[g.kind];

    laneBand(c, v, g.a, g.b, g.half_w, col);
    label(c, v, g.a, { fishing: '🐟 fishing lane', shipping: '⛴ buffer', birds: '🐦 kept clear' }[g.kind]);
  }

  // the export cable, to the landfall
  path(c, v, exportRoute(G.D, d));
  c.strokeStyle = colour('x-3a2a1a');
  c.lineWidth = 3;
  c.stroke();
  const over = new Set(L.issues.filter((i) => i.kind === 'over').map((i) => i.text.split(' ')[1]));

  for (const s of d.strings) {
    path(c, v, stringRoute(d, s));

    // the string picked: under its own colour, a wide band of the sun
    if (s.id === selectedString) {
      c.strokeStyle = SUN();
      c.lineWidth = 8;
      c.stroke();
    }

    c.strokeStyle = over.has(s.id) ? RED() : TEAL();
    c.lineWidth = 2.5;
    c.stroke();
    const ring = ringLink(d, s);

    if (ring) {
      path(c, v, ring);
      c.setLineDash([5, 4]);
      c.stroke();
      c.setLineDash([]);
    }
  }

  const [ox, oy] = toScreen(v, d.oss);
  c.fillStyle = SUN();
  c.strokeStyle = INK();
  c.lineWidth = 2;
  c.fillRect(ox - 7, oy - 7, 14, 14);
  c.strokeRect(ox - 7, oy - 7, 14, 14);
  const r = Math.max(3.5, Math.min(8, (L.model.D / 2) * v.s * 2.2));

  for (const t of L.turbines) {
    const [x, y] = toScreen(v, t);
    let fill = colour('surface-hi');

    if (lens === 'wind') {
      const w = Math.min(1, t.wake / 0.2);
      fill = mix('x-faf4e6', 'x-d25e3c', w);
    } else if (lens === 'ground' && t.ground) fill = GROUND_COL(t.ground);
    else if (lens === 'birds') fill = colour('x-c8503c', Math.min(1, 0.25 + t.birds / 5));

    c.fillStyle = fill;
    c.strokeStyle = t.contact === 'uxo' ? RED() : INK();
    c.lineWidth = t.id === selected ? 3.5 : 2;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    if (t.inLane || t.inRadar) {
      c.fillStyle = RED();
      c.fillRect(x + r - 1, y - r - 3, 4, 4);
    }

    if (lens === 'ground' && !t.known) {
      c.fillStyle = INK();
      c.font = font('body', '700 9px');
      c.fillText('?', x - 2.5, y + 3);
    }
  }

  if (lens === 'wind') paintWakes(c, v, L, G);

  for (const i of L.issues)
    if (i.kind === 'cross' && i.at) {
      const [x, y] = toScreen(v, i.at);
      c.strokeStyle = RED();
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(x - 6, y - 6);
      c.lineTo(x + 6, y + 6);
      c.moveTo(x + 6, y - 6);
      c.lineTo(x - 6, y + 6);
      c.stroke();
    }
}

/** Plumes downwind of each turbine in the prevailing wind, and the rose. */
function paintWakes(c: CanvasRenderingContext2D, v: View, L: Ledger, G: DevGame): void {
  const top = [...G.rose.sectors].sort((a, b) => b.share - a.share)[0],
    a = (top.from * Math.PI) / 180,
    fx = -Math.sin(a),
    fz = Math.cos(a),
    len = 8 * L.model.D;

  c.fillStyle = colour('accent', 0.12);

  for (const t of L.turbines) {
    const [x, y] = toScreen(v, t),
      [x2, y2] = toScreen(v, { x: t.x + fx * len, z: t.z + fz * len }),
      w = L.model.D * v.s * 0.6,
      nx = -(y2 - y) / Math.hypot(x2 - x, y2 - y),
      ny = (x2 - x) / Math.hypot(x2 - x, y2 - y);

    c.beginPath();
    c.moveTo(x + nx * w * 0.5, y + ny * w * 0.5);
    c.lineTo(x2 + nx * w * 2, y2 + ny * w * 2);
    c.lineTo(x2 - nx * w * 2, y2 - ny * w * 2);
    c.lineTo(x - nx * w * 0.5, y - ny * w * 0.5);
    c.fill();
  }

  // the rose, bottom left: above the hint line, clear of the lens bar's key and the zone's title
  const R = 34,
    cx = 70,
    cy = Math.max((v.top ?? 0) + R + 22, v.h - R - 78);

  c.fillStyle = colour('surface-hi', 0.9);
  c.beginPath();
  c.arc(cx, cy, R + 8, 0, Math.PI * 2);
  c.fill();
  const max = Math.max(...G.rose.sectors.map((s) => s.share));

  for (const s of G.rose.sectors) {
    const r = (s.share / max) * R,
      b = (s.from * Math.PI) / 180;

    c.fillStyle = TEAL();
    c.beginPath();
    c.moveTo(cx, cy);
    c.arc(cx, cy, r, b - Math.PI / 2 - 0.22, b - Math.PI / 2 + 0.22);
    c.fill();
  }

  c.fillStyle = INK();
  c.font = font('body', '10px');
  c.fillText('N', cx - 3, cy - R - 10);
  c.fillText(`wake loss ${(L.energy.wake * 100).toFixed(1)}%`, cx - 34, cy + R + 20);
}
