// The command log replays a game: every command and every step of the sim, in order, rebuild the game
// state for state. Live play cuts frames into uneven steps; the log
// keeps them, so the replay follows.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/game/owf/session/create';
import { replayGame } from '../../src/game/owf/session/replay';
import { autopilot } from '../../src/game/owf/session/autopilot';
import { books } from '../../src/game/owf/construct/helpers';
import { Rng, SessionLog } from '../../src/kernel';
import { devDispatchJson, devSession, newDevelop, replayDevelop } from '../../src/game/owf/develop';
import { careful } from '../helpers/develop';
import { coreContent, freshContent } from '../helpers/content';
import { digest } from '../helpers/recordings';

describe('the session log', () => {
  it('replays a campaign played in uneven frames, with its calls answered', () => {
    const content = freshContent(),
      opts = { content, seed: 7, rings: 1 };

    const g = createSim(opts),
      frames = new Rng(3);

    // a player's frames: 1/60 s to 1/10 s of real time at speeds from ¼ h/s to 4 h/s
    while (g.t < 12 * 24 && !books(g).done) {
      autopilot(g, 0.6);
      g.advance(frames.range(1 / 60, 1 / 10) * [0.25, 1, 4][Math.floor(frames.range(0, 3))]);
    }

    expect(g.log.commands().length).toBeGreaterThan(5);
    const r = replayGame({ content: freshContent(), seed: 7, rings: 1 }, g.log.entries);
    expect(r.t).toBe(g.t);
    expect(digest(r.store.snapshot())).toBe(digest(g.store.snapshot()));
  });

  it('replays operations with the desk set and the day signed', () => {
    const opts = { content: freshContent(), scenario: 'operate-winter', seed: 11 };
    const g = createSim(opts);
    g.dispatchJson('setDeskOrder', { key: 'resetTrips', value: 1 });
    g.advance(20 * 24);
    const r = replayGame({ ...opts, content: freshContent() }, g.log.entries);
    expect(digest(r.store.snapshot())).toBe(digest(g.store.snapshot()));
  });

  it('checks a command from outside against its schema', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 });
    expect(g.dispatchJson('go', { crew: 7 })).toEqual({ ok: false, why: 'go: /crew Expected string' });
    expect(g.dispatchJson('teleport', {})).toEqual({ ok: false, why: "unknown command 'teleport'" });
  });
});

describe('queries by name', () => {
  it('reads the game, with its arguments checked', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 });
    g.advance(30);
    expect(g.query('time')).toMatchObject({ t: g.t, day: 2 });
    expect(g.query('summary')).toMatchObject({ done: false });
    expect(() => g.query('weather', { t: 'noon' })).toThrow(/query 'weather': \/t: Expected number/);
    expect(g.reg.queries.describe().map((q) => `${q.key} ${q.owner}`)).toEqual([
      'time maritime.core',
      'weather maritime.core',
      'crews maritime.core',
      'scada maritime.core',
      'summary owf.construct',
      'books owf.construct',
      'sites owf.construct',
      'reportCard owf.operate',
    ]);
  });
});

describe('the Chart Room’s log', () => {
  it('replays a development game from the lease to FID, every meeting', () => {
    const log = new SessionLog();
    const run = careful(7, 'kindest', 2, 80, undefined, log);
    expect(run.G.s.stage).toBe('fid');
    expect(log.commands().length).toBeGreaterThan(40);
    const r = replayDevelop(coreContent(), 7, log.entries);
    expect(digest(r.G.s)).toBe(digest(run.G.s));
  });

  it('checks a Chart Room command from outside against its schema', () => {
    const s = devSession(newDevelop(coreContent(), 7));
    const r = devDispatchJson(s, { type: 'leaseBid', fee: 'lots' });
    expect(r.ok).toBe(false);
    expect(r.why).toMatch(/^the leaseBid command: \/fee: /);
    expect(devDispatchJson(s, { type: 'desk' }).ok).toBe(true);
  });
});
