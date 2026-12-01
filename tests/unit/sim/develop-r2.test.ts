// The develop sim's finer rules: the FID board freezes the
// design and checks readiness again at GO; a package is renegotiated once, and its month brings no new business; a
// summer of ours that passes unused loses its deposit and the yard books on; a year's lidar ends with the first
// year's news only; one ring a far end; a corridor counts only in the lease; the build pack is read checked; the EPCI
// wrap stays with the construction.
import { describe, expect, it } from 'vitest';
import { careful } from '../../helpers/develop';
import { coreContent } from '../../helpers/content';
import {
  addGiveBack,
  AUTO_GOALS,
  autoDraft,
  autoStrings,
  buildPack,
  calendarOf,
  clipToZone,
  devCommand,
  devSpent,
  emptyDesign,
  isReady,
  ledgerOf,
  newDevelop,
  nextMonth,
  packScenario,
  segmentsCross,
  totalSpent,
  readBuildPack,
  setRing,
  type Design,
} from '../../../src/game/owf/develop';
import { fromJSON } from '../../../src/kernel';
import { readFileSync } from 'node:fs';

const atFid = () => {
  const G = careful(7, 'kindest', 2).G;

  expect(G.s.stage).toBe('fid');

  return G;
};

describe('the FID board', () => {
  it('freezes the design: no drawing and no blueprint loaded until it is delayed', () => {
    const G = atFid(),
      d = G.s.design;

    expect(devCommand(G, { type: 'design', design: emptyDesign(G.D) }).ok).toBe(false);
    G.s.blueprints.push({ name: 'other', design: emptyDesign(G.D) });
    expect(devCommand(G, { type: 'blueprint', op: 'load', name: '', i: G.s.blueprints.length - 1 }).ok).toBe(false);
    expect(G.s.design).toBe(d);

    expect(devCommand(G, { type: 'fid', choice: 'delay', pkg: null }).ok).toBe(true);
    expect(devCommand(G, { type: 'design', design: emptyDesign(G.D) }).ok).toBe(true);
  });

  it('lets no package or summer go, and GO checks the readiness again', () => {
    const G = atFid(),
      mine = G.s.slots.find((x) => x.holder === 'you');

    expect(devCommand(G, { type: 'package', id: 'turbines', action: 'release' }).ok).toBe(false);
    expect(mine && devCommand(G, { type: 'slot', year: mine.year, on: false }).ok).toBe(false);

    // (a summer that passes at the board: not ready, and GO says so)
    for (const x of G.s.slots) if (x.holder === 'you') x.year = calendarOf(G.D, G.s.month).year;
    expect(isReady(G)).toBe(false);
    expect(devCommand(G, { type: 'fid', choice: 'go', pkg: null }).ok).toBe(false);
    expect(G.s.stage).toBe('fid');
  });

  it('renegotiates a package once, and its month leaves the board no new business', () => {
    const G = atFid(),
      before = G.s.agenda.length;

    expect(devCommand(G, { type: 'fid', choice: 'renegotiate', pkg: 'turbines' }).ok).toBe(true);
    expect(G.s.agenda.length).toBe(before);
    expect(devCommand(G, { type: 'fid', choice: 'renegotiate', pkg: 'turbines' }).ok).toBe(false);
    expect(devCommand(G, { type: 'fid', choice: 'renegotiate', pkg: 'cables' }).ok).toBe(true);
  });
});

describe('the jack-up’s summers', () => {
  it('a summer of ours that passes unused loses its deposit; the yard books eight summers ahead', () => {
    const G = newDevelop(coreContent(), 7);

    G.s.stage = 'develop';
    const year = G.s.slots[0].year;

    expect(devCommand(G, { type: 'slot', year, on: true }).ok).toBe(true);
    expect(G.s.spent.deposits).toBe(9e6);

    while (calendarOf(G.D, G.s.month).year <= year) nextMonth(G);

    expect(G.s.spent.deposits).toBe(0);
    expect(G.s.spent.forfeited).toBe(9e6);
    expect(G.s.slots.find((x) => x.year === year)?.lapsed).toBe(true);
    expect(Math.max(...G.s.slots.map((x) => x.year))).toBeGreaterThanOrEqual(calendarOf(G.D, G.s.month).year + 8);
  });
});

describe('a year of lidar', () => {
  it('ends with the first year’s news, which offers a second year of 12 months', () => {
    const G = newDevelop(coreContent(), 7);

    G.s.stage = 'develop';
    expect(devCommand(G, { type: 'survey', kind: 'lidar', months: 12, cluster: -1 }).ok).toBe(true);

    for (let i = 0; i < 12; i++) nextMonth(G);

    const titles = G.s.agenda.map((a) => a.title);

    expect(titles).toContain('The lidar’s first year'.replace('’', "'"));
    expect(titles).not.toContain('The lidar has its two years');
    const second = G.s.agenda.flatMap((a) => a.choices).find((c) => c.id === 'second');

    // (`months` is the record's total: a second year takes it to 24, and runs 12 months)
    expect(second?.cmd).toMatchObject({ type: 'survey', kind: 'lidar', months: 24 });

    if (second?.cmd?.type !== 'survey') throw new Error('no second year offered');
    const spent = G.s.spent.surveys;

    expect(devCommand(G, second.cmd).ok).toBe(true);
    expect(G.s.campaigns.at(-1)?.months).toBe(12);
    expect(G.s.spent.surveys).toBe(spent); // (the buoy stays moored: no second mooring)
  });
});

