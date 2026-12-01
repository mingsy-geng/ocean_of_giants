// The capture director's script (public/data/capture/*.json) is data its director can play: each
// file a capture script, each shot at a place the director knows, each crew in the roster, each lens a lens, each
// event the sim's, and its beats' frames adding up to the video's length (the capture's markers record the rest:
// tools/capture.mjs).
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conforms, fromJSON } from '../../../src/kernel';
import { CaptureScript, type CaptureShot } from '../../../src/platform/content';
import { LENS_NAMES } from '../../../src/present/ui/context';
import { SimEvents } from '../../../src/libs/maritime/events';
import { freshContent } from '../../helpers/content';

const DIR = new URL('../../../public/data/capture/', import.meta.url);

const PLACES =
  /^(view:(farm|quay|landfall|island)|vessel:[a-z0-9]+|site:[a-z0-9-]+|turbine|firstPower|landfall-from:[a-z0-9]+)$/;

describe('the capture scripts', () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));

  it.each(files)('%s is a capture script its director can play', (f) => {
    const s = fromJSON(readFileSync(new URL(f, DIR), 'utf8'));

    if (!conforms(CaptureScript, s)) throw new Error(`${f} is not a capture script`);

    const roster = new Set(freshContent().fleet.roster.map((r) => r.id)),
      shots: CaptureShot[] = [],
      crews: string[] = [],
      lenses: string[] = [],
      events: string[] = [];

    for (const b of s.beats) {
      if (b.camera) shots.push(b.camera);

      crews.push(...(b.hold ?? []));
      lenses.push(...(b.lens ?? []));

      if (b.endOn) events.push(b.endOn);

      for (const c of b.cut ?? []) {
        if ('into' in c) crews.push(c.into.crew);
        else if ('dayLift' in c) crews.push(c.dayLift);
        else if ('event' in c.until) events.push(c.until.event);
        else if ('call' in c.until) crews.push(c.until.call);
      }

      for (const a of b.at ?? []) {
        if (a.camera) shots.push(a.camera);

        if (a.go) crews.push(a.go);

        lenses.push(...(a.lens ?? []));
      }
    }

    expect(shots.filter((x) => !PLACES.test(x.at))).toEqual([]);
    expect(shots.filter((x) => x.at.startsWith('vessel:') && !roster.has(x.at.slice(7)))).toEqual([]);
    expect(crews.filter((c) => !roster.has(c))).toEqual([]);
    expect(lenses.filter((l) => !LENS_NAMES.some((n) => n === l))).toEqual([]);
    expect(events.filter((e) => !(e in SimEvents.properties))).toEqual([]);
    expect(new Set(s.beats.map((b) => b.id)).size).toBe(s.beats.length);
  });
});
