// One session: the careful developer from the lease, through FID,
// into construction and operations, in one store and one log. Each phase matches its recordings (the develop run,
// the farm built from its pack); operations take over with the construction's record; the session replays.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SessionLog, fromJSON, isJsonObject } from '../../src/kernel';
import { CONSTRUCTION_RECORD, DEV_STATE, OwfSession, replaySession } from '../../src/game/owf/session/session';
import { books } from '../../src/game/owf/construct/helpers';
import { summary } from '../../src/game/owf/construct/summary';
import { careful } from '../helpers/develop';
import { coreContent } from '../helpers/content';
import { playOut } from '../helpers/campaign';
import { digest } from '../helpers/recordings';

const all = fromJSON(readFileSync(new URL('../fixtures/slow-runs.json', import.meta.url), 'utf8'));
const built = isJsonObject(all) && isJsonObject(all['careful-built']) ? all['careful-built'] : {};

describe('one session, from the lease to operations', () => {
  it('plays each phase as recorded, hands over in one store, and replays from its log', () => {
    const log = new SessionLog();
    const run = careful(7, 'kindest', 2, 80, undefined, log);
    const s = OwfSession.around(coreContent(), run.G, log);
    expect(s.dev?.bus.dispatch('fid', { type: 'fid', choice: 'go', pkg: null }).ok).toBe(true);
    expect(s.phase).toBe('develop');

    // construction: the farm the careful developer drew, built from the pack as recorded
    const g = s.toConstruction();
    expect(s.phase).toBe('construct');
    expect(g.store).toBe(s.store);
    expect(s.store.resource(DEV_STATE).stage).toBe('built');

    while (g.t < 420 * 24 && !books(g).done) playOut(g, g.t / 24 + 5);
    const S = summary(g);
    expect({ days: S.days, cost: S.cost, storms: S.storms, faults: S.faults, aborts: S.aborts }).toEqual({
      days: built.days,
      cost: built.cost,
      storms: built.storms,
      faults: built.faults,
      aborts: built.aborts,
    });

    // operations: the same session, the construction's record kept, the develop game's state too
    const o = s.toOperations();
    expect(s.phase).toBe('operate');
    expect(s.store.resource(CONSTRUCTION_RECORD).cost).toBe(S.cost);
    expect(s.store.resource(DEV_STATE).stage).toBe('built');
    o.advance(20 * 24);
    expect(isJsonObject(o.query('reportCard'))).toBe(true);

    // the whole session, from its log
    const r = replaySession(coreContent(), 7, log);
    expect(r.phase).toBe('operate');
    expect(digest(r.store.snapshot())).toBe(digest(s.store.snapshot()));
  }, 1_800_000);
});
