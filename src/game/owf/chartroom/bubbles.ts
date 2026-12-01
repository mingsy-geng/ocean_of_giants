// Who minds what, where: SimCity's thought bubbles over the Chart Room's chart, an advisor's face and a line at
// the place it is about. ("it is not clear which turbine they are referring to and their speech
// bubble obscures the layout I am working with") Each bubble names the turbines it means and rings them on the chart,
// a line runs from the bubble to its place, and the bubble drags out of the way: it keeps that offset from its place
// as the chart pans and zooms. A click on a bubble selects the turbine it means; hovering it lights its rings.
import { closest } from '../../../present/ui/dom';
import { draw, html, repeat, svg, type View } from '../../../present/ui/kit';
import { inFolder } from '../../../platform/content';
import type { ChartPoint } from '../content';
import {
  CONCERN_STEPS,
  farmOutline,
  fishingLoss,
  potsAt,
  removeTurbines,
  seenStrongly,
  trawlAt,
  type Design,
  type DevGame,
  type Ledger,
  type Zone,
} from '../develop';
import { toScreen, type View as Viewport } from './paint';

/** A turbine a bubble means: its id and its place. */
interface Meant {
  id: string;
  x: number;
  z: number;
}

/** An advisor's bubble: who, the place it is about, the line, and what on the chart it means. */
export interface Bubble {
  /** The concern it voices: a dragged bubble keeps its place by it while the concern lasts. */
  key: string;
  who: string;
  at: ChartPoint;
  text: string;
  good: boolean;
  /** The turbines it means: ringed, and a click on the bubble selects the first. */
  turbines: Meant[];
  /** Other places it means (strings crossing): ringed. */
  spots: ChartPoint[];
}

/** Names for a line: "T3", "T3 and T7", "T3, T7 and T9", "T3, T7 and 4 more". */
export function namesOf(ids: readonly string[], most = 3): string {
  if (ids.length <= 1) return ids[0] ?? '';

  if (ids.length <= most) return `${ids.slice(0, -1).join(', ')} and ${ids.at(-1) ?? ''}`;

  return `${ids.slice(0, most - 1).join(', ')} and ${ids.length - (most - 1)} more`;
}

/** The chief engineer on the ground: every turbine on rock or boulders, by name. */
function hardGround(L: Ledger): Bubble | null {
  const hard = L.turbines.filter((t) => t.ground === 'boulders' || t.ground === 'rock');
  const first = hard[0];

  if (!first) return null;

  const kinds = new Set(hard.map((t) => t.ground)),
    ground = kinds.size > 1 ? 'rock and boulders' : first.ground === 'rock' ? 'rock' : 'boulders';

  return {
    key: 'ground',
    who: 'chief-engineer',
    at: first,
    text: `${namesOf(hard.map((t) => t.id))} ${hard.length > 1 ? 'are' : 'is'} on ${ground}.`,
    good: false,
    turbines: hard.map(({ id, x, z }) => ({ id, x, z })),
    spots: [],
  };
}

/** The chief engineer on the strings: every place two cross. */
function crossings(L: Ledger): Bubble | null {
  const at = L.issues.flatMap((i) => (i.kind === 'cross' && i.at ? [i.at] : []));
  const first = at[0];

  if (!first) return null;

  return {
    key: 'cross',
    who: 'chief-engineer',
    at: first,
    text: at.length > 1 ? `The strings cross in ${at.length} places.` : 'Those strings cross, here.',
    good: false,
    turbines: [],
    spots: at,
  };
}

/** Where a corner of the farm stands on fishing grounds: their worth there (the blobs peak at 1; their edges fade). */
const ON_GROUNDS = 0.05;

/** The most turbines an advisor will ask you to move: past this, a different answer (a lane, the hub, the Consent
 *  Table) is the honest one. */
export const MOST_ASKED = 8;

/** ("every time I remove a position the fisherman dislikes, he is still unhappy, new turbines are
 *  highlighted until very little space is left") The fewest corners of the farm's outline on the grounds to pull in
 *  for the fishers to lose less than `under` of them, the corner that frees most first; null if more than
 *  `MOST_ASKED` would not do it. Pulling in one corner makes others, so the fishers ask for the whole set at once. */
