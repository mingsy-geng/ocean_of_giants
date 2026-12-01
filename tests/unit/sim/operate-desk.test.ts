// Operations: faults and the desk. Trips the desk resets from shore (or, past its standing order's
// resets, or a repeat trip, sends a team; or resets blind), work orders with their class's work and limits, the
// minors bundled, the jack-up booked for a large replacement, the standing orders as a command, and three weeks of
// the desk running the boats: every order it holds on a visit, every team's turbine stopped, the teams put up and
// fetched, the books still adding up, and a saved game going on exactly.
import { describe, expect, it } from 'vitest';
import { toJSON } from '../../../src/kernel';
import { createSim } from '../../../src/game/owf/session/create';
import { SITE } from '../../../src/libs/maritime/components';
import { turbineSites } from '../../../src/game/owf/construct/helpers';
import { desk, openOrder, orderOf, trip, workOrders } from '../../../src/game/owf/operate/faults';
import { ops } from '../../../src/game/owf/operate/books';
import { deskView, farmStrip, orderState, reportCard } from '../../../src/game/owf/operate/queries';
import { restoreGame, snapshotGame } from '../../../src/game/owf/session/save';
import { coreContent } from '../../helpers/content';
import { saveOf } from '../../helpers/save';

const operate = (seed = 7) => createSim({ content: coreContent(), scenario: 'operate-year', seed });

describe('the five classes of fault', () => {
  it('gives each work order its class: the hours, the technicians, the wind limit, daylight', () => {
    const g = operate(),
      s = turbineSites(g)[3],
      C = g.content.operations.faults.classes;

    for (const cls of ['inside', 'outside', 'small', 'large'] as const) {
      const f = openOrder(g, s, cls, undefined, false);
      expect(f).toMatchObject({ cls, techs: C[cls].techs, wind: C[cls].wind, day: !!C[cls].day, stops: false });
      expect(f.hours).toBeGreaterThanOrEqual(C[cls].hours[0]);
      expect(f.hours).toBeLessThanOrEqual(C[cls].hours[1]);
      expect(f.left).toBe(f.hours);
      expect(C[cls].parts).toContain(f.kind);
    }

    expect(s.fault).toBeFalsy(); // (minors: it runs on)
    const stop = openOrder(g, turbineSites(g)[4], 'small', undefined, true);
    expect(turbineSites(g)[4].fault).toBe(stop.id);
  });

  it('resets a trip from shore: it runs again, or past the resets it is a team’s job', () => {
    const g = operate(),
      sites = turbineSites(g).slice(0, 30);

    for (const s of sites) trip(g, s);
    expect(sites.every((s) => s.fault)).toBe(true);
    g.advance(3);

    const D = desk(g),
      left = workOrders(g).filter((f) => sites.some((s) => s.id === f.site));

    expect(D.stats.trips).toBeGreaterThanOrEqual(30);

    // four in five reset first time, so with two tries ~96% clear; the rest go to a team
    for (const f of left) if (f.cls === 'inside' && f.resets) expect(f.resets).toBe(D.orders.resets);
    const cleared = sites.filter((s) => !s.fault).length;
    expect(cleared).toBeGreaterThan(22);
    expect(D.stats.resetsOk).toBeGreaterThan(22);
  });

  it('sends a team for a repeat trip, or (the order says) resets it blind', () => {
    const g = operate(),
      [a, b] = turbineSites(g);

    for (let k = 0; k < 3; k++) trip(g, a);

    const third = workOrders(g)
      .filter((f) => f.site === a.id)
      .at(-1)!;

    expect(third.cls).toBe('inside');
    expect(desk(g).stats.repeats).toBe(1);

    g.commands.dispatch('setDeskOrder', { key: 'blind', value: true });

    for (let k = 0; k < 3; k++) trip(g, b);

    const blind = workOrders(g)
      .filter((f) => f.site === b.id)
      .at(-1)!;

    expect(blind).toMatchObject({ cls: 'reset', blind: true });
  });

  it('lets a minor wait to be bundled, and says so', () => {
    const g = operate(),
      s = turbineSites(g)[5],
      f = openOrder(g, s, 'inside', 'nacelle hatch seal', false);

    expect(orderState(g, f)).toContain('to bundle (1 of 3, or 7 days)');
    g.commands.dispatch('setDeskOrder', { key: 'bundleCount', value: 1 });
    expect(orderState(g, f)).not.toContain('bundle');
    expect(farmStrip(g).find((t) => t.id === s.id)).toMatchObject({ state: 'run', minors: 1 });
  });

  it('books the jack-up for a large replacement, with her notice', () => {
    const g = operate(),
      s = turbineSites(g)[6],
      f = openOrder(g, s, 'large', 'main bearing', true),
      JD = g.content.operations.jackup;

    g.advance(0.5);
    const J = desk(g).jackup!;
    expect(J).toMatchObject({ state: 'booked', queue: [f.id] });
    expect(J.arriveT - J.bookedT).toBeCloseTo(JD.notice_days * 24, 6);
    expect(orderOf(g, f.id)?.by).toBe('jackup');
    expect(orderState(g, f)).toContain(`waiting for ${JD.name}`);
    expect(desk(g).stats.jackups).toBe(1);
  });
});

