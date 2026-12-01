// The Chart Room's copilot, end to end in headless Chrome (it proposes, the
// trade-offs described, and carries out the player's answer with the same clicks and navigation of the UI): a new game with the copilot on, its recommendation taken at every turn (each played on the real
// controls, "Finish it now" for speed), reaches FID and builds the farm, and no step fails to find its control.
import { describe, expect, it } from 'vitest';
import { isJsonObject, isString, objectOf } from '../../src/kernel';
import { browserPage } from '../../tools/targets';

/** In the page: wait for the room, then take the copilot's recommendation until the farm is built. */
const PLAY = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 150 && !window.oogChartRoom?.room; i++) await wait(200);
  document.getElementById('tour-offer')?.querySelector('button:last-child')?.click();
  const panel = () => document.getElementById('cr-copilot');
  const log = [];
  for (let k = 0; k < 80; k++) {
    let t = 0;
    while (!panel().querySelector('[data-cp-do]') && t++ < 300) await wait(100);
    const pick = panel().querySelector('.cp-opt.rec [data-cp-do]') ?? panel().querySelector('[data-cp-do]');
    if (!pick) break;
    const title = panel().querySelector('h3')?.textContent ?? '';
    pick.click();
    await wait(150);
    panel().querySelector('[data-cp-now]')?.click();
    t = 0;
    while (!panel().querySelector('.cp-done') && t++ < 400) await wait(100);
    const s = window.oog.query('state');
    log.push({ title, done: panel().querySelector('.cp-done')?.textContent ?? '', stage: s.stage });
    panel().querySelector('[data-cp-ok]')?.click();
    await wait(100);
    if (s.stage === 'built') break;
  }
  return { log, checks: window.__copilotChecks ?? [] };
})()`;

describe('the copilot', () => {
  it('takes a new game from the lease to a built farm on its recommendations, on the real controls', async () => {
    const page = await browserPage('?mode=develop&new&seed=7&stakes=relaxed&copilot=1');

    try {
      const got = objectOf(await page.evaluate(PLAY)),
        rows = (Array.isArray(got.log) ? got.log : []).filter(isJsonObject),
        checks = (Array.isArray(got.checks) ? got.checks : []).filter(isJsonObject);

      const titles = rows.map((r) => (isString(r.title) ? r.title : ''));

      expect(titles[0]).toBe('Before we bid: buy the desk study?');
      expect(titles[1]).toBe('The lease round: how much do we bid?');
      expect(titles).toContain('The layout: where do the turbines go?');

      // (every option played left the game where its commands said: the steps do what was measured)
      expect(checks.length).toBeGreaterThan(10);
      expect(checks.filter((c) => c.ok !== true)).toEqual([]);
      expect(titles).toContain('Apply for consent?');
      expect(titles).toContain('The CfD round is open: our strike?');
      expect(rows.filter((r) => isString(r.done) && r.done.includes('I stopped'))).toEqual([]);
      expect(rows.at(-1)?.stage).toBe('built');
    } finally {
      await page.close();
    }
  }, 600_000);
});
