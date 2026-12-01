// The active skin's colours for what CSS can't reach (docs/architecture.md section 12): the Chart
// Room's canvas, the minimap, the 3D chart. A colour is a token's value on the document's root (the skin sets the
// tokens); values are kept until the skin changes, when watchers are told (the canvases redraw, the 3D chart
// recolours). The same for type: a canvas's font is a font token's family.
const cache = new Map<string, [number, number, number]>();
const families = new Map<string, string>();
const watchers = new Set<() => void>();

function rgbOf(token: string): [number, number, number] {
  const hit = cache.get(token);

  if (hit) return hit;

  const v = getComputedStyle(document.documentElement).getPropertyValue(`--${token}`).trim();
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(v) ?? /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);

  if (!m) throw new Error(`the skin gives no colour for --${token} ('${v}')`);
  const n = (s: string): number => parseInt(s.length === 1 ? s + s : s, 16);
  const rgb: [number, number, number] = [n(m[1]), n(m[2]), n(m[3])];
  cache.set(token, rgb);

  return rgb;
}

/** A token's colour as a canvas or three.js takes it (with an alpha: `rgba(...)`). */
export function colour(token: string, alpha = 1): string {
  const [r, g, b] = rgbOf(token);

  return alpha >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Between two tokens' colours (t from 0 at `a` to 1 at `b`), for a ramp. */
export function mix(a: string, b: string, t: number, alpha = 1): string {
  const A = rgbOf(a),
    B = rgbOf(b),
    c = A.map((x, i) => Math.round(x + (B[i] - x) * t));

  return alpha >= 1 ? `rgb(${c[0]}, ${c[1]}, ${c[2]})` : `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;
}

/** A font for a canvas: a weight and size (`'700 13px'`) in a font token's family (`display`, `body`, `number`). */
export function font(role: 'display' | 'body' | 'number', size: string): string {
  let family = families.get(role);

  if (family === undefined) {
    family = getComputedStyle(document.documentElement).getPropertyValue(`--font-${role}`).trim();

    if (!family) throw new Error(`the skin gives no font for --font-${role}`);
    families.set(role, family);
  }

  return `${size} ${family}`;
}

/** The skin changed (or its fonts loaded): forget the colours and fonts and tell the watchers. */
export function paletteChanged(): void {
  cache.clear();
  families.clear();

  for (const w of watchers) w();
}

/** Be told when the skin changes, until `signal` aborts (a page left, a chart replaced);
 *  returns the way to stop sooner. */
export function watchPalette(fn: () => void, signal?: AbortSignal): () => void {
  const stop = (): void => void watchers.delete(fn);

  watchers.add(fn);
  signal?.addEventListener('abort', stop, { once: true });

  return stop;
}
