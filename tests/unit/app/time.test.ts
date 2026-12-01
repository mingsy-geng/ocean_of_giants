// The time model: a call holds the clock until it is answered; Wait answers it; turns run a day and stop at a call;
// the speeds.
import { describe, expect, it } from 'vitest';
import { TimeController, SPEEDS } from '../../../src/shell/time';
import { createSim } from '../../../src/game/owf/session/create';
import { CREW } from '../../../src/libs/maritime/components';
import { workStep } from '../../../src/libs/maritime/jobs/engine';
import { coreContent } from '../../helpers/content';

function setup() {
  const g = createSim({ content: coreContent(), seed: 7, rings: 1 });
  const held: string[] = [];

  const time = new TimeController(() => g, {
    onHeld: () => held.push('held'),
    onDecision: () => held.push('decision'),
  });

  return { g, time, held };
}

/** A call from Sea Giant: a critical step waiting for your GO. */
function call(g: ReturnType<typeof setup>['g']) {
  Object.assign(g.store.req('wtiv', CREW), {
    onHire: true,
    offHire: false,
    plan: [workStep('lift', 'Lift', 2, 'lift', null, { critical: true })],
    i: 0,
    state: 'ready',
  });
}

describe('the time controller', () => {
  it('runs at the chosen speed, in game hours per real second', () => {
    const { g, time } = setup();
    time.adaptive = false;
    time.setSpeed(3);
    time.tick(0.5);
    expect(g.t).toBeCloseTo(SPEEDS[3] * 0.5, 9);
    expect(time.rateNow).toBe(1);
  });

  it('holds the clock on an unanswered call, until you answer', () => {
    const { g, time, held } = setup();
    call(g);
    expect(time.resume()).toBe(false);
    expect(held).toEqual(['held']);
    expect(time.paused && time.autoPaused).toBe(true);
    expect(time.unanswered().map((c) => c.id)).toEqual(['wtiv']);
    time.acknowledge('wtiv'); // Wait
    expect(time.paused).toBe(false);
    const t0 = g.t;
    time.tick(0.5);
    expect(g.t).toBeGreaterThan(t0);
  });

  it('turns: a day per press, stopping at a call', () => {
    const { g, time, held } = setup();
    time.setMode('turn');
    time.togglePause(); // +1 day

    for (let k = 0; k < 40 && time.pending > 0; k++) time.tick(1);
    expect(g.t).toBeCloseTo(24, 6);
    call(g);
    time.request(24);
    time.acked.clear();
    time.tick(1);
    expect(held).toContain('decision');
    expect(time.pending).toBe(0);
  });
});
