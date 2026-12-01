// Operations: the fleet as the year's choice, safety, and the wind's direction. Beacon and Petrel
// (a SWATH crew boat) are chartered by the season, a change taking effect after the charter's notice; off charter, a
// boat brings her teams in and leaves, and her day rate stops. Petrel transfers in rougher seas than a crew boat.
// Near the limit, a late pick-up, a rough crossing and a fouled ladder are risky moments: some are near misses, and
// a run of them brings an incident (the boat stood down). The margin order takes 10% off every limit; a team told to
// cleans a fouled ladder first. The wind comes from the year's weather now, mostly the south-west and west.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../../src/game/owf/session/create';
import { CREW, VESSEL, WIND } from '../../../src/libs/maritime/components';
import { books, turbineSites } from '../../../src/game/owf/construct/helpers';
import { desk } from '../../../src/game/owf/operate/faults';
import { rawTransferHs, transferHs } from '../../../src/game/owf/operate/desk';
import { charterSeason, chartersOf } from '../../../src/game/owf/operate/fleet';
import { fleetView } from '../../../src/game/owf/operate/fleetviews';
import { onDrop, onPick, safetyOf, safetyReport, stoodDown, teamPace } from '../../../src/game/owf/operate/safety';
import { airOf } from '../../../src/game/owf/operate/air';
import { opsBoats } from '../../../src/game/owf/operate/season';
import { reportCard } from '../../../src/game/owf/operate/queries';
import type { Visit } from '../../../src/game/owf/operate/state';
import type { Content } from '../../../src/game/owf/content';
import { coreContent, freshContent } from '../../helpers/content';

const operate = (content: Content = coreContent(), seed = 7, scenario = 'operate-year') =>
  createSim({ content, scenario, seed });

type Game = ReturnType<typeof operate>;

/** The year with these charters at its start. */
function chartered(plan: Record<string, { winter?: boolean; summer?: boolean }>, patch?: (c: Content) => void): Game {
  const content = freshContent();
  content.scenarios['operate-year'].charters = plan;
  patch?.(content);

  return operate(content);
}

const crew = (g: Game, id: string) => g.store.get(id, CREW)!;

/** A team about to go up at a turbine (for the safety checks). */
const visit = (g: Game, crewId: string): Visit => ({
  id: 'vt',
  crew: crewId,
  site: turbineSites(g)[0].id,
  orders: [],
  techs: 2,
  hours: 4,
  worked: 0,
  wind: 20,
  day: false,
  state: 'planned',
  upT: null,
  recall: false,
  due: 0,
  wait: 0,
});

describe('the fleet by the season', () => {
  it('a year starts with Beacon on charter and Petrel off; the season board shows both', () => {
    const g = operate(),
      V = fleetView(g);

    expect(charterSeason(g)).toBe('winter');
    expect(V.rows.map((r) => [r.id, r.on])).toEqual([
      ['sov', true],
      ['swath', false],
    ]);
    expect(V.rows[1]).toMatchObject({ name: 'Petrel', hs: 2, dayRate: 7000, noticeDays: 14 });
    expect(opsBoats(g)).toEqual(['ctv1', 'ctv2', 'sov']);
  });

  it('off charter, Beacon goes in to port and leaves; her day rate stops', () => {
    const g = chartered({ sov: { winter: false } });

    g.advance(12);
    expect(crew(g, 'sov').onHire).toBe(false);
    expect(g.store.get('sov', VESSEL)!.hidden).toBe(true);
    expect(opsBoats(g)).not.toContain('sov');
    expect(chartersOf(g).days.sov).toBeLessThan(0.5);

    const rates = books(g).ledger.dayRates;
    g.advance(24);
    // (Swift and Tern alone: €4,000 a day each)
    expect(books(g).ledger.dayRates - rates).toBeCloseTo(8000, -2);
  });

  it('Petrel chartered: on at her berth, transferring to Hs 2 m by day (1.6 at night), and sent out', () => {
    const g = chartered({ sov: { winter: false, summer: false }, swath: { winter: true } }),
      c = crew(g, 'swath');

    g.advance(1);
    expect(c.onHire).toBe(true);
    expect(g.homeBerth('swath')).toBe('C');
    expect([2, 1.6]).toContain(transferHs(g, c));
    expect(rawTransferHs(g, crew(g, 'ctv1'))).toBeLessThan(transferHs(g, c));

    g.advance(24 * 10);
    expect(g.store.get('swath', VESSEL)!.name).toBe('Petrel');
    expect(reportCard(g).fleet.find((f) => f.id === 'swath')?.name).toBe('Petrel');
    expect(desk(g).stats.drops).toBeGreaterThan(0);
  });

  it('a change waits for the notice: Petrel booked now comes in two weeks', () => {
    const g = operate();

    g.advance(2);
    expect(g.commands.dispatch('setCharter', { vessel: 'swath', season: 'winter', on: true }).ok).toBe(true);
    expect(g.commands.dispatch('setCharter', { vessel: 'heron', season: 'winter', on: true }).ok).toBe(false);
    expect(fleetView(g).rows[1].from).toBeTruthy();

    g.advance(24 * 13);
    expect(crew(g, 'swath').onHire).toBe(false);
    g.advance(24 * 1.5);
    expect(crew(g, 'swath').onHire).toBe(true);
  });
});

