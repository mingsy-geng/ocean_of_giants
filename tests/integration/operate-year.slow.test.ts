// A headless year of operations (the baseline): the farm off Cornwall, the year's climate and
// the GB market, the faults, wear and the Ops desk on its default standing orders, and the summer's campaigns on
// their defaults (no contractors booked). The ranges are the published ones: production-based
// availability (PBA) 88-97% (SPARTA's UK fleet 91.9-94.5%; on the desk's defaults a hard year, a winter of storms or
// a second generator with no spare, lands under 92%), a net capacity factor around 50%, ~€240-270M of revenue at the
// strike, O&M of €70-160k/MW all in (fees, rent, the vessels and the jack-up; Beacon on charter all year), 140-250
// negative hours, and a report card whose books add up. The summer's work brings the transfers to ~20-25 a
// turbine-year, about twice as many in the summer half (SPARTA: ~72, ~3×, with all the preventive work).
// The fleet's charters: Beacon for the winter only makes a cheaper, lower year. The wind's direction
// comes from the year's weather; the safety log keeps a careful year's incidents few.
// The baseline is the year without its scripted crises (the cables, lightning, storms and the rest at
// their rates); the full year, with its export fault and the OEM's bulletin, lands lower, and its warranty card adds up.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/game/owf/session/create';
import { ops } from '../../src/game/owf/operate/books';
import { reportCard } from '../../src/game/owf/operate/queries';
import { freshContent } from '../helpers/content';

/** The full year without its script: the baseline. */
function baseline() {
  const content = freshContent();
  delete content.scenarios['operate-year'].script;

  return content;
}

