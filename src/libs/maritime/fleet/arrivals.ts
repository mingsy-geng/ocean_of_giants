// What happens when a vessel reaches the end of her route (data in Vessel.arrive and
// these handlers, registered by key; a plugin can add its own). A crew's sail step marks her arrived (and alongside, if
// bound for her berth); standby at a berth or at anchor; the jacket barge's modes are its system's (construct).
import type { ArrivalHandler } from '../context';
import { CREW } from '../components';
import { berthArrive } from './sailing';
import { canAnchor, letGo } from './anchoring';

export const coreArrivals = {
  step(ctx, a, arrival) {
    const crew = ctx.store.get(a.id, CREW);

    if (crew) crew.arrived = true;

    if (arrival.kind === 'step' && arrival.berth) berthArrive(ctx, a);
  },
  standbyBerth(ctx, a) {
    berthArrive(ctx, a);
    a.hold = 1e9;
  },
  standbyAnchor(ctx, a) {
    a.hold = 1e9;

    if (canAnchor(ctx, a)) letGo(ctx, a);
  },
} satisfies Record<string, ArrivalHandler>;
