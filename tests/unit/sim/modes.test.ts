// The sim's additions for the ways to play: standing orders (the command desk), direct orders (the fleet) and
// the storm watch. Each is off until a mode turns it on, so classic stays exact to the euro (the campaigns' tests).
import { describe, expect, it } from 'vitest';
import { createSim } from '../../../src/game/owf/session/create';
import type { Game } from '../../../src/game/owf/session/game';
import { books } from '../../../src/game/owf/construct/helpers';
import { NOTICES } from '../../../src/libs/maritime/journal';
import { JOBS, crewOf, crews, needsGo, pending, vesselOf, workStep } from '../../../src/libs/maritime/jobs/engine';
import {
  callPrice,
  helmRefusal,
  nextWindow,
  orderAnswers,
  projectCrew,
  stormLog,
  stormOutlook,
  type Bar,
} from '../../../src/game/owf/queries';
import { plannedWorkHours, watchOrder } from '../../../src/game/owf/ui/watch-plan';
import { coreContent } from '../../helpers/content';

const fresh = (seed = 7): Game => createSim({ content: coreContent(), seed, rings: 1 });

/** Run on, mobilising yours when asked and taking the storm call's defaults, but never giving a GO. */
function runOn(g: Game, hours: number, onTick?: () => void): void {
  const end = g.t + hours;

  while (g.t < end) {
    onTick?.();

    if (books(g).stormCall) g.commands.dispatch('answerStorm', {});

    for (const n of g.store.resource(NOTICES).filter((x) => x.kind === 'mobilise'))
      g.commands.dispatch('answerNotice', { key: n.key, action: 'mobilise' });
    g.advance(0.25);
  }
}

describe('standing orders', () => {
  it('without one, a call of yours waits for you', () => {
    const g = fresh();
    runOn(g, 24 * 6);

    expect(g.store.resource(JOBS).gos.filter((x) => x.crew === 'fiv')).toHaveLength(0);
    expect(pending(g).some((c) => c.id === 'fiv')).toBe(true);
  });

  it('with one, she GOes by herself once the call reaches it', () => {
    const g = fresh();
    expect(g.commands.dispatch('setOrder', { crew: 'fiv', order: { goAt: 0.5, waitBelow: 0.5 } }).ok).toBe(true);
    runOn(g, 24 * 6);
    const gos = g.store.resource(JOBS).gos.filter((x) => x.crew === 'fiv');

    expect(gos.length).toBeGreaterThan(0);
    expect(gos.every((x) => x.source === 'order' && x.p >= 0.5)).toBe(true);
    expect(crewOf(g, 'fiv').stats.gos).toBe(0); // (yours by order, not by your hand)
  });

  it('an armed GO is for one call only, and is dropped when that call changes', () => {
    const g = fresh();
    runOn(g, 24 * 6);
    const c = crewOf(g, 'fiv');

    expect(needsGo(g, c)).toBe(true);
    g.commands.dispatch('setOrder', {
      crew: 'fiv',
      order: { goAt: 0, waitBelow: 0, once: true, key: 'not-this-call' },
    });
    g.advance(0.25);

    expect(c.order).toBeNull();
    expect(g.store.resource(JOBS).gos.filter((x) => x.crew === 'fiv')).toHaveLength(0);
  });

  it('is only for yours', () => {
    const g = fresh();

    expect(g.commands.dispatch('setOrder', { crew: 'ahts', order: { goAt: 0.5, waitBelow: 0.5 } }).ok).toBe(false);
  });
});

describe('direct orders (the fleet)', () => {
  it('holds a position until released, then she goes back to her work', () => {
    const g = fresh();
    runOn(g, 30);

    const c = crews(g).find((x) => !helmRefusal(g, x) && !vesselOf(g, x).stationary)!,
      a = vesselOf(g, c);

    const mark = { x: a.pos.x + 1200, z: a.pos.z - 900 };

    const r = g.commands.dispatch('helm', { crew: c.id, helm: { kind: 'hold', ...mark } });

    expect(r.ok, r.why).toBe(true);
    runOn(g, 6);

    expect(Math.hypot(a.pos.x - mark.x, a.pos.z - mark.z)).toBeLessThan(160);
    expect(c.why).toMatch(/holding position/);
    runOn(g, 6);

    expect(Math.hypot(a.pos.x - mark.x, a.pos.z - mark.z)).toBeLessThan(160);
    g.commands.dispatch('helm', { crew: c.id, helm: null });
    runOn(g, 2);

    expect(c.helm).toBeNull();
    expect(c.why).not.toMatch(/holding position/);
  });

  it('refuses a vessel not on hire', () => {
    const g = fresh();
    const r = g.commands.dispatch('helm', { crew: 'wtiv', helm: { kind: 'port' } });

    expect(r.ok).toBe(false);
    expect(r.why).toMatch(/not on hire/);
  });
});

