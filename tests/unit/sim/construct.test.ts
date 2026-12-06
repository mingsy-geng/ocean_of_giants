// The construction phase's pieces: the roster on its terms, orders and job lists, commands, the survey on order, the
// storm call, and that plugins can change the rules (a mod replacing a role, adding a system).
import { describe, expect, it } from 'vitest';
import { createSim } from '../../../src/game/owf/session/create';
import { CREW, SITE, VESSEL } from '../../../src/libs/maritime/components';
import { books } from '../../../src/game/owf/construct/helpers';
import { siteJobs } from '../../../src/game/owf/construct/orders';
import { NOTICES } from '../../../src/libs/maritime/journal';
import type { SimPlugin } from '../../../src/game/owf/session/game';
import { coreContent } from '../../helpers/content';

const game = (plugins: SimPlugin[] = []) => createSim({ content: coreContent(), seed: 7, rings: 1, plugins });

describe('the construction phase', () => {
  it('puts every vessel but the barge on the roster’s terms', () => {
    const g = game();
    const crews = g.store.all(CREW);
    expect(crews.map((c) => c.id)).toEqual([
      'wtiv',
      'fiv',
      'ahts',
      'clv',
      'survey',
      'barge',
      'sov',
      'ctv1',
      'ctv2',
      'tpj',
      'sscv',
      'fpv',
      'tsv',
      'eclv',
      'crew',
    ]);
    const by = Object.fromEntries(crews.map((c) => [c.id, c]));
    expect(by.wtiv.manual && by.wtiv.offHire && !by.wtiv.onHire).toBe(true);
    expect(by.survey.onHire).toBe(true);
    expect(by.eclv.cargo).toBe(2);
    expect(by.tpj.cargo).toBe(4);
    expect(by.sscv.dayRate).toBe(630000);
    expect(by.fiv.pkgDefault).toEqual({ curtain: 'dbbc', add: true, soft: true, pam: true });
    expect(books(g).deliveries[0]).toEqual({ t: 150, sets: 4 });
    expect(books(g).need).toEqual({ piles: 4, sets: 6 }); // (the two deepest stand on jackets)
  });

  it('takes orders by site, lists a site’s jobs, and refuses vessels that take none', () => {
    const g = game();
    const s = g.store.all(SITE).find((x) => !x.station && !x.jacket)!;
    const r1 = g.commands.dispatch('order', { crew: 'fiv', site: s.id, mode: 'queue' });
    expect(r1).toMatchObject({ ok: true, now: false, kind: 'pile', pos: 1 });
    expect(g.store.req('fiv', CREW).queue).toEqual([s.id]);
    expect(g.commands.dispatch('order', { crew: 'fiv', site: s.id, mode: 'queue' })).toMatchObject({
      ok: true,
      cancelled: true,
    });
    expect(g.commands.dispatch('order', { crew: 'clv', site: s.id, mode: 'queue' })).toMatchObject({
      ok: true,
      kind: 'cable',
    });
    expect(g.store.req('clv', CREW).queue).toEqual([s.cable]);
    expect(g.commands.dispatch('order', { crew: 'ahts', site: s.id, mode: 'next' }).why).toMatch(/follows the hammers/);
    expect(g.commands.dispatch('order', { crew: 'nobody', site: s.id, mode: 'next' }).ok).toBe(false);
    const jobs = siteJobs(g, s);
    expect(jobs.map((j) => j.crew)).toEqual(['survey', 'fiv', 'fpv', 'tpj', 'clv', 'tsv', 'wtiv', 'sov']);
    expect(jobs.find((j) => j.crew === 'clv')!.pos).toBe(0);
  });

  it('mobilises yours on command, and only when off hire', () => {
    const g = game();
    expect(g.commands.dispatch('mobilise', { crew: 'fiv' }).ok).toBe(true);
    expect(g.store.req('fiv', CREW).onHire).toBe(true);
    expect(g.commands.dispatch('mobilise', { crew: 'fiv' })).toEqual({ ok: false, why: 'not off hire' });
  });

  it('orders a survey of a box (and refuses one too small)', () => {
    const g = game();
    expect(g.commands.dispatch('orderSurvey', { x0: 0, z0: 0, x1: 5, z1: 5 }).ok).toBe(false);
    const r = g.commands.dispatch('orderSurvey', { x0: -3000, z0: 3000, x1: -2400, z1: 3500 });
    expect(r.ok).toBe(true);
    const sounder = g.store.req('survey', CREW); // (busy with her programme: the box is next on her orders)
    const job = sounder.task?.survey?.rect ? sounder.task.survey : sounder.orders![0];
    expect(job.rect).toEqual({ x0: -3000, z0: 3000, x1: -2400, z1: 3500 });
    expect(job.lines.length).toBe(r.lines);
  });

  it('refuses a storm answer with no call, and changes settings', () => {
    const g = game();
    expect(g.commands.dispatch('answerStorm', {})).toEqual({
      ok: false,
      why: 'no storm call (one comes with a storm: the `storm` event)',
    });
    g.commands.dispatch('setThreshold', { crew: 'tpj', threshold: 0.5 });
    expect(g.store.req('tpj', CREW).threshold).toBe(0.5);
    g.commands.dispatch('setPackage', { crew: 'fiv', pkg: { curtain: 'bbc' } });
    expect(g.store.req('fiv', CREW).pkgDefault!.curtain).toBe('bbc');
    g.commands.dispatch('setWind', { from: 200 });
    expect(g.windNow().from).toBe(200);
  });

  it('takes a storm choice only for a crew on the call', () => {
    const g = game();
    books(g).stormCall = { start: g.t + 10, end: g.t + 30, peak: 5, choices: { tpj: 'ride' } };

    expect(g.commands.dispatch('setStormChoice', { crew: 'fiv', choice: 'in' })).toEqual({
      ok: false,
      why: "'fiv' is not on the storm call (on it: tpj)",
    });
    expect(g.commands.dispatch('setStormChoice', { crew: 'tpj', choice: 'in' }).ok).toBe(true);
    expect(books(g).stormCall?.choices).toEqual({ tpj: 'in' });
  });

  it("sends an unanswered storm call as it stands when the storm comes (it held every later storm's call)", () => {
    const g = game();
    books(g).stormCall = { start: g.t + 2, end: g.t + 30, peak: 5, choices: { tpj: 'in' } };

    g.advance(1);
    expect(books(g).stormCall).not.toBeNull(); // (still yours to answer before it comes)
    g.advance(2);
    expect(books(g).stormCall).toBeNull();
    expect(g.store.req('tpj', CREW).shelter).toBeDefined();
  });

  it('suggests mobilising Anvil once piles are on the quay', () => {
    const g = game();
    books(g).stock = 3;
    g.advance(1.1);
    expect(g.store.resource(NOTICES).some((n) => n.key === 'mob:fiv')).toBe(true);
  });

  it('lets a plugin replace a role and add a system (a mod)', () => {
    let ticks = 0;

    const mod: SimPlugin = {
      id: 'test-mod',
      dependsOn: ['owf.construct'],
      register({ reg, schedule }) {
        reg.roles.replace('barge', { id: 'barge', plan: () => null }); // Carrier has no work: off hire at once
        schedule.add({
          id: 'mod.count',
          order: 250,
          run: () => {
            ticks++;
          },
        });
      },
    };

    const g = game([mod]);
    g.advance(1);
    expect(ticks).toBe(10);
    expect(g.store.req('barge', CREW).finished).toBe(true);
    expect(g.store.req('barge', CREW).plan[0]?.id).toBe('demob');
    expect(g.store.req('barge', VESSEL).hidden).toBe(false);
  });
});
