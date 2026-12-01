// Operations: wear and warning, the spares, the jack-up on the map. A part at the end of its life
// fails (a replacement of its class), warned of or missed; the monitoring warns ahead with a forecast; an inspection
// finds the truth, an exchange renews the part before it fails, derating caps the power and slows the wear; a false
// alarm comes to nothing; a replacement takes its part off the shelf (or waits for one) and the shelf is restocked;
// the jack-up is booked only when a part will be in for her, comes on the map as Osprey, and does the job.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../../src/game/owf/session/create';
import { CREW, VESSEL, type Site } from '../../../src/libs/maritime/components';
import { turbineSites } from '../../../src/game/owf/construct/helpers';
import { desk, finishOrder, openOrder, orderOf, workOrders } from '../../../src/game/owf/operate/faults';
import { ops } from '../../../src/game/owf/operate/books';
import { wearOf } from '../../../src/game/owf/operate/spares';
import { actOn, forecastText, warn, warningOf } from '../../../src/game/owf/operate/wear';
import { JACKUP, readyForJackup } from '../../../src/game/owf/operate/jackup';
import { healthView, storesView } from '../../../src/game/owf/operate/views';
import { SMALL_KIT } from '../../../src/game/owf/operate/state';
import { coreContent } from '../../helpers/content';

const operate = (seed = 7) => createSim({ content: coreContent(), scenario: 'operate-year', seed });

type Game = ReturnType<typeof operate>;

/** Run on until the turbine is running (not stopped by the price, a calm, a fault). */
function untilRunning(g: Game, s: Site): void {
  for (let k = 0; k < 96 && !(s.run && (s.p ?? 0) > 1); k++) g.advance(0.5);
  expect(s.run).toBe(true);
}

/** A turbine with no warning or order on its parts, the monitoring quiet. */
function quietSite(g: Game, i: number): Site {
  const s = turbineSites(g)[i],
    W = wearOf(g);

  W.warnings = W.warnings.filter((w) => w.site !== s.id);

  for (const H of Object.values(W.parts[s.id])) Object.assign(H, { h: 0.9, warning: null, order: null });

  return s;
}

describe('wear', () => {
  it('fails a part at the end of its life: a replacement of its class, missed with no warning', () => {
    const g = operate(),
      s = quietSite(g, 4),
      H = wearOf(g).parts[s.id]['converter power module'];

    untilRunning(g, s);
    Object.assign(H, { h: 1e-6, uCms: 1, uScada: 1 }); // (neither reading will see it)
    g.advance(0.5);

    const f = workOrders(g).find((x) => x.site === s.id && x.kind.startsWith('converter power module'))!;
    expect(f).toMatchObject({ cls: 'small', stops: true });
    expect(s.fault).toBe(f.id);
    expect(H.order).toBe(f.id);
    expect(wearOf(g).stats).toMatchObject({ failures: 1, missed: 1 });

    // fixed: a new part
    finishOrder(g, f, 'test');
    g.advance(0.5);
    expect(wearOf(g).parts[s.id]['converter power module'].h).toBeGreaterThan(0.99);
  });

  it('wears faster with load, and not at all stopped', () => {
    const g = operate(),
      a = quietSite(g, 5),
      b = quietSite(g, 6);

    untilRunning(g, a);
    b.stopped = 'test';

    const ha = wearOf(g).parts[a.id]['main bearing'],
      hb = wearOf(g).parts[b.id]['main bearing'];

    g.advance(24);
    expect(ha.h).toBeLessThan(0.9);
    expect(hb.h).toBe(0.9);
  });

  it('warns ahead: the monitoring sees a failing part, its forecast near the truth', () => {
    const g = operate(),
      s = quietSite(g, 7),
      WD = g.content.operations.wear.parts['main bearing'],
      H = wearOf(g).parts[s.id]['main bearing'];

    untilRunning(g, s);
    Object.assign(H, { h: 0.5 / WD.life_years, uCms: 0, cmsAt: 1 }); // (six months left; it sees a year ahead)
    g.advance(0.5);

    const w = warningOf(g, H.warning)!;
    expect(w).toMatchObject({ site: s.id, part: 'main bearing', source: 'cms', real: true, state: 'open' });
    expect(w.months).toBeGreaterThan(1.5);
    expect(w.months).toBeLessThan(20);
    expect(w.lo).toBeLessThan(w.months);
    expect(w.hi).toBeGreaterThan(w.months);
    expect(forecastText(w)).toMatch(/^failure likely in ~\d+ months \(\d+–\d+\)$/);
    expect(healthView(g).open.map((x) => x.id)).toContain(w.id);
  });
});

