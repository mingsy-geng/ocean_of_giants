// Operations: the summer. The air matches ERA5's at the site (its temperature, its rain, the days a
// blade can be repaired); the migration nights are called two days ahead and idle the farm; the annual service opens
// at its start, eases a serviced turbine and finds a failing part, and its deadline costs the turbines that missed it;
// the blades erode in the rain, a drone sees how far, a repair puts them right, erosion-safe mode slows the rotors;
// the contractors cost more booked late (and fewer come); the summer scenario opens with its backlog; the season
// board reads it all.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../../src/game/owf/session/create';
import { turbineSites } from '../../../src/game/owf/construct/helpers';
import { NOTICES } from '../../../src/libs/maritime/journal';
import { finishOrder, workOrders } from '../../../src/game/owf/operate/faults';
import { ops, yearEnd } from '../../../src/game/owf/operate/books';
import { airOf } from '../../../src/game/owf/operate/air';
import { erosionLoss, seasonOf, techPool } from '../../../src/game/owf/operate/season';
import { wearOf } from '../../../src/game/owf/operate/spares';
import { seasonView } from '../../../src/game/owf/operate/views';
import { deskView } from '../../../src/game/owf/operate/queries';
import { CREW, VESSEL } from '../../../src/libs/maritime/components';
import { daylight } from '../../../src/libs/maritime/env/conditions';
import { coreContent } from '../../helpers/content';

const operate = (seed = 7, scenario = 'operate-year') => createSim({ content: coreContent(), scenario, seed });

type Game = ReturnType<typeof operate>;

/** Run on until the turbine runs. */
function untilRunning(g: Game, i: number) {
  const s = turbineSites(g)[i];

  for (let k = 0; k < 200 && !(s.run && (s.pRaw ?? 0) > 1); k++) g.advance(0.5);
  expect(s.run).toBe(true);

  return s;
}

describe('the air', () => {
  it('matches ERA5 at the site: the temperature, the rain, the days a blade can be repaired', () => {
    const A = coreContent().operations.climate.air,
      M = Array.from({ length: 12 }, () => ({ t: 0, n: 0, wet: 0, days: 0, blade: 0 }));

    for (let seed = 1; seed <= 8; seed++) {
      const g = operate(seed),
        air = airOf(g),
        cal = g.calendar!;

      for (let t0 = 18; t0 + 24 < 365 * 24; t0 += 24) {
        const m = M[cal.date(t0 + 12).month - 1];

        let run = 0,
          best = 0;

        m.days++;

        for (let h = 0; h < 24; h++) {
          const a = air.at(t0 + h),
            hour = cal.date(t0 + h).hour;

          m.t += a.temp;
          m.n++;
          m.wet += a.rain ? 1 : 0;

          if (hour >= 8 && hour < 18) {
            run = a.temp >= 15 && !a.rain && g.weather.at(t0 + h).hook <= 10 ? run + 1 : 0;
            best = Math.max(best, run);
          }
        }

        if (best >= 6) m.blade++;
      }
    }

    // ERA5's blade-repair days by month (cornwall_met.py): June to September
    const blade = [0.242, 0.502, 0.497, 0.337];

    M.forEach((m, k) => {
      expect(Math.abs(m.t / m.n - A.t_mean[k])).toBeLessThan(0.6);
      expect(Math.abs(m.wet / m.n - A.wet[k])).toBeLessThan(0.04);

      if (k >= 5 && k <= 8) expect(Math.abs(m.blade / m.days - blade[k - 5])).toBeLessThan(0.13);
      else if (k < 4 || k > 9) expect(m.blade / m.days).toBeLessThan(0.03);
    });
  });

  it('calls the migration nights two days ahead, and idles the farm through them', () => {
    const g = operate(7),
      B = g.content.operations.birds,
      A = airOf(g),
      n = A.nights.find((x) => x.called > 0)!;

    expect(A.nights.length).toBeGreaterThan(4);

    for (const x of A.nights) {
      expect(x.to - x.from).toBe(B.hours);
      expect(g.calendar!.date(x.from).hour).toBe(B.from_h);
    }

    g.advance(n.called + 0.5);
    expect(g.store.resource(NOTICES).some((x) => x.key === `birds:${n.from}` && x.advisor === 'biologist')).toBe(true);

    g.advance(n.from + 1 - g.t);
    const idle = turbineSites(g).filter((s) => s.live && !s.fault);
    expect(idle.every((s) => s.stopped === 'birds' || s.stopped === 'price' || s.stopped === 'work')).toBe(true);
    expect(ops(g).energy.birds).toBeGreaterThan(0);

    g.advance(n.to + 0.5 - g.t);
    expect(turbineSites(g).some((s) => s.stopped === 'birds')).toBe(false);
    expect(seasonOf(g).stats.birdNights).toBeGreaterThan(0);
  });
});

