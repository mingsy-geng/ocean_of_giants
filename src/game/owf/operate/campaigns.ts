// The summer's settings, as the season board changes them: when the annual service starts, its
// order and whether it waits for cheap hours; when the drones fly and whether they do; the blade category to repair
// at; erosion-safe mode. And a scenario's backlog: the work a summer opens with (the winter's leftovers).
import type { SimContext } from '../../../libs/maritime/context';
import type { CampaignSetting } from '../session/commands';
import type { FaultClass } from '../content';
import { note } from '../../../libs/maritime/journal';
import { turbineSites } from '../construct/helpers';
import { openOrder } from './faults';
import { seasonOf } from './season';
import { crisesOf } from './crises';
import type { ServiceOrder } from './state';

const ORDERS: readonly ServiceOrder[] = ['rows', 'cheap', 'warned'];

/** The classes a backlog can hold. */
const BACKLOG: readonly FaultClass[] = ['inside', 'outside', 'small'];

/** The categories a repair can be set at (0: no repairs). */
export const REPAIR_AT: readonly number[] = [0, 3, 3.5, 4, 4.5];

/** Why a setting can't be made now, or null. */
export function campaignWhyNot(ctx: SimContext, p: CampaignSetting): string | null {
  const S = seasonOf(ctx);

  switch (p.key) {
    case 'serviceStart':
      if (S.service.opened) return 'the service has begun';

      return p.value < ctx.t - 1e-6 || p.value >= S.service.deadline ? 'not a start before the deadline' : null;

    case 'drones':
      if (S.blades.opened) return 'the drones have flown';

      return p.value < ctx.t - 1e-6 ? 'not a day ahead' : null;

    case 'serviceOrder':
      return ORDERS.includes(p.value) ? null : `no such order: ${p.value}`;

    case 'repairAt':
      return REPAIR_AT.includes(p.value) ? null : `no such category: ${p.value}`;

    default:
      return null;
  }
}

/** Make a setting (validated). */
export function setCampaign(ctx: SimContext, p: CampaignSetting): void {
  const S = seasonOf(ctx);

  switch (p.key) {
    case 'serviceStart':
      S.service.start = p.value;
      break;

    case 'serviceOrder':
      S.service.order = p.value;
      break;

    case 'serviceCheap':
      S.service.cheap = p.value;
      break;

    case 'drones':
      S.blades.drones = p.value;
      break;

    case 'fly':
      S.blades.fly = p.value;
      break;

    case 'repairAt':
      S.blades.repairAt = p.value;
      break;

    case 'safe':
      S.blades.safe = p.value;
      break;

    // the subsea survey of the cables, and rock over those found shallow
    case 'survey':
      crisesOf(ctx).survey.on = p.value;
      break;

    case 'rock':
      crisesOf(ctx).survey.rock = p.value;
  }
}

/** The scenario's backlog: so many of each class, open at random turbines (minors running on; the rest stopped). */
export function backlog(ctx: SimContext): void {
  const B = ctx.scenario.backlog;

  if (!B) return;

  const sites = turbineSites(ctx).filter((s) => s.live),
    rand = () => ctx.rng('season').next();

  let n = 0;

  for (const cls of BACKLOG)
    for (let k = 0; k < (B[cls] ?? 0); k++) {
      const s = sites[Math.floor(rand() * sites.length)],
        stops = cls === 'small' && !s.fault;

      openOrder(ctx, s, cls, undefined, stops);
      n++;
    }

  note(ctx, `the winter's backlog: ${n} work orders open`, 'info');
}
