// The interface takes skins: no colour is written into a panel, a sheet or a canvas outside the skins
// (the guard rail of docs/architecture.md section 12), paper's skin is the stylesheet's own look, and every skin
// the game ships sets every colour paper does, brings the fonts it names and keeps its sheet to its own class.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { conforms, fromJSON } from '../../../src/kernel';
import { manifestOf } from '../../../src/platform/content';
import { SKINS, SkinFile } from '../../../src/present/theme/skin';

const SRC = new URL('../../../src/', import.meta.url).pathname;
const SKINS_DIR = new URL('../../../public/data/skins/', import.meta.url).pathname;

/** The interface's own code and sheets (the 3D world's views keep their colours: a skin doesn't touch the world). */
const UI = [
  'game/owf/ui',
  'game/owf/chartroom',
  'game/owf/menu',
  'present/ui',
  'present/director',
  'present/theme',
  'shell',
  'editor',
];

const ALSO = ['present/render/chart.ts', 'game/owf/content/palette.ts'];

/** Files allowed a literal, and why. */
const EXCEPT = {
  'present/theme/palette.ts': 'reads token values (hex patterns)',
  'game/owf/ui/wheelhouse.ts': "the wheelhouse's portrait scene: the sky and the sea by the hour are the world's",
  'present/theme/wakes.ts': "the 3D wakes' default colours and the weather's white: the world's, which the player sets",
} satisfies Record<string, string>;

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);

    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const COLOUR = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![\w-])|\brgba?\(\s*\d|\bhsla?\(\s*\d/g;

describe('the guard rail: colours come from skins', () => {
  const files = [...UI.flatMap((d) => walk(join(SRC, d))), ...ALSO.map((f) => join(SRC, f))].filter(
    (f) => /\.(ts|css)$/.test(f) && !(relative(SRC, f) in EXCEPT),
  );

  it(`no colour literal in the interface's ${files.length} files`, () => {
    const found: string[] = [];

    for (const f of files) {
      let text = readFileSync(f, 'utf8');

      // paper.css's :root block is the paper skin's tokens: the one place its values are written
      if (f.endsWith('present/theme/paper.css')) text = text.replace(/:root \{[^}]*\}/, '');
      // (comments may mention colours)
      text = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

      for (const m of text.matchAll(COLOUR)) found.push(`${relative(SRC, f)}: ${m[0]}`);
    }

    expect(found).toEqual([]);
  });
});

/** A font named in a stylesheet, an inline style, an SVG attribute or a canvas: the families must come from the font
 *  tokens (`var(--font-body)`, `font('body', '11px')`). Generic families alone (`sans-serif`) are left to the fatal
 *  screen, which shows before any skin. */
const FONT =
  /\b(?:Atkinson|Fraunces|Georgia|Cormorant|Night Watch Sans|Plex|Arial|Helvetica|Inter|Roboto)\b|font-family:\s*['"]|font-family="(?!var\()|\.font\s*=\s*['"`]/g;

describe('the guard rail: fonts come from skins', () => {
  const files = [...UI.flatMap((d) => walk(join(SRC, d))), ...ALSO.map((f) => join(SRC, f))].filter((f) =>
    /\.(ts|css)$/.test(f),
  );

  it(`no font family named in the interface's ${files.length} files`, () => {
    const found: string[] = [];

    for (const f of files) {
      let text = readFileSync(f, 'utf8');

      // paper.css's :root block and its @font-face rules are the paper skin's fonts
      if (f.endsWith('present/theme/paper.css'))
        text = text.replace(/:root \{[^}]*\}/, '').replace(/@font-face \{[^}]*\}/g, '');
      text = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

      for (const m of text.matchAll(FONT)) found.push(`${relative(SRC, f)}: ${m[0]}`);
    }

    expect(found).toEqual([]);
  });
});

describe('the skins', () => {
  const skin = (id: string) => fromJSON(readFileSync(join(SKINS_DIR, id, 'skin.json'), 'utf8'));
  const pack = (id: string) => manifestOf(fromJSON(readFileSync(join(SKINS_DIR, id, 'pack.json'), 'utf8')), id);
  const ids = SKINS.map((s) => s.id);
  const paper = skin('paper');

  it.each(ids)('%s is a skin file, its pack a skin', (id) => {
    expect(conforms(SkinFile, skin(id))).toBe(true);
    expect(pack(id)).toMatchObject({ id, kind: 'skin' });
  });

  it("paper's tokens are the stylesheet's defaults", () => {
    const css = readFileSync(join(SRC, 'present/theme/paper.css'), 'utf8');
    const root = /:root \{([^}]*)\}/.exec(css)?.[1] ?? '';

    const defaults = Object.fromEntries(
      [...root.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
    );

    if (!conforms(SkinFile, paper)) throw new Error('paper is not a skin file');

    for (const [k, v] of Object.entries(paper.tokens)) expect(defaults[k], k).toBe(v);
  });

  it.each(ids)("%s names in its font tokens only the families it brings (or paper's)", (id) => {
    const css = readFileSync(join(SRC, 'present/theme/paper.css'), 'utf8');
    const papers = [...css.matchAll(/@font-face \{[^}]*font-family: '([^']+)'/g)].map((m) => m[1]);

    const file = skin(id),
      fonts = Object.values(pack(id).assets.fonts ?? {});

    if (!conforms(SkinFile, file)) throw new Error(`${id} is not a skin file`);
    const own = fonts.map((r) => r.face?.family ?? '');

    for (const r of fonts) expect(existsSync(join(SKINS_DIR, id, r.url)), r.url).toBe(true);

    for (const role of ['display', 'body', 'number']) {
      const first = /^'([^']+)'/.exec(file.tokens[`font-${role}`] ?? '')?.[1];
      expect([...papers, ...own], `${id} font-${role}`).toContain(first);
    }
  });

  it.each(ids.filter((id) => id !== 'paper'))('%s sets every colour paper sets', (id) => {
    const file = skin(id);

    if (!conforms(SkinFile, paper) || !conforms(SkinFile, file)) throw new Error('not skin files');
    const colours = Object.keys(paper.tokens).filter((k) => paper.tokens[k].startsWith('#'));
    expect(colours.filter((k) => !(k in file.tokens))).toEqual([]);
  });

  it.each(ids.filter((id) => id !== 'paper'))('%s keeps its stylesheet to .skin-%s', (id) => {
    const file = skin(id);

    if (!conforms(SkinFile, file) || !file.styles) throw new Error(`${id} has no stylesheet`);
    // (its rules' selectors, the comments and the declarations taken out)
    const css = readFileSync(join(SKINS_DIR, id, file.styles), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...css.matchAll(/(?:^|\})\s*([^{}@]+)\{/g)].flatMap((m) => m[1].split(',').map((x) => x.trim()));

    expect(selectors.length).toBeGreaterThan(0);
    expect(selectors.filter((x) => !x.startsWith(`.skin-${id}`))).toEqual([]);
  });
});