describe('the annual service', () => {
  it('opens at its start for every turbine, and a turbine done is eased and checked over', () => {
    const g = operate(7),
      S = seasonOf(g).service,
      C = g.content.operations;

    g.commands.dispatch('setCampaign', { key: 'serviceStart', value: g.t + 1 });
    expect(g.commands.dispatch('setCampaign', { key: 'serviceStart', value: g.t - 10 }).ok).toBe(false);
    g.advance(1.5);

    const orders = workOrders(g).filter((f) => f.cls === 'service');
    expect(S.opened).toBe(true);
    expect(orders).toHaveLength(turbineSites(g).filter((s) => s.live).length);
    expect(orders.every((f) => !f.stops && f.hours === C.faults.classes.service.hours[1] && f.techs === 4)).toBe(true);

    // a part failing that no reading has seen: the service finds it
    const f = orders[0],
      s = turbineSites(g).find((x) => x.id === f.site)!,
      H = wearOf(g).parts[s.id].generator;

    Object.assign(H, { h: 0.01, uCms: 1, uScada: 1, warning: null });
    finishOrder(g, f, 'test');
    g.advance(0.25);

    expect(S.done[s.id]).toBeGreaterThan(0);
    expect(wearOf(g).warnings.some((w) => w.site === s.id && w.source === 'service' && w.real)).toBe(true);
    expect(seasonView(g).rows.find((r) => r.id === s.id)?.serviced).not.toBeNull();
  });

  it('costs the turbines that missed it at the deadline', () => {
    const g = operate(7),
      S = seasonOf(g),
      per = g.content.operations.campaigns.service.missed_eur;

    g.commands.dispatch('setCampaign', { key: 'serviceStart', value: g.t + 0.5 });
    g.advance(1);
    S.service.deadline = g.t + 1;
    g.advance(2);

    const live = turbineSites(g).filter((s) => s.live).length;
    expect(S.service.closed).toBe(true);
    expect(S.service.missed.length).toBe(live - Object.keys(S.service.done).length);
    expect(S.stats.penalties).toBe(S.service.missed.length * per);
    expect(ops(g).money.costs.warranty).toBe(S.stats.penalties);
    expect(workOrders(g).filter((f) => f.cls === 'service' && !f.by)).toHaveLength(0);
  });
});

describe('the blades', () => {
  it('erode in the rain at tip speed, and lose energy for it', () => {
    const g = operate(7),
      s = untilRunning(g, 9),
      b = seasonOf(g).blades.blades[s.id],
      air = airOf(g);

    // to a wet hour with the turbine running
    for (let k = 0; k < 400 && !(air.at(g.t).rain && s.run); k++) g.advance(0.5);
    const e0 = b.e;
    g.advance(0.5);

    if (s.run) expect(b.e).toBeGreaterThan(e0);
    expect(s.erosion).toBeCloseTo(erosionLoss(g, b.e), 9);
    expect(erosionLoss(g, 0)).toBe(0);
    expect(erosionLoss(g, 2)).toBeCloseTo(g.content.operations.campaigns.blades.loss[2], 9);

    if (s.run) expect(s.p).toBeCloseTo((s.pRaw ?? 0) * (1 - (s.erosion ?? 0)), 6);
    expect(ops(g).energy.erosion).toBeGreaterThan(0);
  });

  it('flies the drones, sees the category, repairs at the order’s, and the repair puts them right', () => {
    const g = operate(7),
      BC = seasonOf(g).blades,
      B = g.content.operations.campaigns.blades,
      s = turbineSites(g)[11];

    BC.blades[s.id].e = 3.7;
    g.commands.dispatch('setCampaign', { key: 'drones', value: g.t + 0.5 });
    g.advance(1);

    const drone = workOrders(g).find((f) => f.site === s.id && f.cls === 'drone')!;
    expect(drone).toMatchObject({ day: true, wind: 10, stops: false });
    finishOrder(g, drone, 'test');
    g.advance(0.25);

    expect(BC.blades[s.id].seen).toBe(3.5);
    const repair = workOrders(g).find((f) => f.site === s.id && f.cls === 'blade')!;
    expect(repair).toMatchObject({ warm: true, day: true, wind: 10, hours: B.repair_h_per_cat * 2.5 });

    finishOrder(g, repair, 'test');
    g.advance(0.25);
    expect(BC.blades[s.id]).toMatchObject({ e: B.repaired_cat, seen: B.repaired_cat });
    expect(seasonOf(g).stats.repaired).toBe(1);
    expect(seasonView(g).rows.find((r) => r.id === s.id)?.repair).toBe('done');
  });

  it('slows the rotors in heavy rain in erosion-safe mode', () => {
    const g = operate(7),
      air = airOf(g),
      cap = g.content.operations.campaigns.blades.safe_cap * 15;

    g.commands.dispatch('setCampaign', { key: 'safe', value: true });

    for (let k = 0; k < 2000 && !(air.at(g.t).rain === 2 && turbineSites(g).some((x) => x.run)); k++) g.advance(0.5);
    g.advance(0.25);

    if (air.at(g.t).rain === 2)
      for (const s of turbineSites(g).filter((x) => x.run)) {
        expect(s.safe).toBe(true);
        expect(s.p ?? 0).toBeLessThanOrEqual(cap + 1e-9);
      }
  });
});

