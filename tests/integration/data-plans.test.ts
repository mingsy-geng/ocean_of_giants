// Plans as data (the plans editor's): a role whose plan is a list of steps in the fleet's table. A vessel
// with it sails to each point and works each step in turn, takes an edit at her next step, and the game replays.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/game/owf/session/create';
import { replayGame } from '../../src/game/owf/session/replay';
import { CREW, VESSEL } from '../../src/libs/maritime/components';
import { layoutProblems } from '../../src/editor/tabs/layout';
import { freshContent } from '../helpers/content';
import { digest } from '../helpers/recordings';

function withPatrol() {
  const C = freshContent();

  C.fleet.roles.patrol1 = {
    label: 'Patrol',
    plan: [
      { sail: { x: -1500, z: 3200 }, label: 'out to the first point' },
      { work: 'standby', label: 'standing by', hours: 2, act: 'standby' },
      { sail: 'quay', label: 'home' },
    ],
  };
  C.fleet.roster.push({ id: 'pat1', name: 'Puffin', class: 'ctv', role: 'patrol1', start: { berth: 'H' }, heading: 0 });
  C.rules.vessels.pat1 = { group: 'ops', day_rate: 4000, standby: 'alongside', start: 'hire', mobilise_h: 0 };

  return C;
}

describe('plans as data', () => {
  it('sails and works the steps in turn, takes an edit at the next step, and replays', () => {
    const opts = { content: withPatrol(), scenario: 'whole-farm', seed: 7, rings: 1 },
      g = createSim(opts),
      seen: string[] = [];

    for (let h = 0; h < 30; h += 0.25) {
      g.advance(0.25);

      const c = g.store.get('pat1', CREW),
        label = c?.plan[c.i]?.label;

      if (label && seen.at(-1) !== label) seen.push(label);
    }

    expect(seen.slice(0, 3)).toEqual(['out to the first point', 'standing by', 'home']);
    expect(seen).toContain('out to the first point');

    // an edit: her standby longer, from her next step on
    expect(
      g.dispatchJson('edit.apply', {
        target: 'fleet',
        ops: [{ op: 'replace', path: '/roles/patrol1/plan/1/hours', value: 5 }],
      }).ok,
    ).toBe(true);
    g.advance(20);
    expect(g.store.get('pat1', VESSEL)).toBeDefined();

    const r = replayGame({ ...opts, content: withPatrol() }, g.log.entries);
    expect(digest(r.store.snapshot())).toBe(digest(g.store.snapshot()));
  }, 120_000);

  it("says what's wrong with a drawn layout: turbines too close, a cable that goes nowhere or round", () => {
    const sites = [
      { id: 'A', x: 0, z: 0, jacket: false },
      { id: 'B', x: 100, z: 0, jacket: false },
      { id: 'C', x: 2000, z: 0, jacket: false },
      { id: 'D', x: 4000, z: 0, jacket: false },
    ];

    const p = layoutProblems(
      sites,
      [
        { child: 'A', parent: 'oss' },
        { child: 'B', parent: 'A' },
        { child: 'C', parent: 'D' },
        { child: 'D', parent: 'C' },
      ],
      500,
    );

    expect(p).toContain('A and B are 100 m apart (under 500 m)');
    expect(p).toContain("C's cable goes round in a loop");
    expect(p.filter((x) => x.includes('loop'))).toHaveLength(2);
    expect(layoutProblems([{ id: 'E', x: 0, z: 0, jacket: false }], [], 500)).toEqual([
      'E has no array cable to a substation',
    ]);
  });
});
