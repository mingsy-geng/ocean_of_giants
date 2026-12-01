// The control half of the agent's tests: with no module, a whole project driven through the engine host's
// protocol alone (the calls an agent makes over MCP): the careful developer from the lease to FID (by the Chart
// Room's commands, deciding from its queries and the content), the construction, a winter of operations, then a map
// edit. The session's log replays the run exactly. (The screenshot needs a page: the --browser target's.)
import { describe, expect, it } from 'vitest';
import { EngineHost } from '../../src/agent/protocol';
import { addCalls } from '../../src/agent/calls';
import { HeadlessWorld } from '../../src/agent/world';
import { isJsonObject, isNumber, valueAt, type Json, type JsonObject } from '../../src/kernel';
import { freshContent } from '../helpers/content';

const o = (j: Json | undefined): JsonObject => (j !== undefined && isJsonObject(j) ? j : {});

const at = (j: Json, path: string): Json | undefined => valueAt(j, path);

const n = (j: Json | undefined): number => (j !== undefined && isNumber(j) ? j : NaN);

describe('control: a whole project over the protocol', () => {
  it('plays the lease to FID, builds the farm, runs a winter, edits the map, and replays', async () => {
    const h = new EngineHost('direct');
    addCalls(h, new HeadlessWorld(() => freshContent()));
    const q = (name: string, args: Json = {}) => h.call('query.run', { name, args });

    const cmd = async (type: string, payload: Json = {}): Promise<JsonObject> =>
      o(await h.call('command.dispatch', { type, payload }));

    await h.call('session.new', { scenario: 'develop', seed: 7 });
    const D = await h.call('content.get', { key: 'develop' });

    // the lease
    expect((await cmd('desk')).ok).toBe(true);
    expect((await cmd('leaseBid', { fee: n(at(await q('state'), '/lease/estimate')) * 2 })).ok).toBe(true);
    expect(at(await q('state'), '/stage')).toBe('develop');

    // the first surveys, the grid, the Chief Engineer's draft
    await cmd('survey', { kind: 'lidar', months: 24, cluster: -1, both: true });
    await cmd('grid');
    await cmd('design', { design: await q('draft', { goal: 'kindest' }) });

    let meetings = 0;

    for (; meetings < 80; meetings++) {
      const s = await q('state');

      if (at(s, '/stage') !== 'develop') break;
      const geo = at(s, '/known/geo');

      if (!(Array.isArray(geo) && geo.every((g) => g === 1)))
        await cmd('survey', { kind: 'geo', months: 2, cluster: -1 });
      else {
        await cmd('survey', { kind: 'cpt', months: 2, cluster: -1 });

        const investigated = at(s, '/known/investigated'),
          seen = Array.isArray(investigated) ? investigated : [];

        const contacts = await q('contacts');

        if (at(await q('ledger'), '/env/contacts') && Array.isArray(contacts))
          for (const c of contacts.map(o))
            if (c.mapped === true && !seen.includes(c.i ?? -1))
              await cmd('survey', { kind: 'rov', months: 1, cluster: c.i ?? -1 });
      }

      if (at(s, '/consent/stage') === 'none' && n(at(s, '/known/birds')) >= 24) {
        await cmd('envelope', { envelope: await q('envelope') });
        await cmd('apply');
      }

      // each concern raised and not yet answered: its first mitigation
      const concerns = o(at(s, '/consent/concerns'));
      const defs = at(D, '/consent/concerns');

      for (const [k, card] of Object.entries(concerns).map(([key, v]) => [key, o(v)] as const)) {
        const def = Array.isArray(defs) ? defs.map(o).find((d) => d.id === k) : undefined,
          first = def && Array.isArray(def.mitigations) ? o(def.mitigations[0]) : null,
          answered = card.answered;

        if (card.raised === true && Array.isArray(answered) && !answered.length && card.contested !== true && first?.id)
          await cmd('mitigate', { concern: k, mitigation: first.id, on: true });
      }

      if (at(s, '/cfd/open') !== null && at(s, '/cfd/open') !== undefined)
        await cmd('cfdBid', { strike: Math.min(n(at(D, '/cfd/ceiling_eur')), n(at(await q('ledger'), '/floor')) + 1) });

      if (at(s, '/consent/stage') === 'consented') {
        for (const id of ['turbines', 'foundations', 'cables', 'substation', 'vessels'])
          await cmd('package', { id, action: 'fix' });

        const slots = at(s, '/slots'),
          list = Array.isArray(slots) ? slots.map(o) : [],
          year = n(at(s, '/month')) / 12;

        if (!list.some((x) => x.holder === 'you')) {
          const free = list.find((x) => !x.holder && n(x.year) > Math.floor(year) + 1);

          if (free) await cmd('slot', { year: free.year ?? 0, on: true });
        }
      }

      // the board's agenda: a slot offered, when none is held
      const agenda = at(s, '/agenda'),
        held = (): boolean => {
          const sl = at(s, '/slots');

          return Array.isArray(sl) && sl.map(o).some((x) => x.holder === 'you');
        };

      for (const a of Array.isArray(agenda) ? agenda.map(o) : [])
        for (const ch of Array.isArray(a.choices) ? a.choices.map(o) : []) {
          const c = o(ch.cmd);

          if (c.type === 'slot' && !held()) {
            const { type, ...payload } = c;
            await cmd(type, payload);
          }
        }

      if (at(await q('readiness'), '/ready') === true) {
        expect((await cmd('fid', { choice: 'open', pkg: null })).ok).toBe(true);
        break;
      }

      await h.call('time.advance', { turns: 1 });
    }

    expect(meetings).toBeLessThan(80);
    expect((await cmd('fid', { choice: 'go', pkg: null })).ok).toBe(true);
    expect(at(await q('state'), '/stage')).toBe('built');

    // construction: the farm FID said Go to, built, the calls answered by the dev autopilot
    expect(await h.call('session.handover')).toEqual({ phase: 'construct' });

    const built = await h.call('time.advance', {
      until: { query: 'books', pointer: '/done', test: { eq: true } },
      auto: 0.6,
      budget: 1500,
    });

    expect(o(built).why).toBe('until');
    const summary = o(await q('summary'));
    expect(n(summary.cost)).toBeGreaterThan(0);

    // operations: a winter
    expect(await h.call('session.handover')).toEqual({ phase: 'operate' });
    expect(o(await h.call('time.advance', { hours: 90 * 24, budget: 900 })).why).toBe('hours');
    expect(isJsonObject(await q('reportCard'))).toBe(true);

    // a map edit (the designer's history, as the agent's)
    const edit = await h.call(
      'editor.apply',
      {
        target: 'maps/north-sea-east',
        ops: [{ op: 'replace', path: '/island/r', value: 760 }],
        label: 'a bigger island',
      },
      { by: 'claude' },
    );

    expect(o(edit).ok).toBe(true);
    await h.call('time.advance', { hours: 24 });

    // the whole run, from its log
    expect(await h.call('session.replay')).toMatchObject({ same: true });
  }, 3_600_000);
});