describe('the contractors', () => {
  it('cost more booked late, and fewer come at the last moment', () => {
    const early = operate(7),
      late = operate(7),
      T = early.content.operations.techs;

    expect(early.commands.dispatch('hireTechs', { n: 16, from: early.t + 100 * 24, to: early.t + 200 * 24 }).ok).toBe(
      true,
    );
    expect(seasonOf(early).hire).toMatchObject({ n: 16, came: 16, rate: T.rates[0].eur });

    expect(late.commands.dispatch('hireTechs', { n: 16, from: late.t + 5 * 24, to: late.t + 30 * 24 }).ok).toBe(true);
    expect(seasonOf(late).hire).toMatchObject({ n: 16, came: 8, rate: T.rates[T.rates.length - 1].eur });
    expect(late.commands.dispatch('hireTechs', { n: 5, from: late.t + 6 * 24, to: late.t + 9 * 24 }).ok).toBe(false);

    // on shift while the hire runs, and paid by the day
    late.advance(5 * 24 + 1);
    expect(techPool(late)).toBe(T.base + 8);
    late.advance(24);
    expect(seasonOf(late).stats.contractorCost).toBeCloseTo(8 * T.rates[T.rates.length - 1].eur * (25 / 24), 0);
    expect(late.commands.dispatch('hireTechs', { n: 0, from: late.t + 1, to: late.t + 2 }).ok).toBe(false);
  });
});

describe('the summer’s crew boat', () => {
  it('comes on charter with her team for the hire, and goes when it ends', () => {
    const g = operate(7),
      K = g.content.operations.techs.boat,
      a = g.store.req(K.id, VESSEL),
      c = g.store.req(K.id, CREW);

    expect(a).toMatchObject({ hidden: true, alongside: K.berth, name: K.name });
    expect(c.onHire).toBe(false);
    expect(g.homeBerth(K.id)).toBe(K.berth);

    expect(g.commands.dispatch('hireTechs', { n: 0, from: g.t + 24, to: g.t + 72, boat: true }).ok).toBe(true);
    g.advance(25);
    expect(c.onHire).toBe(true);
    expect(a.hidden).toBe(false);
    expect(techPool(g)).toBe(g.content.operations.techs.base + K.techs);
    expect(deskView(g).boats.map((b) => b.name)).toContain(K.name);

    g.advance(72);

    for (let k = 0; k < 48 && c.onHire; k++) g.advance(1);
    expect(c.onHire).toBe(false);
    expect(a.hidden).toBe(true);
    expect(seasonOf(g).stats.contractorCost).toBeGreaterThan(0);
  });
});

describe('the summer campaign', () => {
  it('opens on 1 April with the winter’s backlog, the service due by the end', () => {
    const g = operate(7, 'operate-summer'),
      S = seasonOf(g),
      cal = g.calendar!;

    expect(cal.date(g.t)).toMatchObject({ month: 4, day: 1, hour: 6 });
    expect(workOrders(g).filter((f) => f.cls && f.cls !== 'reset')).toHaveLength(12);
    expect(cal.date(S.service.start)).toMatchObject({ month: 4, day: 15 });
    expect(S.service.deadline).toBeCloseTo(yearEnd(g), 6);

    const V = seasonView(g);
    expect(V.weeks.length).toBe(27);
    expect(V.rows).toHaveLength(36);
    expect(V.starts[0].label).toBe('now');
    expect(V.periods.every((p) => p.from > g.t && p.to > p.from && p.rate > 0)).toBe(true);
    expect(daylight(cal.date(g.t).hour, g.sun())).toBeGreaterThanOrEqual(0);
  });
});
