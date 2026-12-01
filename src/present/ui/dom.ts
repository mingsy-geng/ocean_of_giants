// Small DOM and text helpers the panels share. Markup is the kit's (kit.ts): nothing here writes HTML.

import { found } from '../../kernel';

/** An element's data attribute its selector guarantees (`[data-sp]`'s `sp`). */
export const dataOf = (el: HTMLElement, key: string): string => found(el.dataset[key], `its data-${key}`);

/** The element with this id (the HUD's own: always there once the shell is up). */
export function byId(id: string): HTMLElement {
  const el = document.getElementById(id);

  if (!el) throw new Error(`the HUD has no #${id}`);

  return el;
}

/** A data attribute's value as one of the words the markup uses, or undefined. */
export const word = <T extends string>(v: string | undefined, words: readonly T[]): T | undefined =>
  words.find((w) => w === v);

/** Euros, short: €1.23M or €456k. */
export const eur = (x: number): string =>
  Math.abs(x) >= 1e6 ? `€${(x / 1e6).toFixed(2)}M` : `€${Math.round(x / 1e3)}k`;

/** Euros an hour: in full under €10k (a turbine down in a light wind loses tens), else short. */
export const eurHour = (x: number): string =>
  Math.abs(x) < 1e4 ? `€${Math.round(x).toLocaleString('en-GB')}/h` : `${eur(x)}/h`;

export const hrs = (h: number): string => (h >= 10 ? `${Math.round(h)} h` : `${h.toFixed(1)} h`);

/** A share as a whole percentage: 0.62 → "62%". */
export const pct = (p: number): string => `${Math.round(p * 100)}%`;

/** An element's text, by its id, only when it changed (a ribbon's figures: text, never markup). */
export function setText(id: string, text: string): void {
  const el = document.getElementById(id);

  if (el && el.textContent !== text) el.textContent = text;
}

/** A new element with an id and class, added to a parent (its markup is drawn with the kit's `draw`). */
export function mount(parent: HTMLElement, tag: string, id: string, cls = ''): HTMLElement {
  const el = document.createElement(tag);

  if (id) el.id = id;

  if (cls) el.className = cls;
  parent.appendChild(el);

  return el;
}

/** The nearest ancestor (or self) of an event's target matching a selector. */
export const closest = (e: Event, sel: string): HTMLElement | null =>
  e.target instanceof Element ? e.target.closest<HTMLElement>(sel) : null;

/** Go to another address in this page (a deep link: `?mode=develop`...): the shell swaps the activity in
 *  place, with no reload. */
export const go = (query: string): void => void dispatchEvent(new CustomEvent('oog:go', { detail: query }));
