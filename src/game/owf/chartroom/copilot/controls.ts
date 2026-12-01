// The copilot's shared moves: the Chart Room's controls by what they are (a card's button, a tool, the fit).
import type { Step } from './types';

export const M = (x: number): string => `€${(x / 1e6).toFixed(Math.abs(x) >= 1e8 ? 0 : 1)}M`;

export const pct = (x: number): string => `${Math.round(x * 100)}%`;

/** A card's button (skipped when the card is open already: a second click would close it). */
export const nav = (card: string, say: string): Step => ({
  do: 'click',
  at: { css: `#cr-nav [data-card="${card}"]` },
  say,
  unless: `#cr-card:not(.hidden)[data-open="${card}"]`,
});

export const inCard = (text: string, say: string): Step => ({ do: 'click', at: { css: '#cr-card button', text }, say });

export const tool = (id: string, name: string): Step => ({
  do: 'click',
  at: { css: `#cr-tools [data-tool="${id}"]` },
  say: `The ${name} tool, on the Drawing Board (left)`,
});

export const toolCard = (card: string, say: string): Step => ({
  do: 'click',
  at: { css: `#cr-tools [data-card="${card}"]` },
  say,
  unless: `#cr-card:not(.hidden)[data-open="${card}"]`,
});

export const closeCard: Step = {
  do: 'click',
  at: { css: '#cr-card [data-close]' },
  say: 'Close the card to see the chart',
};

export const fit: Step = {
  do: 'click',
  at: { css: '#cr-tools [data-fit]' },
  say: 'Fit the chart: the whole lease in view',
};

/** Close the card if one is open (the driver skips a click on what isn't there). */
export const closeCardIfOpen: Step = { ...closeCard, at: { css: '#cr-card:not(.hidden) [data-close]' } };