export function pullIn(zone: Zone, d: Design, under: number): string[] | null {
  let cur = d;
  const out: string[] = [];

  while (fishingLoss(zone, cur).fishing >= under) {
    if (out.length >= MOST_ASKED) return null;
    let best: { id: string; f: number; d: Design } | null = null;

    for (const c of farmOutline(cur.turbines)) {
      if (trawlAt(zone, c) + potsAt(zone, c) < ON_GROUNDS) continue;

      const next = removeTurbines(cur, [c.id]),
        f = fishingLoss(zone, next).fishing;

      if (!best || f < best.f) best = { id: c.id, f, d: next };
    }

    if (!best) return null;
    out.push(best.id);
    cur = best.d;
  }

  return out;
}

/** The game's stakes: where each advisor's concern starts. */
const stepsOf = (G: DevGame) => CONCERN_STEPS[G.s.stakes ?? 'standard'];

/** "the ringed turbine", "the 3 ringed turbines". */
const ringed = (n: number): string => (n === 1 ? 'the ringed turbine' : `the ${n} ringed turbines`);

/** The turbines of the ledger by these ids, as a bubble's rings. */
const meant = (L: Ledger, ids: readonly string[]): Meant[] => {
  const want = new Set(ids);

  return L.turbines.flatMap(({ id, x, z }) => (want.has(id) ? [{ id, x, z }] : []));
};

/** The fisher on his grounds: how much the farm takes, what would content him, and the turbines that would get it
 *  there (none, and another answer, if that is more than a handful). */
function fisher(G: DevGame, L: Ledger, bank: ChartPoint): Bubble | null {
  const corridor = G.s.design.giveBack.some((g) => g.kind === 'fishing');

  if (L.concerns.fishing < 1)
    return corridor ? about('fishing', 'fisher-captain', bank, 'Now that’s a lane I can work. Thank you.', true) : null;

  const under = stepsOf(G).fishing[0],
    pct = Math.round(L.env.fishing * 100),
    want = Math.round(under * 100),
    fix = pullIn(G.zone, G.s.design, under),
    takes = `${corridor ? 'The lane helps, but your' : 'Not the Mackerel Bank! Your'} farm takes ${pct}% of our grounds; under ${want}% and we’d be content.`;

  return {
    key: 'fishing',
    who: 'fisher-captain',
    at: bank,
    text: fix
      ? `${takes} Pull in ${ringed(fix.length)} and we are.`
      : `${takes} That’s more than ${MOST_ASKED} turbines off the bank: ${corridor ? 'widen the lane' : 'give back a lane through it'}, or answer us at the Consent Table.`,
    good: false,
    turbines: fix ? meant(L, fix) : [],
    spots: [],
  };
}

/** The mayor on the view: how many the harbour sees strongly, how many would do, and the ones to move out. */
function mayor(G: DevGame, L: Ledger, at: ChartPoint): Bubble {
  const ids = seenStrongly(G.D, G.s.design),
    most = stepsOf(G).view[0] - 1,
    need = Math.max(1, ids.length - most),
    v = G.D.zone.views[0],
    far = (id: string) => {
      const t = L.turbines.find((x) => x.id === id);

      return t && v ? Math.hypot(t.x - v.x, t.z - v.z) : 0;
    };

  // (the ones nearest the ring move least to leave it)
  const move = [...ids].sort((a, b) => far(b) - far(a)).slice(0, need);

  return {
    key: 'view',
    who: 'mayor',
    at,
    text: `I can count ${ids.length} of them from the harbour; ${most ? `${most} or fewer` : 'none'} and I’d let it be. Move ${ringed(move.length)} out past the ${G.D.zone.rings_km[1]} km ring.`,
    good: false,
    turbines: meant(L, move),
    spots: [],
  };
}

