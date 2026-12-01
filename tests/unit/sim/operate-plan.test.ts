// Operations: the morning plan and the storyteller. The morning comes at the plan hour and the
// boats wait for it; the desk proposes each boat's turbines; your plan holds a boat in port, puts a turbine on another
// boat or keeps it for tomorrow; a quiet morning says why it is quiet and a busy one why it isn't; the handover sets
// the plan against what was done; the storyteller spaces the replacements and keeps the year's counts; a saved game
// at a morning goes on exactly.
import { describe, expect, it } from 'vitest';
import { toJSON } from '../../../src/kernel';
import { createSim } from '../../../src/game/owf/session/create';
import { turbineSites } from '../../../src/game/owf/construct/helpers';
import { desk, openOrder } from '../../../src/game/owf/operate/faults';
import { deskPlan, nextPlanTime, proposeDay } from '../../../src/game/owf/operate/day';
import { came, holdBack, storyDef, storyOf } from '../../../src/game/owf/operate/story';
import { wearOf } from '../../../src/game/owf/operate/spares';
import { morningView } from '../../../src/game/owf/operate/views';
import { seasonOf } from '../../../src/game/owf/operate/season';
import { warn } from '../../../src/game/owf/operate/wear';
import { FAULTS } from '../../../src/game/owf/construct/state';
import { restoreGame, snapshotGame } from '../../../src/game/owf/session/save';
import { coreContent } from '../../helpers/content';
import { saveOf } from '../../helpers/save';

const operate = (seed = 7) => createSim({ content: coreContent(), scenario: 'operate-year', seed });

type Game = ReturnType<typeof operate>;

/** Planning on, run to the next morning. */
function toMorning(g: Game): void {
  g.commands.dispatch('setDayPlanning', { on: true });
  const D = desk(g);

  if (D.awaiting) g.commands.dispatch('signDay', { ...deskPlan(g), by: 'desk' });
  g.advance(D.dayNext - g.t);
}

/** No warnings, no monitoring, no migration night called: a farm with nothing to say. */
function hush(g: Game): void {
  g.commands.dispatch('setMonitoring', { cms: false });
  seasonOf(g).called = [];
  const W = wearOf(g);
  W.warnings = [];

  for (const P of Object.values(W.parts))
    for (const H of Object.values(P)) Object.assign(H, { warning: null, uScada: 1 });
}

