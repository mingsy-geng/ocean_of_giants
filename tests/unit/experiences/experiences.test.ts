// The experiences the build ships: each manifest is an experience; the guided demo runs about three
// minutes, each narrated beat has its voice, and each of its cuts happens on its seed (played headless, as the
// director plays them: the clock run, the calls answered, until the beat's condition holds).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conforms, fromJSON } from '../../../src/kernel';
import { Experience } from '../../../src/platform/content';
import { createSim } from '../../../src/game/owf/session/create';
import { autopilot } from '../../../src/game/owf/session/autopilot';
import { conditionMet, type StepClock } from '../../../src/game/owf/session/conditions';
import { freshContent } from '../../helpers/content';

const DIR = new URL('../../../public/data/experiences/', import.meta.url);
const VOICE = new URL('../../../public/voice/demo/', import.meta.url);

const read = (f: string) => fromJSON(readFileSync(new URL(f, DIR), 'utf8'));

describe('the experiences', () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));

  it.each(files)('%s is an experience', (f) => {
    expect(conforms(Experience, read(f))).toBe(true);
  });

  it('ships the game, a sandbox, a guided demo and a study', () => {
    const kinds = files.map((f) => {
      const e = read(f);

      return conforms(Experience, e) ? e.kind : null;
    });

    expect(new Set(kinds)).toEqual(new Set(['game', 'sandbox', 'demo', 'study']));
  });

  it('the guided demo: about three minutes, every line voiced, every cut reached on its seed', () => {
    const e = read('turbine-demo.json');

    if (!conforms(Experience, e) || !e.beats) throw new Error('no demo');
    const seconds = e.beats.reduce((s, b) => s + b.seconds, 0);
    expect(seconds).toBeGreaterThan(150);
    expect(seconds).toBeLessThan(210);

    for (const b of e.beats) if (b.say) expect(existsSync(new URL(`${b.id}.mp3`, VOICE)), b.id).toBe(true);

    // the cuts, in order, on the demo's game (its address's seed and rings)
    const q = new URLSearchParams(e.address ?? ''),
      g = createSim({ content: freshContent(), seed: Number(q.get('seed') ?? 7), rings: Number(q.get('rings') ?? 3) });

    for (const b of e.beats) {
      if (b.cut) {
        const since = g.t,
          at: StepClock = { t: null };

        while (!conditionMet(g, b.cut, since, new Set(), at) && g.t - since < 24 * 60) {
          autopilot(g, e.auto ?? 0.6);
          g.advance(0.1);
        }

        expect(conditionMet(g, b.cut, since, new Set(), at), `${b.id}: its cut never came`).toBe(true);
      }

      // (the beat plays: the clock at its rate for its seconds)
      const end = g.t + (b.rate ?? 0) * b.seconds;

      while (g.t < end - 1e-9) {
        autopilot(g, e.auto ?? 0.6);
        g.advance(Math.min(0.25, end - g.t));
      }
    }
  }, 600_000);
});
