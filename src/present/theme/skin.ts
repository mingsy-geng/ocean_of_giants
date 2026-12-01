// Skins (docs/architecture.md section 12): the interface's look as a pack (kind: skin). A skin's file
// sets tokens (CSS custom properties: the roles, the chart palette, paper's other colours) and may bring a
// stylesheet (ornaments, frames) scoped to `.skin-<id>`; `extends` takes another skin's first. Applying one sets its
// tokens on the document's root, swaps the stylesheet and tells the canvases (palette.ts). A skin's pack may bring
// fonts (`assets.fonts`: a file and its face); the tokens `font-display`, `font-body` and `font-number` name them.
// And its own icons: a picture for any of the interface's icon slots (icons.ts), its parents' first.
import { Type, type Static } from '@sinclair/typebox';
import { doc, expectSchema, isString, uncommented, type Json } from '../../kernel';
import { manifestOf, resolveIn, type FontFaceSpec } from '../../platform/content';
import { paletteChanged } from './palette';
import { ICON_NAMES, iconSheet, isIconName, type SkinIcon } from './icons';
import { packFile } from '../../platform/content';

/** An icon's file: an SVG in the skin's folder (no `..`, no address of its own). */
const IconFile = Type.String({ pattern: '^(?!.*\\.\\.)[A-Za-z0-9_][A-Za-z0-9_./-]*\\.svg$' });

export const SkinFile = Type.Object({
  extends: Type.Optional(doc(Type.String(), 'The skin whose tokens come first (this one sets only what differs).')),
  tokens: doc(
    Type.Record(Type.String({ pattern: '^[a-z0-9-]+$' }), Type.String()),
    'Token values by name, without the leading dashes.',
  ),
  styles: Type.Optional(doc(Type.String(), "A stylesheet scoped to `.skin-<id>`, relative to the skin's folder.")),
  icons: Type.Optional(
    doc(
      Type.Record(
        Type.String({ pattern: '^[a-z][a-z0-9-]*$' }),
        Type.Union([
          IconFile,
          Type.Object({
            url: IconFile,
            tint: Type.Optional(
              doc(Type.Boolean(), "false: shown in its own colours (else tinted with the control's, as a mask)."),
            ),
          }),
        ]),
      ),
      "Pictures for the interface's icon slots (docs/reference/api.md lists them), by slot: an SVG relative to the skin's folder.",
    ),
  ),
});

export type SkinFile = Static<typeof SkinFile>;

/** A skin ready to apply: its tokens (its parents' first) and its stylesheets (its parents' first). */
export interface Skin {
  id: string;
  name: string;
  tokens: Record<string, string>;
  styles: string[];
  /** Its fonts (its parents' first, by key): each file's url and its face. */
  fonts: Record<string, { url: string; face: FontFaceSpec }>;
  /** Its pictures for the icon slots (its parents' first, by slot). */
  icons: Record<string, SkinIcon>;
}

/** The font faces the worn skin added (paper's are its stylesheet's own). */
const worn = new Set<FontFace>();

/** The skins the game ships, in the order Settings shows them. */
export const SKINS = [
  { id: 'paper', name: 'Paper' },
  { id: 'night-watch', name: 'Night Watch' },
  { id: 'bridge-glass', name: 'Bridge Glass' },
  { id: 'blueprint', name: 'Blueprint' },
  { id: 'logbook', name: 'Logbook' },
  { id: 'instrument', name: 'Instrument' },
] as const;

