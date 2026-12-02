// The shell swaps the page's activities in place (shell/shell.ts): from the main menu to the Chart Room and
// back, to the 3D game and back, each comes up. A regression test: the menu and the Chart Room both draw into the
// HUD, and once the shell emptied it in place (leaving the renderer's record of the old nodes), the next one threw
// as it drew and the page stayed on its loading screen. And each wears its own skin: a skin for one address only
// (`?skin=`) comes off at the next, back to the default (Instrument), though the shell swaps in place (paper, the
// stylesheet's own, once went on without taking the last skin's stylesheets and icons off). Driven in headless Chrome
// (a fresh profile: no skin saved) through the protocol's `ui.activity`, which opens an address as a link in the game
// does.
import { describe, expect, it } from 'vitest';
import { valueAt } from '../../src/kernel';
import { browserTarget } from '../../tools/targets';

describe('the shell swaps activities', () => {
  it('menu → Chart Room → menu → 3D → menu → Chart Room, each up in its skin', async () => {
    const t = await browserTarget({ level: 'play' });

    try {
      const steps = [
        ['?skin=blueprint', 'menu', 'blueprint'],
        ['?mode=develop&new', 'chartroom', 'instrument'],
        ['?skin=logbook', 'menu', 'logbook'],
        ['?mode=operate&seed=7&play&paused', '3d', 'instrument'],
        ['?skin=paper', 'menu', 'paper'],
        ['', 'menu', 'instrument'],
        ['?mode=develop', 'chartroom', 'instrument'],
      ] as const;

      for (const [query, activity, skin] of steps) {
        const view = await t.call('ui.activity', { query });

        expect([valueAt(view, '/activity'), valueAt(view, '/skin')], query).toEqual([activity, skin]);
      }
    } finally {
      await t.close();
    }
  }, 300_000);
});