describe('what you do about a warning', () => {
  it('inspects: a team finds it real (the forecast narrows) or a false alarm (closed)', () => {
    const g = operate(),
      s = quietSite(g, 8),
      t = quietSite(g, 9),
      P = wearOf(g).parts;

    P[s.id].generator.h = 0.02;
    warn(g, s, 'generator', P[s.id].generator, 'cms', true);
    warn(g, t, 'pitch motor', P[t.id]['pitch motor'], 'cms', false);
    const [real, fake] = wearOf(g).warnings.slice(-2);

    for (const w of [real, fake]) expect(g.commands.dispatch('warning', { id: w.id, act: 'inspect' }).ok).toBe(true);
    expect(actOn(g, real.id, 'inspect')).toBe('an inspection is on its way');

    const orders = workOrders(g).filter((f) => f.inspect);
    expect(orders.map((f) => f.warning).sort()).toEqual([real.id, fake.id].sort());
    expect(orders.every((f) => f.cls === 'inside' && !f.stops)).toBe(true);

    for (const f of orders) finishOrder(g, f, 'test');
    g.advance(0.25);

    expect(real).toMatchObject({ state: 'open', confirmed: true });
    expect(real.hi / real.lo).toBeLessThan(1.6);
    expect(fake).toMatchObject({ state: 'closed', outcome: 'false' });
    expect(wearOf(g).stats).toMatchObject({ inspections: 2, false: 1 });
  });

  it('exchanges before it fails: the part new, the warning right', () => {
    const g = operate(),
      s = quietSite(g, 10),
      H = wearOf(g).parts[s.id]['pitch motor'];

    H.h = 0.01;
    warn(g, s, 'pitch motor', H, 'cms', true);
    const w = wearOf(g).warnings.at(-1)!;

    actOn(g, w.id, 'exchange');
    const f = orderOf(g, w.order!)!;
    expect(f).toMatchObject({ cls: 'small', stops: false, warning: w.id, part: SMALL_KIT });
    expect(s.fault).toBeFalsy(); // (it runs until the team comes)

    finishOrder(g, f, 'test');
    g.advance(0.25);
    expect(w).toMatchObject({ state: 'closed', outcome: 'right' });
    expect(wearOf(g).parts[s.id]['pitch motor'].h).toBeGreaterThan(0.99);
    expect(wearOf(g).stats.exchanges).toBe(1);
  });

  it('derates: the power capped, the wear slowed, the loss booked; full power again', () => {
    const g = operate(),
      s = quietSite(g, 11),
      H = wearOf(g).parts[s.id]['main bearing'];

    warn(g, s, 'main bearing', H, 'cms', true);
    const w = wearOf(g).warnings.at(-1)!;

    actOn(g, w.id, 'derate');
    expect(s.derate).toBe(true);

    const cap = g.content.operations.wear.derate * 15;

    for (let k = 0; k < 48; k++) {
      g.advance(1);
      expect(s.p ?? 0).toBeLessThanOrEqual(cap + 1e-9);
    }

    const E = ops(g).energy;
    expect(
      E.wake + E.faults + E.stops + E.derate + E.erosion + E.birds + E.grid + E.price + E.electrical + E.exported,
    ).toBeCloseTo(E.gross, 2);

    actOn(g, w.id, 'undoDerate');
    expect(s.derate).toBe(false);
  });

  it('lets a false alarm lapse when its band has passed', () => {
    const g = operate(),
      s = quietSite(g, 12),
      H = wearOf(g).parts[s.id]['converter power module'];

    warn(g, s, 'converter power module', H, 'cms', false);
    const w = wearOf(g).warnings.at(-1)!;
    g.advance(w.hi * 730 + 2); // (its band, from when it was made)
    expect(w).toMatchObject({ state: 'closed', outcome: 'false', end: 'nothing came of it' });
    expect(H.warning).toBeNull();
  });

  it('takes the monitoring off, or makes it sensitive', () => {
    const g = operate();
    expect(g.commands.dispatch('setMonitoring', { sensitivity: 'sensitive' }).ok).toBe(true);
    expect(wearOf(g).sensitivity).toBe('sensitive');
    expect(g.commands.dispatch('setMonitoring', { cms: false }).ok).toBe(true);
    expect(healthView(g)).toMatchObject({ cms: false, costYear: 0 });
    // SAFETY: a sensitivity the type rules out, to see the command refuse it at run time
    expect(g.commands.dispatch('setMonitoring', { sensitivity: 'paranoid' as never }).ok).toBe(false);
  });
});