/** Load a skin and what it extends (`root`: the skins' folder, `PACK_DIRS.skins`). */
export async function loadSkin(
  read: (url: string) => Promise<Json>,
  root: string,
  id: string,
  depth = 0,
): Promise<Skin> {
  if (depth > 4) throw new Error(`skin '${id}': too deep a chain of extends`);

  // a mod's skin: `mod:<id>`, its pack in mods/<id>/
  const folder = id.startsWith('mod:') ? packFile('mods', id.slice('mod:'.length)) : `${root}/${id}`,
    m = manifestOf(await read(`${folder}/pack.json`), `${folder}/pack.json`);

  if (m.kind !== 'skin') throw new Error(`pack '${m.id}' is not a skin`);

  const file = m.files.skin;

  if (!isString(file)) throw new Error(`skin '${id}' names no skin file`);
  const f = expectSchema(SkinFile, uncommented(await read(`${folder}/${file}`)), `${folder}/${file}`);
  const base = f.extends ? await loadSkin(read, root, f.extends, depth + 1) : null;
  const fonts = { ...base?.fonts };

  for (const [key, ref] of Object.entries(m.assets.fonts ?? {})) {
    if (!ref.face) throw new Error(`skin '${id}': font '${key}' has no face (its family and weight)`);
    fonts[key] = { url: resolveIn(folder, ref.url), face: ref.face };
  }

  const icons = { ...base?.icons };

  for (const [slot, ref] of Object.entries(f.icons ?? {})) {
    if (!isIconName(slot))
      throw new Error(`skin '${id}': no icon slot '${slot}' (the slots: ${ICON_NAMES.join(', ')})`);
    const one = isString(ref) ? { url: ref } : ref;
    icons[slot] = { url: resolveIn(folder, one.url), tint: one.tint ?? true };
  }

  return {
    id: m.id,
    name: m.name,
    tokens: { ...base?.tokens, ...f.tokens },
    styles: [...(base?.styles ?? []), ...(f.styles ? [resolveIn(folder, f.styles)] : [])],
    fonts,
    icons,
  };
}

/** Put on a skin's fonts (taking off the last skin's); the canvases are told again once they have loaded. */
function wearFonts(skin: Skin): void {
  for (const face of worn) document.fonts.delete(face);
  worn.clear();

  const faces = Object.values(skin.fonts).map(({ url, face: { family, ...d } }) => {
    const face = new FontFace(family, `url(${JSON.stringify(url)})`, { display: 'swap', ...d });
    document.fonts.add(face);
    worn.add(face);

    return face.load();
  });

  // (a font that fails leaves its text in the next family of its token)
  if (faces.length)
    void Promise.allSettled(faces).then((done) => {
      for (const r of done) if (r.status === 'rejected') console.warn(`[skin] ${skin.id}: a font didn't load`);
      paletteChanged();
    });
}

/** The sheet that puts the worn skin's pictures in the icon slots (none worn: paper's own). */
let iconsWorn: CSSStyleSheet | null = null;

/** Show a skin's icons in their slots (taking off the last skin's). */
function wearIcons(skin: Skin): void {
  const sheets = document.adoptedStyleSheets.filter((s) => s !== iconsWorn);

  iconsWorn = new CSSStyleSheet();
  iconsWorn.replaceSync(iconSheet(skin.icons));
  document.adoptedStyleSheets = [...sheets, iconsWorn];
}

/** Wear a skin: its tokens on the root (over the stylesheet's defaults), its class, its stylesheets. */
/** The skin the page wears now, by the class `applySkin` puts on the root (none: paper, the stylesheet's own). */
export const wornSkin = (root: HTMLElement = document.documentElement): string =>
  Array.from(root.classList)
    .find((c) => c.startsWith('skin-'))
    ?.slice('skin-'.length) ?? 'paper';

export function applySkin(skin: Skin, root: HTMLElement = document.documentElement): void {
  // (copies: the lists change as they are emptied)
  for (const name of Array.from(root.style))
    if (name.startsWith('--') && name !== '--k') root.style.removeProperty(name);

  for (const [k, v] of Object.entries(skin.tokens)) root.style.setProperty(`--${k}`, v);

  for (const c of Array.from(root.classList)) if (c.startsWith('skin-')) root.classList.remove(c);
  root.classList.add(`skin-${skin.id}`);

  for (const el of document.querySelectorAll('link[data-skin]')) el.remove();

  for (const href of skin.styles) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.skin = skin.id;
    document.head.append(link);
  }

  wearFonts(skin);
  wearIcons(skin);
  paletteChanged();
}
