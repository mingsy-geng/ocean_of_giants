// The Drawing Board: the zone is the same sea for the same seed; the
// edits do what they say; the board flags what it must; every trade in the design's table moves the ledger's numbers
// the right way; and no design maxes the compass.
import { describe, expect, it } from 'vitest';
import { coreContent } from '../../helpers/content';
import {
  CONCERN_IDS,
  addGiveBack,
  addRow,
  addString,
  addTurbine,
  allKnown,
  autoDraft,
  autoExport,
  autoStrings,
  emptyDesign,
  emptyKnown,
  fillArea,
  freeEnergy,
  groundOdds,
  inLane,
  issues,
  ledger,
  makeZone,
  moveTurbine,
  removeGiveBack,
  removeString,
  removeTurbines,
  setExport,
  setModel,
  setRing,
  turbineModel,
  wakeYear,
  windRose,
  type Design,
  type Known,
  type LedgerTerms,
} from '../../../src/game/owf/develop';

const C = coreContent(),
  D = C.develop,
  zone = makeZone(D, 7),
  rose = windRose(C);

const terms = (): LedgerTerms => ({
  prices: {
    turbines: { factor: 1, fixed: false },
    foundations: { factor: 1, fixed: false },
    cables: { factor: 1, fixed: false },
    substation: { factor: 1, fixed: false },
    vessels: { factor: 1, fixed: false },
  },
  rate: 0.04,
  sunk: 0,
  mitigation: {
    capex: 0,
    opex: 0,
    yield: 0,
    harmony: 0,
    answered: { fishing: 0, view: 0, kittiwake: 0, porpoise: 0, shipping: 0, radar: 0 },
  },
  cfdYears: 20,
  gearingAdj: 0,
  uxoLoud: false,
});

const L = (d: Design, known: Known = allKnown(zone), hindsight = false) =>
  ledger({ D, zone, rose, known, terms: terms(), seed: 7, hindsight }, d);

/** A 6 x 6 grid of 15 MW turbines at `sp` rotors, centred at (cx, cz), strung by the Chief Engineer. */
function gridDesign(sp: number, cx = 0, cz = 0, model = 't15', rings = false): Design {
  let d = setModel(D, emptyDesign(D), model);

  const m = D.turbines.find((t) => t.id === model)!,
    s = sp * m.D;

  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 6; j++) d = addTurbine(zone, d, { x: cx + (i - 2.5) * s, z: cz + (j - 2.5) * s * 0.8 });
  d = { ...d, oss: { x: cx + 100, z: cz + 80 } };
  d = autoStrings(D, d, rings);

  return { ...d, exportVia: autoExport(D, d) };
}

describe('the zone', () => {
  it('is the same sea for the same seed, and another for another', () => {
    const a = makeZone(D, 7),
      b = makeZone(D, 7),
      c = makeZone(D, 8);

    expect(a.ground).toEqual(b.ground);
    expect(a.windErr).toBe(b.windErr);
    expect(c.ground).not.toEqual(a.ground);
  });

  it('holds every kind of ground near its share, plausible depths, contacts and the lane', () => {
    const share = (k: string) => zone.ground.filter((g) => g === k).length / zone.ground.length;

    expect(share('sand')).toBeGreaterThan(0.3);
    expect(share('boulders') + share('rock')).toBeGreaterThan(0.03);
    expect(Math.min(...zone.depth)).toBeGreaterThan(20);
    expect(Math.max(...zone.depth)).toBeLessThan(70);
    expect(zone.contacts.length).toBe(D.zone.contacts.clusters);
    expect(inLane(zone, { x: 7000, z: -3400 })).toBe(true);
    expect(inLane(zone, { x: -6000, z: 5000 })).toBe(false);
  });
});

