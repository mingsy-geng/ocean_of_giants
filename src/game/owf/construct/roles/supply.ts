// The supply chain's jobs: loading at the quay (a port trip: to her berth, then items lifted aboard one by one from
// the quay's stock, or a cargo loaded whole), and Carrier, the feeder barge, shuttling monopiles from the fabricator up
// the coast, three a trip, onto the quay for Anvil.
import type { ConditionFn, EffectFn, RoleDef, SimContext, StepType } from '../../../../libs/maritime/context';
import type { Crew } from '../../../../libs/maritime/components';
import type { StepSpec } from '../../../../libs/maritime/jobs/spec';
import { dockStep, sailStep, workStep, vesselOf } from '../../../../libs/maritime/jobs/engine';
import { note, when } from '../../../../libs/maritime/journal';
import { books } from '../helpers';
import { nextDelivery } from '../systems/supply';
import { num, oneOf, stepArgs, stepN } from '../../../../libs/maritime/jobs/spec';
import { termOf } from '../../content';
import { found } from '../../../../kernel';

/** What a load lifts from the quay, one by one: turbine sets or monopiles. */
const ITEMS = ['sets', 'piles'] as const;

type Item = (typeof ITEMS)[number];

const STOCK: Record<Item, 'sets' | 'stock'> = { sets: 'sets', piles: 'stock' };

/** How many items a load will lift, decided as it starts: what is wanted, up to what is on the quay. */
function itemCount(ctx: SimContext, st: StepSpec): number {
  const B = books(ctx),
    p = stepArgs(st);

  if (p.item === 'sets') return Math.max(1, Math.min(num(p, 'want'), B.sets));

  return Math.max(1, Math.min(num(p, 'cap'), num(p, 'todo'), B.stock));
}

/** Items lifted but not yet landed go back to the quay (a load broken off). */
export function unpickLoad(ctx: SimContext, st: StepSpec | undefined): void {
  const rt = st?.rt;

  if (!st || st.type !== 'load' || !st.p?.item || !rt || num(rt, 'picked') <= num(rt, 'landed')) return;
  books(ctx)[STOCK[oneOf(st.p, 'item', ITEMS)]] += num(rt, 'picked') - num(rt, 'landed');
  rt.picked = rt.landed;
}

export const supplyTypes = {
  /** A load at the quay: items one by one as the crane lifts them (each leaves the quay as its lift begins and is
   *  aboard as it ends), or a whole cargo. Its hours follow the count, set as it starts (a resumed load keeps it). */
  load: {
    start(ctx, crew, st) {
      vesselOf(ctx, crew).hold = 1e9;
      const p = stepArgs(st);

      if (p.item) {
        st.hours = num(p, 'perItem') * itemCount(ctx, st);

        if (st.n == null) {
          st.n = itemCount(ctx, st);
          st.rt = { ...st.rt, picked: 0, landed: 0 };
        }
      }
    },
    tick(ctx, crew, st, f) {
      const item = st.p?.item == null ? undefined : oneOf(st.p, 'item', ITEMS);

      if (!item) return;

      const N = stepN(st),
        k = Math.floor(f * N + 1e-9),
        rt = found(st.rt, `the run of step '${st.id}'`),
        B = books(ctx);

      while (num(rt, 'picked') < Math.min(N, k + 1)) {
        rt.picked = num(rt, 'picked') + 1;
        B[STOCK[item]] = Math.max(0, B[STOCK[item]] - 1);
      }

      while (num(rt, 'landed') < Math.min(N, k)) {
        rt.landed = num(rt, 'landed') + 1;
        crew.cargo += 1;
      }
    },
    done(ctx, crew, st) {
      const item = st.p?.item == null ? undefined : oneOf(st.p, 'item', ITEMS),
        B = books(ctx);

      if (item) {
        const rt = found(st.rt, `the run of step '${st.id}'`);

        while (num(rt, 'picked') < stepN(st)) {
          rt.picked = num(rt, 'picked') + 1;
          B[STOCK[item]] = Math.max(0, B[STOCK[item]] - 1);
        }

        while (num(rt, 'landed') < stepN(st)) {
          rt.landed = num(rt, 'landed') + 1;
          crew.cargo += 1;
        }
      } else crew.cargo = num(st.p, 'cargo');
      note(ctx, st.label.replace(/^Load/, 'loaded'), 'good', crew.id);
    },
  },
  /** Carrier's monopiles onto the quay, one by one on a transporter. */
  unload: {
    start(ctx, crew) {
      vesselOf(ctx, crew).hold = 1e9;
    },
    tick(ctx, crew, st, f) {
      const n = stepN(st),
        left = n - Math.floor(f * n + 1e-9);

      if (left < crew.cargo) {
        books(ctx).stock += crew.cargo - left;
        crew.cargo = left;
      }
    },
    done(ctx, crew, st) {
      const B = books(ctx);
      B.stock += crew.cargo;
      crew.cargo = 0;
      note(ctx, `${st.n} monopiles on the quay (${B.stock} there)`, 'good', crew.id);
      ctx.events.emit('piles', { n: stepN(st) });
    },
  },
} satisfies Record<string, StepType>;

