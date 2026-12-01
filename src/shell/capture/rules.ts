// The capture's rules for the sim: how calls are answered while the director isn't holding them, and what a crew
// is doing.
import type { Game } from '../../game/owf/session/game';
import { NOTICES, books, crewOf, pending, sequenceConfidence } from '../../game/owf/queries';

/** The dev auto-pilot's rule (GO at 60%, the storm call's defaults, mobilise when asked), but some calls held. */
export function answer(g: Game, hold: ReadonlySet<string>, holdStorm = false): void {
  for (const c of pending(g))
    if (!hold.has(c.id) && sequenceConfidence(g, c).p >= 0.6) g.commands.dispatch('go', { crew: c.id });

  if (!holdStorm && books(g).stormCall) g.commands.dispatch('answerStorm', {});

  for (const n of g.store.resource(NOTICES).filter((x) => x.actions && x.kind === 'mobilise'))
    g.commands.dispatch('answerNotice', { key: n.key, action: 'mobilise' });
}

/** A crew at work on a step. */
export function working(g: Game, id: string, step: string): boolean {
  const c = crewOf(g, id);

  return c.state === 'working' && c.plan[c.i]?.id === step;
}