/** The marine biologist on the kittiwakes: the collisions a year, what would do, the turbines that kill most. */
function kittiwakes(G: DevGame, L: Ledger, hot: ChartPoint): Bubble {
  const under = stepsOf(G).kittiwake[0],
    sum = L.turbines.reduce((a, t) => a + t.birds, 0),
    each = sum > 0 ? L.env.collisions / sum : 0,
    move: string[] = [];

  // (each turbine's share of the collisions is its birds': the worst first, until the rest are under)
  let left = L.env.collisions;

  for (const t of [...L.turbines].sort((a, b) => b.birds - a.birds)) {
    if (left < under || move.length > MOST_ASKED) break;
    move.push(t.id);
    left -= t.birds * each;
  }

  const fix = left < under && move.length <= MOST_ASKED;

  return {
    key: 'kittiwake',
    who: 'marine-biologist',
    at: hot,
    text: `Kittiwakes at rotor height: about ${Math.round(L.env.collisions)} a year; under ${under} and I’d be content. ${fix ? `Move ${ringed(move.length)} off the hotspot, or raise the hub.` : 'Raise the hub (the Model card), or keep the hotspot clear with a corridor.'}`,
    good: false,
    turbines: fix ? meant(L, move) : [],
    spots: [],
  };
}

/** An advisor on turbines that stand where they mind (the lane's buffer, the radar's view): which, and how many
 *  would do. */
function standing(
  G: DevGame,
  L: Ledger,
  key: 'shipping' | 'radar',
  who: string,
  where: ChartPoint,
  ids: string[],
  say: (n: number, most: string, move: string) => string,
): Bubble {
  const most = stepsOf(G)[key][0] - 1,
    move = Math.max(1, ids.length - most);

  return {
    key,
    who,
    at: L.turbines.find((t) => t.id === ids[0]) ?? where,
    text: say(
      ids.length,
      most ? `${most} or fewer` : 'none',
      move === ids.length ? ringed(move) : `${move} of the ringed`,
    ),
    good: false,
    turbines: meant(L, ids),
    spots: [],
  };
}

/** A bubble about a place, not a turbine. */
const about = (key: string, who: string, at: ChartPoint, text: string, good = false): Bubble => ({
  key,
  who,
  at,
  text,
  good,
  turbines: [],
  spots: [],
});

/** Who minds what in this design, at most five; each says what would content them. */
export function whoMinds(G: DevGame, L: Ledger): Bubble[] {
  if (!L.n) return [];

  const Z = G.D.zone,
    C = L.concerns,
    out: (Bubble | null)[] = [];

  const bank = Z.fishing.trawl[0];

  // (a lane given back is heard, even when the bank is still crowded)
  if (bank) out.push(fisher(G, L, bank));

  const harbour = Z.views[0];

  if (harbour && C.view >= 1) out.push(mayor(G, L, { x: harbour.x + 3000, z: Z.half_h + 3500 }));

  const hot = Z.birds.hot[0];

  if (hot && C.kittiwake >= 1) out.push(kittiwakes(G, L, hot));

  out.push(hardGround(L) ?? crossings(L));

  if (C.shipping >= 1)
    out.push(
      standing(
        G,
        L,
        'shipping',
        'crew-chief',
        { x: 6500, z: -3800 },
        L.turbines.filter((t) => t.inLane).map((t) => t.id),
        (n, most, move) =>
          `Give the coasters their sea room: ${n} of yours stand in the lane’s buffer; ${most} and we’d manage. Move ${move}, or give back a shipping corridor.`,
      ),
    );

  if (C.radar >= 1)
    out.push(
      standing(
        G,
        L,
        'radar',
        'grid-operator',
        { x: -7000, z: 0 },
        L.turbines.filter((t) => t.inRadar).map((t) => t.id),
        (n, most, move) =>
          `The air base sees clutter from ${n} turbines; ${most} and they’d live with it. Move ${move} out of its view, or take the radar fix at the Consent Table.`,
      ),
    );

  return out.filter((b): b is Bubble => b !== null).slice(0, 5);
}

/** Where a bubble sits from its place at first: up and to the right, its line short (screen px). */
const START = { dx: 16, dy: -26 };

