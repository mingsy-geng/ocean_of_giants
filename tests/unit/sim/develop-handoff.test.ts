// The handoff: FID's build pack becomes a scenario, and the 3D game builds the
// player's own layout (and, for the 3D check, runs it finished), with each string's cables back to the OSS.
import { describe, expect, it } from 'vitest';
import { freshContent } from '../../helpers/content';
import { careful } from '../../helpers/develop';
import { createSim } from '../../../src/game/owf/session/create';
import { CABLE, SITE } from '../../../src/libs/maritime/components';
import {
  addPackScenarios,
  buildPack,
  CABLE_SEASON,
  devCommand,
  PACK_SCENARIOS,
  type BuildPack,
} from '../../../src/game/owf/develop';
import { driveFactor, handOver, handedOver, packConditions, slotFactor } from '../../../src/game/owf/construct/pack';
import { turbineSites } from '../../../src/game/owf/queries';
import { crewByRole } from '../../../src/libs/maritime/jobs/engine';
import type { GroundKind } from '../../../src/game/owf/content';

describe('the build pack', () => {
  it('builds the player’s layout in the construction campaign and the 3D check', () => {
    const r = careful(7, 'kindest', 2),
      G = r.G;

    devCommand(G, { type: 'fid', choice: 'go', pkg: null });

    const pack = buildPack(G),
      content = freshContent();

    addPackScenarios(content, pack);

    for (const id of Object.values(PACK_SCENARIOS)) {
      const g = createSim({ content, scenario: id, seed: 7 }),
        S = g.store;

      const sites = S.all(SITE).filter((s) => !s.station),
        cables = S.all(CABLE).filter((c) => !c.export);

      expect(sites.length).toBe(pack.turbines.length);
      expect(cables.length).toBe(pack.turbines.length);

      // the layout is the pack's, scaled (and, if it would crowd the island, moved off it whole)
      const t0 = pack.turbines[0],
        t1 = pack.turbines.at(-1)!,
        s0 = S.req(t0.id, SITE),
        s1 = S.req(t1.id, SITE),
        k = content.ballpark.farm.spacing_m_visual / content.ballpark.farm.spacing_m_real,
        isl = g.map.def.island;

      expect(s1.x - s0.x).toBeCloseTo((t1.x - t0.x) * k, -1);
      expect(s1.z - s0.z).toBeCloseTo((t1.z - t0.z) * k, -1);
      expect(Math.min(...sites.map((x) => Math.hypot(x.x - isl.x, x.z - isl.z) - isl.r))).toBeGreaterThan(770);
      expect(s0.jacket ?? false).toBe(t0.jacket);

      // every string's first cable goes to the OSS
      for (const st of pack.strings) expect(S.req(st.ids[0], SITE).cable).toBe(`${st.ids[0]}>oss`);
      g.advance(6);
      expect(g.t).toBeGreaterThan(5.9);
    }
  });
});

/** A small pack of the careful run's design: six turbines, on the ground and under the conditions the test sets. */
let fidPack: BuildPack | null = null;

/** The careful run's build pack at FID (played once: every test starts from it). */
function packAtFid(): BuildPack {
  if (!fidPack) {
    const G = careful(7, 'kindest', 2).G;

    devCommand(G, { type: 'fid', choice: 'go', pkg: null });
    fidPack = buildPack(G);
  }

  return fidPack;
}

function smallPack(o: { ground: GroundKind; cpt: boolean; curtain: boolean; cableSeason: boolean }): BuildPack {
  const full = packAtFid(),
    s = full.strings[0],
    keep = new Set([...s.ids, ...full.strings[1].ids].slice(0, 6));

  return {
    ...full,
    turbines: full.turbines.filter((t) => keep.has(t.id)).map((t) => ({ ...t, ground: o.ground, surveyed: o.cpt })),
    strings: full.strings.flatMap((x) => {
      const ids = x.ids.filter((i) => keep.has(i));

      return ids.length ? [{ ...x, ids, ringTo: null }] : [];
    }),
    curtain: o.curtain,
    cableSeason: o.cableSeason,
  };
}

