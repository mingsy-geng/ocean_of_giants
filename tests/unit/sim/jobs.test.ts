// The job engine on hand-made plans: limits by key, function or none; the GO; pausing and aborting past a limit;
// effects; unknown behaviour named in data fails loudly.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../../src/game/owf/session/create';
import { CREW, VESSEL, type Crew } from '../../../src/libs/maritime/components';
import {
  JOBS,
  go,
  limitOf,
  needsGo,
  pending,
  startStep,
  tickCrew,
  workStep,
} from '../../../src/libs/maritime/jobs/engine';
import { coreContent, freshContent } from '../../helpers/content';
import type { StepSpec } from '../../../src/libs/maritime/jobs/spec';
import type { Game } from '../../../src/game/owf/session/game';

const game = (content = coreContent()) => createSim({ content, seed: 7, rings: 1 });

/** Sea Giant (yours) with a plan of her own, on hire at her berth. */
function withPlan(g: Game, plan: StepSpec[]): Crew {
  const c = g.store.req('wtiv', CREW);
  Object.assign(c, { onHire: true, offHire: false, plan, i: 0, state: 'ready', committed: false });

  return c;
}

describe('the job engine', () => {
  it('resolves limits by key, by function, or none', () => {
    const g = game(),
      c = g.store.req('wtiv', CREW);

    const st = workStep('t', 'Test', 1, 'work', 'lift_blade');
    expect(limitOf(g, c, st)).toEqual({ wind: 10 });
    expect(limitOf(g, c, { ...st, limit: null })).toBeNull();
    expect(limitOf(g, c, { ...st, limit: { fn: 'ctvTransfer' } })?.hs).toBeGreaterThan(0);
    expect(() => limitOf(g, c, { ...st, limit: 'no_such_limit' })).toThrow(/unknown limit/);
  });

  it('asks yours for a GO on a critical step, and commits on it', () => {
    const g = game();
    const c = withPlan(g, [workStep('lift', 'Lift something', 1, 'lift', null, { critical: true })]);
    expect(needsGo(g, c)).toBe(true);
    expect(pending(g).map((x) => x.id)).toEqual(['wtiv']);
    const decisions: string[] = [];
    g.events.on('decision', (e) => decisions.push(e.crew));
    tickCrew(g, c, 0.1);
    expect(decisions).toEqual(['wtiv']);
    expect(c.state).toBe('ready'); // waiting for you
    expect(go(g, 'wtiv').ok).toBe(true);
    expect(g.store.resource(JOBS).gos.at(-1)).toMatchObject({ crew: 'wtiv', source: 'player', outcome: null });
    tickCrew(g, c, 0.1);
    expect(c.state).toBe('working');
    expect(go(g, 'wtiv')).toEqual({ ok: false, why: 'Nothing to start' });
  });

  it('runs effects when a step is done, then plans again', () => {
    const g = game();

    const c = withPlan(g, [
      workStep('w', 'Work', 0.2, 'work', null, {
        onDone: [
          { fn: 'cargo', add: 3 },
          { fn: 'note', text: 'did it', kind: 'good' },
        ],
      }),
    ]);

    const logs: string[] = [];
    g.events.on('log', (e) => logs.push(e.text));

    for (let k = 0; k < 6; k++) tickCrew(g, c, 0.1);
    expect(c.cargo).toBe(3);
    expect(logs).toContain('did it');
  });

  it('pauses a pausable step past its limit (losing a little) and aborts the rest (losing it all)', () => {
    const content = freshContent();
    content.rules.limits.never = { hs: 0.001 };
    const g = game(content);

    const pausing = withPlan(g, [
      workStep('lay', 'Lay', 5, 'lay', null, { past: 'pause', holdLoss: 0.5, limitMid: 'never' }),
    ]);

    startStep(g, pausing);
    pausing.progress = 2;
    tickCrew(g, pausing, 0.1);
    expect(pausing.state).toBe('ready');
    expect(pausing.progress).toBe(1.5);
    expect(pausing.stats.holds).toBe(1);
    const g2 = game(content);
    const aborting = withPlan(g2, [workStep('lift', 'Lift', 5, 'lift', null, { limitMid: 'never' })]);
    startStep(g2, aborting);
    aborting.progress = 2;
    const aborts: number[] = [];
    g2.events.on('step.abort', (e) => aborts.push(e.lost));
    tickCrew(g2, aborting, 0.1);
    expect(aborts).toEqual([2]);
    expect(aborting.progress).toBe(0);
  });

  it('fails loudly on a step type, condition or effect nobody registered', () => {
    const g = game();
    const c = withPlan(g, [workStep('x', 'X', 1, 'work', null, { type: 'no.such.type' })]);
    expect(() => tickCrew(g, c, 0.1)).toThrow(/unknown step type 'no.such.type'/);
    const c2 = withPlan(g, [workStep('x', 'X', 1, 'work', null, { need: [{ fn: 'no_such_condition' }] })]);
    expect(() => tickCrew(g, c2, 0.1)).toThrow(/unknown condition/);
  });

  it('takes a jack-up up and down on her legs, standing as an obstacle meanwhile', () => {
    const g = game();
    const c = withPlan(g, [workStep('jackup', 'Jack up', 0.2, 'jack', null, { type: 'jack', p: { dir: 'up' } })]);
    const a = g.store.req('wtiv', VESSEL);
    a.alongside = null;
    startStep(g, c);
    expect(a.stationary).toBe(true);
    let jackAtDone = -1;
    g.events.on('step.done', (e) => {
      if (e.step === 'jackup') jackAtDone = a.jack!;
    });

    for (let k = 0; k < 10 && jackAtDone < 0; k++) tickCrew(g, c, 0.1);
    expect(jackAtDone).toBe(1);
    // (then her role plans her next job: down first, to load at the quay)
    expect(c.plan[0]?.id).toBe('jackdown');
  });
});
