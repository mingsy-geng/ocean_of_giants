// The Chart Room's clock over the protocol: a turn is a board meeting, a month is a month, `until` is tested month by
// month (never past it), a run stops at what the board must answer and says what passed, the wall-clock budget holds,
// and an `until` the months can't reach is refused. And the Chart Room says what its commands and queries are.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EngineHost } from '../../../src/agent/protocol';
import { addCalls } from '../../../src/agent/calls';
import { HeadlessWorld } from '../../../src/agent/world';
import { isJsonObject, isNumber, isString, valueAt, type Json } from '../../../src/kernel';
import { freshContent } from '../../helpers/content';

const at = (j: Json, p: string): Json | undefined => valueAt(j, p);

const n = (j: Json | undefined): number => (j !== undefined && isNumber(j) ? j : NaN);

/** A development under way over the protocol: the lease won. */
async function developing(): Promise<EngineHost> {
  const h = new EngineHost('direct');
  addCalls(h, new HeadlessWorld(() => freshContent()));
  await h.call('session.new', { scenario: 'develop', seed: 7 });
  await h.call('command.dispatch', { type: 'desk' });
  const est = n(at(await h.call('query.run', { name: 'state' }), '/lease/estimate'));

  expect(await h.call('command.dispatch', { type: 'leaseBid', payload: { fee: est * 2 } })).toMatchObject({ ok: true });

  return h;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the Chart Room's clock", () => {
  it('a month is a month; a turn is a meeting, and says the months it ran and the agenda', async () => {
    const h = await developing();

    for (let m = 1; m <= 3; m++) {
      const r = await h.call('time.step', { months: 1 });

      expect(at(r, '/month')).toBe(m);
      expect(at(r, '/months')).toBe(1);
    }

    const r = await h.call('time.advance', { turns: 1 }),
      months = n(at(r, '/months')),
      agenda = at(r, '/agenda');

    expect(months).toBeGreaterThanOrEqual(1);
    expect(months).toBeLessThanOrEqual(18);
    expect(at(r, '/month')).toBe(3 + months);
    // (the board met: it has something to hear, each item with its choices' ids)
    expect(Array.isArray(agenda) && agenda.length > 0).toBe(true);
    expect(isString(at(r, '/agenda/0/title'))).toBe(true);
    expect(await h.call('session.replay')).toMatchObject({ same: true });
  });

  it('runs until a condition month by month: never past it, stopping where the board asks', async () => {
    const h = await developing(),
      target = 40;

    let calls = 0,
      r: Json = null;

    for (; calls < 40; calls++) {
      r = await h.call('time.advance', { until: { query: 'time', pointer: '/month', test: { gte: target } } });
      expect(n(at(r, '/month'))).toBeLessThanOrEqual(target);

      if (at(r, '/reached') === true) break;
      // (stopped short: the board asks something, and it is on the agenda the result gives)
      const agenda = at(r, '/agenda');

      expect(at(r, '/why')).toMatch(/^the board asks: /);
      expect(Array.isArray(agenda) ? agenda.length : 0).toBeGreaterThan(0);
    }

    expect(at(r, '/why')).toBe('until');
    expect(at(r, '/month')).toBe(target);
  });

  it('says what the board heard and let pass on the way, when it was not asked', async () => {
    const h = await developing();
    const r = await h.call('time.step', { turns: 6 });

    // (time.step doesn't stop at the board's questions: each meeting's agenda but the last passed unanswered)
    const passed = at(r, '/passed');

    expect(n(at(r, '/months'))).toBeGreaterThanOrEqual(6);
    expect(Array.isArray(passed) ? passed.length : 0).toBeGreaterThanOrEqual(5);
  });

  it('keeps to its wall-clock budget', async () => {
    const h = await developing();
    let now = 0;

    // (each look at the clock a second later: half a second's budget is gone before the first month)
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));

    const run = await h.call('time.advance', {
      until: { query: 'time', pointer: '/stage', test: { eq: 'never' } },
      budget: 0.5,
    });

    expect(at(run, '/why')).toBe('budget');
    expect(at(run, '/months')).toBe(0);
  });

  it('refuses an until its months never reach, and answers one already met at once', async () => {
    const h = await developing();

    const construct = { until: { phase: 'construct' } };

    await expect(h.call('time.advance', construct)).rejects.toMatchObject({ code: 'refused' });
    await expect(h.call('time.advance', construct)).rejects.toThrow(/fid \{ choice: 'open' \}.*session\.handover/);
    await expect(h.call('time.advance', { until: { event: 'vessel.arrived' } })).rejects.toMatchObject({
      code: 'refused',
    });
    expect(await h.call('time.advance', { until: { phase: 'develop' } })).toMatchObject({
      reached: true,
      why: 'until',
      months: 0,
    });
  });

  it("tells the option's end, and stops there: the seabed goes back", async () => {
    const h = await developing();

    expect(at(await h.call('query.run', { name: 'time' }), '/optionEnds')).toEqual({
      month: 120,
      clock: 'Mar Year 11',
    });

    let r: Json = null;

    for (let k = 0; k < 200 && at(r, '/stage') !== 'lapsed'; k++)
      r = await h.call('time.advance', { until: { query: 'time', pointer: '/stage', test: { eq: 'lapsed' } } });

    expect(at(r, '/stage')).toBe('lapsed');
    expect(at(r, '/month')).toBe(120);
    expect(await h.call('time.advance', { turns: 1 })).toMatchObject({
      reached: false,
      why: "the month didn't turn: the option ran out: the seabed went back",
    });
  });
});

describe('the Chart Room says what it takes', () => {
  it('each command with its doc, each query with its doc and arguments', async () => {
    const h = await developing();
    const cmds = await h.call('command.list');

    expect(Array.isArray(cmds) && cmds.length).toBeGreaterThan(20);

    for (const c of Array.isArray(cmds) ? cmds : [])
      expect(isJsonObject(c) && isString(c.doc) ? c.doc.length : 0).toBeGreaterThan(30);

    const names = await h.call('query.list');

    for (const name of Array.isArray(names) ? names : []) {
      const d = await h.call('query.describe', { name });

      const doc = at(d, '/doc');

      expect(isString(doc) ? doc.length : 0).toBeGreaterThan(30);
    }

    expect(at(await h.call('query.describe', { name: 'draft' }), '/args/properties/goal')).toBeDefined();
    await expect(h.call('query.describe', { name: 'books' })).rejects.toMatchObject({ code: 'refused' });
  });
});
