// The presentation's pure logic, headless: the crew status words the board, tags and chart share; a site's stage
// for the chart; the beach the surf comes from; the package rule once the hammer starts; the in-game auto-pilot's
// notice rule.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../../src/game/owf/session/create';
import { autopilot } from '../../../src/game/owf/session/autopilot';
import { NOTICES } from '../../../src/libs/maritime/journal';
import { crews, inPlay, siteStage, turbineSites, hammerStarted, crewByRole } from '../../../src/game/owf/queries';
import { crewStatus, nameOf, taskName } from '../../../src/game/owf/ui/status';
import { nearestBeach } from '../../../src/present/audio/soundscape';
import { SITE_COLORS } from '../../../src/game/owf/content';
import { coreContent } from '../../helpers/content';

const game = (seed = 7, rings = 1) => createSim({ content: coreContent(), seed, rings });

const run = (g: ReturnType<typeof game>, hours: number, allNotices = true) => {
  const end = g.t + hours;

  while (g.t < end) {
    autopilot(g, 0.6, undefined, allNotices);
    g.advance(0.25);
  }
};

// one campaign, followed through its first month
const g = game();

describe('the mitigation package', () => {
  it('is refused for the pile in hand once the hammer has started, and allowed as the default', () => {
    let started = false;

    while (g.t < 24 * 60 && !started) {
      autopilot(g, 0.6);
      g.advance(0.25);
      const fiv = crewByRole(g, 'fiv');
      started = !!fiv?.task?.pkg && hammerStarted(g, fiv);
    }

    expect(started).toBe(true);
    const fiv = crewByRole(g, 'fiv')!;
    const r = g.commands.dispatch('setPackage', { crew: fiv.id, pkg: { curtain: 'none' } });
    expect(r.ok).toBe(false);
    expect(r.why).toMatch(/hammer has started/);
    expect(g.commands.dispatch('setPackage', { crew: fiv.id, pkg: { soft: true }, toDefault: true }).ok).toBe(true);
  });
});

describe('crew status (board, tags, chart)', () => {
  it('gives every crew in play a chip, a line and, when working, her progress', () => {
    for (const h of [0, 48, 150]) {
      run(g, h);

      for (const c of crews(g).filter((x) => inPlay(g, x))) {
        const s = crewStatus(g, c);
        expect(['call', 'work', 'wait', 'stby']).toContain(s.chip);
        expect(s.act.length).toBeGreaterThan(0);

        if (s.prog != null) expect(s.prog).toBeGreaterThanOrEqual(0);
        expect(nameOf(g, c).length).toBeGreaterThan(0);

        if (c.task?.site || c.task?.cable) expect(taskName(g, c).trim().length).toBeGreaterThan(0);
      }
    }
  });
});

describe('site stage (the chart and the legend)', () => {
  it('starts as future and every stage has a colour', () => {
    for (const s of turbineSites(game())) expect(siteStage(s)).toBe('future');

    for (const s of turbineSites(g)) expect(SITE_COLORS[siteStage(s)]).toMatch(/^site-/); // (a token of the skin's chart palette)
    expect(turbineSites(g).some((s) => siteStage(s) !== 'future')).toBe(true);
  });
});

describe('nearest beach (the surf)', () => {
  it('finds the island sand at the island and the mainland beach at the coast', () => {
    const I = g.map.island,
      sand = { r0: 560, r1: 700 };

    const atIsle = nearestBeach(g.map, sand, I.x + 630, I.z);
    expect(atIsle.isle).toBe(true);
    expect(atIsle.d).toBeLessThan(1);
    const p = g.map.portToWorld(-2600, g.map.coastAt(-2600).lz);
    const atCoast = nearestBeach(g.map, sand, p.x, p.z + 1);
    expect(atCoast.isle).toBe(false);
    expect(atCoast.d).toBeLessThan(50);
  });
});

describe('the in-game auto-pilot (the baseline rule)', () => {
  it('answers only the mobilise suggestions when told to', () => {
    const h = game(9);
    run(h, 24 * 8, false);
    const left = h.store.resource(NOTICES).filter((n) => n.actions);
    expect(left.every((n) => n.kind !== 'mobilise')).toBe(true);
  });
});
