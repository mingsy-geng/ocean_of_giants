// The Drawing Board's strings, edited once laid without deleting or moving a
// turbine: a string is found by a click on its cable, taken out
// whole (its turbines left for another), and carried on past its far end through more turbines, each taken from the
// string it was on. And the substation moves where it is put, its strings and the export following.
import { describe, expect, it } from 'vitest';
import {
  autoDraft,
  exportRoute,
  extendString,
  moveOss,
  newDevelop,
  removeString,
  stringAt,
  stringRoute,
} from '../../../src/game/owf/develop';
import { coreContent } from '../../helpers/content';

const game = () => {
  const G = newDevelop(coreContent(), 7);
  G.s.design = autoDraft(G.D, G.zone, 'cheapest');

  return G;
};

describe('the Drawing Board’s strings', () => {
  it('finds the string whose cable passes by a point', () => {
    const { s } = game(),
      d = s.design,
      st = d.strings[1],
      [a, b] = stringRoute(d, st).slice(1, 3);

    expect(st && a && b).toBeTruthy();

    if (!st || !a || !b) return;
    expect(stringAt(d, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, 50)).toBe(st.id);
    expect(stringAt(d, { x: 99999, z: 99999 }, 50)).toBeNull();
  });

  it('takes a string out, its turbines left on no string', () => {
    const d = game().s.design,
      st = d.strings[0];

    if (!st) throw new Error('no string');
    const after = removeString(d, st.id);

    expect(after.strings.map((x) => x.id)).not.toContain(st.id);
    expect(after.turbines).toHaveLength(d.turbines.length);
  });

  it('carries a string on through turbines taken from another', () => {
    const d = game().s.design,
      [one, two] = d.strings;

    if (!one || !two) throw new Error('two strings');

    const taken = two.ids.slice(-2),
      after = extendString(d, one.id, taken),
      a = after.strings.find((x) => x.id === one.id),
      b = after.strings.find((x) => x.id === two.id);

    expect(a?.ids).toEqual([...one.ids, ...taken]);
    expect(b?.ids ?? []).toEqual(two.ids.slice(0, -2));
    expect(extendString(d, one.id, one.ids)).toBe(d); // (nothing new: the same design)
  });

  it('moves the substation; the strings and the export start from it', () => {
    const G = game(),
      p = { x: G.s.design.oss.x + 800, z: G.s.design.oss.z - 400 },
      d = moveOss(G.zone, G.s.design, p);

    expect(d.oss).toEqual(p);
    expect(d.strings[0] ? stringRoute(d, d.strings[0])[0] : null).toEqual(p);
    expect(exportRoute(G.D, d)[0]).toEqual(p);
  });
});