describe('the storm watch', () => {
  it('is off in classic: a storm is called once and never revised', () => {
    const g = fresh();
    runOn(g, 24 * 8);
    const B = books(g);

    expect(B.storms.length).toBeGreaterThan(0);
    expect(B.storms.every((s) => !s.revisions)).toBe(true);
  });

  it('on, it revises the storm after the call and logs what came', () => {
    const g = fresh();
    g.commands.dispatch('setStormWatch', { on: true });
    let outlook: ReturnType<typeof stormOutlook> | null = null;

    runOn(g, 24 * 8, () => {
      const call = books(g).stormCall;

      if (call && !outlook) outlook = stormOutlook(g, call);
    });
    const s = books(g).storms[0];

    expect(s.answeredAt).toBeTypeOf('number');
    expect(Object.keys(s.choices ?? {}).length).toBeGreaterThan(0);
    expect(s.revisions?.length).toBeGreaterThan(0);
    expect(outlook).not.toBeNull();
    const o = outlook!;

    expect(o.peak.p10).toBeLessThan(o.peak.p50);
    expect(o.peak.p90).toBeGreaterThan(o.peak.p50);

    const log = stormLog(g, 0)!;

    expect(log.over).toBe(true);
    expect(log.real.peak).toBeGreaterThanOrEqual(g.content.rules.storm.hs);
    expect(log.crews.length).toBe(Object.keys(s.choices!).length);
  });
});

describe('the price of a call', () => {
  it('prices both sides: GO now against waiting for the next window', () => {
    const g = fresh();
    runOn(g, 24 * 6);
    const c = crewOf(g, 'fiv');

    expect(needsGo(g, c)).toBe(true);
    const P = callPrice(g, c, 0.7);

    expect(P.burn).toBeGreaterThan(0);
    expect(P.burnAll).toBeGreaterThanOrEqual(P.burn);

    if (P.p < 0.7) {
      const w = nextWindow(g, c, 0.7);

      expect(P.next).toEqual(w);

      if (w) expect(P.waitCost).toBeCloseTo((w.start - g.t) * P.burnAll, 6);
    } else expect(P.next).toBeNull();
  });
});

describe('the Watch: a watch plan as standing orders', () => {
  it('works from her start, at her floor, and only during the watch', () => {
    const g = fresh();
    runOn(g, 24 * 5);

    const start = g.t,
      end = start + 12;

    g.commands.dispatch('setOrder', {
      crew: 'fiv',
      order: watchOrder({ work: true, goAt: 0.3, from: 3 }, start, end),
    });
    runOn(g, 24);
    const gos = g.store.resource(JOBS).gos.filter((x) => x.crew === 'fiv');

    expect(gos.length).toBeGreaterThan(0);
    expect(gos.every((x) => x.source === 'order' && x.t >= start + 3 - 1e-9 && x.t < end)).toBe(true);
  });

  it('stood down, she gives no GO all watch, and the call does not hold the clock', () => {
    const g = fresh();
    runOn(g, 24 * 5);

    const start = g.t,
      end = start + 12;

    g.commands.dispatch('setOrder', {
      crew: 'fiv',
      order: watchOrder({ work: false, goAt: 0.6, from: 0 }, start, end),
    });
    runOn(g, 11);

    expect(g.store.resource(JOBS).gos.filter((x) => x.crew === 'fiv')).toHaveLength(0);
    expect(orderAnswers(g, crewOf(g, 'fiv'))).toBe(true);
    runOn(g, 2);

    expect(orderAnswers(g, crewOf(g, 'fiv'))).toBe(false); // (the watch is over: her call is yours again)
  });

  it('plans only the work she would start', () => {
    const lift = workStep('lift', 'A lift', 4, 'lift', null, { critical: true });

    const bars = [
      { t0: 0, t1: 4, type: 'work', label: '', step: null, p: 0.9 },
      { t0: 4, t1: 6, type: 'nogo', label: '', step: null, p: 0.1 },
      { t0: 6, t1: 10, type: 'marg', label: '', step: lift, p: 0.5 },
      { t0: 10, t1: 14, type: 'work', label: '', step: lift, p: 0.8 },
    ] satisfies Bar[];

    expect(plannedWorkHours(bars, { work: true, goAt: 0.6, from: 0 }, 0, 12)).toBe(6);
    expect(plannedWorkHours(bars, { work: true, goAt: 0.4, from: 0 }, 0, 12)).toBe(10);
    expect(plannedWorkHours(bars, { work: false, goAt: 0.4, from: 0 }, 0, 12)).toBe(4); // (the other work goes on)
    expect(plannedWorkHours(bars, { work: false, goAt: 0.4, from: 0 }, 0, 12, true)).toBe(10); // (and her task in hand)
  });
});

describe("the Watch's drag: a later job to the head of her list", () => {
  it('shows her later jobs in her list order, each with its site', () => {
    const g = fresh();
    runOn(g, 24 * 5);

    const c = crewOf(g, 'fiv'),
      later = () => projectCrew(g, c, g.t + 96).filter((b) => !b.step && b.site);

    const before = later();

    expect(before.length).toBeGreaterThan(1);
    const last = before.at(-1)!.site!;

    expect(g.commands.dispatch('order', { crew: 'fiv', site: last, mode: 'queue' }).ok).toBe(true);

    expect(later()[0]?.site).toBe(last);
  });
});
