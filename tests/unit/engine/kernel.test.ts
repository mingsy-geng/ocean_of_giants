import { describe, expect, it, vi } from 'vitest';
import {
  CommandBus,
  EventBus,
  PluginHost,
  Registry,
  Rng,
  Schedule,
  SmoothNoise,
  fromJSON,
  gaussian,
  mulberry32,
  phi,
  rle,
  smoothstep,
  toJSON,
  unrle,
  wrapAngle,
  type Plugin,
} from '../../../src/kernel';
import leaf from '../../fixtures/model-baseline.json';

describe('Schedule', () => {
  it('runs systems by order, ties in the order added, and skips disabled ones', () => {
    const ran: string[] = [];
    const s = new Schedule<{ on: boolean }>();

    const sys = (id: string, order: number, enabled?: (c: { on: boolean }) => boolean) => ({
      id,
      order,
      enabled,
      run: () => ran.push(id),
    });

    s.add(sys('b', 10))
      .add(sys('a', 0))
      .add(sys('c', 10))
      .add(sys('off', 5, (c) => c.on));
    s.run({ on: false }, 0.1);
    expect(ran).toEqual(['a', 'b', 'c']);
    s.replace({ id: 'b', order: 20, run: () => ran.push('B') });
    ran.length = 0;
    s.run({ on: true }, 0.1);
    expect(ran).toEqual(['a', 'off', 'c', 'B']);
    expect(() => s.add(sys('a', 1))).toThrow(/already/);
    s.remove('a');
    expect(s.has('a')).toBe(false);
  });
});

describe('EventBus', () => {
  it('delivers typed events, once and any', () => {
    const bus = new EventBus<{ ping: number; done: void }>();
    const got: number[] = [];
    const off = bus.on('ping', (n) => got.push(n));
    const once = vi.fn();
    bus.once('ping', once);
    const any = vi.fn();
    bus.onAny(any);
    bus.emit('ping', 1);
    bus.emit('ping', 2);
    off();
    bus.emit('ping', 3);
    bus.emit('done', undefined);
    expect(got).toEqual([1, 2]);
    expect(once).toHaveBeenCalledTimes(1);
    expect(any).toHaveBeenCalledTimes(4);
  });
});

describe('CommandBus', () => {
  it('validates, applies, logs and refuses unknown commands', () => {
    const ctx = { n: 0, t: 5 };

    // 'nope' is in the command map but never registered: dispatching it must refuse
    const bus = new CommandBus<typeof ctx, { add: { by: number }; nope: Record<string, never> }>(
      () => ctx,
      () => ctx.t,
    );

    bus.register('add', {
      validate: (_c, p) => (p.by < 0 ? 'no negatives' : null),
      apply: (c, p) => ((c.n += p.by), { ok: true }),
    });
    bus.recording = true;
    expect(bus.dispatch('add', { by: 2 })).toEqual({ ok: true });
    expect(bus.dispatch('add', { by: -1 })).toEqual({ ok: false, why: 'no negatives' });
    expect(ctx.n).toBe(2);
    expect(bus.log).toEqual([
      { t: 5, type: 'add', payload: { by: 2 }, ok: true },
      { t: 5, type: 'add', payload: { by: -1 }, ok: false },
    ]);
    expect(bus.dispatch('nope', {})).toEqual({ ok: false, why: "unknown command 'nope'" });
    expect(() => bus.register('add', { apply: () => ({ ok: true }) })).toThrow(/already/);
  });
});

describe('Registry', () => {
  it('adds, replaces and fails loudly on unknown keys', () => {
    const r = new Registry<number>('role');
    r.add('a', 1);
    expect(() => r.add('a', 2)).toThrow(/role 'a' is already/);
    r.replace('a', 3);
    expect(r.require('a')).toBe(3);
    expect(() => r.require('b')).toThrow(/unknown role 'b' \(registered: a\)/);
    expect(r.keys()).toEqual(['a']);
    expect(r.size).toBe(1);
  });
});

describe('PluginHost', () => {
  const p = (id: string, dependsOn: string[] = []): Plugin<string[]> => ({
    id,
    dependsOn,
    register: (api) => {
      api.push(id);
    },
  });

  it('orders plugins after their dependencies', async () => {
    const api: string[] = [];
    const host = new PluginHost<string[]>().use(p('ui', ['sim']), p('sim', ['engine']), p('engine'), p('mod', ['ui']));
    await host.registerAll(api);
    expect(api).toEqual(['engine', 'sim', 'ui', 'mod']);
  });
  it('reports missing dependencies and cycles', () => {
    expect(() => new PluginHost<string[]>().use(p('a', ['zz'])).ordered()).toThrow(/needs 'zz'/);
    expect(() => new PluginHost<string[]>().use(p('a', ['b']), p('b', ['a'])).ordered()).toThrow(/cycle/);
  });
});

describe('Rng', () => {
  it("draws the baseline's numbers for a seed", () => {
    const r = new Rng(42);
    const draws = Array.from({ length: 8 }, () => +r.next().toPrecision(12));
    expect(draws).toEqual(leaf.rng);
    expect(+mulberry32(42)().toPrecision(12)).toBe(leaf.rng[0]);
  });
  it('saves and restores its state', () => {
    const a = new Rng(7);
    a.next();
    const b = new Rng(0);
    b.state = a.state;
    expect(b.next()).toBe(a.next());
  });
  it('gives normal draws and unit-variance smooth noise', () => {
    const r = new Rng(1);

    let s = 0,
      s2 = 0;

    for (let i = 0; i < 20000; i++) {
      const g = gaussian(r.next);
      s += g;
      s2 += g * g;
    }

    expect(Math.abs(s / 20000)).toBeLessThan(0.03);
    expect(Math.abs(s2 / 20000 - 1)).toBeLessThan(0.05);
    const n = new SmoothNoise(3, 18, 1000);
    expect(n.at(0)).toBe(n.at(-5));
    expect(Number.isFinite(n.at(999))).toBe(true);
  });
});

describe('math and codecs', () => {
  it('phi, smoothstep and angle wrapping', () => {
    expect(phi(0)).toBeCloseTo(0.5, 7);
    expect(phi(1.96)).toBeCloseTo(0.975, 3);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
    expect(smoothstep(1, 0, 0.25)).toBeCloseTo(0.84375, 9);
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(Math.PI, 9);
  });
  it('JSON keeps Infinity and NaN; RLE round-trips', () => {
    expect(fromJSON(toJSON({ a: Infinity, b: -Infinity, c: NaN }))).toEqual({ a: Infinity, b: -Infinity, c: NaN });
    const bytes = new Uint8Array(70000);
    bytes.fill(255, 1000, 50000);
    bytes[60000] = 7;
    expect(Array.from(unrle(rle(bytes), new Uint8Array(70000)))).toEqual(Array.from(bytes));
  });
});
