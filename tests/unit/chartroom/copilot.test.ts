// The copilot's decision system: the player's targets, the scoring against them (the
// reference-point achievement, those meeting every target first, the rest only if nothing shown beats them, a teaching
// candidate kept, near-ties to the advisor's order), the sampled futures (from beliefs, seeded), the task planner's
// order toward FID, the layout search, and a whole game played on its recommendations.
import { describe, expect, it } from 'vitest';
import { autoDraft, devCommand, ledgerOf, newDevelop, type DevGame } from '../../../src/game/owf/develop';
import { propose } from '../../../src/game/owf/chartroom/copilot/plan';
import { choose, margin } from '../../../src/game/owf/chartroom/copilot/score';
import { cfdOdds, leaseOdds } from '../../../src/game/owf/chartroom/copilot/sims';
import { tune } from '../../../src/game/owf/chartroom/copilot/search';
import { defaultTargets, readTargets, withTarget } from '../../../src/game/owf/chartroom/copilot/targets';
import type { Candidate, Decision, Measures } from '../../../src/game/owf/chartroom/copilot/types';
import { planContext, playCopilot } from '../../helpers/copilot';
import { coreContent } from '../../helpers/content';

const game = (stakes?: 'relaxed' | 'standard' | 'demanding') => newDevelop(coreContent(), 7, stakes);

const won = (stakes?: 'relaxed' | 'standard' | 'demanding'): DevGame => {
  const G = game(stakes);
  devCommand(G, { type: 'desk' });
  devCommand(G, { type: 'leaseBid', fee: G.s.lease.estimate * 1.4 });
  // (the board's first question answered: the lidar and the counts started)
  devCommand(G, { type: 'survey', kind: 'lidar', months: 24, cluster: -1, both: true });
  G.s.agenda = [];

  return G;
};

const cand = (id: string, teach = false): Candidate => ({ id, label: id, cmds: [], steps: [], learn: '', teach });

const decision = (uses: Decision['uses']): Decision => ({
  id: 'd',
  who: 'cfo',
  title: '',
  text: '',
  uses,
  candidates: [],
});

describe('the targets', () => {
  it('default from the game, and are read back clamped, anything unreadable the default', () => {
    const G = game(),
      t = defaultTargets(G);

    expect(t.floor).toBe(Math.min(...G.D.cfd.others.map((o) => o.floor)) - 2);
    expect(t.irr).toBe(G.D.bank.hurdle);
    expect(readTargets(G, JSON.stringify({ ...t, harmony: 250, floor: 'x' })).harmony).toBe(100);
    expect(readTargets(G, '{not json').floor).toBe(t.floor);
    expect(withTarget(t, 'concern', -3).concern).toBe(0);
  });
});

describe('the scoring', () => {
  const G = game(),
    t = defaultTargets(G);

  it('measures margins in each target’s scale, positive when better', () => {
    expect(margin('floor', t.floor - 5, t)).toBeCloseTo(1);
    expect(margin('harmony', t.harmony - 20, t)).toBeCloseTo(-2);
    expect(margin('budget', 10e6, t)).toBeCloseTo(2);
  });

  it('puts those meeting every target first, shows the rest only if nothing shown beats them, keeps the teaching one', () => {
    const m = (id: string, measures: Measures, teach = false) => ({ cand: cand(id, teach), measures });

    const { options, noneMeets } = choose(
      decision(['floor', 'harmony']),
      [
        m('cheap-unkind', { floor: 85, harmony: 30 }),
        m('both', { floor: 90, harmony: 45 }),
        m('worse', { floor: 99, harmony: 20 }),
        m('hand', { floor: 99, harmony: 19 }, true),
      ],
      t,
    );

    expect(options.map((o) => o.id)).toEqual(['both', 'cheap-unkind', 'hand']);
    expect(options[0]?.recommended).toBe(true);
    expect(noneMeets).toBe(false);

    // (the binding target first: the one with the least margin)
    expect(options[1]?.lines[0]).toMatchObject({ id: 'harmony', met: false });
    expect(options[1]?.lines[0]?.text).toBe('Harmony 30 (your target 40)');
  });

  it('says when none meets every target, and gives near-ties to the advisor’s order', () => {
    const r = choose(
      decision(['irr']),
      [
        { cand: cand('go'), measures: { irr: 0.1 } },
        { cand: cand('delay'), measures: { irr: 0.1005 } },
      ],
      t,
    );

    expect(r.options[0]?.id).toBe('go');

    const none = choose(decision(['harmony']), [{ cand: cand('a'), measures: { harmony: 10 } }], t);

    expect(none.noneMeets).toBe(true);
  });
});

