// The icon slots (present/theme/icons.ts): every slot says what it is for and has paper's picture; a skin's
// pictures take their slots by a stylesheet (tinted as a mask, or in their own colours), its parents' first; a slot
// that isn't one, or a file that isn't an SVG, is refused as the skin loads; and the skins the game ships bring a
// picture for every slot, each an SVG on disk.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conforms, fromJSON, isString, type Json } from '../../../src/kernel';
import { ICON_NAMES, ICON_SLOTS, iconSheet } from '../../../src/present/theme/icons';
import { SKINS, SkinFile, loadSkin } from '../../../src/present/theme/skin';

const SKINS_DIR = new URL('../../../public/data/skins/', import.meta.url).pathname;

/** A skin pack's files as the loader reads them, from a table (folder/file -> JSON). */
const reader =
  (files: Record<string, Json>) =>
  (url: string): Promise<Json> => {
    const f = files[url];

    return f === undefined ? Promise.reject(new Error(`no file ${url}`)) : Promise.resolve(f);
  };

const pack = (id: string): Json => ({
  id,
  version: '1.0.0',
  name: id,
  api: '^1.0',
  kind: 'skin',
  files: { skin: 'skin.json' },
});

describe('the icon slots', () => {
  it('each says what it is for and has a picture in paper', () => {
    for (const n of ICON_NAMES) {
      const s = ICON_SLOTS[n];
      expect(s.doc.length, n).toBeGreaterThan(8);
      expect('glyph' in s.paper ? s.paper.glyph.length : s.paper.paths.length, n).toBeGreaterThan(0);
    }
  });

  it("a skin's pictures take their slots: tinted as a mask, or in their own colours", () => {
    const css = iconSheet({
      close: { url: 'data/skins/x/icons/close.svg', tint: true },
      saves: { url: 'a.svg', tint: false },
    });

    expect(css).toContain('.kit-icon[data-icon="close"] { display: inline-block;');
    expect(css).toMatch(/data-icon="close"\] \{[^}]*mask: url\("data\/skins\/x\/icons\/close\.svg"\)/);
    expect(css).toMatch(/data-icon="saves"\] \{[^}]*background: url\("a\.svg"\)/);
    expect(css).toContain('.kit-icon[data-icon="close"] > * { visibility: hidden; }');
    expect(iconSheet({})).toBe('');
  });

  it("loads a skin's icons, its parents' first, and refuses a slot that isn't one", async () => {
    const files = {
      'skins/base/pack.json': pack('base'),
      'skins/base/skin.json': { tokens: {}, icons: { close: 'i/close.svg', saves: 'i/saves.svg' } },
      'skins/kid/pack.json': pack('kid'),
      'skins/kid/skin.json': { extends: 'base', tokens: {}, icons: { saves: { url: 'mine/saves.svg', tint: false } } },
      'skins/bad/pack.json': pack('bad'),
      'skins/bad/skin.json': { tokens: {}, icons: { gear: 'gear.svg' } },
    } satisfies Record<string, Json>;

    const kid = await loadSkin(reader(files), 'skins', 'kid');

    expect(kid.icons).toEqual({
      close: { url: 'skins/base/i/close.svg', tint: true },
      saves: { url: 'skins/kid/mine/saves.svg', tint: false },
    });
    await expect(loadSkin(reader(files), 'skins', 'bad')).rejects.toThrow(/no icon slot 'gear'/);
  });

  it("refuses an icon that isn't an SVG in the skin's folder", () => {
    expect(conforms(SkinFile, { tokens: {}, icons: { close: 'close.svg' } })).toBe(true);
    expect(conforms(SkinFile, { tokens: {}, icons: { close: 'close.png' } })).toBe(false);
    expect(conforms(SkinFile, { tokens: {}, icons: { close: '../../x.svg' } })).toBe(false);
    expect(conforms(SkinFile, { tokens: {}, icons: { close: 'i/../../x.svg' } })).toBe(false);
    expect(conforms(SkinFile, { tokens: {}, icons: { close: 'https://x.org/a.svg' } })).toBe(false);
  });
});

describe("the skins' icons", () => {
  for (const { id } of SKINS.filter((s) => s.id !== 'paper'))
    it(`${id} brings a picture for every slot, each an SVG on disk`, () => {
      const skin = fromJSON(readFileSync(`${SKINS_DIR}${id}/skin.json`, 'utf8'));

      expect(conforms(SkinFile, skin)).toBe(true);

      if (!conforms(SkinFile, skin)) return;
      const icons = skin.icons ?? {};

      expect(Object.keys(icons).sort()).toEqual([...ICON_NAMES].sort());

      for (const ref of Object.values(icons)) {
        const file = `${SKINS_DIR}${id}/${isString(ref) ? ref : ref.url}`;
        expect(existsSync(file), file).toBe(true);
        expect(readFileSync(file, 'utf8')).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[\d .-]+"/);
      }
    });
});