describe('Construct follows the build pack', () => {
  it('builds the pack’s turbine: its curves, its rating, its model', () => {
    const pack = smallPack({ ground: 'sand', cpt: true, curtain: false, cableSeason: false }),
      content = freshContent();

    addPackScenarios(content, pack);

    const g = createSim({ content, scenario: PACK_SCENARIOS.build, seed: 7 }),
      T = g.wakeOpts.turbine!;

    expect(pack.model.rated).toBe(18);
    expect(T.rated).toBe(18);
    expect(T.D).toBe(260);
    expect(T.hub).toBe(pack.model.hub);
    expect(g.scenario.turbine?.model).toBe('turbine-18mw');
    // the strike won pays in the operating year
    expect(content.operations.contract.strike_eur).toBeCloseTo(pack.strike, 2);
  });

  it('drives longer in hard ground, and a pile refuses where no CPT looked', () => {
    const content = freshContent(),
      blind = smallPack({ ground: 'rock', cpt: false, curtain: false, cableSeason: false });

    addPackScenarios(content, blind);

    const g = createSim({ content, scenario: PACK_SCENARIOS.build, seed: 7 }),
      sites = turbineSites(g);

    expect(sites.every((s) => s.ground === 'rock' && !s.cpt)).toBe(true);
    expect(driveFactor(g, sites[0])).toBeGreaterThan(2);
    expect(sites.some((s) => s.refusal)).toBe(true);

    // the same pack with every CPT pushed: no refusals
    const seen = freshContent();

    addPackScenarios(seen, smallPack({ ground: 'rock', cpt: true, curtain: false, cableSeason: false }));
    expect(
      turbineSites(createSim({ content: seen, scenario: PACK_SCENARIOS.build, seed: 7 })).some((s) => s.refusal),
    ).toBe(false);
  });

  it('keeps the consent’s conditions: the curtain on every pile, no cable in the fishers’ season', () => {
    const content = freshContent();

    addPackScenarios(content, smallPack({ ground: 'sand', cpt: true, curtain: true, cableSeason: true }));
    expect(content.scenarios[PACK_SCENARIOS.build].consent?.cableBlock).toEqual(CABLE_SEASON);
    // the season's window brought to the campaign's first days, so the test needn't sail ninety days to it
    const sc = content.scenarios[PACK_SCENARIOS.build];

    content.scenarios[PACK_SCENARIOS.build] = { ...sc, consent: { ...sc.consent!, cableBlock: [2, 3] } };

    const g = createSim({ content, scenario: PACK_SCENARIOS.build, seed: 7 }),
      fiv = crewByRole(g, 'fiv')!;

    const r = g.commands.dispatch('setPackage', { crew: fiv.id, pkg: { curtain: 'none' }, toDefault: true });

    expect(r.ok).toBe(false);
    expect(r.why).toMatch(/consent requires/);
    expect(g.commands.dispatch('setPackage', { crew: fiv.id, pkg: { pam: false }, toDefault: true }).ok).toBe(true);
    expect(packConditions.cableSeason(g)).toBeNull();
    g.advance(24 * 1 + 1);
    expect(packConditions.cableSeason(g)).toMatch(/fishers/);
    g.advance(24 * 2);
    expect(packConditions.cableSeason(g)).toBeNull();
  });
});

