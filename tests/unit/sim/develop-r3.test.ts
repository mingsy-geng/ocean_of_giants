// The Chart Room's rules found by the third round of agent playtests: a partner only when the board asks; an envelope
// of real models; a blueprint named or numbered as its op needs; the revenue's refusal says what settled it; a
// package let go says its deposit is forfeit; the lidar's news gives its reading, not the truth; a trigger says which
// way its index went.
import { describe, expect, it } from 'vitest';
import { coreContent } from '../../helpers/content';
import {
  autoDraft,
  devCommand,
  marketMonth,
  newDevelop,
  nextMonth,
  windEstimate,
  type DevGame,
} from '../../../src/game/owf/develop';

const C = coreContent();

/** Why a command was refused (it must be). */
function refused(G: DevGame, c: Parameters<typeof devCommand>[1]): string {
  const r = devCommand(G, c);

  expect(r.ok).toBe(false);

  return r.why ?? '';
}

/** A game with the lease won (a generous bid) and the draft drawn. */
function won(seed = 7): DevGame {
  const G = newDevelop(C, seed);
  devCommand(G, { type: 'leaseBid', fee: G.zone.leaseValue * 2 });
  devCommand(G, { type: 'design', design: autoDraft(G.D, G.zone, 'kindest') });

  return G;
}

describe('the Chart Room, round 3', () => {
  it('takes a partner only when the board asks for one (before, its money came cheap at any time)', () => {
    const G = won(),
      budget = G.s.budget;

    expect(refused(G, { type: 'partner' })).toContain('only when the board asks for one');
    expect(G.s.budget).toBe(budget);

    G.s.overBudget = 2; // (the board asked: a quarter over)
    expect(devCommand(G, { type: 'partner' }).ok).toBe(true);
    expect(G.s.budget).toBe(budget + G.D.start.partner.budget_eur);
    expect(devCommand(G, { type: 'partner' })).toMatchObject({ ok: false, why: 'a partner is already in' });
  });

  it('refuses an envelope of no model, a model that is not one, or a tip under nothing', () => {
    const G = won(),
      m = G.D.turbines[0]?.id ?? '',
      ok = { maxTurbines: 40, maxTip: 300, models: [m] };

    expect(refused(G, { type: 'envelope', envelope: { ...ok, models: [] } })).toContain(
      'names a turbine model at least',
    );
    expect(refused(G, { type: 'envelope', envelope: { ...ok, models: [m, 'sky-hook'] } })).toContain(
      "no turbine model 'sky-hook'",
    );
    expect(devCommand(G, { type: 'envelope', envelope: { ...ok, maxTip: -5 } }).ok).toBe(false);
    expect(devCommand(G, { type: 'envelope', envelope: { ...ok, maxTurbines: 0 } }).ok).toBe(false);
    expect(devCommand(G, { type: 'envelope', envelope: ok }).ok).toBe(true);
    expect(G.s.consent.envelope?.models).toEqual([m]);
  });

  it('saves a blueprint by its name alone, loads and deletes one by its number, and refuses one not kept', () => {
    const G = won();

    expect(devCommand(G, { type: 'blueprint', op: 'save' }).ok).toBe(true);
    expect(G.s.blueprints.map((b) => b.name)).toEqual(['Blueprint 1']);
    expect(refused(G, { type: 'blueprint', op: 'load' })).toContain('`i`');
    expect(devCommand(G, { type: 'blueprint', op: 'delete', i: 3 })).toMatchObject({
      ok: false,
      why: 'no blueprint 3 (there are 1: 0 to 0)',
    });
    expect(devCommand(G, { type: 'blueprint', op: 'load', i: 0 }).ok).toBe(true);
    expect(devCommand(G, { type: 'blueprint', op: 'delete', i: 0 }).ok).toBe(true);
    expect(G.s.blueprints).toEqual([]);
  });

  it('says what settled the revenue when a CfD bid or a second PPA comes after a PPA', () => {
    const G = won();

    expect(devCommand(G, { type: 'ppa' }).ok).toBe(true);
    const why = `the revenue is settled: a corporate PPA at €${G.D.bank.ppa_price_eur}`;

    expect(devCommand(G, { type: 'cfdBid', strike: 80 })).toMatchObject({ ok: false, why });
    expect(devCommand(G, { type: 'ppa' })).toMatchObject({ ok: false, why });
  });

  it('says a package let go forfeits its deposit', () => {
    const G = won();

    expect(devCommand(G, { type: 'package', id: 'turbines', action: 'reserve' }).ok).toBe(true);
    expect(devCommand(G, { type: 'package', id: 'turbines', action: 'release' }).ok).toBe(true);
    expect(G.s.log.at(-1)?.text).toMatch(/let go\. Its deposit of €[\d.]+M is forfeit\./);
  });

  it("gives the lidar's reading in its first year's news, not the wind's truth", () => {
    const G = won();

    expect(devCommand(G, { type: 'survey', kind: 'lidar', months: 12, cluster: -1 }).ok).toBe(true);

    for (let i = 0; i < 18 && G.s.known.lidar < 12; i++) nextMonth(G);

    const news = G.s.agenda.find((a) => a.title === "The lidar's first year"),
      reading = Math.abs((windEstimate(G.D, G.zone, G.s.known, false, G.s.seed) - 1) * 100).toFixed(1),
      truth = Math.abs(G.zone.windErr * 100).toFixed(1);

    expect(reading).not.toBe(truth); // (seed 7: the lidar's own error shows)
    expect(news?.text).toContain(`${reading}%`);
    expect(news?.text).not.toContain(`${truth}%`);
  });

  it('says which way a watched index went', () => {
    const G = won();

    expect(devCommand(G, { type: 'trigger', index: 'steel', pct: 0.05 }).ok).toBe(true);
    G.s.indices.value.steel *= 0.8;
    G.s.agenda = [];
    marketMonth(G);

    expect(G.s.agenda.find((a) => a.kind === 'trigger')?.title).toMatch(/^Steel: down \d+\.\d%$/);
  });
});
