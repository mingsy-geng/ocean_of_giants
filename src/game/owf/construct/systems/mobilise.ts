// Who is on hire, and when: yours wait alongside, off hire, until you mobilise them (a notice suggests
// when their work is waiting); contractors are called up when their work is near and come on hire their mobilisation
// time later, or join at a set hour; Sounder, Carrier and the landfall crew are on hire from the start; the crew boats
// join the Ops desk at First Power.
import type { SimContext, SimSystem } from '../../../../libs/maritime/context';
import { CREW as CREW_KEY, childOf, parentOf, type Crew } from '../../../../libs/maritime/components';
import { crews, crewByRole, planNext, vesselOf } from '../../../../libs/maritime/jobs/engine';
import { dropNotice, note, notice, when } from '../../../../libs/maritime/journal';
import { allCables, books, oss, turbineSites } from '../helpers';
import { cableEndReady } from '../roles/seabed';
import { joinStorm } from './storm';
import { lookup, type CommandResult } from '../../../../kernel';

/** When a contractor is called up: her work is near. */
const CALL = {
  ahts: (ctx) => !!crewByRole(ctx, 'fiv')?.onHire || !!crewByRole(ctx, 'sscv')?.onHire, // a hammer on hire: curtains wanted
  tpj: (ctx) => turbineSites(ctx).some((s) => s.found >= 1 && !s.jacket), // the first monopile in
  fpv: (ctx) => turbineSites(ctx).some((s) => s.found >= 1 && !s.jacket),
  clv: (ctx) =>
    allCables(ctx).some((x) => !x.export && cableEndReady(ctx, parentOf(x)) && cableEndReady(ctx, childOf(x))),
  tsv: (ctx) => allCables(ctx).some((x) => !x.export && x.state === 'laid'),
  sov: (ctx) => !!oss(ctx).topside, // hook-up teams for the OSS
  ctv: (ctx) => books(ctx).stats.firstPowerT != null, // turbines to look after
} satisfies Record<string, (ctx: SimContext) => boolean>;

/** On hire now: bunkered, stored and with a fresh crew. */
export function onHireNow(ctx: SimContext, crew: Crew): void {
  crew.onHire = true;
  crew.joinAt = null;
  crew.offHire = false;
  crew.fuel = 1;
  crew.stores = 1;
  crew.crewT = ctx.t;
  const a = vesselOf(ctx, crew);
  a.hidden = false;
  note(ctx, a.alongside ? 'mobilised: on hire' : 'mobilised: on hire and on the map', 'good', crew.id);
  ctx.events.emit('mobilise', { crew: crew.id });
  joinStorm(ctx, crew); // (a storm called before she came)
  planNext(ctx, crew);
}

/** Yours: on hire now (they wait alongside, off hire, until you mobilise them). */
export function mobiliseYours(ctx: SimContext, id: string): CommandResult {
  const crew = ctx.store.get(id, CREW_KEY);

  if (!crew || crew.onHire || crew.finished || !crew.offHire) return { ok: false, why: 'not off hire' };
  dropNotice(ctx, `mob:${id}`);
  onHireNow(ctx, crew);

  return { ok: true };
}

/** A notice when yours have work waiting: Anvil when monopiles are on the quay; Sea Giant when sets are and a
 *  foundation is ready (its TP on and its scour rock in) or nearly. */
function suggestMobilise(ctx: SimContext): void {
  const B = books(ctx),
    ready = turbineSites(ctx).filter((s) => s.found === 2 && s.stage === 0).length;

  const ask = (crew: Crew | undefined, text: string) => {
    if (!crew) return;
    // after "Not yet", only again once her work has grown (three more piles, four more sets or two more foundations)
    const was = crew.mobAsk;

    if (crew.onHire || crew.finished) return;

    if (
      was &&
      !(
        ctx.t >= was.t + 24 &&
        (crew.role === 'fiv' ? B.stock >= was.stock + 3 : B.sets >= was.sets + 4 || ready >= was.ready + 2)
      )
    )
      return;
    notice(ctx, {
      key: `mob:${crew.id}`,
      kind: 'mobilise',
      crew: crew.id,
      advisor: 'ops',
      text,
      actions: [
        { id: 'mobilise', label: `Mobilise ${vesselOf(ctx, crew).name}` },
        { id: 'later', label: 'Not yet' },
      ],
    });
  };

  const V = ctx.content.rules.vessels;

  if (B.stock >= 2)
    ask(
      crewByRole(ctx, 'fiv'),
      `${B.stock} monopiles on the quay. Mobilise Anvil? She costs €${V.fiv.day_rate / 1000}k a day on hire.`,
    );

  if (B.sets >= 1 && ready >= 1)
    ask(
      crewByRole(ctx, 'wtiv'),
      `${B.sets} turbine sets on the quay and ${ready} foundation${ready > 1 ? 's' : ''} with a TP on. Mobilise Sea Giant? She costs €${V.wtiv.day_rate / 1000}k a day on hire.`,
    );
}

export const mobilise: SimSystem = {
  id: 'construct.mobilise',
  order: 110,
  run(ctx) {
    const B = books(ctx);

    for (const crew of crews(ctx)) {
      if (crew.onHire || crew.finished) continue;

      if (crew.joinAt == null && crew.start === 'call' && lookup(CALL, crew.role)?.(ctx)) {
        crew.joinAt = ctx.t + (ctx.content.rules.vessels[crew.id]?.mobilise_h ?? 0);

        if (crew.joinAt > ctx.t + 0.05) {
          note(ctx, `called up: on hire ${when(ctx, crew.joinAt)}`, 'info', crew.id);
          ctx.events.emit('callup', { crew: crew.id, joinAt: crew.joinAt });
        }
      }

      if (crew.joinAt == null || ctx.t < crew.joinAt) continue;
      onHireNow(ctx, crew);
    }

    if (Math.floor(ctx.t) !== B.lastMobScan) {
      B.lastMobScan = Math.floor(ctx.t);
      suggestMobilise(ctx);
    }
  },
};
