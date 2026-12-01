// The development game, lease to FID: the lease round and its
// winner's curse over 200 seeds; the two clocks and the summer's surveys; the consent's clock, its concerns and its
// decision; the market, the packages and the slots; the CfD round; the bank; FID with its dossier and build pack; and
// a save that plays on exactly.
import { describe, expect, it } from 'vitest';
import { coreContent } from '../../helpers/content';
import { careful } from '../../helpers/develop';
import {
  applyBlockers,
  autoDraft,
  buildPack,
  calendarOf,
  devCommand,
  fidSheet,
  irr,
  isReady,
  ledgerOf,
  newDevelop,
  nextMonth,
  readiness,
  restoreDevelop,
  rivalLeaseBids,
  strikeFloor,
  termSheet,
  type DevGame,
  type DevState,
} from '../../../src/game/owf/develop';

const C = coreContent();

/** A game with the lease won (a generous bid) and the draft drawn. */
function won(seed = 7): DevGame {
  const G = newDevelop(C, seed);
  devCommand(G, { type: 'leaseBid', fee: G.zone.leaseValue * 2 });
  devCommand(G, { type: 'design', design: autoDraft(G.D, G.zone, 'kindest') });

  return G;
}

const months = (G: DevGame, n: number) => {
  for (let i = 0; i < n; i++) nextMonth(G);
};

describe('the bank', () => {
  it('reads an IRR, sizes debt on the P90 under the cap, and its floor rises with the capex', () => {
    expect(irr([-100, 110])).toBeCloseTo(0.1, 4);
    expect(irr([-100, 0, 0])).toBe(-0.99);

    const B = C.develop.bank,
      base = {
        capex: 2e9,
        contingency: 1e8,
        sunk: 5e7,
        p50: 2.4e6,
        p90: 2.2e6,
        opex: 7.5e7,
        rate: 0.04,
        cfdYears: 20,
        gearingAdj: 0,
      };

    const sh = termSheet(B, { ...base, strike: 105 });
    expect(sh.gearing).toBeGreaterThan(0.4);
    expect(sh.gearing).toBeLessThanOrEqual(B.gearing_cap + 1e-9);
    expect(termSheet(B, { ...base, strike: 105, p90: 1.9e6 }).debt).toBeLessThan(sh.debt);
    expect(strikeFloor(B, { ...base, capex: 2.2e9 })).toBeGreaterThan(strikeFloor(B, base));
    // the floor meets the hurdle
    expect(termSheet(B, { ...base, strike: strikeFloor(B, base) }).irr).toBeCloseTo(B.hurdle, 3);
  });
});

describe('the lease round', () => {
  it('opens on the lease, with the desk study narrowing the estimate', () => {
    const G = newDevelop(C, 7);
    expect(G.s.stage).toBe('lease');
    expect(devCommand(G, { type: 'next' }).ok).toBe(false);
    const sd = G.s.lease.sd;
    expect(devCommand(G, { type: 'desk' }).ok).toBe(true);
    expect(G.s.lease.sd).toBeLessThan(sd);
    expect(devCommand(G, { type: 'desk' }).ok).toBe(false);
    expect(devCommand(G, { type: 'leaseBid', fee: 1 }).ok).toBe(false);
  });

  it('is won by the highest fee, and the fee then runs every month', () => {
    const G = won();
    expect(G.s.stage).toBe('develop');
    expect(G.s.lease.bids[0].yours).toBe(true);
    months(G, 12);
    expect(G.s.spent.fee).toBeCloseTo(G.s.lease.fee * G.D.zone.capacity_mw, -3);
    const lost = newDevelop(C, 7);
    devCommand(lost, { type: 'leaseBid', fee: lost.D.lease.min_bid });
    expect(lost.s.stage).toBe('lost');
  });

  it("has the winner's curse over 200 seeds: whoever wins, wins above the zone's true value", () => {
    let wins = 0,
      over = 0;

    for (let seed = 1; seed <= 200; seed++) {
      const G = newDevelop(C, seed),
        top = Math.max(...rivalLeaseBids(G).map((b) => b.bid));

      wins++;

      if (top > G.zone.leaseValue) over++;
    }

    expect(over / wins).toBeGreaterThan(0.7);
  });
});