describe('the morning plan', () => {
  it('comes at the plan hour: the day handed over, the boats waiting for your plan', () => {
    const g = operate(),
      D = desk(g);

    expect(nextPlanTime(g, g.t + 1)).toBeCloseTo(24, 6); // (the year starts at 06:00: the next morning a day on)
    g.commands.dispatch('setDayPlanning', { on: true });
    expect(D.awaiting).toBe(true); // (switched on at the first morning: it waits for you)

    g.commands.dispatch('signDay', { ...deskPlan(g), by: 'you' });
    expect(D.awaiting).toBe(false);
    g.advance(24);

    expect(D.awaiting).toBe(true);
    expect(D.days).toHaveLength(1);
    expect(D.days[0]).toMatchObject({ t0: 0, t1: 24, by: 'you' });
    expect(D.stats.daysYou).toBe(1);

    // while it waits, no boat is sent out
    const runs = Object.keys(D.runs).length;
    g.advance(3);
    expect(Object.keys(D.runs).length).toBeLessThanOrEqual(runs);
    expect(D.awaiting).toBe(true);
  });

  it('proposes each boat her turbines, the most at stake first, and says what waiting costs', () => {
    const g = operate(),
      sites = turbineSites(g);

    toMorning(g);

    for (const s of sites.slice(0, 18)) if (!s.fault) openOrder(g, s, 'inside', undefined, true);

    const M = proposeDay(g),
      V = morningView(g, M);

    expect(M.boats.map((b) => b.id)).toEqual(['ctv1', 'ctv2', 'sov']);
    const taken = M.boats.flatMap((b) => b.sites);
    expect(new Set(taken).size).toBe(taken.length); // (a turbine on one boat only)

    for (const b of M.boats) {
      expect(b.sites.length).toBeLessThanOrEqual(g.content.operations.desk.max_drops);
      expect(b.techs).toBeLessThanOrEqual(b.cap);
    }

    // eighteen down: more than the boats' fifteen drops, so a morning to plan, and the rest priced
    expect(M.left.length).toBeGreaterThan(0);
    expect(M.quiet).toBe(false);

    for (const id of M.left) {
      const S = V.sites[id];
      expect(S.stops).toBe(true);
      expect(S.lostPerHour).toBeGreaterThanOrEqual(0);
      expect(S.waitCost).toBeGreaterThanOrEqual(0);
    }
  });

  it('is quiet when there is nothing to decide, and says why; a warning makes it worth a look', () => {
    const g = operate(3);
    toMorning(g);

    // nothing open, nothing warned of
    hush(g);
    g.store.setResource(FAULTS, []);

    for (const s of turbineSites(g)) s.fault = null;
    const M = proposeDay(g);
    expect(M.quiet).toBe(true);
    expect(M.reasons).toEqual(['every turbine is running and nothing is due']);

    const s = turbineSites(g)[8],
      H = wearOf(g).parts[s.id]['main bearing'];

    warn(g, s, 'main bearing', H, 'cms', true);

    const W = proposeDay(g);
    expect(W.quiet).toBe(false);
    expect(W.reasons[0]).toContain(`a new warning: ${s.name} main bearing`);
  });

  it('holds a boat in port, sends a turbine on another, keeps one for tomorrow', () => {
    const g = operate(11),
      sites = turbineSites(g);

    toMorning(g);
    const [a, b, c] = sites.filter((s) => !s.fault).slice(0, 3);

    for (const s of [a, b, c]) openOrder(g, s, 'inside', undefined, true);
    const plan = deskPlan(g);
    plan.boats.ctv1 = { sites: [], hold: true, floor: 0.9 };
    plan.boats.ctv2 = { sites: [a.id], hold: false, floor: 0.95 };
    plan.boats.sov = { sites: [], hold: true, floor: 0.95 };
    plan.skip = [b.id];
    expect(g.commands.dispatch('signDay', { ...plan, by: 'you' }).ok).toBe(true);

    // (a held boat finishes the run she is on: no new one)
    const D = desk(g),
      was = { ctv1: D.runs.ctv1?.planned, sov: D.runs.sov?.planned };

    for (let h = 0; h < 18; h++) {
      g.advance(1);

      for (const id of ['ctv1', 'sov'] as const) expect(D.runs[id]?.planned).toBe(D.runs[id] ? was[id] : undefined);

      for (const v of D.visits) {
        expect(v.site).not.toBe(b.id);

        if (v.site === a.id) expect(v.crew).toBe('ctv2');
      }
    }

    expect(D.log.held).toEqual(['ctv1', 'sov']);
    expect(D.log.planned.ctv2).toEqual([a.id]);
  });

  it('refuses a plan it cannot follow', () => {
    const g = operate();
    g.commands.dispatch('setDayPlanning', { on: true });
    const plan = deskPlan(g);

    expect(
      g.commands.dispatch('signDay', {
        ...plan,
        boats: { ...plan.boats, ctv1: { sites: [], hold: false, floor: 0.5 } },
        by: 'you',
      }).ok,
    ).toBe(false);
    expect(
      g.commands.dispatch('signDay', { ...plan, boats: { nope: { sites: [], hold: false, floor: 0.95 } }, by: 'you' })
        .ok,
    ).toBe(false);
    expect(g.commands.dispatch('signDay', { ...plan, by: 'you' }).ok).toBe(true);
  });

  it('goes on exactly from a save made at a morning', () => {
    const a = operate(5);
    toMorning(a);
    a.advance(24 * 3);
    toMorning(a);
    expect(desk(a).awaiting).toBe(true);

    const c = restoreGame(coreContent(), saveOf(toJSON(snapshotGame(a))));
    expect(desk(c).awaiting).toBe(true);
    expect(toJSON(proposeDay(c))).toBe(toJSON(proposeDay(a)));

    for (const g of [a, c]) {
      g.commands.dispatch('signDay', { ...deskPlan(g), by: 'you' });
      g.advance(36);
    }

    expect(toJSON(c.store.snapshot())).toBe(toJSON(a.store.snapshot()));
  });
});

describe('the storyteller', () => {
  it('keeps the replacements apart, and lets one held back come later', () => {
    const g = operate();
    g.commands.dispatch('setStoryteller', { name: 'gentle' });

    const S = storyOf(g),
      gap = storyDef(g).gap_days * 24;

    came(g, 'small');
    expect(holdBack(g, 'large')).toBe(true);
    expect(S.held).toEqual([{ cls: 'large', at: g.t + gap }]);
    expect(holdBack(g, 'inside')).toBe(false); // (a repair inside isn't a replacement)

    const before = desk(g).stats.opened.large ?? 0;
    g.advance(gap + 2);
    expect(S.held.find((x) => x.cls === 'large')).toBeUndefined();
    expect(desk(g).stats.opened.large ?? 0).toBeGreaterThan(before);
  });

  it('holds back a stop while too many turbines are down, and plays harder when told', () => {
    const g = operate();
    g.commands.dispatch('setStoryteller', { name: 'gentle' });

    for (const s of turbineSites(g).slice(0, 4)) openOrder(g, s, 'inside', undefined, true);
    expect(holdBack(g, 'inside')).toBe(true);

    expect(g.commands.dispatch('setStoryteller', { name: 'hard' }).ok).toBe(true);
    expect(storyDef(g).rate).toBeGreaterThan(1);
    expect(holdBack(g, 'small')).toBe(false); // (hard: no gaps, no breathers)
    // SAFETY: a name the type rules out, to see the command refuse it at run time
    expect(g.commands.dispatch('setStoryteller', { name: 'cruel' as never }).ok).toBe(false);
  });
});
