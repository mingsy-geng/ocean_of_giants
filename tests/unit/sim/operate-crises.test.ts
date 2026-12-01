// Operations: the crises and the year. An array cable's record from the build weighs which cable
// fails (the farm keeping the research's rate); a fault takes its string off, and the repair chain (locate, the
// spread, Spindle's joint and burial) brings it back; the export short caps every turbine; a lightning strike stops a
// turbine for its inspection (or it restarts blind); a storm sends Beacon in; the serial defect's bulletin inspects
// every turbine, derated until it is; the warranty card counts the OEM's availability and its damages; the survey
// finds the shallow cables and rocks them; the scenarios script their crises.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../../src/game/owf/session/create';
import { turbineSites, siteReq } from '../../../src/game/owf/construct/helpers';
import { finishOrder, orderOf, workOrders } from '../../../src/game/owf/operate/faults';
import { ops } from '../../../src/game/owf/operate/books';
import {
  cableFault,
  cableWeight,
  crisesOf,
  downstream,
  exportLost,
  gridOutage,
} from '../../../src/game/owf/operate/crises';
import { serialDefect, strike } from '../../../src/game/owf/operate/hazards';
import { warrantyCard } from '../../../src/game/owf/operate/warranty';
import { crisesReport, crisisLines, cablesView } from '../../../src/game/owf/operate/crisisviews';
import { farmStrip, opsNow, reportCard } from '../../../src/game/owf/operate/queries';
import { CABLE, CREW } from '../../../src/libs/maritime/components';
import { coreContent, freshContent } from '../../helpers/content';

const operate = (seed = 7, scenario = 'operate-year') => createSim({ content: coreContent(), scenario, seed });

type Game = ReturnType<typeof operate>;

const arrayCables = (g: Game) => g.store.all(CABLE).filter((c) => !c.export && c.child);

/** The array cable feeding the most turbines (a string's root). */
const rootCable = (g: Game) =>
  arrayCables(g).reduce((a, c) => (downstream(g, c.id).length > downstream(g, a.id).length ? c : a));

describe('the array cables', () => {
  it('each has a record from the build, weighing which fails; the farm keeps the research’s rate', () => {
    const g = operate(),
      C = crisesOf(g),
      rs = Object.values(C.cables);

    expect(rs).toHaveLength(arrayCables(g).length);
    expect(rs.length).toBeGreaterThan(30);
    expect(rs.some((r) => r.exposedDays > 5)).toBe(true);
    // (the weights' mean is the norm: a cable of the mean record fails at the farm's research rate)
    expect(rs.reduce((a, r) => a + cableWeight(g, r), 0) / rs.length).toBeCloseTo(C.norm, 9);

    const r = { ...rs[0], exposedDays: 0, layHs: 0.8, repaired: false, cover: 1.2, rocked: false };
    expect(cableWeight(g, { ...r, exposedDays: 10 })).toBeGreaterThan(cableWeight(g, r) * 1.4);
    expect(cableWeight(g, { ...r, layHs: 2 })).toBeGreaterThan(cableWeight(g, r));
    expect(cableWeight(g, { ...r, cover: 0.2 })).toBe(cableWeight(g, r) * 5);
    expect(cableWeight(g, { ...r, rocked: true })).toBeCloseTo(cableWeight(g, r) * 0.2, 9);
  });

  it('a fault takes its whole string off, and the repair chain brings it back', () => {
    const g = operate(7, 'operate-summer'),
      c = rootCable(g),
      sites = downstream(g, c.id);

    g.advance(1);
    const R = cableFault(g, c.id);

    expect(sites.length).toBeGreaterThan(1);
    expect(R.sites).toEqual(sites);
    expect(R).toMatchObject({ stage: 'locate', mode: 'own' });
    g.advance(0.5);

    for (const id of sites) expect(siteReq(g, id)).toMatchObject({ run: false });
    expect(farmStrip(g).filter((t) => t.state === 'cable').length).toBe(
      sites.filter((id) => !siteReq(g, id).fault).length,
    );
    expect(crisisLines(g).some((x) => x.key === R.id && x.tone === 'bad')).toBe(true);

    // (located, then our spread: Spindle out on charter)
    for (let d = 0; d < 20 && R.stage !== 'sea'; d++) g.advance(24);
    expect(R.stage).toBe('sea');
    expect(g.store.get('clv', CREW)?.onHire).toBe(true);

    // (her joint and burial in a window: the cable live, the string back)
    for (let d = 0; d < 60 && crisesOf(g).repairs.length; d++) g.advance(24);
    expect(crisesOf(g).repairs).toHaveLength(0);
    expect(g.store.req(c.id, CABLE)).toMatchObject({ state: 'buried', live: true });
    expect(sites.every((id) => siteReq(g, id).stopped !== 'cable')).toBe(true);
    expect(crisesOf(g).cables[c.id].repaired).toBe(true);
    expect(ops(g).byClass.mwh.cable).toBeGreaterThan(0);
    expect(crisesOf(g).stats.repairCost).toBeGreaterThanOrEqual(
      g.content.operations.crises.cables.own.mobilisation_eur,
    );
  });

  it('the insurer’s spread is slower, and the deductible ours', () => {
    const g = operate(7, 'operate-summer');

    g.commands.dispatch('setDeskOrder', { key: 'cableOwn', value: false });

    const R = cableFault(g, rootCable(g).id),
      K = g.content.operations.crises.cables;

    expect(R.mode).toBe('insurance');
    expect(crisesOf(g).stats.repairCost).toBe(K.insurance.deductible_eur);

    for (let d = 0; d < 20 && R.stage === 'locate'; d++) g.advance(24);
    expect(R.stage).toBe('spread');
    expect(R.at - R.t).toBe(K.insurance.days * 24);
  });

  it('the survey sees each cable’s cover, and rocks the shallow', () => {
    const g = operate(7, 'operate-summer'),
      C = crisesOf(g);

    // (one cable worn shallow by the winter)
    const [id] = Object.keys(C.cables);
    C.cables[id].cover = 0.2;
    expect(g.commands.dispatch('setCampaign', { key: 'survey', value: true }).ok).toBe(true);

    for (let d = 0; d < 30 && C.survey.on; d++) g.advance(24);
    const V = cablesView(g);

    expect(V.survey.seen).toBe(V.total);
    expect(C.survey.on).toBe(false);
    expect(C.cables[id]).toMatchObject({ seen: 0.2, rocked: true });
    expect(V.survey.rocked).toBeGreaterThanOrEqual(1);
    expect(C.stats.surveyCost).toBeGreaterThan(0);
    expect(C.stats.rockCost).toBe(V.survey.rocked * g.content.operations.crises.cables.survey.rock_eur);
  });
});