describe('the surveys and the fog', () => {
  it('runs the two clocks no money shortens: the lidar narrows the band at 12 months, the birds take 24', () => {
    const G = won();
    devCommand(G, { type: 'survey', kind: 'lidar', months: 24, cluster: -1, both: true });
    expect(G.s.campaigns.map((c) => c.kind).sort()).toEqual(['birds', 'lidar']);
    const r0 = ledgerOf(G).energy;
    months(G, 11);
    expect(G.s.known.lidar).toBe(11);
    expect(applyBlockers(G).join()).toContain('bird counts');
    months(G, 1);
    const r1 = ledgerOf(G).energy;
    expect(r1.p90 / r1.p50).toBeGreaterThan(r0.p90 / r0.p50);
    months(G, 12);
    expect(G.s.known.birds).toBe(24);
    expect(G.s.agenda.some((a) => a.title.includes('bird counts'))).toBe(true);
  });

  it('works the seabed only in summer: geophysics ordered in March waits for April, then maps the zone', () => {
    const G = won();
    expect(calendarOf(G.D, G.s.month).month).toBe(3);
    devCommand(G, { type: 'survey', kind: 'geo', months: 2, cluster: -1 });
    expect(devCommand(G, { type: 'survey', kind: 'geo', months: 2, cluster: -1 }).ok).toBe(false);
    months(G, 1);
    expect(G.s.known.geo.some((g) => g === 1)).toBe(true);
    months(G, 1);
    expect(G.s.known.geo.every((g) => g === 1)).toBe(true);
    // a CPT at each turbine of the draft fixes its ground; a mapped cluster can be investigated
    devCommand(G, { type: 'survey', kind: 'cpt', months: 2, cluster: -1 });
    months(G, 2);
    expect(ledgerOf(G).turbines.every((t) => t.known)).toBe(true);
    expect(devCommand(G, { type: 'survey', kind: 'cpt', months: 2, cluster: -1 }).ok).toBe(false);
    devCommand(G, { type: 'survey', kind: 'rov', months: 1, cluster: 0 });
    months(G, 1);
    expect(G.s.known.investigated).toContain(0);
    // a winter order waits
    const W = won(11);
    months(W, 7);
    expect(SUMMERLESS(W)).toBe(true);
    devCommand(W, { type: 'survey', kind: 'geo', months: 2, cluster: -1 });
    months(W, 3);
    expect(W.s.known.geo.every((g) => g === 0)).toBe(true);
  });
});

/** October to December: no survey season. */
const SUMMERLESS = (G: DevGame) => [10, 11, 12].includes(calendarOf(G.D, G.s.month).month);

describe('the consent and the grid', () => {
  it('waits for the case, then runs its clock to a decision with conditions; the grid offers a date', () => {
    const G = won();
    devCommand(G, { type: 'survey', kind: 'lidar', months: 24, cluster: -1, both: true });
    devCommand(G, { type: 'survey', kind: 'geo', months: 2, cluster: -1 });
    expect(devCommand(G, { type: 'grid' }).ok).toBe(true);
    expect(devCommand(G, { type: 'apply' }).ok).toBe(false);
    months(G, 24);
    expect(devCommand(G, { type: 'apply' }).ok).toBe(false); // no envelope
    const d = G.s.design;
    expect(
      devCommand(G, {
        type: 'envelope',
        envelope: { maxTurbines: d.turbines.length + 2, maxTip: 320, models: [d.model] },
      }).ok,
    ).toBe(true);
    expect(devCommand(G, { type: 'apply' }).ok).toBe(true);
    expect(devCommand(G, { type: 'envelope', envelope: { maxTurbines: 99, maxTip: 400, models: [] } }).ok).toBe(false);
    expect(G.s.consent.concerns.porpoise.raised).toBe(true);
    // answer one, contest one
    devCommand(G, { type: 'mitigate', concern: 'porpoise', mitigation: 'curtain', on: true });
    const before = ledgerOf(G);
    expect(before.capex.lines.mitigation).toBeGreaterThan(0);

    const raised = (['fishing', 'view', 'kittiwake', 'shipping', 'radar'] as const).find(
      (k) => G.s.consent.concerns[k].raised,
    );

    if (raised) devCommand(G, { type: 'contest', concern: raised, on: true });
    const c = G.s.consent;
    expect(c.decision - c.applied!).toBe(16);
    months(G, c.decision - G.s.month + 6);
    expect(['consented', 'refused']).toContain(c.stage);
    expect(c.stage).toBe('consented');
    expect(c.conditions.some((x) => x.includes('bubble curtain'))).toBe(true);
    expect(G.s.grid.year).not.toBeNull();
  });
});

describe('the market', () => {
  it('reserves for a deposit, fixes at a premium (closing the band), releases a reservation', () => {
    const G = won();
    const open = ledgerOf(G).capex.contingency;
    expect(devCommand(G, { type: 'package', id: 'turbines', action: 'reserve' }).ok).toBe(true);
    expect(G.s.spent.deposits).toBeGreaterThan(0);
    expect(devCommand(G, { type: 'package', id: 'turbines', action: 'release' }).ok).toBe(true);
    expect(devCommand(G, { type: 'package', id: 'turbines', action: 'release' }).ok).toBe(false);

    for (const id of ['turbines', 'foundations', 'cables', 'substation', 'vessels'] as const)
      expect(devCommand(G, { type: 'package', id, action: 'fix' }).ok).toBe(true);
    expect(ledgerOf(G).capex.contingency).toBeLessThan(open);
    expect(G.s.packages.every((p) => p.state === 'fixed' && p.locked > 1)).toBe(true);
  });

  it('walks the indices, calls a trigger, and lets you book a jack-up summer', () => {
    const G = won();
    devCommand(G, { type: 'trigger', index: 'steel', pct: 0.001 });
    months(G, 3);
    expect(G.s.indices.history.length).toBe(4);
    expect(G.s.log.length + G.s.agenda.length).toBeGreaterThan(0);
    expect(devCommand(G, { type: 'slot', year: 6, on: true }).ok).toBe(true);
    expect(devCommand(G, { type: 'slot', year: 6, on: true }).ok).toBe(false);
    expect(devCommand(G, { type: 'slot', year: 1, on: true }).ok).toBe(false);
    expect(devCommand(G, { type: 'contract', epci: true }).ok).toBe(true);
  });
});