describe('the standing orders', () => {
  it('takes an order the desk can follow, and refuses one it cannot', () => {
    const g = operate();

    expect(g.commands.dispatch('setDeskOrder', { key: 'resets', value: 3 }).ok).toBe(true);
    expect(desk(g).orders.resets).toBe(3);
    expect(g.commands.dispatch('setDeskOrder', { key: 'resets', value: 0 }).ok).toBe(false);
    expect(g.commands.dispatch('setDeskOrder', { key: 'curtail', value: 2 }).ok).toBe(false);
    expect(
      createSim({ content: coreContent(), seed: 7, rings: 1 }).commands.dispatch('setDeskOrder', {
        key: 'blind',
        value: true,
      }).ok,
    ).toBe(false);
  });

  it('runs on below zero when told to, and pays for it', () => {
    const g = operate();
    g.commands.dispatch('setDeskOrder', { key: 'curtail', value: false });
    g.advance(24 * 40);

    expect(ops(g).hours.negative).toBeGreaterThan(0);
    expect(ops(g).energy.price).toBe(0);
  });
});

describe('the Ops desk running the boats', () => {
  it('puts teams up and fetches them, and holds every order it plans on a visit', () => {
    const g = operate(11);

    for (let d = 0; d < 21; d++) {
      g.advance(24);
      const D = desk(g);

      for (const f of workOrders(g)) {
        if (!f.by || f.by === 'jackup') continue;
        expect(D.visits.some((v) => v.crew === f.by && v.orders.includes(f.id))).toBe(true);
      }

      for (const v of D.visits.filter((x) => x.state === 'up')) {
        const s = g.store.req(v.site, SITE);
        expect(!!s.fault || s.stopped === 'work' || s.stopped === 'price').toBe(true);
      }

      // a turbine has at most one order that stops it
      for (const s of turbineSites(g))
        expect(workOrders(g).filter((f) => f.site === s.id && f.stops && f.cls !== 'reset').length).toBeLessThanOrEqual(
          1 + (s.fault ? 1 : 0),
        );
    }

    const S = desk(g).stats,
      E = ops(g).energy,
      R = reportCard(g);

    expect(S.runs).toBeGreaterThan(5);
    expect(S.drops).toBeGreaterThan(5);
    expect(Object.values(S.done).reduce((a, b) => a + b, 0)).toBeGreaterThan(40);
    expect(
      E.wake + E.faults + E.stops + E.derate + E.erosion + E.birds + E.grid + E.price + E.electrical + E.exported,
    ).toBeCloseTo(E.gross, 2);
    expect(R.lostByClass.reduce((a, r) => a + r.mwh, 0)).toBeCloseTo(E.faults, 0);
    expect(R.lostByStage.reduce((a, r) => a + r.mwh, 0)).toBeCloseTo(E.faults, 0);
    expect(deskView(g).boats.map((b) => b.name)).toEqual(['Swift', 'Tern', 'Beacon']);
  });

  it('goes on exactly from a save, with teams out', () => {
    const a = operate(5);
    a.advance(24 * 8 + 9);

    const c = restoreGame(coreContent(), saveOf(toJSON(snapshotGame(a))));
    a.advance(24 * 3);
    c.advance(24 * 3);
    expect(toJSON(c.store.snapshot())).toBe(toJSON(a.store.snapshot()));
    expect(desk(c).stats.drops).toBeGreaterThan(0);
  });
});