describe('the export system', () => {
  it('an export circuit out caps the farm at half: every turbine turned down alike, the loss booked', () => {
    const g = operate(7, 'operate-winter');

    g.advance(2);
    gridOutage(g, 'export');
    expect(exportLost(g)).toBe(0.5);
    g.advance(24);

    const N = opsNow(g);

    expect(N.mw).toBeLessThanOrEqual(N.ratedMW * 0.5 + 1e-6);
    expect(ops(g).energy.grid).toBeGreaterThanOrEqual(0);
    expect(reportCard(g).waterfall.some((s) => s.key === 'grid')).toBe(true);
    expect(crisisLines(g).some((x) => x.text.startsWith('An export circuit'))).toBe(true);
    // (the OFTO's: its weeks, then a joint in a window)

    for (let d = 0; d < 120 && crisesOf(g).grid.length; d++) g.advance(24);
    expect(crisesOf(g).grid).toHaveLength(0);
    expect(exportLost(g)).toBe(0);
  });

  it('a transformer with a spare on the shelf is weeks; without, most of a year', () => {
    const g = operate(),
      W = g.content.operations.crises.transformer,
      spare = gridOutage(g, 'transformer');

    expect(spare.spare).toBe(false);
    expect(spare.at - spare.t).toBe(g.content.operations.spares.large['substation transformer'].lead_days * 24);
    expect(spare.at - spare.t).toBeGreaterThan(W.spare_days * 24 * 5);
  });
});

describe('the sky', () => {
  it('a struck turbine waits for its inspection by the standing order, or restarts blind', () => {
    const g = operate(7, 'operate-summer'),
      [a, b] = turbineSites(g);

    strike(g, a);

    const C = crisesOf(g),
      x = C.strikes.find((s) => s.site === a.id)!;

    expect(x.order).not.toBeNull();
    expect(orderOf(g, x.order!)).toMatchObject({
      cls: 'inside',
      hours: g.content.operations.crises.lightning.inspect_h,
    });
    expect(a.fault).toBeTruthy();

    g.commands.dispatch('setDeskOrder', { key: 'strikeInspect', value: false });
    strike(g, b);
    expect(b.fault).toBeFalsy();
    expect(C.stats.strikes).toBe(2);

    // (inspected: the turbine back, damage or none)
    finishOrder(g, orderOf(g, x.order!)!, 'ctv1');
    g.advance(0.5);
    expect(C.strikes.some((s) => s.site === a.id && s.order)).toBe(false);
  });

  it('a storm past her limit sends Beacon in (her riding them out, later)', () => {
    const count = (ride: boolean) => {
      const g = operate(11, 'operate-winter');

      g.commands.dispatch('setDeskOrder', { key: 'stormRide', value: ride });
      g.advance(24 * 60);

      return crisesReport(g);
    };

    const ride = count(true),
      shelter = count(false);

    expect(shelter.storms).toBeGreaterThan(0);
    expect(shelter.storms).toBeGreaterThanOrEqual(ride.storms);
    expect(shelter.shelterH).toBeGreaterThan(ride.shelterH);
  }, 300_000); // (two winters in one test: slow under the full suite's load)
});