describe('the spares and the jack-up', () => {
  it('takes a part off the shelf and reorders it; with none, the job waits for the next', () => {
    const g = operate(),
      [a, b] = turbineSites(g).slice(13, 15),
      W = wearOf(g),
      lead = g.content.operations.spares.large.generator.lead_days * 24;

    expect(W.stock.generator).toBe(1);
    const f1 = openOrder(g, a, 'large', 'generator', true);
    expect(f1.partAt).toBeNull();
    expect(W.stock.generator).toBe(0);
    expect(W.incoming).toContainEqual({ part: 'generator', at: g.t + lead });

    const f2 = openOrder(g, b, 'large', 'generator', true);
    expect(f2.partAt).toBeCloseTo(g.t + lead, 6); // (the one on order is its)
    expect(W.stats.partWaitDays).toBeCloseTo(lead / 24, 3);
    // (the shelf reordered for the one the second job took)
    expect(storesView(g).shelf.find((r) => r.key === 'generator')).toMatchObject({ stock: 0, incoming: 1, target: 1 });

    // keep two: one more ordered
    expect(g.commands.dispatch('setSpares', { part: 'generator', n: 2 }).ok).toBe(true);
    expect(W.incoming.filter((x) => x.part === 'generator')).toHaveLength(2);
    expect(g.commands.dispatch('setSpares', { part: 'flux capacitor', n: 1 }).ok).toBe(false);
  });

  it('books the jack-up only when a part will be in for her', () => {
    const g = operate(),
      s = turbineSites(g)[16],
      W = wearOf(g);

    W.stock.hub = 0;
    W.target.hub = 0;
    const f = openOrder(g, s, 'large', 'hub', true); // (150 days for a hub)
    g.advance(1);

    expect(desk(g).jackup).toBeNull();
    expect(readyForJackup(g)).toHaveLength(0);
    expect(g.commands.dispatch('bookJackup', {}).ok).toBe(false);

    f.partAt = g.t + 20 * 24; // (it comes sooner than her notice)
    g.advance(0.5);
    expect(desk(g).jackup).toMatchObject({ state: 'booked', queue: [f.id] });
  });

  it('brings Osprey onto the map when she comes, to do the job', () => {
    const g = operate(),
      s = turbineSites(g)[17],
      f = openOrder(g, s, 'large', 'blade', true),
      JD = g.content.operations.jackup;

    g.advance(1);
    const J = desk(g).jackup!;
    expect(J.state).toBe('booked');
    expect(g.store.req(JACKUP, VESSEL).hidden).toBe(true);

    g.advance(J.arriveT - g.t + 1);

    const a = g.store.req(JACKUP, VESSEL),
      c = g.store.req(JACKUP, CREW);

    expect(J.state).toBe('site');
    expect(a).toMatchObject({ hidden: false, name: JD.name });
    expect(c.onHire).toBe(true);
    expect(J.current).toBe(f.id);
    expect(c.plan.map((x) => x.type)).toContain('ops.exchange');
    expect(desk(g).stats.jackupCost).toBeGreaterThanOrEqual(JD.mobilisation_eur);
  });
});