describe('a year of operations', () => {
  for (const seed of [7, 11]) {
    it(`seed ${seed}: lands where a real farm off Cornwall would`, () => {
      const g = createSim({ content: baseline(), scenario: 'operate-year', seed });
      g.advance(365 * 24);

      const R = reportCard(g),
        E = ops(g).energy;

      const line = (k: string, v: number, d = 1) => `${k} ${v.toFixed(d)}`;

      console.log(
        [
          `seed ${seed}`,
          line('CF', R.capacityFactor * 100),
          line('revenue €M', R.revenue / 1e6),
          line('O&M €M', R.cost / 1e6),
          line('€k/MW', R.perMW / 1e3, 0),
          line('net €M', R.net / 1e6),
          line('avail T', R.availability.time * 100, 2),
          line('E', R.availability.energy * 100, 2),
          line('M', R.availability.market * 100, 2),
          line('wake %', (E.wake / E.gross) * 100),
          line('neg h', R.negativeHours, 0),
          line('faults', R.faults, 0),
          line('transfers/WTG', R.transfersPerTurbineYear, 1),
          line('summer/winter', R.summerWinter, 2),
        ].join(' · '),
      );
      console.log(JSON.stringify(R.desk));
      console.log(R.lostByClass.map((r) => `${r.key} ${(r.mwh / 1000).toFixed(1)} GWh`).join(' · '));
      console.log(R.lostByStage.map((r) => `${r.key} ${(r.mwh / 1000).toFixed(1)} GWh`).join(' · '));

      console.log(
        R.months
          .map(
            (m) =>
              `${m.key} CF ${(m.capacityFactor * 100).toFixed(0)} av ${(m.availability * 100).toFixed(1)} hs ${m.meanHs.toFixed(2)} ctv ${(m.ctv * 100).toFixed(0)}% neg ${m.negativeH.toFixed(0)} lost €${(m.lostFaultsEur / 1e6).toFixed(2)}M`,
          )
          .join('\n'),
      );

      console.log(JSON.stringify(R.fleet));

      expect(R.done).toBe(true);
      expect(R.months).toHaveLength(12);
      expect(
        E.wake + E.faults + E.stops + E.derate + E.erosion + E.birds + E.grid + E.price + E.electrical + E.exported,
      ).toBeCloseTo(E.gross, 0);
      expect(R.capacityFactor).toBeGreaterThan(0.4);
      expect(R.capacityFactor).toBeLessThan(0.6);
      expect(R.revenue).toBeGreaterThan(190e6);
      expect(R.revenue).toBeLessThan(290e6);
      expect(R.perMW).toBeGreaterThan(70e3);
      expect(R.perMW).toBeLessThan(160e3);
      expect(R.availability.time).toBeGreaterThan(0.9);
      expect(R.availability.time).toBeLessThan(0.99);
      // the baseline: PBA in SPARTA's range, the work done, the teams safe
      expect(R.availability.energy).toBeGreaterThan(0.88);
      expect(R.availability.energy).toBeLessThan(0.97);
      expect(R.desk.resetsOk / R.desk.trips).toBeGreaterThan(0.85);
      expect(R.desk.overnight).toBeLessThan(6);
      expect(R.desk.strandedH).toBeLessThan(120);
      expect(R.lostByClass.reduce((a, r) => a + r.mwh, 0)).toBeCloseTo(E.faults, -1);
      // the summer: the service mostly done by its deadline, the drones flown, repairs made, the birds' nights idled
      expect(R.season.serviced).toBeGreaterThan(R.season.turbines * 0.75);
      expect(R.season.missed).toBe(R.season.turbines - R.season.serviced);
      expect(R.season.inspected).toBeGreaterThan(20);
      expect(R.season.repaired).toBeGreaterThan(3);
      expect(R.season.birdNights).toBeGreaterThan(4);
      expect(E.erosion / E.gross).toBeGreaterThan(0.005);
      expect(E.erosion / E.gross).toBeLessThan(0.03);
      expect(R.summerWinter).toBeGreaterThan(1.3);
      expect(R.transfersPerTurbineYear).toBeGreaterThan(15);
      expect(R.negativeHours).toBeGreaterThan(100);
      expect(R.negativeHours).toBeLessThan(320);
      // (the OEM's count near its warranty: damages in a normal year, up to their cap: seed 7's under it, seed 11's at it)
      const W = R.crises.warranty;

      console.log(
        `OEM's ${(W.tba * 100).toFixed(2)} · relief ${W.reliefH.toFixed(0)} h · excluded ${W.excludedH.toFixed(0)} h · LDs €${(W.lds / 1e6).toFixed(2)}M of €${(W.cap / 1e6).toFixed(2)}M`,
      );
      expect(W.tba).toBeGreaterThan(0.95);
      expect(W.lds).toBeLessThanOrEqual(W.cap + 1e-6);
    });
  }

  it('The full year: its crises cost it, and the warranty card adds up', () => {
    const g = createSim({ content: freshContent(), scenario: 'operate-year', seed: 7 });
    g.advance(365 * 24);

    const R = reportCard(g),
      E = ops(g).energy,
      C = R.crises,
      W = C.warranty;

    console.log(
      [
        `the full year: PBA ${(R.availability.energy * 100).toFixed(2)}`,
        `TBA ${(R.availability.time * 100).toFixed(2)}`,
        `OEM's ${(W.tba * 100).toFixed(2)} (relief ${W.reliefH.toFixed(0)} h, excluded ${W.excludedH.toFixed(0)} h)`,
        `LDs €${(W.lds / 1e6).toFixed(2)}M of €${(W.cap / 1e6).toFixed(2)}M`,
        `net €${(R.net / 1e6).toFixed(1)}M`,
        `grid ${(E.grid / 1000).toFixed(1)} GWh`,
      ].join(' · '),
    );
    console.log(JSON.stringify({ ...C, warranty: undefined }));
    console.log(W.options.map((o) => `${o.key} €${(o.net / 1e6).toFixed(2)}M`).join(' · '));

    expect(R.done).toBe(true);
    expect(
      E.wake + E.faults + E.stops + E.derate + E.erosion + E.birds + E.grid + E.price + E.electrical + E.exported,
    ).toBeCloseTo(E.gross, 0);
    // (the script's: an export circuit lost, the bulletin's inspections)
    expect(C.exportFaults).toBeGreaterThanOrEqual(1);
    expect(E.grid).toBeGreaterThan(0);
    expect(C.serialDefective + C.serialExchanged).toBeGreaterThan(0);
    expect(C.strikes).toBeGreaterThan(10);
    expect(C.storms).toBeGreaterThan(0);
    expect(R.availability.energy).toBeGreaterThan(0.83);
    expect(R.availability.energy).toBeLessThan(0.95);
    // (the damages: in hand at the year's end, a credit, capped)
    expect(W.lds).toBeLessThanOrEqual(W.cap + 1e-6);
    expect(-(R.costs.lds ?? 0)).toBeCloseTo(W.lds, -3);
    expect(R.net).toBeGreaterThan(0);
  });

  it('the fleet: Beacon for the winter only costs less and makes less; a careful year has few incidents', () => {
    const year = (winterOnly: boolean) => {
      const content = baseline();

      if (winterOnly) content.scenarios['operate-year'].charters = { sov: { winter: true, summer: false } };
      const g = createSim({ content, scenario: 'operate-year', seed: 7 });
      g.advance(365 * 24);

      return reportCard(g);
    };

    // (against the same year with Beacon all year: a cable fault, at its rate, falls in either by chance)
    const A = year(false),
      R = year(true),
      Z = R.safety;

    console.log(
      `Beacon in winter: PBA ${(R.availability.energy * 100).toFixed(2)} · €${(R.perMW / 1e3).toFixed(0)}k/MW · net €${(R.net / 1e6).toFixed(1)}M · near misses ${Z.near} ${JSON.stringify(Z.by)} · incidents ${Z.incidents.length}`,
    );

    expect(R.done).toBe(true);
    expect(R.charters.rows[0].days).toBeGreaterThan(170);
    expect(R.charters.rows[0].days).toBeLessThan(190);
    expect(R.availability.energy).toBeGreaterThan(0.85);
    expect(R.availability.energy).toBeLessThan(0.94);
    expect(R.perMW).toBeLessThan(A.perMW);
    expect(R.availability.energy).toBeLessThan(A.availability.energy);
    expect(Z.near).toBeGreaterThan(5);
    expect(Z.incidents.length).toBeLessThan(4);
  });
});