describe('the wind', () => {
  it('is a rose that sums to one, and a turbine makes a believable year', () => {
    expect(rose.sectors.reduce((a, s) => a + s.share, 0)).toBeCloseTo(1, 6);

    const T = turbineModel(D.turbines[1], 150),
      cf = freeEnergy(T, rose, 1) / 8766 / 15;

    expect(cf).toBeGreaterThan(0.5);
    expect(cf).toBeLessThan(0.7);
    // a taller hub meets more wind
    expect(freeEnergy(turbineModel(D.turbines[1], 170), rose, 1)).toBeGreaterThan(freeEnergy(T, rose, 1));
  });

  it('loses more to wakes the tighter the farm', () => {
    const T = turbineModel(D.turbines[1], 150),
      loss = (sp: number) => wakeYear(gridDesign(sp).turbines, T, rose).loss;

    expect(loss(5)).toBeGreaterThan(loss(7));
    expect(loss(7)).toBeGreaterThan(loss(9));
    expect(loss(7)).toBeGreaterThan(0.05);
    expect(loss(7)).toBeLessThan(0.2);
  });
});

describe('the edits', () => {
  it('place, row, fill, move and remove turbines, inside the zone only', () => {
    let d = emptyDesign(D);
    d = addTurbine(zone, d, { x: 0, z: 0 });
    d = addTurbine(zone, d, { x: 99000, z: 0 });
    expect(d.turbines.length).toBe(1);
    d = addRow(zone, d, { x: -5000, z: -3000 }, { x: 5000, z: -3000 }, 2000);
    expect(d.turbines.length).toBe(1 + 6);
    d = fillArea(zone, d, { x: -6000, z: 2000 }, { x: -2000, z: 5000 }, 1500, 1500, true);
    expect(d.turbines.length).toBeGreaterThan(10);
    const id = d.turbines[0].id;
    d = moveTurbine(zone, d, id, { x: 100, z: 100 });
    expect(d.turbines[0].x).toBe(100);
    expect(moveTurbine(zone, d, id, { x: 1e6, z: 0 }).turbines[0].x).toBe(100);
    d = addString(d, [d.turbines[0].id, d.turbines[1].id]);
    d = removeTurbines(d, [d.turbines[0].id]);
    expect(d.strings[0].ids.length).toBe(1);
  });

  it('string, ring, unstring, route the export and give back', () => {
    let d = gridDesign(7);
    const [a, b] = d.strings;
    d = setRing(d, a.id, b.id);
    expect(d.strings[0].ringTo).toBe(b.id);
    d = removeString(d, b.id);
    expect(d.strings.find((s) => s.id === a.id)?.ringTo).toBeNull();
    d = setExport(d, [{ x: 0, z: 10000 }]);
    expect(d.exportVia.length).toBe(1);
    d = addGiveBack(d, 'fishing', { x: 0, z: -6000 }, { x: 0, z: 6000 }, 500);
    expect(d.giveBack.length).toBe(1);
    expect(removeGiveBack(d, d.giveBack[0].id).giveBack.length).toBe(0);
  });

  it('flags what FID will not take: over capacity, an overloaded string, crossings, loose and crowded turbines, a blocked corridor', () => {
    let d = gridDesign(7);
    expect(issues(D, d)).toEqual([]);
    d = addTurbine(zone, d, { x: 7500, z: 5500 });
    const kinds = issues(D, d).map((i) => i.kind);
    expect(kinds).toContain('capacity');
    expect(kinds).toContain('unstrung');
    d = addString(
      d,
      d.turbines.slice(0, 7).map((t) => t.id),
    );
    expect(issues(D, d).map((i) => i.kind)).toContain('over');

    const near = addTurbine(zone, gridDesign(7), {
      x: gridDesign(7).turbines[0].x + 100,
      z: gridDesign(7).turbines[0].z,
    });

    expect(issues(D, near).map((i) => i.kind)).toContain('close');
    const t = d.turbines[10];
    const blocked = addGiveBack(gridDesign(7), 'fishing', { x: t.x, z: -6000 }, { x: t.x, z: 6000 }, 300);
    expect(issues(D, blocked).map((i) => i.kind)).toContain('corridor');
    // two strings that cross
    let x = setModel(D, emptyDesign(D), 't15');
    x = { ...x, oss: { x: 0, z: 0 } };

    for (const p of [
      { x: -3000, z: -3000 },
      { x: 3000, z: 3000 },
      { x: 3000, z: -3000 },
      { x: -3000, z: 3000 },
    ])
      x = addTurbine(zone, x, p);
    x = addString(x, [x.turbines[0].id, x.turbines[1].id]);
    x = addString(x, [x.turbines[2].id, x.turbines[3].id]);
    expect(issues(D, x).map((i) => i.kind)).toContain('cross');
  });
});

