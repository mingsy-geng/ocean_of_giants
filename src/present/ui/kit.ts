// The kit (docs/architecture.md section 12): the one renderer and the primitives panels are made of.
// The renderer is lit-html: a panel describes its markup as an `html` template, every value in it is escaped (so a
// pack's text can't become markup), and a redraw touches only what changed. The
// primitives are functions returning templates over plain DOM, styled by the skin (paper.css's base elements, a
// skin's sheet), so a panel says what it shows, never how it looks. The rest of section 12's set: the
// window, tabs, the gauge, the table, the card and icons, each with its class (`kit-*`) for a skin to restyle.
import { html, nothing, render, svg, type TemplateResult } from 'lit-html';
import './kit.css';
import { isNumber } from '../../kernel';
import { ICON_SLOTS, type IconName } from '../theme/icons';

export type { IconName } from '../theme/icons';

export { html, nothing, svg };

/** Items with a separator between them (a list in a sentence: "A, B and C" without the "and"). */
export { join } from 'lit-html/directives/join.js';

export { repeat } from 'lit-html/directives/repeat.js';

/** What a panel draws. */
export type View = TemplateResult | typeof nothing;

/** Draw a view into an element (the renderer: the one way markup reaches the page). */
export function draw(el: HTMLElement, view: View): void {
  render(view, el);
}

/** A button: its label, on or not, a tooltip, what it does. */
export function button(o: {
  label: View | string;
  on?: boolean;
  title?: string;
  click?: (e: MouseEvent) => void;
}): View {
  return html`<button class=${o.on ? 'on' : ''} title=${o.title ?? nothing} @click=${o.click ?? nothing}>
    ${o.label}
  </button>`;
}

/** A row of choices, one of them on (a segmented control). */
export function segmented<T extends string>(
  choices: readonly { id: T; label: string }[],
  current: T | null,
  pick: (id: T) => void,
): View {
  return html`<span class="seg2"
    >${choices.map((c) => button({ label: c.label, on: c.id === current, click: () => pick(c.id) }))}</span
  >`;
}

/** A short coloured word: good, warn or bad (a pill). */
export const pill = (text: string, tone: 'ok' | 'mid' | 'no'): View => html`<b class=${tone}>${text}</b>`;

/** A key cap (a shortcut's letter). */
export const key = (k: string): View => html`<span class="k">${k}</span>`;

/** Tabs: a row of choices, one open (a segmented control that says it is a tab list). */
export function tabs<T extends string>(
  choices: readonly { id: T; label: string }[],
  current: T | null,
  pick: (id: T) => void,
): View {
  return html`<span class="seg2 kit-tabs" role="tablist"
    >${choices.map(
      (c) =>
        html`<button
          role="tab"
          aria-selected=${c.id === current ? 'true' : 'false'}
          class=${c.id === current ? 'on' : ''}
          @click=${() => pick(c.id)}
        >
          ${c.label}
        </button>`,
    )}</span
  >`;
}

/** A cell of a table: text, a number (set right, as figures are), or a view. */
export type Cell = View | string | number;

/** A table: its heads, its rows (numbers set right), with its body made explicit (a template's rows go
 *  straight into the table otherwise, where the HTML parser would have put a tbody). */
export function table(o: { head?: readonly string[]; rows: readonly (readonly Cell[])[]; cls?: string }): View {
  const cell = (c: Cell) => (isNumber(c) ? html`<td class="n">${c}</td>` : html`<td>${c}</td>`);

  return html`<table class="kit-table ${o.cls ?? ''}">
    ${o.head ? html`<thead><tr>${o.head.map((h) => html`<th>${h}</th>`)}</tr></thead>` : nothing}
    <tbody>${o.rows.map((r) => html`<tr>${r.map(cell)}</tr>`)}</tbody>
  </table>`;
}

/** A gauge: a value against its most, as a bar (its tone good, middling or bad), with its label and
 *  figure. */
export function gauge(o: {
  label: string;
  value: number;
  max?: number;
  unit?: string;
  tone?: 'ok' | 'mid' | 'no';
  digits?: number;
}): View {
  const max = o.max ?? 1,
    f = max > 0 ? Math.max(0, Math.min(1, o.value / max)) : 0;

  return html`<div class="kit-gauge ${o.tone ?? ''}" role="meter" aria-valuenow=${o.value} aria-valuemin="0" aria-valuemax=${max}>
    <span class="kit-gauge-label">${o.label}</span>
    <span class="kit-gauge-bar"><i style="width:${(f * 100).toFixed(1)}%"></i></span>
    <span class="kit-gauge-value">${o.value.toFixed(o.digits ?? 0)}${o.unit ?? ''}</span>
  </div>`;
}

/** A card: a titled part of a window (its title, a line under it, what it holds, its buttons). */
export function card(o: { title: View | string; sub?: View | string; body: View; actions?: View }): View {
  return html`<section class="kit-card">
    <h4>${o.title}${o.sub ? html` <small>${o.sub}</small>` : nothing}</h4>
    ${o.body} ${o.actions ? html`<div class="kit-card-acts">${o.actions}</div>` : nothing}
  </section>`;
}

/** A window's frame: its title bar (a close button when it can close) over what it holds. The element
 *  it is drawn into is the window (a `paper` mount: the skin's frame and grip). */
export function win(o: { title: View | string; sub?: View | string; close?: () => void; body: View }): View {
  return html`<header class="kit-win-bar">
      <h3>${o.title}${o.sub ? html` <small>${o.sub}</small>` : nothing}</h3>
      ${o.close ? html`<button class="kit-win-close" title="Close (Esc)" @click=${o.close}>${icon('close')}</button>` : nothing}
    </header>
    <div class="kit-win-body">${o.body}</div>`;
}

/** An icon slot (present/theme/icons.ts): paper's picture there, a glyph or a drawing, in a span that names
 *  its slot, so the worn skin's picture can take its place (with a title, it is read out; without, it is decoration). */
export function icon(name: IconName, title?: string): View {
  const p = ICON_SLOTS[name].paper;

  const picture =
    'glyph' in p
      ? p.glyph
      : svg`<svg class=${p.size ? nothing : 'kit-line'} viewBox=${p.viewBox} width=${p.size ?? '1em'} height=${p.size ?? '1em'}>${p.paths.map(
          (q) =>
            svg`<path d=${q.d} fill=${q.fill ?? nothing} stroke=${q.stroke ?? nothing} stroke-width=${q.width ?? nothing} stroke-linejoin=${q.join ?? nothing} stroke-linecap=${q.cap ?? nothing}/>`,
        )}</svg>`;

  return html`<span class="kit-icon" data-icon=${name} role=${title ? 'img' : nothing} aria-label=${title ?? nothing} aria-hidden=${title ? nothing : 'true'}>${picture}</span>`;
}