export const supplyConditions = {
  /** Enough turbine sets on the quay to be worth the trip (or the last there are). */
  quaySets(ctx, _crew, _st, a) {
    const B = books(ctx),
      nd = nextDelivery(ctx);

    return B.sets >= Math.min(num(a, 'want'), 2) || (B.sets > 0 && !nd)
      ? null
      : `waits for turbine sets (${nd ? `the next ship ${when(ctx, nd.t)}` : 'none due'})`;
  },
  /** Enough monopiles on the quay (or the last of them). */
  quayPiles(ctx, _crew, _st, a) {
    const B = books(ctx);

    return B.stock >= Math.min(2, num(a, 'todo')) || (B.stock > 0 && B.supplied.piles >= B.need.piles)
      ? null
      : 'waits for monopiles (Carrier)';
  },
} satisfies Record<string, ConditionFn>;

export const supplyEffects = {
  /** Loaded at the fabricator: the piles aboard, and counted as supplied. */
  fabLoad(ctx, crew, _st, a) {
    crew.cargo = num(a, 'n');
    books(ctx).supplied.piles += num(a, 'n');
  },
} satisfies Record<string, EffectFn>;

/** A port trip: to her berth, then the load (her next job routes her out again). */
export function portTrip(
  ctx: SimContext,
  crew: Crew,
  label: string,
  hours: number,
  p: StepSpec['p'],
  o: Partial<StepSpec> = {},
): StepSpec[] {
  const step = workStep('load', label, hours, 'load', null, {
    type: 'load',
    short: o.short ?? 'load',
    past: 'pause',
    p,
  });

  if (o.need) step.need = o.need;

  return [dockStep(ctx, crew, 'To port to load', { short: 'to port' }), step];
}

/** Carrier: the monopiles from the fabricator up the coast, three a trip, onto the quay for Anvil. */
export const bargeRole: RoleDef = {
  id: 'barge',
  plan(ctx, crew) {
    const R = ctx.content.rules,
      SU = R.supply,
      B = books(ctx);

    const unload = (n: number) =>
      workStep('unload', `Unload ${n} monopiles onto the quay`, termOf(R, 'barge', 'unload_h'), 'load', null, {
        type: 'unload',
        short: `unload ${n} piles`,
        past: 'pause',
        n,
      });

    if (crew.cargo > 0)
      return vesselOf(ctx, crew).alongside
        ? [unload(crew.cargo)]
        : [dockStep(ctx, crew, 'Back to the quay', { short: 'to port' }), unload(crew.cargo)];
    const left = B.need.piles - B.supplied.piles;

    if (left <= 0) return null;
    const n = Math.min(termOf(R, 'barge', 'piles'), left);

    return [
      sailStep(ctx, crew, ctx.map.factory, 'To the fabricator for monopiles', { short: 'to the fabricator' }),
      awayStep(`Load ${n} monopiles at the fabricator`, SU.fab_load_h, [{ fn: 'fabLoad', n }]),
      dockStep(ctx, crew, `Back to the quay with ${n} monopiles`, { short: 'to port' }),
      unload(n),
    ];
  },
};

/** Off the map for a while (the quarry, the yard, the fabricator): hidden, and back where she left. */
export function awayStep(label: string, hours: number, onDone: StepSpec['onDone'] = []): StepSpec {
  return workStep('away', label, hours, 'load', null, {
    type: 'away',
    kind: 'away',
    short: label,
    past: 'pause',
    onDone: [...(onDone ?? []), { fn: 'back' }],
  });
}
