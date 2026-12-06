// What `issues` says against a union: not "Expected union value", but what is wrong against the member the value was
// meant for (by its tag, or the one it misses least among those of its kind), or what the value may be.
import { Type } from '@sinclair/typebox';
import { describe, expect, it } from 'vitest';
import { issues, type Json } from '../../../src/kernel';

const first = (schema: Parameters<typeof issues>[0], value: Json) => issues(schema, value, 1)[0];

describe('issues against a union', () => {
  const Mode = Type.Union([Type.Literal('next'), Type.Literal('queue')]);

  const Helm = Type.Union([
    Type.Object({ kind: Type.Literal('hold'), x: Type.Number(), z: Type.Number() }),
    Type.Object({ kind: Type.Literal('port') }),
  ]);

  const Setting = Type.Union([
    Type.Object({ key: Type.Union([Type.Literal('start'), Type.Literal('drones')]), value: Type.Number() }),
    Type.Object({ key: Type.Literal('fly'), value: Type.Boolean() }),
  ]);

  const Order = Type.Object({
    order: Type.Union([Type.Object({ goAt: Type.Number(), waitBelow: Type.Number() }), Type.Null()]),
  });

  it('lists the literals a value may be', () => {
    expect(first(Mode, 'later')).toEqual({ path: '/', message: "Expected one of 'next', 'queue'" });
  });

  it("names a tagged union's tags, or says what is wrong against the member tagged", () => {
    expect(first(Helm, { kind: 'dock' })).toEqual({ path: '/kind', message: "Expected one of 'hold', 'port'" });
    expect(first(Helm, { kind: 'hold', x: 1 })).toEqual({ path: '/z', message: 'Expected required property' });
    expect(first(Setting, { key: 'zz', value: 1 })).toEqual({
      path: '/key',
      message: "Expected one of 'start', 'drones', 'fly'",
    });
    expect(first(Setting, { key: 'fly', value: 1 })).toEqual({ path: '/value', message: 'Expected boolean' });
  });

  it("says what is wrong against the member of the value's kind, or what kinds it may be", () => {
    expect(first(Order, { order: { goAt: 0.7 } })).toEqual({
      path: '/order/waitBelow',
      message: 'Expected required property',
    });
    expect(first(Order, { order: 'soon' })).toEqual({ path: '/order', message: 'Expected an object or null' });
    expect(first(Type.Union([Helm, Type.Null()]), 3)).toEqual({ path: '/', message: 'Expected an object or null' });
  });

  it('leaves what is not a union as the checker says it', () => {
    expect(first(Type.Object({ n: Type.Number() }), { n: 'x' })).toEqual({ path: '/n', message: 'Expected number' });
    expect(issues(Mode, 'next')).toEqual([]);
  });
});
