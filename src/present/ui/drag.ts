// The pop-up windows move: each has a grip (=) at its top edge to drag it by, and a double-click on the grip puts
// it back. The windows rewrite their own HTML as the game runs, so the grip is put back whenever it goes (a
// MutationObserver); the offset lives on the window itself (CSS `translate`, on top of its own `transform`), so it
// survives the rewrites and a close and reopen.
import './drag.css';
import { Type, type Static } from '@sinclair/typebox';
import { expectSchema, type Json } from '../../kernel';

/** The windows that move: the 3D HUD's cards and pop-ups, the morning plan, the log, the Chart
 *  Room's card, its "Why?" and its copilot, the sound panel, the main menu's farms. */
const WINDOWS = '.paper.modal, .paper.pop, #morning, #log, #cr-card, #cr-why, #cr-copilot, .snd, .mm-farms';

/** How much of a window stays on the screen, at least (px). */
const KEEP = 48;

/** The zoom a window is drawn at: the HUD's (--k) inside #hud, else 1. */
function zoomOf(el: Element): number {
  if (!el.closest('#hud')) return 1;
  const k = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--k'));

  return Number.isFinite(k) && k > 0 ? k : 1;
}

/** Windows' offsets by their ids: where a layout keeps them (a pack's `layout`). */
const LayoutFile = Type.Record(Type.String(), Type.Tuple([Type.Number(), Type.Number()]));

export type WindowLayout = Static<typeof LayoutFile>;

/** Where the windows were kept (a pack's `layout`, the look editor's). */
let LAYOUT: WindowLayout = {};

/** Put the windows where a layout keeps them (now, and each as it first appears): a pack's `layout`,
 *  { id: [dx, dy] } (anything else in it is passed over). */
export function useWindowLayout(layout: Json | undefined): void {
  LAYOUT = {};

  if (layout === undefined) return;

  try {
    LAYOUT = expectSchema(LayoutFile, layout, "a pack's window layout");
  } catch (e) {
    console.warn('[windows]', e instanceof Error ? e.message : e);
  }

  for (const w of document.querySelectorAll(WINDOWS)) if (w instanceof HTMLElement) keep(w);
}

/** The windows moved from their places, by id: their offsets. */
export function windowLayout(): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>();

  for (const w of document.querySelectorAll(WINDOWS))
    if (w instanceof HTMLElement && w.id && (w.dataset.dx || w.dataset.dy)) out.set(w.id, offset(w));

  return out;
}

/** A window first seen: where the layout keeps it, if it does. */
function keep(el: HTMLElement): void {
  const at = el.id ? LAYOUT[el.id] : undefined;

  if (at && el.dataset.dx === undefined) place(el, at[0], at[1]);
}

function grip(el: Element): void {
  if (el instanceof HTMLElement) keep(el);

  if (el.querySelector(':scope > .grip')) return;
  const g = document.createElement('div');

  g.className = 'grip';
  g.textContent = '=';
  g.title = 'Drag to move (double-click: back to its place)';
  el.prepend(g);
}

function grips(node: Node): void {
  if (!(node instanceof Element) || node.classList.contains('grip')) return;
  const w = node.closest(WINDOWS);

  if (w) grip(w);

  for (const x of node.querySelectorAll(WINDOWS)) grip(x);
}

const offset = (el: HTMLElement): [number, number] => [Number(el.dataset.dx ?? 0), Number(el.dataset.dy ?? 0)];

function place(el: HTMLElement, dx: number, dy: number): void {
  el.dataset.dx = String(dx);
  el.dataset.dy = String(dy);
  el.style.translate = dx || dy ? `${dx}px ${dy}px` : '';
}

/** A moved window kept in reach: its top on the screen, and some of its width. */
function inReach(el: HTMLElement, k: number): void {
  const r = el.getBoundingClientRect(),
    [dx, dy] = offset(el),
    fixX = r.right < KEEP ? KEEP - r.right : r.left > innerWidth - KEEP ? innerWidth - KEEP - r.left : 0,
    fixY = r.top < 0 ? -r.top : r.top > innerHeight - KEEP ? innerHeight - KEEP - r.top : 0;

  if (fixX || fixY) place(el, dx + fixX / k, dy + fixY / k);
}

/** Grips on every window, now and as they come; the drag on the window's grip. Called once, at boot. */
export function draggableWindows(signal?: AbortSignal): void {
  for (const w of document.querySelectorAll(WINDOWS)) grip(w);

  const watch = new MutationObserver((records) => {
    for (const r of records) {
      grips(r.target);

      for (const n of r.addedNodes) grips(n);
    }
  });

  watch.observe(document.body, { childList: true, subtree: true });
  signal?.addEventListener('abort', () => watch.disconnect(), { once: true });

  let drag: { el: HTMLElement; x: number; y: number; dx: number; dy: number; k: number } | null = null;

  addEventListener(
    'pointerdown',
    (e) => {
      const g = e.target instanceof Element ? e.target.closest('.grip') : null,
        el = g?.parentElement;

      if (!el || e.button !== 0) return;
      e.preventDefault(); // (no text selected on the way)
      const [dx, dy] = offset(el);

      drag = { el, x: e.clientX, y: e.clientY, dx, dy, k: zoomOf(el) };
      document.body.classList.add('dragging-window');
    },
    { capture: true, signal },
  );
  addEventListener(
    'pointermove',
    (e) => {
      if (!drag) return;
      const d = drag;

      place(d.el, d.dx + (e.clientX - d.x) / d.k, d.dy + (e.clientY - d.y) / d.k);
      inReach(d.el, d.k);
    },
    { signal },
  );
  // a smaller window brings every moved one back within reach
  addEventListener(
    'resize',
    () => {
      for (const el of document.querySelectorAll<HTMLElement>('[data-dx]')) inReach(el, zoomOf(el));
    },
    { signal },
  );
  addEventListener(
    'pointerup',
    () => {
      drag = null;
      document.body.classList.remove('dragging-window');
    },
    { signal },
  );
  addEventListener(
    'dblclick',
    (e) => {
      const el = e.target instanceof Element ? e.target.closest('.grip')?.parentElement : null;

      if (el) place(el, 0, 0);
    },
    { signal },
  );
}
