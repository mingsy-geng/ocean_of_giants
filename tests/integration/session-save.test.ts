// Save v3 and the migrations: older 3D saves (v2) and the Chart
// Room's saves (its DevState) load into a session and play on exactly as the game they came from would have; a
// session's own save round-trips.
import { describe, expect, it } from 'vitest';
import { fromJSON, toJSON, type StoreSnapshot } from '../../src/kernel';
import { createSim } from '../../src/game/owf/session/create';
import { snapshotGame } from '../../src/game/owf/session/save';
import { readSessionSave, restoreSession, snapshotSession } from '../../src/game/owf/session/session-save';
import { DEV_STATE, OwfSession } from '../../src/game/owf/session/session';
import { autopilot } from '../../src/game/owf/session/autopilot';
import { devCommand } from '../../src/game/owf/develop';
import { careful } from '../helpers/develop';
import { coreContent, freshContent } from '../helpers/content';
import { digest } from '../helpers/recordings';

/** The world's state without the session's own resources (a v2 game has none). */
const world = (snap: StoreSnapshot) => {
  const { session: _s, 'develop.state': _d, ...resources } = snap.resources;

  return digest({ ...snap, resources });
};

const play = (g: ReturnType<typeof createSim>, days: number) => {
  const end = g.t + days * 24;

  while (g.t < end) {
    autopilot(g, 0.6);
    g.advance(0.25);
  }
};

describe('save v3', () => {
  it('loads an older 3D save (v2) and plays on as the game it came from', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 });
    play(g, 6);
    const text = toJSON(snapshotGame(g, { speed: 1 }, 'then'));
    play(g, 4);

    const r = readSessionSave(fromJSON(text), coreContent());

    if (!r.ok) throw new Error(r.why);
    expect(r.save).toMatchObject({ v: 3, phase: 'construct', scenario: 'whole-farm', rings: 1, seed: 7 });
    const s = restoreSession(freshContent(), r.save);
    expect(s.phase).toBe('construct');

    if (!s.game) throw new Error('no world');
    play(s.game, 4);
    expect(world(s.store.snapshot())).toBe(world(g.store.snapshot()));
  });

  it('loads a Chart Room save (an older DevState) and plays on as the game it came from', () => {
    const G = careful(7, 'kindest', 2, 6).G;
    const text = JSON.stringify(G.s);
    devCommand(G, { type: 'next' });

    const r = readSessionSave(fromJSON(text), coreContent());

    if (!r.ok) throw new Error(r.why);
    expect(r.save.phase).toBe('develop');
    const s = restoreSession(coreContent(), r.save);
    s.dev?.bus.dispatch('next', { type: 'next' });
    expect(digest(s.store.resource(DEV_STATE))).toBe(digest(G.s));
  });

  it('round-trips a session (its develop game in its store)', () => {
    const s = OwfSession.develop(coreContent(), 11);
    s.dev?.bus.dispatch('desk', { type: 'desk' });
    const text = toJSON(snapshotSession(s, {}, 'now'));
    const r = readSessionSave(fromJSON(text), coreContent());

    if (!r.ok) throw new Error(r.why);
    const back = restoreSession(coreContent(), r.save);
    expect(digest(back.store.resource(DEV_STATE))).toBe(digest(s.store.resource(DEV_STATE)));
    expect(readSessionSave(fromJSON(text.replace('"seed":11', '"seed":"eleven"')), coreContent())).toMatchObject({
      ok: false,
    });
  });
});