describe('the serial defect', () => {
  it('a blade fails, then the OEM’s bulletin: every turbine inspected, derated until it is', () => {
    const g = operate(7, 'operate-summer'),
      C = crisesOf(g);

    g.advance(1);
    serialDefect(g);
    expect(C.serial).not.toBeNull();
    const first = siteReq(g, C.serial!.site);

    expect(orderOf(g, first.fault!)).toMatchObject({ cls: 'large' });
    expect(crisisLines(g).some((x) => x.key === 'serial')).toBe(true);

    C.serial!.bulletinT = g.t;
    g.advance(1);

    const Z = C.serial!,
      sites = Object.keys(Z.sites);

    expect(Z.issued).toBe(true);
    expect(sites.length).toBe(turbineSites(g).filter((s) => s.live).length - 1);
    expect(workOrders(g).filter((f) => f.bulletin).length).toBeGreaterThan(sites.length / 2);
    // (each runs at the bulletin's derate until it is inspected)
    const s = turbineSites(g).find((x) => x.bulletin && x.run && (x.pRaw ?? 0) > 2);

    if (s) expect(s.p!).toBeLessThanOrEqual(s.pRaw! * g.content.operations.crises.serial.derate + 1e-6);

    // (the inspections done: each sound, strengthened or exchanged by the OEM)
    for (const id of sites) {
      const f = orderOf(g, Z.sites[id].order!);

      if (f) finishOrder(g, f, 'ctv1');
    }

    g.advance(0.5);
    const states = Object.values(Z.sites).map((x) => x.state);

    expect(states.every((x) => x !== 'inspect')).toBe(true);
    expect(states.filter((x) => x === 'ok').length).toBeGreaterThan(sites.length / 2);
    expect(C.stats.serialDefective + C.stats.serialExchanged).toBe(states.filter((x) => x !== 'ok').length);
    // (outside the OEM's agreement: its count excludes the defect's hours)
    expect(
      workOrders(g)
        .filter((f) => f.bulletin)
        .every((f) => f.excluded === 'serial'),
    ).toBe(true);
    expect(ops(g).contract.excluded).toBeGreaterThan(0);
  });
});

describe('the warranty card', () => {
  it('counts the OEM’s availability, its relief, and damages capped at a share of the fee', () => {
    const g = operate();

    g.advance(24 * 20);

    const W = warrantyCard(g),
      K = ops(g).contract,
      D = g.content.operations.warranty;

    expect(W.tba).toBeCloseTo(1 - K.down / K.hours, 9);
    expect(K.down + K.relief + K.excluded).toBeLessThanOrEqual(K.hours);
    expect(W.cap).toBeCloseTo(D.ld_cap_share * W.fee, 6);
    expect(W.lds).toBeGreaterThanOrEqual(0);
    expect(W.lds).toBeLessThanOrEqual(W.cap + 1e-6);
    expect(W.options.map((o) => o.key)).toEqual(['oem', 'renew', 'isp', 'inhouse']);
    expect(W.options[3].lds).toBe(0);

    // (a shortfall deep enough hits the cap)
    K.down = K.hours * 0.5;
    expect(warrantyCard(g).lds).toBeCloseTo(warrantyCard(g).cap, 6);
  });

  it('the year’s end brings the damages in as a credit', () => {
    // (a winter cut to four days: its end comes sooner)
    const content = freshContent();
    content.scenarios['operate-winter'].days = 4;
    const g = createSim({ content, scenario: 'operate-winter', seed: 7 });

    // (the OEM's count made short just before the end: half the turbine-hours down, none of them relief)
    g.advance(24 * 3);
    const K = ops(g).contract;

    K.down = K.hours * 0.5;
    g.advance(48);
    expect(ops(g).done).toBe(true);
    expect(ops(g).money.costs.lds).toBeLessThan(0);
    expect(-(ops(g).money.costs.lds ?? 0)).toBeCloseTo(warrantyCard(g).lds, -3);
  });
});

describe('the scenarios', () => {
  it('the full year scripts its crises; the first winter leaves them to chance', () => {
    const year = crisesOf(operate()).script,
      winter = crisesOf(operate(7, 'operate-winter')).script;

    expect(year.export).toBeGreaterThanOrEqual(40 * 24);
    expect(year.export).toBeLessThanOrEqual(160 * 24);
    expect(year.serial).toBeGreaterThanOrEqual(20 * 24);
    expect(winter).toEqual({ export: null, serial: null });
  });

  it('the first winter runs 1 October to 1 April', () => {
    const g = operate(7, 'operate-winter');

    expect(opsNow(g)).toMatchObject({ date: 'Wed 1 Oct', days: 182 });
  });
});