describe('lease to FID', () => {
  it("a careful developer reaches FID in four to six years, near the hurdle at AR7's prices", () => {
    for (const seed of [7, 23]) {
      const r = careful(seed, 'kindest', 2);
      const G = r.G;
      expect(G.s.stage).toBe('fid');
      expect(isReady(G)).toBe(true);
      expect(G.s.month).toBeGreaterThan(30);
      expect(G.s.month).toBeLessThan(80);
      expect(G.s.cfd.won!.strike).toBeLessThanOrEqual(G.D.cfd.ceiling_eur);
      const sh = fidSheet(G);
      expect(sh.irr).toBeGreaterThan(0.04);
      expect(sh.irr).toBeLessThan(0.14);
      expect(sh.gearing).toBeGreaterThan(0.5);
      // Go: the dossier and the build pack
      expect(devCommand(G, { type: 'fid', choice: 'go', pkg: null }).ok).toBe(true);
      expect(G.s.stage).toBe('built');
      const d = G.s.dossier!;
      expect(d.worth.length).toBe(3);
      expect(d.shadows.length).toBeGreaterThan(0);
      const pack = buildPack(G);
      expect(pack.turbines.length).toBe(G.s.design.turbines.length);
      expect(pack.strings.flatMap((s) => s.ids).sort()).toEqual(pack.turbines.map((t) => t.id).sort());
      expect(pack.firstPower).toBeGreaterThan(pack.installYear);
      expect(devCommand(G, { type: 'next' }).ok).toBe(false);
    }
  });

  it('can delay, renegotiate or walk at the FID board', () => {
    const r = careful(7, 'cheapest', 2);

    const G = r.G,
      m = G.s.month;

    expect(readiness(G).every((x) => x.ok || x.soft)).toBe(true);
    expect(devCommand(G, { type: 'fid', choice: 'renegotiate', pkg: 'turbines' }).ok).toBe(true);
    expect(G.s.month).toBe(m + 1);
    expect(G.s.stage).toBe('fid');
    expect(devCommand(G, { type: 'fid', choice: 'delay', pkg: null }).ok).toBe(true);
    expect(G.s.stage).toBe('develop');
    devCommand(G, { type: 'fid', choice: 'open', pkg: null });
    expect(devCommand(G, { type: 'fid', choice: 'walk', pkg: null }).ok).toBe(true);
    expect(G.s.stage).toBe('walked');
    expect(G.s.dossier!.verdict).toContain('walked');
  });

  it('a saved game plays on exactly', () => {
    const G = won(23);
    devCommand(G, { type: 'survey', kind: 'lidar', months: 24, cluster: -1, both: true });
    months(G, 5);
    // SAFETY: a DevState is plain JSON data; this round trip is what the save does
    const saved = JSON.parse(JSON.stringify(G.s)) as DevState;
    const H = restoreDevelop(C, saved);
    months(G, 9);
    months(H, 9);
    expect(H.s).toEqual(G.s);
    expect(ledgerOf(H).floor).toBe(ledgerOf(G).floor);
  });

  it('refuses what the stage does not allow', () => {
    const G = won();
    expect(devCommand(G, { type: 'cfdBid', strike: 90 }).ok).toBe(false);
    expect(devCommand(G, { type: 'fid', choice: 'open', pkg: null }).ok).toBe(false);
    expect(devCommand(G, { type: 'fid', choice: 'go', pkg: null }).ok).toBe(false);
    expect(devCommand(G, { type: 'mitigate', concern: 'fishing', mitigation: 'fund', on: true }).ok).toBe(false);
    expect(devCommand(G, { type: 'blueprint', op: 'load', name: '', i: 3 }).ok).toBe(false);
    expect(devCommand(G, { type: 'blueprint', op: 'save', name: 'A', i: 0 }).ok).toBe(true);
    expect(devCommand(G, { type: 'blueprint', op: 'load', name: '', i: 0 }).ok).toBe(true);
    expect(devCommand(G, { type: 'ppa' }).ok).toBe(true);
    expect(devCommand(G, { type: 'ppa' }).ok).toBe(false);
    expect(devCommand(G, { type: 'next' }).ok).toBe(true);
    expect(G.s.agenda.length).toBeGreaterThan(0);
  });
});
