// The maritime library names no game: it reads its own contract of a game's content and scenario, and the
// offshore wind farm's content and scenario meet it (checked by the type checker, which runs over the tests).
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Content, ScenarioDef } from '../../../src/game/owf/content';
import type { ContextContent, MaritimeContent, MaritimeScenario, SimContext } from '../../../src/libs/maritime/context';
import { createSim } from '../../../src/game/owf/session/create';
import { freshContent } from '../../helpers/content';

describe("the library's contract", () => {
  it("is met by the game's content and scenario, and a context's content is the game's", () => {
    expectTypeOf<Content>().toExtend<MaritimeContent>();
    expectTypeOf<ScenarioDef>().toExtend<MaritimeScenario>();
    expectTypeOf<ContextContent>().toEqualTypeOf<Content>();

    const g: SimContext = createSim({ content: freshContent(), seed: 7, rings: 1 });
    expect(g.content.fleet.roster.length).toBeGreaterThan(0);
  });
});