describe('the drawing', () => {
  const G = newDevelop(coreContent(), 7),
    d = { ...autoDraft(G.D, G.zone, 'kindest'), giveBack: [] };

  it('closes one ring a far end', () => {
    const [a, b, c] = d.strings.map((s) => s.id);

    const r = setRing(setRing(d, a, b), c, b);

    expect(r.strings.find((s) => s.id === c)?.ringTo).toBe(b);
    expect(r.strings.find((s) => s.id === a)?.ringTo).toBeNull();
    expect(setRing(d, a, a)).toBe(d);
  });

  it('counts a corridor only where it is given back, in the lease', () => {
    const L = (x: Design) => ledgerOf({ ...G, s: { ...G.s, design: x } }).harmony,
      far = G.zone.def.half_w * 3;

    const inside = addGiveBack(d, 'fishing', { x: -1000, z: 0 }, { x: 1000, z: 0 }, 600),
      outside = addGiveBack(d, 'fishing', { x: far, z: far }, { x: far + 2000, z: far }, 600);

    expect(L(inside)).toBeGreaterThan(L(d));
    expect(L(outside)).toBe(L(d));
  });
});

describe('the build pack', () => {
  it('reads every shipped farm, and no pack with a field missing', () => {
    for (const id of ['harmony', 'tight', 'windward']) {
      const v = fromJSON(readFileSync(`public/data/farms/${id}.json`, 'utf8'));

      expect(readBuildPack(v), id).not.toBeNull();
    }

    const pack = buildPack(atFid());

    expect(readBuildPack(fromJSON(JSON.stringify(pack)))).not.toBeNull();
    expect(readBuildPack(fromJSON(JSON.stringify({ ...pack, oss: null })))).toBeNull();
    expect(
      readBuildPack(fromJSON(JSON.stringify({ v: 1, turbines: [], strings: [], oss: { x: 0, z: 0 } }))),
    ).toBeNull();
  });

  it('keeps the EPCI wrap for the construction: the operating year charters at its own rates', () => {
    const C = coreContent(),
      pack = { ...buildPack(atFid()), epci: true };

    expect(packScenario(C, pack, 'build').contract?.epci).toBe(true);
    expect(packScenario(C, pack, 'check').contract?.epci).toBe(false);
  });

  // the revenue settled once; a partner's price is not development spend
  describe('the revenue and the budget', () => {
    it('shuts the CfD round when a PPA is signed, and refuses a bid after', () => {
      const G = newDevelop(coreContent(), 7);

      G.s.stage = 'develop';
      G.s.cfd.open = G.s.month;
      expect(devCommand(G, { type: 'ppa' }).ok).toBe(true);
      expect(G.s.cfd.open).toBeNull();
      expect(devCommand(G, { type: 'cfdBid', strike: 60 }).ok).toBe(false);
      expect(G.s.cfd.ppa).toBe(true);
    });

    it('counts development spend without the fee, the deposits or a partner', () => {
      const G = newDevelop(coreContent(), 7),
        s = G.s;

      s.spent.partner = 5e6;
      expect(devSpent(s)).toBe(totalSpent(s) - s.spent.fee - s.spent.deposits - 5e6);
    });
  });
});

// the Chief Engineer's strings never cross themselves
describe('auto strings', () => {
  it('lays each string without a link crossing another of the same string', () => {
    const G = newDevelop(coreContent(), 7);

    for (const goal of AUTO_GOALS)
      for (const seed of [1, 2, 3, 4, 5]) {
        const base = autoDraft(G.D, G.zone, goal),
          // (the turbines shuffled about a little: the strings re-laid round them)
          d = autoStrings(
            G.D,
            {
              ...base,
              turbines: base.turbines.map((t, i) => ({
                ...t,
                x: t.x + ((i * 7919 * seed) % 600) - 300,
                z: t.z + ((i * 104729 * seed) % 600) - 300,
              })),
            },
            false,
          ),
          at = new Map(d.turbines.map((t) => [t.id, t]));

        for (const s of d.strings) {
          const pts = [d.oss, ...s.ids.map((id) => at.get(id) ?? d.oss)];

          for (let i = 0; i + 1 < pts.length; i++)
            for (let j = i + 2; j + 1 < pts.length; j++)
              expect(segmentsCross(pts[i], pts[i + 1], pts[j], pts[j + 1]), `${goal} ${seed} ${s.id}`).toBe(false);
        }
      }
  });
});

// bids are prices, and a corridor is the lease's to give
describe('bids and corridors', () => {
  it('refuses a strike that is no price, and a lease bid past all reason', () => {
    const G = newDevelop(coreContent(), 7);

    for (const fee of [1e306, Infinity, Number.NaN]) expect(devCommand(G, { type: 'leaseBid', fee }).ok).toBe(false);
    G.s.stage = 'develop';
    G.s.cfd.open = G.s.month;

    for (const strike of [-5, 0, Infinity, Number.NaN])
      expect(devCommand(G, { type: 'cfdBid', strike }).ok, String(strike)).toBe(false);
  });

  it('cuts a corridor to the lease, and finds none wholly outside it', () => {
    const G = newDevelop(coreContent(), 7),
      w = G.zone.def.half_w,
      h = G.zone.def.half_h;

    expect(clipToZone(G.zone, { x: -2 * w, z: 0 }, { x: 2 * w, z: 0 })).toEqual([
      { x: -w, z: 0 },
      { x: w, z: 0 },
    ]);
    expect(clipToZone(G.zone, { x: 2 * w, z: 0 }, { x: 3 * w, z: h })).toBeNull();
    expect(clipToZone(G.zone, { x: 0, z: 0 }, { x: 10, z: 10 })).toEqual([
      { x: 0, z: 0 },
      { x: 10, z: 10 },
    ]);
  });
});