/** How long a satisfied advisor's thanks stays up (ms): it fades as it goes (chartroom.css), and shows again only
 *  once the concern has come back and been answered again. */
export const THANKS_MS = 6000;

/** A bubble's room on the chart: its width, and its height above the point it is drawn from. */
const BOX = { w: 240, h: 52 };

/** The band along the chart's foot a bubble keeps above: the hint (#cr-hint, 8 px off the foot, taller as a narrow
 *  window wraps it), or the edge alone. */
function footBand(): number {
  const hint = document.getElementById('cr-hint');

  return hint && !hint.classList.contains('hidden') ? hint.offsetHeight + 12 : 4;
}

/**
 * Bubbles moved apart where they would overlap (a small window, advisors' points close
 * together): each in turn, from the top, goes below the ones it would cover, or above them when that runs off the
 * chart's foot. One the player has dragged stays where it was put. (`y` is a bubble's foot; `h` its height as drawn.)
 */
function apart<P extends { x: number; y: number }>(
  ps: P[],
  pinned: (p: P) => boolean,
  h: (p: P) => number,
  top: number,
  foot: number,
): P[] {
  const settled = ps.filter(pinned),
    gap = 6,
    hits = (p: P) =>
      settled.find((q) => Math.abs(p.x - q.x) < BOX.w && p.y - h(p) < q.y + gap && q.y - h(q) < p.y + gap);

  for (const p of [...ps].filter((x) => !pinned(x)).sort((a, b) => a.y - b.y)) {
    const start = p.y;

    for (let q = hits(p), n = 0; q && n < ps.length; q = hits(p), n++) p.y = q.y + h(p) + gap;

    // (off the foot: above the ones it met instead, as far as the top allows)
    if (p.y > foot) {
      p.y = start;

      for (let q = hits(p), n = 0; q && n < ps.length; q = hits(p), n++) p.y = q.y - h(q) - gap;
      p.y = Math.max(top + h(p) - BOX.h, p.y);
    }

    settled.push(p);
  }

  return ps;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** The bubbles' layer over the chart: draws them, their lines and rings, and lets the player move them. */
export class BubbleLayer {
  /** Where the player put each bubble, from its place (screen px), by its concern. */
  private offsets = new Map<string, { dx: number; dy: number }>();
  /** Each bubble's height as last drawn (its text wraps), for laying them out apart. */
  private heights = new Map<string, number>();
  /** Laying out again after measuring (once). */
  private relaid = false;
  private drag: { key: string; x: number; y: number; dx: number; dy: number; far: boolean } | null = null;
  private hot: string | null = null;
  private list: Bubble[] = [];
  private view: Viewport | null = null;
  /** When each thanks (a good bubble) first showed. */
  private thanked = new Map<string, number>();

  /** `pick`: select a turbine (a click on a bubble that means one). */
  constructor(
    private el: HTMLElement,
    private pick: (turbine: string) => void,
    signal: AbortSignal,
  ) {
    el.addEventListener('pointerdown', (e) => this.down(e), { signal });
    el.addEventListener('pointerover', (e) => this.hover(closest(e, '[data-bubble]')?.dataset.bubble ?? null), {
      signal,
    });
    el.addEventListener('pointerout', () => this.hover(null), { signal });
    addEventListener('pointermove', (e) => this.move(e), { signal });
    addEventListener('pointerup', () => this.up(), { signal });
  }

  /** Draw these bubbles over the chart as it is now (`now`: the page's clock, for the thanks to fade). */
  show(list: Bubble[], view: Viewport, now: number): void {
    const good = new Set(list.flatMap((b) => (b.good ? [b.key] : [])));

    for (const k of good) if (!this.thanked.has(k)) this.thanked.set(k, now);

    // (a Map's keys may be deleted as they are walked)
    for (const k of this.thanked.keys()) if (!good.has(k)) this.thanked.delete(k);

    this.list = list.filter((b) => !b.good || now - (this.thanked.get(b.key) ?? now) < THANKS_MS);
    this.view = view;
    this.render();
  }

  private render(): void {
    const v = this.view;

    if (!v) return;

    const top = (v.top ?? 0) + BOX.h + 4,
      foot = v.h - footBand();

    const placed = apart(
      this.list.map((b) => {
        const [ax, ay] = toScreen(v, b.at),
          o = this.offsets.get(b.key) ?? START;

        // (kept inside the chart: a bubble off its edge is clipped)
        // (above the hint along the chart's foot)
        return {
          b,
          ax,
          ay,
          x: clamp(ax + o.dx, 16, v.w - BOX.w + 4),
          y: clamp(ay + o.dy, top + (this.heights.get(b.key) ?? BOX.h) - BOX.h, foot),
        };
      }),
      (p) => this.offsets.has(p.b.key),
      (p) => this.heights.get(p.b.key) ?? BOX.h,
      top,
      foot,
    );

    draw(
      this.el,
      html`<svg class="bubble-marks" width=${v.w} height=${v.h}>${placed.map((p) => this.marks(p, v))}</svg>${repeat(
        placed,
        (p) => p.b.key,
        (p) =>
          html`<div class="bubble ${p.b.good ? 'good' : ''} ${this.hot === p.b.key ? 'hot' : ''}" data-bubble=${p.b.key} style="left:${Math.round(p.x)}px;top:${Math.round(p.y)}px" title=${p.b.turbines.length ? 'Drag me out of the way · click to select the turbine' : 'Drag me out of the way'}><img src="${inFolder('portraits', `advisors/${p.b.who}.webp`)}" alt="" draggable="false"><span>${p.b.text}</span></div>`,
      )}`,
    );
    // (their heights as drawn, for the next layout: laid out again now if one changed)
    let changed = false;

    for (const el of this.el.querySelectorAll<HTMLElement>('.bubble[data-bubble]')) {
      const key = el.dataset.bubble ?? '',
        h = el.offsetHeight;

      if (h && this.heights.get(key) !== h) {
        this.heights.set(key, h);
        changed = true;
      }
    }

    if (changed && !this.relaid) {
      this.relaid = true;
      this.render();
      this.relaid = false;
    }
  }

  /** A bubble's line to its place, and the rings on what it means. */
  private marks(p: { b: Bubble; ax: number; ay: number; x: number; y: number }, v: Viewport): View {
    const hot = this.hot === p.b.key || this.drag?.key === p.b.key,
      cls = `${p.b.good ? 'good' : ''} ${hot ? 'hot' : ''}`,
      rings = [...p.b.turbines, ...p.b.spots].map((m) => toScreen(v, m));

    return svg`<g class=${cls}><line x1=${p.ax} y1=${p.ay} x2=${p.x} y2=${p.y - 6}></line>${rings.length ? rings.map(([x, y]) => svg`<circle cx=${x} cy=${y} r="11"></circle>`) : svg`<circle class="spot" cx=${p.ax} cy=${p.ay} r="4"></circle>`}</g>`;
  }

  private hover(key: string | null): void {
    if (this.drag || key === this.hot) return;

    this.hot = key;
    this.render();
  }

  private down(e: PointerEvent): void {
    const key = closest(e, '[data-bubble]')?.dataset.bubble;

    if (!key || e.button !== 0) return;

    e.preventDefault(); // (no text selection, no image drag)
    const o = this.offsets.get(key) ?? START;
    this.drag = { key, x: e.clientX, y: e.clientY, dx: o.dx, dy: o.dy, far: false };
  }

  private move(e: PointerEvent): void {
    const d = this.drag;

    if (!d) return;

    const mx = e.clientX - d.x,
      my = e.clientY - d.y;

    d.far ||= Math.hypot(mx, my) > 4;

    if (!d.far) return;

    this.offsets.set(d.key, { dx: d.dx + mx, dy: d.dy + my });
    this.render();
  }

  private up(): void {
    const d = this.drag;

    if (!d) return;

    this.drag = null;

    // a click, not a drag: select the turbine it means
    const first = d.far ? undefined : this.list.find((b) => b.key === d.key)?.turbines[0];

    if (first) this.pick(first.id);

    this.render();
  }
}
