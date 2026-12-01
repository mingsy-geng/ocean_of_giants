// The kit's primitives (present/ui/kit.ts) say what they draw: their templates, read here as markup with
// the values in place (the suite runs in Node, without a DOM).
import { describe, expect, it } from 'vitest';
import type { TemplateResult } from 'lit-html';
import { TemplateResultType, isTemplateResult } from 'lit-html/directive-helpers.js';
import { isNumber, isString } from '../../../src/kernel';
import { card, gauge, icon, nothing, table, tabs, win, type View } from '../../../src/present/ui/kit';

type Values = TemplateResult['values'];

/** A template's markup, its values written in (a handler as `fn`, nothing as ''): enough to read what it says. */
function markup(t: TemplateResult): string {
  return t.strings.reduce((out, s, i) => out + s + (i < t.values.length ? valueAt(t.values, i) : ''), '');
}

function valueAt(values: Values, i: number): string {
  const v = values[i];

  if (isTemplateResult(v, TemplateResultType.HTML) || isTemplateResult(v, TemplateResultType.SVG)) return markup(v);

  if (Array.isArray(v)) return v.map((_, k) => valueAt(v, k)).join('');

  if (v instanceof Function) return 'fn';

  return isString(v) || isNumber(v) ? String(v) : '';
}

const text = (v: View) => (v === nothing ? '' : markup(v)).replace(/\s+/g, ' ');

describe('the kit', () => {
  it('a table makes its body explicit and sets numbers right', () => {
    const t = text(table({ head: ['Vessel', 'Days'], rows: [['Puffin', 12]] }));

    expect(t).toContain('<thead><tr><th>Vessel</th><th>Days</th></tr></thead>');
    expect(t).toContain('<tbody><tr><td>Puffin</td><td class="n">12</td></tr></tbody>');
  });

  it('a gauge clamps its bar and writes its figure', () => {
    expect(text(gauge({ label: 'Fuel', value: 150, max: 100, unit: '%' }))).toContain('width:100.0%');
    expect(text(gauge({ label: 'Fuel', value: 25, max: 100, unit: '%', tone: 'no' }))).toMatch(
      /kit-gauge no.*width:25\.0%.*25%/,
    );
    expect(text(gauge({ label: 'Empty', value: 1, max: 0 }))).toContain('width:0.0%');
  });

  it('tabs say which is open', () => {
    const t = text(
      tabs(
        [
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B' },
        ],
        'b',
        () => {},
      ),
    );

    expect(t).toContain('role="tablist"');
    expect(t.match(/aria-selected=true/g)).toHaveLength(1);
  });

  it('a window has a close button only when it can close; a card its actions only when given', () => {
    expect(text(win({ title: 'Mods', body: nothing }))).not.toContain('kit-win-close');
    expect(text(win({ title: 'Mods', close: () => {}, body: nothing }))).toContain('kit-win-close');
    expect(text(card({ title: 'T', body: nothing }))).not.toContain('kit-card-acts');
  });

  it('an icon is read out only with a title', () => {
    expect(text(icon('close'))).toContain('aria-hidden=true');
    expect(text(icon('warn', 'A warning'))).toMatch(/img.*A warning/);
  });

  it("an icon names its slot and holds paper's picture there: a glyph, or a drawing", () => {
    expect(text(icon('settings'))).toMatch(/data-icon=settings.*>⚙</);
    expect(text(icon('saves'))).toMatch(/data-icon=saves.*<svg.*viewBox=0 0 20 20.*<path d=M3 3h11l3 3v11H3z/);
    expect(text(icon('ok'))).toMatch(/class=kit-line/);
  });
});
