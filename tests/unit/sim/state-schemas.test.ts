// The store's data holds to its keys' schemas through play: construction, a storm and its faults, and the
// operating season (this checks the schemas against what the sim writes).
import { describe, expect, it } from 'vitest';
import { createSim } from '../../../src/game/owf/session/create';
import { playOut } from '../../helpers/campaign';
import { freshContent } from '../../helpers/content';
import { SITE } from '../../../src/libs/maritime/components';

describe('the store’s schemas', () => {
  it('hold through a campaign', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 });
    expect(g.store.check()).toEqual([]);
    playOut(g, 40);
    expect(g.store.check()).toEqual([]);
  });

  it('hold through the operating winter', () => {
    const g = createSim({ content: freshContent(), scenario: 'operate-winter', seed: 11 });
    g.advance(60 * 24);
    expect(g.store.check()).toEqual([]);
  });

  it('name the entity and the path of what breaks them', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 });
    const id = g.store.ids(SITE)[0];
    Object.assign(g.store.req(id, SITE), { x: 'east' });
    expect(g.store.check()[0]).toMatch(new RegExp(`^site/${id} /x: Expected number`));
  });
});