describe('the deal in Construct', () => {
  it('lays the export along the player’s route, at its real length', () => {
    const pack = smallPack({ ground: 'sand', cpt: true, curtain: false, cableSeason: false }),
      content = freshContent();

    addPackScenarios(content, pack);

    const sc = content.scenarios[PACK_SCENARIOS.build],
      g = createSim({ content, scenario: PACK_SCENARIOS.build, seed: 7 }),
      exports = g.store.all(CABLE).filter((c) => c.export);

    expect(pack.exportRoute.length).toBeGreaterThan(2); // the route bends round the reef
    expect(sc.exportRoute?.via.length).toBe(pack.exportRoute.length - 2);
    expect(exports.reduce((a, c) => a + c.km, 0)).toBeCloseTo(sc.exportRoute!.km, 3);
    expect(exports.reduce((a, c) => a + c.pts.length, 0)).toBeGreaterThan(5); // the map's 5 points, and the bend
  });

  // the diorama shrinks the layout by one factor (1900 m
  // drawn as 420), so its array cables are scaled back by the same factor: each as long as on the Drawing Board
  it('lays the array cables at the lengths the player drew', () => {
    const pack = smallPack({ ground: 'sand', cpt: true, curtain: false, cableSeason: false }),
      content = freshContent();

    addPackScenarios(content, pack);

    const g = createSim({ content, scenario: PACK_SCENARIOS.build, seed: 7 }),
      at = new Map([...pack.turbines.map((t) => [t.id, t] as const), ['oss', pack.oss] as const]);

    const array = g.store.all(CABLE).filter((c) => !c.export);

    expect(array.length).toBeGreaterThan(0);

    for (const c of array) {
      const a = at.get(c.child ?? ''),
        b = at.get(c.parent ?? '');

      expect(a && b, c.id).toBeTruthy();

      if (a && b) expect(c.km, c.id).toBeCloseTo(Math.hypot(a.x - b.x, a.z - b.z) / 1000, 2);
    }
  });

  it('charges the EPCI wrap on every day rate, and the jack-up past her summer', () => {
    const multi = freshContent(),
      epci = freshContent(),
      p = smallPack({ ground: 'sand', cpt: true, curtain: false, cableSeason: false });

    addPackScenarios(multi, { ...p, epci: false });
    addPackScenarios(epci, { ...p, epci: true });

    const a = createSim({ content: multi, scenario: PACK_SCENARIOS.build, seed: 7 }),
      b = createSim({ content: epci, scenario: PACK_SCENARIOS.build, seed: 7 }),
      wa = crewByRole(a, 'wtiv')!,
      wb = crewByRole(b, 'wtiv')!;

    expect(wb.dayRate / wa.dayRate).toBeCloseTo(1 + epci.develop.construct.epci_premium, 6);
    expect(a.scenario.contract?.slotEnd).toBe(multi.develop.construct.slot_days);

    // her summer brought to the campaign's first day, so the test needn't sail five months to its end
    const sc = multi.scenarios[PACK_SCENARIOS.build];

    multi.scenarios[PACK_SCENARIOS.build] = { ...sc, contract: { ...sc.contract!, slotEnd: 1 } };
    const c = createSim({ content: multi, scenario: PACK_SCENARIOS.build, seed: 7 });

    expect(slotFactor(c, 'wtiv')).toBe(1);
    c.advance(24 + 1);
    expect(slotFactor(c, 'wtiv')).toBe(1 + multi.develop.construct.slot_overrun);
    expect(slotFactor(c, 'clv')).toBe(1);
  });

  it('hands each foundation over under multi-contract, not under EPCI', () => {
    const multi = freshContent(),
      epci = freshContent(),
      p = smallPack({ ground: 'sand', cpt: true, curtain: false, cableSeason: false });

    addPackScenarios(multi, { ...p, epci: false });
    addPackScenarios(epci, { ...p, epci: true });

    const a = createSim({ content: multi, scenario: PACK_SCENARIOS.build, seed: 7 }),
      b = createSim({ content: epci, scenario: PACK_SCENARIOS.build, seed: 7 }),
      sa = turbineSites(a)[0],
      sb = turbineSites(b)[0];

    handOver(a, sa);
    handOver(b, sb);
    expect(handedOver(a, sa)).toBe(false);
    expect(handedOver(b, sb)).toBe(true);
    a.advance(multi.develop.construct.interface_h + 0.5);
    expect(handedOver(a, sa)).toBe(true);
  });
});