describe('the sampled futures', () => {
  it('the lease: a higher fee wins more often, the same game the same odds', () => {
    const G = game(),
      est = G.s.lease.estimate;

    const [lo, mid, hi] = [0.9, 1.1, 1.4].map((k) => leaseOdds(G, est * k));

    expect(lo).toBeLessThan(mid ?? 0);
    expect(mid).toBeLessThan(hi ?? 0);
    expect(hi).toBeLessThanOrEqual(1);
    expect(leaseOdds(G, est)).toBe(leaseOdds(G, est));
  });

  it('the strike: a higher one clears less often, and is paid at least itself (pay-as-clear)', () => {
    const G = won();
    G.s.design = autoDraft(G.D, G.zone, 'cheapest');

    const L = ledgerOf(G),
      low = cfdOdds(G, L, 92),
      high = cfdOdds(G, L, 115);

    expect(low.chance).toBeGreaterThan(high.chance);
    expect(low.price).toBeGreaterThanOrEqual(92);
  });
});

describe('the task planner', () => {
  it('starts with the desk study, then the bid: the cheapest likely to win recommended', async () => {
    const G = game();

    expect((await propose(G, ledgerOf(G), planContext(G)))?.id).toBe('desk');
    devCommand(G, { type: 'desk' });

    const bid = await propose(G, ledgerOf(G), planContext(G)),
      rec = bid?.options.find((o) => o.recommended);

    expect(bid?.id).toBe('lease');
    expect(rec?.meets).toBe(true);
    expect(rec?.lines[0]?.text).toMatch(/^Chance to win the lease \d+% \(target 67%\)$/);
  });

  it('puts the board’s question first, then the layout before the seabed survey', async () => {
    const G = game();
    devCommand(G, { type: 'desk' });
    devCommand(G, { type: 'leaseBid', fee: G.s.lease.estimate * 1.4 });

    expect((await propose(G, ledgerOf(G), planContext(G)))?.id).toMatch(/^agenda-/);
    G.s.agenda = [];
    const ids: string[] = [];

    for (let i = 0; i < 8 && !(ids.includes('layout') && ids.includes('geo')); i++) {
      const p = await propose(G, ledgerOf(G), planContext(G)),
        o = p?.options.find((x) => x.recommended);

      ids.push(p?.id ?? '');

      for (const c of o?.cmds ?? []) devCommand(G, c);
    }

    // (the long clocks first: the counts and the wind, then the layout, before the seabed)
    expect(ids.slice(0, 2).sort()).toEqual(['birds', 'lidar']);
    expect(ids.indexOf('layout')).toBeGreaterThan(-1);
    expect(ids.indexOf('layout')).toBeLessThan(ids.indexOf('geo'));
    expect(ids).toContain('grid');
  });

  it('offers the drafts, one tuned to the targets, and Fill by hand; tunes a layout that misses', async () => {
    const G = won('standard');
    devCommand(G, { type: 'grid' });

    const t = withTarget(defaultTargets(G), 'harmony', 55),
      p = await propose(G, ledgerOf(G), planContext(G, t)),
      ids = p?.options.map((o) => o.id) ?? [];

    expect(p?.id).toBe('layout');
    expect(ids).toContain('hand');
    expect(ids.some((x) => x === 'tuned' || x === 'kindest')).toBe(true);

    // (the cheapest draft, short of Harmony 55: the search moves it up)
    const start = autoDraft(G.D, G.zone, 'cheapest'),
      tuned = await tune(G, start, planContext(G, t));

    expect(tuned.moves.length).toBeGreaterThan(0);
    expect(ledgerOf(G, tuned.design).harmony).toBeGreaterThan(ledgerOf(G, start).harmony);
  });

  it('runs the clock when nothing is ready, saying what FID waits on', async () => {
    const G = won('relaxed');
    G.s.design = autoDraft(G.D, G.zone, 'cheapest');

    const off = new Map<string, string | null>(
      ['birds', 'lidar', 'grid', 'geo', 'cpt', 'rov', 'retune'].map((k): [string, null] => [k, null]),
    );

    const p = await propose(G, ledgerOf(G), planContext(G, undefined, off));

    expect(p?.id).toBe('next');
    expect(p?.text).toContain('FID waits on');
  });
});

describe('the copilot as a player', () => {
  it('takes a relaxed game from the lease to GO on its recommendations, every candidate tried', async () => {
    const r = await playCopilot(7, 'relaxed');

    expect(r.refused).toEqual([]);
    expect(r.G.s.stage).toBe('built');
    expect(r.taken.at(-1)).toMatchObject({ id: 'fid-board', option: 'go' });
    expect(r.irr).toBeGreaterThanOrEqual(r.G.D.bank.hurdle);
  });
});
