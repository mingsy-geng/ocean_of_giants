// The Chart Room's advisors' bubbles (src/game/owf/chartroom/bubbles.ts) say which turbines they mean: the
// designer couldn't tell which turbine a complaint was about. The chief engineer's bubble on hard ground names every
// turbine on rock or boulders and rings them. Each advisor says what would content them (by the game's stakes) and
// rings the turbines that would get there: the fisher the whole set of corners to pull in at once, or none and
// another answer if it would take more than a handful (the designer chased his rings until little farm was left).
import { describe, expect, it } from 'vitest';
import {
  autoDraft,
  ledgerOf,
  newDevelop,
  removeTurbines,
  type DevGame,
  type Ledger,
} from '../../../src/game/owf/develop';
import { MOST_ASKED, namesOf, pullIn, whoMinds } from '../../../src/game/owf/chartroom/bubbles';
import { coreContent } from '../../helpers/content';

describe('the advisors’ bubbles', () => {
  it('lists names as a line', () => {
    expect(namesOf(['T3'])).toBe('T3');
    expect(namesOf(['T3', 'T7'])).toBe('T3 and T7');
    expect(namesOf(['T3', 'T7', 'T9'])).toBe('T3, T7 and T9');
    expect(namesOf(['T3', 'T7', 'T9', 'T11', 'T12', 'T14'])).toBe('T3, T7 and 4 more');
  });

  it('names and rings the turbines on hard ground', () => {
    const G = newDevelop(coreContent(), 7);
    G.s.design = autoDraft(G.D, G.zone, 'energy');
    const L0 = ledgerOf(G);
    const hard = new Set([L0.turbines[1]?.id, L0.turbines[4]?.id]);

    // (the ground as a survey would find it: two turbines on boulders, the rest on sand)
    const L: Ledger = {
      ...L0,
      turbines: L0.turbines.map((t) => ({ ...t, ground: hard.has(t.id) ? 'boulders' : 'sand' })),
    };

    const b = whoMinds(G, L).find((x) => x.key === 'ground');

    expect(b?.who).toBe('chief-engineer');
    expect(b?.text).toBe(`${L0.turbines[1]?.id} and ${L0.turbines[4]?.id} are on boulders.`);
    expect(b?.turbines.map((t) => t.id)).toEqual([...hard]);
    expect(b?.at).toMatchObject({ x: L0.turbines[1]?.x, z: L0.turbines[1]?.z });
  });

  it('holds at five, each advisor saying what would content them and ringing only the draft’s turbines', () => {
    const G = newDevelop(coreContent(), 7);
    G.s.design = autoDraft(G.D, G.zone, 'energy');

    const L = ledgerOf(G),
      ids = new Set(L.turbines.map((t) => t.id)),
      all = whoMinds(G, L);

    expect(all.length).toBeGreaterThan(2);
    expect(all.length).toBeLessThanOrEqual(5);

    for (const b of all) {
      expect(b.turbines.every((t) => ids.has(t.id))).toBe(true);

      if (['fishing', 'view', 'kittiwake', 'shipping', 'radar'].includes(b.key))
        expect(b.text).toMatch(/under \d+%? and|or fewer and|none and/);
    }
  });

  // ("every time I remove a position the fisherman dislikes, he is still unhappy, new turbines are
  // highlighted until very little space is left for the farm")
  it('the fisher rings every turbine that would content him at once, and thanks when they go', () => {
    const G = newDevelop(coreContent(), 7, 'relaxed');
    G.s.design = autoDraft(G.D, G.zone, 'kindest'); // (38% of the grounds, with a lane)

    const fisher = (g: DevGame) => whoMinds(g, ledgerOf(g)).find((b) => b.key === 'fishing');
    const first = fisher(G);

    expect(first?.good).toBe(false);
    expect(first?.text).toMatch(
      /^The lane helps, but your farm takes \d+% of our grounds; under 30% and we’d be content\. Pull in the (ringed turbine|\d+ ringed turbines) and we are\.$/,
    );
    expect(first?.turbines.length).toBeGreaterThan(0);
    expect(first?.turbines.length).toBeLessThanOrEqual(MOST_ASKED);
    expect(new Set(pullIn(G.zone, G.s.design, 0.3))).toEqual(new Set(first?.turbines.map((t) => t.id)));

    // (one round: the ringed turbines go, and he is content)
    G.s.design = removeTurbines(G.s.design, first?.turbines.map((t) => t.id) ?? []);
    const then = fisher(G);

    expect(then?.good).toBe(true);
    expect(then?.text).toContain('Thank you');
  });

  it('rings nothing when it would take more than a handful, and says what else would do', () => {
    const G = newDevelop(coreContent(), 7);
    G.s.design = autoDraft(G.D, G.zone, 'energy'); // (71% of the grounds: no handful of turbines answers that)
    const b = whoMinds(G, ledgerOf(G)).find((x) => x.key === 'fishing');

    expect(b?.turbines).toEqual([]);
    expect(b?.text).toContain(`more than ${MOST_ASKED} turbines off the bank: give back a lane through it`);
  });
});
