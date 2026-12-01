// Which phase a game plays: construction's systems ask whether the farm is being operated, so that the parts of
// them operations reuse (the faults, the Ops desk, the crews at work) run on after the build is done there and
// nowhere else. A construction game is never operating, so its campaigns stay exact to the euro.
import type { SimContext } from '../../../libs/maritime/context';

/** The game operates a finished farm (the scenario's phase is operations'). */
export const operating = (ctx: SimContext): boolean => ctx.scenario.phases[0] === 'operate';
