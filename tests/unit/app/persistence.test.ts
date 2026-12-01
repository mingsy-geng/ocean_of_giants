import { describe, expect, it } from 'vitest';
import { SaveSlots, Settings, memoryStorage, type KeyValueStore } from '../../../src/shell/persistence';
import { createSim } from '../../../src/game/owf/session/create';
import { snapshotGame } from '../../../src/game/owf/session/save';
import { isSessionSave, restoreSession, snapshotWorld } from '../../../src/game/owf/session/session-save';
import { coreContent } from '../../helpers/content';

describe('save slots', () => {
  const g = createSim({ content: coreContent(), seed: 3, rings: 1 });
  g.advance(2);
  const save = snapshotGame(g, { style: 'B' }, '2026-10-07T12:00:00Z');

  it('writes, reads, lists and removes slots; hands a save over once', () => {
    const slots = new SaveSlots(memoryStorage());
    expect(slots.write('1', save)).toEqual({ ok: true });
    expect(slots.read('1')).toEqual({ ok: true, save });
    expect(slots.info('1')).toMatchObject({ day: 1, seed: 3, rings: 1, v: 2, savedAt: '2026-10-07T12:00:00Z' });
    slots.remove('1');
    expect(slots.read('1')).toBeNull();
    expect(slots.stage(save)).toBe(true);
    expect(slots.staged()?.seed).toBe(3);
    expect(slots.staged()).toBeNull();
  });

  it('a save carries its farm, and a staged save can be read before it is taken', () => {
    const slots = new SaveSlots(memoryStorage()),
      farm = { address: '&pack=build&farm=tight', pack: { v: 1 } },
      withFarm = snapshotGame(g, {}, '', [], farm);

    expect(slots.stage(withFarm)).toBe(true);
    expect(slots.peek()?.farm).toEqual(farm);
    expect(slots.staged()?.farm).toEqual(farm);
    expect(slots.peek()).toBeNull();
    expect(save.farm).toBeUndefined();
  });

  it('a save names its mods by their hash, and carries one given inline whole', () => {
    const slots = new SaveSlots(memoryStorage()),
      mods = [
        { id: 'example', hash: '0123456789abcdef', atStart: true, url: 'mods/example' },
        {
          id: 'guard',
          hash: 'fedcba9876543210',
          atStart: false,
          body: { manifest: { id: 'guard' }, files: {}, code: null },
        },
      ],
      withMods = snapshotGame(g, {}, '', ['example'], undefined, mods);

    expect(slots.write('2', withMods)).toEqual({ ok: true });
    expect(slots.read('2')).toEqual({ ok: true, save: withMods });
    expect(withMods.mods).toEqual(mods);
    expect(save.mods).toBeUndefined();
  });

  it('says why when storage is full', () => {
    const full: KeyValueStore = {
      get: () => null,
      remove: () => {},
      set: () => {
        throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
      },
    };

    expect(new SaveSlots(full).write('quick', save)).toEqual({ ok: false, why: 'the browser’s storage is full' });
    const s = new Settings(full);
    s.set('autosave', 'off'); // (ignored quietly)
    expect(s.get('autosave')).toBeNull();
  });
});

describe('the 3D app saves v3', () => {
  it('keeps a world as a session save with its summary, and it continues exactly as a session', () => {
    const C = coreContent(),
      g = createSim({ content: C, seed: 5, rings: 1 });

    g.advance(6);

    const save = snapshotWorld(g, { style: 'B' }, '2026-11-28T12:00:00Z', []),
      slots = new SaveSlots(memoryStorage());

    expect(save.v).toBe(3);
    expect(save.phase).toBe('construct');
    expect(slots.write('1', save)).toEqual({ ok: true });
    expect(slots.info('1')).toMatchObject({ seed: 5, rings: 1, v: 3, day: 1 });

    const r = slots.read('1');

    if (!r?.ok || !isSessionSave(r.save)) throw new Error('not read back as v3');
    const s = restoreSession(coreContent(), r.save);

    g.advance(12);
    s.game?.advance(12);
    // (the same world, and the session's own record of it, which a world on its own hasn't)
    const a = s.game?.store.snapshot();

    expect(a?.resources.session).toEqual({ phase: 'construct', seed: 5 });

    if (a) delete a.resources.session;
    expect(a).toEqual(g.store.snapshot());
  });
});