describe('every trade moves the numbers the right way', () => {
  it('tight spacing: more turbines fit closer, shorter cables, more wake, a lower P90, less sea taken', () => {
    const tight = L(gridDesign(5)),
      wide = L(gridDesign(9));

    expect(tight.energy.wake).toBeGreaterThan(wide.energy.wake);
    expect(tight.arrayKm).toBeLessThan(wide.arrayKm);
    expect(tight.energy.p90 / tight.energy.p50).toBeLessThan(wide.energy.p90 / wide.energy.p50);
    expect(tight.capex.lines.array).toBeLessThan(wide.capex.lines.array);
  });

  it('fewer, bigger turbines: fewer foundations and collisions, an unproven model widens the bands', () => {
    const d15 = gridDesign(7.5);
    let d18 = setModel(D, emptyDesign(D), 't18');

    for (const t of d15.turbines.slice(0, 30)) d18 = addTurbine(zone, d18, t);
    d18 = { ...autoStrings(D, { ...d18, oss: d15.oss }, false) };
    d18 = { ...d18, exportVia: d15.exportVia };

    const a = L(d15),
      b = L(d18);

    expect(b.n).toBeLessThan(a.n);
    expect(b.env.collisions).toBeLessThan(a.env.collisions);
    expect(b.energy.sd).toBeGreaterThan(a.energy.sd);
    expect(b.capex.contingency / b.capex.total).toBeGreaterThan(a.capex.contingency / a.capex.total);
    expect(b.tip).toBeGreaterThan(a.tip);
  });

  it('a higher hub: dearer, a little more energy, fewer collisions', () => {
    const lo = gridDesign(7),
      hi = setModel(D, lo, 't15', 160);

    const a = L(lo),
      b = L(hi);

    expect(b.capex.lines.turbines).toBeGreaterThan(a.capex.lines.turbines);
    expect(b.energy.p50).toBeGreaterThan(a.energy.p50);
    expect(b.env.collisions).toBeLessThan(a.env.collisions);
  });

  it('nearer the shore: a shorter export, but seen from St Ives', () => {
    const near = L(gridDesign(6, 0, 3500)),
      far = L(gridDesign(6, 0, -3500));

    expect(near.exportKm).toBeLessThan(far.exportKm);
    expect(near.env.seen.stives.strong).toBeGreaterThan(far.env.seen.stives.strong);
  });

  it('rings: more cable and switchgear, a cable fault loses less', () => {
    const radial = L(gridDesign(7, 0, 0, 't15', false)),
      ring = L(gridDesign(7, 0, 0, 't15', true));

    expect(ring.rings).toBeGreaterThan(0);
    expect(ring.capex.lines.array).toBeGreaterThan(radial.capex.lines.array);
    expect(ring.energy.avail).toBeGreaterThan(radial.energy.avail);
    expect(ring.compass.resilience).toBeGreaterThan(radial.compass.resilience);
  });

  it('the export through the reef is shorter but takes habitat', () => {
    const d = gridDesign(7),
      round = L(d),
      through = L(setExport(d, []));

    expect(d.exportVia.length).toBeGreaterThan(0);
    expect(through.exportKm).toBeLessThan(round.exportKm);
    expect(through.env.habitat).toBeGreaterThan(round.env.habitat);
  });

  it('a fishing corridor gives grounds back and wins Harmony', () => {
    const d = gridDesign(7, -1500, 0),
      xs = d.turbines.map((t) => t.x).sort((a, b) => a - b),
      gapX = (xs[17] + xs[18]) / 2,
      cleared = removeTurbines(
        d,
        d.turbines.filter((t) => Math.abs(t.x - gapX) < 700).map((t) => t.id),
      );

    const lane = addGiveBack(cleared, 'fishing', { x: gapX, z: -7000 }, { x: gapX, z: 7000 }, 600);

    const a = L(cleared),
      b = L(lane);

    expect(b.env.fishing).toBeLessThan(a.env.fishing);
    expect(b.harmony).toBeGreaterThan(a.harmony);
  });

  it('turbines in the lane and the radar raise their concerns', () => {
    const inside = L(gridDesign(6, 4500, -3000)),
      west = L(gridDesign(6, -4500, 2000));

    expect(inside.env.lane).toBeGreaterThan(0);
    expect(inside.concerns.shipping).toBeGreaterThan(0);
    expect(west.env.radar).toBeGreaterThan(0);
    expect(west.concerns.radar).toBeGreaterThan(0);
  });

  it('knowledge narrows the bands: the lidar lifts the P90, CPTs close the ground, the fog leaves it open', () => {
    const d = gridDesign(7),
      fog = emptyKnown(zone),
      lidar: Known = { ...fog, lidar: 24 },
      cpts: Known = { ...allKnown(zone), cpts: d.turbines.map((t) => ({ x: t.x, z: t.z })) };

    const a = L(d, fog),
      b = L(d, lidar),
      c = L(d, cpts);

    expect(b.energy.p90 / b.energy.p50).toBeGreaterThan(a.energy.p90 / a.energy.p50);
    expect(c.capex.contingency).toBeLessThan(a.capex.contingency);
    expect(c.turbines.every((t) => t.known)).toBe(true);
    expect(a.turbines.some((t) => t.known)).toBe(false);
    // a CPT is a point: move the turbine and its ground is unknown again
    expect(groundOdds(D, zone, cpts, d.turbines[0], false).size).toBe(1);
    expect(
      groundOdds(D, zone, { ...cpts, geo: fog.geo }, { x: d.turbines[0].x + 200, z: d.turbines[0].z }, false).size,
    ).toBeGreaterThan(1);
  });

  it('every number keeps its causes for "Why?"', () => {
    const l = L(gridDesign(7));

    for (const k of ['p50', 'p90', 'capex', 'floor', 'lcoe', 'collisions', 'fishing'] as const)
      expect(l.why[k].length).toBeGreaterThan(0);
    const capexSum = l.why.capex.reduce((a, c) => a + c.value, 0);
    expect(capexSum).toBeCloseTo((l.capex.total + l.capex.contingency) / 1e6, 0);
    expect(CONCERN_IDS.every((k) => l.concerns[k] >= 0 && l.concerns[k] <= 3)).toBe(true);
  });
});

describe('the compass', () => {
  it('no design maxes all four: the goals pull apart', () => {
    const designs = [
      ...(['cheapest', 'energy', 'kindest'] as const).map((g) => autoDraft(D, zone, g)),
      gridDesign(5),
      gridDesign(9),
      gridDesign(7, 0, -3500, 't15', true),
      setModel(D, gridDesign(8, 0, -3000, 't15', true), 't15', 170),
    ];

    for (const d of designs) {
      const c = L(d, allKnown(zone), true).compass;
      expect(Math.min(c.yield, c.value, c.resilience, c.harmony)).toBeLessThan(85);
    }

    // and the goals really differ: the cheapest is the best value, the kindest the best Harmony
    const [cheap, , kind] = designs.slice(0, 3).map((d) => L(d, allKnown(zone), true));
    expect(cheap.compass.value).toBeGreaterThan(kind.compass.value - 15);
    expect(kind.harmony).toBeGreaterThan(cheap.harmony);
    expect(kind.env.collisions).toBeLessThan(cheap.env.collisions);
  });
});
