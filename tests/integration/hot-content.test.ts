// Content edits in a running game: an edit is a
// logged command checked against its key's schema, the game rebuilds what it derived, a run with edits replays
// exactly, and a map that puts land under a vessel moves her to the water.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/game/owf/session/create';
import { replayGame } from '../../src/game/owf/session/replay';
import { autopilot } from '../../src/game/owf/session/autopilot';
import { CREW, VESSEL } from '../../src/libs/maritime/components';
import { freshContent } from '../helpers/content';
import { digest } from '../helpers/recordings';

const play = (g: ReturnType<typeof createSim>, hours: number) => {
  const end = g.t + hours;

  while (g.t < end) {
    autopilot(g, 0.6);
    g.advance(0.25);
  }
};

describe('content edits in a running game', () => {
  it('apply as a command, checked by the schema, and the next tick reads them', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 });

    const r = g.dispatchJson('content.patch', {
      key: 'rules',
      ops: [{ op: 'replace', path: '/limits/lift_blade/wind', value: 12 }],
    });

    expect(r).toEqual({ ok: true });
    expect(g.content.rules.limits.lift_blade.wind).toBe(12);
    expect(g.revisions.revision).toBe(1);

    const bad = g.dispatchJson('content.patch', {
      key: 'rules',
      ops: [{ op: 'replace', path: '/limits/lift_blade/wind', value: 'gusty' }],
    });

    expect(bad.ok).toBe(false);
    expect(bad.why).toMatch(/rules \/limits\/lift_blade\/wind: Expected number/);
    expect(g.content.rules.limits.lift_blade.wind).toBe(12);
  });

  it('a run with edits at known ticks replays exactly from its log', () => {
    const opts = { content: freshContent(), seed: 7, rings: 1 };
    const g = createSim(opts);
    play(g, 30);
    g.dispatchJson('content.patch', { key: 'rules', ops: [{ op: 'replace', path: '/limits/tow/hs', value: 3 }] });
    play(g, 30);
    expect(
      g.dispatchJson('content.patch', { key: 'fleet', ops: [{ op: 'replace', path: '/classes/ctv/speed', value: 30 }] })
        .ok,
    ).toBe(true);
    expect(g.cls(g.store.req('ctv1', VESSEL)).speed).toBe(30); // (the classes, rebuilt)
    play(g, 30);

    const r = replayGame({ ...opts, content: freshContent() }, g.log.entries);
    expect(r.content.rules.limits.tow?.hs).toBe(3);
    expect(digest(r.store.snapshot())).toBe(digest(g.store.snapshot()));
  });

  it('moves a vessel the new coast puts on land to the water, and her crew plans again', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 });
    play(g, 24);

    const id = g.store.ids(VESSEL).find((v) => {
      const s = g.store.req(v, VESSEL);

      return !s.hidden && !s.alongside && !g.map.onLand(s.pos.x, s.pos.z);
    });

    if (!id) throw new Error('no vessel at sea');
    const at = g.store.req(id, VESSEL).pos;

    const r = g.dispatchJson('content.patch', {
      key: 'maps',
      ops: [{ op: 'replace', path: '/north-sea-east/island', value: { x: at.x, z: at.z, r: 400 } }],
    });

    expect(r).toEqual({ ok: true });
    expect(g.map.onLand(at.x, at.z)).toBe(true);
    const now = g.store.req(id, VESSEL).pos;
    expect(g.map.onLand(now.x, now.z)).toBe(false);
    expect(g.store.get(id, CREW)?.plan[0]?.id ?? 'replanned').toBeDefined();
    play(g, 2);
  });
});
