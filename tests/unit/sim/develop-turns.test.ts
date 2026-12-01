// The Chart Room's month is a turn cadence: its systems run once a month, in order, on a schedule a game
// may have its own of, so a plugin's monthly system runs in its place among them; the substeps don't run them.
import { describe, expect, it } from 'vitest';
import { coreContent } from '../../helpers/content';
import { monthSchedule, newDevelop, nextMonth } from '../../../src/game/owf/develop';

describe("the month's turn", () => {
  it('runs its systems in order, a plugin among them, and only on a turn', () => {
    const G = newDevelop(coreContent(), 7),
      seen: string[] = [];

    G.turns = monthSchedule();
    G.turns.add({ id: 'mod.monthly', order: 15, cadence: 'turn', run: (g) => void seen.push(`month ${g.s.month}`) });
    G.turns.add({ id: 'mod.substep', order: 1, run: () => void seen.push('substep') });

    const before = G.s.month;
    nextMonth(G);
    nextMonth(G);
    G.turns.run(G, 0.1);

    expect(G.s.month).toBe(before + 2);
    expect(seen).toEqual([`month ${before + 1}`, `month ${before + 2}`, 'substep']);
    expect(
      G.turns
        .list()
        .slice(0, 4)
        .map((s) => s.id),
    ).toEqual(['develop.month', 'mod.substep', 'develop.surveys', 'mod.monthly']);
  });
});
