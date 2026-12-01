// The maker's ships: turbine sets onto the quay on their schedule (four every 3.5 days from Day 7, by default).
import type { SimContext, SimSystem } from '../../../../libs/maritime/context';
import { note } from '../../../../libs/maritime/journal';
import { books } from '../helpers';
import type { Delivery } from '../state';

export function nextDelivery(ctx: SimContext): Delivery | null {
  return books(ctx).deliveries.find((d) => !d.done) ?? null;
}

export const deliveries: SimSystem = {
  id: 'construct.deliveries',
  order: 100,
  run(ctx) {
    const B = books(ctx);

    for (const d of B.deliveries) {
      if (d.done || ctx.t < d.t) continue;
      d.done = true;
      B.sets += d.sets;
      B.supplied.sets += d.sets;
      note(ctx, `the maker's ship unloads ${d.sets} turbine sets onto the quay (${B.sets} there)`, 'good');
      ctx.events.emit('delivery', { t: d.t, sets: d.sets });
    }
  },
};
