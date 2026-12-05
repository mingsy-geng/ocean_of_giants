// The option on the seabed (Round 4's agreement for lease: ten years to sign the lease, at FID, or it lapses): the CFO
// warns two years and one year ahead, and at its end the seabed goes back. And the Chart Room's commands from outside:
// one that isn't one says what is wrong with it, against its own type's schema.
import { describe, expect, it } from 'vitest';
import {
  devDispatchJson,
  devSession,
  newDevelop,
  nextCfdMonth,
  calendarOf,
  optionEnds,
  type DevSession,
} from '../../../src/game/owf/develop';
import { freshContent } from '../../helpers/content';

/** A development under way: the lease won at month 0. */
function won(): DevSession {
  const s = devSession(newDevelop(freshContent(), 7));

  expect(devDispatchJson(s, { type: 'desk' }).ok).toBe(true);
  expect(devDispatchJson(s, { type: 'leaseBid', fee: s.G.s.lease.estimate * 2 }).ok).toBe(true);
  expect(s.G.s.stage).toBe('develop');

  return s;
}

describe('the option on the seabed', () => {
  it('runs ten years from the lease round: warned two years and one ahead, then the seabed goes back', () => {
    const s = won(),
      end = optionEnds(s.G),
      heard: { month: number; title: string }[] = [];

    expect(end).toBe(120);

    while (s.G.s.stage === 'develop') {
      expect(devDispatchJson(s, { type: 'next', months: 1 }).ok).toBe(true);
      heard.push(...s.G.s.agenda.map((a) => ({ month: s.G.s.month, title: a.title })));
    }

    expect(s.G.s.stage).toBe('lapsed');
    expect(s.G.s.month).toBe(end);
    expect(heard).toContainEqual({ month: end - 24, title: 'The option runs out in two years' });
    expect(heard).toContainEqual({ month: end - 12, title: 'The option runs out in a year' });
    expect(heard).toContainEqual({ month: end, title: 'The option ran out' });
    expect(s.G.s.dossier?.verdict).toMatch(/option ran out/);

    // the months don't turn again, and the refusal says why
    const r = devDispatchJson(s, { type: 'next' });

    expect(r).toEqual({ ok: false, why: 'the option ran out: the seabed went back' });
  });

  it('runs out at the FID board too, a month spent there at a time', () => {
    const s = won();

    s.G.s.month = optionEnds(s.G) - 1;
    s.G.s.stage = 'fid';
    expect(devDispatchJson(s, { type: 'fid', choice: 'renegotiate', pkg: 'turbines' }).ok).toBe(true);
    expect(s.G.s.stage).toBe('lapsed');
    expect(devDispatchJson(s, { type: 'fid', choice: 'go', pkg: null }).ok).toBe(false);
  });

  it("a turn runs at most the months it is given, and says nothing of a quiet stretch it wasn't asked for", () => {
    const s = won();

    for (let m = 1; m <= 6; m++) {
      expect(devDispatchJson(s, { type: 'next', months: 1 }).ok).toBe(true);
      expect(s.G.s.month).toBe(m);
      expect(s.G.s.agenda.map((a) => a.title).filter((t) => t.endsWith('a quiet stretch'))).toEqual([]);
    }
  });
});

describe('a Chart Room command from outside', () => {
  it('that is not one: what is wrong, against its own type (not "Expected union value" at /)', () => {
    const s = won(),
      design = {
        model: 't15',
        hub: 150,
        turbines: [
          { id: 'T1', x: 0, z: 0 },
          { id: 'T2', x: 900, z: 0 },
        ],
        oss: { x: 400, z: 800 },
        strings: [{ id: 'S1', ids: ['T1', 'T2'] }],
        exportVia: [],
        giveBack: [],
        next: 3,
      };

    const r = devDispatchJson(s, { type: 'design', design });

    expect(r.ok).toBe(false);
    expect(r.why).toMatch(/^the design command: \/design\/strings\/0\/ringTo: /);
    expect(devDispatchJson(s, { type: 'nope' }).why).toMatch(/^no Chart Room command nope: design, blueprint, desk/);
    expect(devDispatchJson(s, { type: 'next', months: 0 }).why).toMatch(/^the next command: \/months: /);
    // (and with the string mended, it is a design)
    expect(
      devDispatchJson(s, { type: 'design', design: { ...design, strings: [{ ...design.strings[0], ringTo: null }] } })
        .ok,
    ).toBe(true);
  });
});

describe('the CfD round', () => {
  it('opens in its month each year: the next, this month or later', () => {
    const s = won(),
      G = s.G;

    for (let m = 0; m < 30; m++) {
      G.s.month = m;
      const at = nextCfdMonth(G);

      expect(at).toBeGreaterThanOrEqual(m);
      expect(at - m).toBeLessThan(12);
      expect(calendarOf(G.D, at).month).toBe(G.D.cfd.month);
    }
  });
});
