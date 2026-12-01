// Themes: a theme is values for the paper theme's CSS tokens (theme/paper.css :root), from a content pack's `theme`
// file. Applied over the defaults; a key without a value is left as it is.
import { Type } from '@sinclair/typebox';
import { expectSchema, type Json } from '../../kernel';

/** A pack's theme, as a schema: token values by name (a name starting with _ is a note). */
export const ThemeFile = Type.Record(Type.String({ pattern: '^[_a-z0-9-]+$' }), Type.String());

/** The tokens a theme set on a root: what it set, and what was there before (the skin's, or
 *  nothing), so a theme that no longer names a token (its mod unloaded, an edit undone) gives it back. */
const themed = new WeakMap<HTMLElement, Map<string, { mine: string; under: string }>>();

/** A theme over the skin: its tokens set; those the last theme set and this one doesn't name, given back. */
export function applyTheme(tokens: Json | undefined, root: HTMLElement = document.documentElement): string[] {
  const set: string[] = [],
    was = themed.get(root) ?? new Map<string, { mine: string; under: string }>();

  let theme: Record<string, string> = {};

  try {
    if (tokens !== undefined) theme = expectSchema(ThemeFile, tokens, "a pack's theme");
  } catch (e) {
    console.warn('[theme]', e instanceof Error ? e.message : e);
  }

  const now = new Map<string, { mine: string; under: string }>();

  for (const [k, v] of Object.entries(theme)) {
    if (k.startsWith('_')) continue;

    const prop = `--${k}`,
      cur = root.style.getPropertyValue(prop),
      before = was.get(k);

    // (a skin worn since rewrote it: what is there now is what the theme covers)
    now.set(k, { mine: v, under: before && cur === before.mine ? before.under : cur });
    root.style.setProperty(prop, v);
    set.push(k);
  }

  for (const [k, { mine, under }] of was) {
    const prop = `--${k}`;

    if (now.has(k) || root.style.getPropertyValue(prop) !== mine) continue;

    if (under) root.style.setProperty(prop, under);
    else root.style.removeProperty(prop);
  }

  themed.set(root, now);

  return set;
}
