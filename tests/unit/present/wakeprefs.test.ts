// The wakes' settings as kept (present/theme/wakes.ts) and the Wakes panel's reading of the air: a kept file reads
// back as it was written, what is missing takes the default and a spoiled file reads as the defaults; the panel says
// what the air is doing and why no wake shows.
import { describe, expect, it } from 'vitest';
import { readWakePrefs, wakePrefsText, WAKE_PREFS } from '../../../src/present/theme/wakes';
import { airNow } from '../../../src/game/owf/ui/panels/wakes';
import type { Moisture } from '../../../src/libs/maritime/env/moisture';

describe('the wakes settings', () => {
  it('read back as they were kept', () => {
    const p = {
      ...WAKE_PREFS,
      style: 'flow' as const,
      color: '#FF8800',
      opacity: 1.5,
      sheet: true,
      natural: false,
      naturalOpacity: 0.25,
    };

    expect(readWakePrefs(wakePrefsText(p))).toEqual(p);
  });

  it('take the defaults for what is missing', () => {
    expect(readWakePrefs('{"opacity": 0.5}')).toEqual({ ...WAKE_PREFS, opacity: 0.5 });
    expect(readWakePrefs(null)).toEqual(WAKE_PREFS);
  });

  it('read a spoiled file as the defaults', () => {
    expect(readWakePrefs('not json')).toEqual(WAKE_PREFS);
    expect(readWakePrefs('{"color": "white"}')).toEqual(WAKE_PREFS);
    expect(readWakePrefs('{"opacity": 9}')).toEqual(WAKE_PREFS);
    expect(readWakePrefs('{"style": "neon"}')).toEqual(WAKE_PREFS);
  });

  it('show the weather’s wakes by default', () => {
    expect(WAKE_PREFS.natural).toBe(true);
  });

  it('hide the 2D wake field at hub height by default, and keep it shown when asked', () => {
    expect(WAKE_PREFS.sheet).toBe(false);
    // (a file kept before the setting existed reads it off)
    expect(readWakePrefs('{"style": "flow"}').sheet).toBe(false);
    expect(readWakePrefs('{"sheet": true}').sheet).toBe(true);
  });
});

describe('the air, as the Wakes panel reads it', () => {
  const m = (o: Partial<Moisture> = {}): Moisture => ({ rh: 0.97, dT: 1.2, base: 75, rain: 0, u10: 7, ...o });

  it('says how visible the wakes are', () => {
    expect(airNow(m(), { tips: 0.9, mist: 0.6 }, true)).toBe(
      'Now: RH 97%, air 1.2 °C warmer than the sea, cloud base 80 m. Wakes show: the tip vortices 90%, the mist 60%.',
    );
  });

  it('says why none shows', () => {
    const none = { tips: 0, mist: 0 };

    expect(airNow(m({ rain: 0.5 }), none, true)).toContain('rain hides them');
    expect(airNow(m({ u10: 18 }), none, true)).toContain('too windy');
    expect(airNow(m({ dT: -1 }), none, true)).toContain('unstable air');
    expect(airNow(m({ rh: 0.8 }), none, true)).toContain('too dry');
  });

  it('only reads the air when the weather’s wakes are off, and nothing under the sea', () => {
    expect(airNow(m(), { tips: 0, mist: 0 }, false)).toBe(
      'Now: RH 97%, air 1.2 °C warmer than the sea, cloud base 80 m.',
    );
    expect(airNow(null, { tips: 0, mist: 0 }, true)).toBe('Under the sea: no air to read.');
  });
});