describe('safety', () => {
  it('the margin order takes 10% off every transfer limit', () => {
    const g = operate(),
      c = crew(g, 'sov');

    expect(transferHs(g, c)).toBe(3);
    desk(g).orders.margin = true;
    expect(transferHs(g, c)).toBeCloseTo(2.7, 9);
  });

  it('the ladders foul in the warm months; a team told to cleans a fouled one first', () => {
    const g = operate(),
      Z = safetyOf(g),
      s = turbineSites(g)[0].id;

    expect(Object.keys(Z.growth)).toHaveLength(turbineSites(g).length);
    Z.growth[s] = 0.9;
    desk(g).orders.ladders = true;

    const v = visit(g, 'ctv1');
    onDrop(g, crew(g, 'ctv1'), v, 1.5, 1.5);
    expect(Z.growth[s]).toBe(0);
    expect(v.clean).toBe(g.content.operations.safety.clean_h);
    // (the first hour goes on the ladder, not the work)
    expect(teamPace(g, v, 1)).toBe(0);
    expect(v.clean).toBeCloseTo(0.5, 9);
    expect(safetyReport(g).cleaned).toBe(1);
  });

  it('risky moments bring near misses, a run of them an incident: the team back, the boat stood down', () => {
    const g = (() => {
        const content = freshContent(),
          K = content.operations.safety;

        K.near = { transfer: 1, late: 1, rough: 1, ladder: 1 };
        K.incident.per_near = 0.4;

        return operate(content);
      })(),
      c = crew(g, 'ctv1'),
      hs = g.weather.at(g.t).hs;

    for (let i = 0; i < 20 && !safetyOf(g).incidents.length; i++) {
      const v = visit(g, 'ctv1');
      // (a limit just above the sea: every transfer a risky one; a recalled pick-up, a late one)
      onDrop(g, c, v, hs / 0.95, hs / 0.95);
      v.recall = true;
      onPick(g, c, v, hs / 0.95);
    }

    const R = safetyReport(g);
    expect(R.near).toBeGreaterThan(1);
    expect(R.by.transfer + R.by.late).toBeGreaterThan(0);
    expect(R.incidents.length).toBeGreaterThan(0);
    expect(stoodDown(g, 'ctv1')).toBe(true);
    expect(R.cost).toBe(R.incidents.length * g.content.operations.safety.incident.cost_eur);

    g.advance(25);
    expect(stoodDown(g, 'ctv1')).toBe(false);
    expect(reportCard(g).costs.safety).toBe(R.cost);
  });

  it('a rough crossing leaves a crew boat’s team seasick; Beacon’s gangway has no crossing and no ladder', () => {
    const g = operate(),
      K = g.content.operations.safety,
      v = visit(g, 'ctv1'),
      hs = g.weather.at(g.t).hs;

    safetyOf(g).growth[v.site] = 0;
    onDrop(g, crew(g, 'ctv1'), v, hs / K.rough_hs, hs / K.rough_hs);
    expect(v.rough).toBe(true);
    expect(teamPace(g, v, 1)).toBe(K.rough_eta);

    const w = visit(g, 'sov');
    safetyOf(g).growth[w.site] = 1;
    onDrop(g, crew(g, 'sov'), w, 3, 1.5);
    expect(w.rough).toBeUndefined();
    expect(w.clean).toBeUndefined();
  });
});

describe('the wind’s direction', () => {
  it('comes from the year’s weather, on a 10° grid, mostly from the south-west and west', () => {
    const g = operate(),
      A = airOf(g),
      n = A.hours;

    let sw = 0,
      strong = 0,
      strongSW = 0;

    for (let h = 0; h < n; h++) {
      const d = A.dir[h],
        west = d >= 195 && d <= 285;

      expect(d % 10).toBe(0);
      sw += Number(west);

      if (g.weather.u10[h] * g.content.operations.climate.w100_over_u10 > 14) {
        strong++;
        strongSW += Number(west);
      }
    }

    // (ERA5: ~40% of hours from 195-285°, ~55% of the windiest third)
    expect(sw / n).toBeGreaterThan(0.3);
    expect(sw / n).toBeLessThan(0.55);
    expect(strongSW / strong).toBeGreaterThan(sw / n);

    g.advance(3);
    expect(g.store.resource(WIND).from).toBe(A.dirAt(g.t));
  });
});
