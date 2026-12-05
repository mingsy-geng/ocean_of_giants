// The Chart Room's refusals say what is wrong, and do nothing: a strike over the ceiling is no bid (not cut to the
// ceiling), a mitigation the concern hasn't is no answer, the lidar records 12 or 24 months, and a package or the grid
// once development is over says so (not "already fixed").
import { describe, expect, it } from 'vitest';
import { careful } from '../../helpers/develop';
import { coreContent } from '../../helpers/content';
import { CONCERN_IDS, devCommand, newDevelop, type DevGame } from '../../../src/game/owf/develop';

/** A development under way: the lease won. */
function developing(): DevGame {
  const G = newDevelop(coreContent(), 7);
  devCommand(G, { type: 'desk' });
  devCommand(G, { type: 'leaseBid', fee: G.s.lease.estimate * 2 });
  expect(G.s.stage).toBe('develop');

  return G;
}

describe("the Chart Room's refusals", () => {
  it('refuses a strike over the ceiling, and takes one at it', () => {
    const G = developing(),
      C = G.D.cfd.ceiling_eur;

    G.s.cfd.open = G.s.month;
    expect(devCommand(G, { type: 'cfdBid', strike: C + 0.5 })).toEqual({
      ok: false,
      why: `the round's ceiling is €${C}: a strike at or under it`,
    });
    // (no round run: the bid is still to make)
    expect(G.s.cfd.rounds).toHaveLength(0);
    expect(G.s.cfd.open).toBe(G.s.month);

    expect(devCommand(G, { type: 'cfdBid', strike: C }).ok).toBe(true);
    expect(G.s.cfd.rounds.at(-1)?.lines.find((l) => l.yours)?.bid).toBe(C);
  });

  it('refuses a mitigation the concern has not, naming those it has', () => {
    const G = developing(),
      k = CONCERN_IDS[0],
      first = G.D.consent.concerns.find((c) => c.id === k)?.mitigations[0]?.id ?? '';

    G.s.consent.concerns[k].raised = true;

    const r = devCommand(G, { type: 'mitigate', concern: k, mitigation: 'nope', on: true });

    expect(r.ok).toBe(false);
    expect(r.why).toContain(`no mitigation 'nope'`);
    expect(r.why).toContain(first);
    expect(G.s.consent.concerns[k].answered).toEqual([]);
    expect(devCommand(G, { type: 'mitigate', concern: k, mitigation: first, on: true }).ok).toBe(true);
    expect(G.s.consent.concerns[k].answered).toEqual([first]);
  });

  it('runs the lidar to a record of 12 or 24 months, and a second year after a first', () => {
    for (const months of [5, 13, 100]) {
      const G = developing();

      expect(devCommand(G, { type: 'survey', kind: 'lidar', months, cluster: -1 })).toEqual({
        ok: false,
        why: `the lidar records 12 or 24 months (the record it ends with), not ${months}`,
      });
      expect(G.s.campaigns).toHaveLength(0);
    }

    const G = developing();

    expect(devCommand(G, { type: 'survey', kind: 'lidar', months: 12, cluster: -1 }).ok).toBe(true);
    const first = G.s.campaigns.find((c) => c.kind === 'lidar');

    expect(first?.months).toBe(12);

    // (the first year done: a second is 24 months' record, 12 more)
    if (first) first.done = first.months;
    G.s.known.lidar = 12;
    expect(devCommand(G, { type: 'survey', kind: 'lidar', months: 12, cluster: -1 })).toEqual({
      ok: false,
      why: 'the lidar has 12 months in hand: 24 for a second year',
    });
    expect(devCommand(G, { type: 'survey', kind: 'lidar', months: 24, cluster: -1 }).ok).toBe(true);
    expect(G.s.campaigns.at(-1)?.months).toBe(12);
  });

  it('says development is over to a package or the grid after Go, and the lease first before it', () => {
    const G = careful(7, 'kindest', 2).G;

    expect(G.s.stage).toBe('fid');
    expect(devCommand(G, { type: 'fid', choice: 'go', pkg: null }).ok).toBe(true);

    const over = 'FID said Go: session.handover takes the farm to construction';

    for (const action of ['fix', 'reserve', 'release'] as const)
      expect(devCommand(G, { type: 'package', id: 'turbines', action })).toEqual({ ok: false, why: over });
    expect(devCommand(G, { type: 'grid' })).toEqual({ ok: false, why: over });

    const L = newDevelop(coreContent(), 7);

    expect(devCommand(L, { type: 'grid' })).toEqual({ ok: false, why: 'bid for the zone first' });
    expect(devCommand(L, { type: 'package', id: 'turbines', action: 'reserve' })).toEqual({
      ok: false,
      why: 'bid for the zone first',
    });
  });
});
