// The wake films (present/render/splats): the .wsplat reader refuses what is not a film and reads what is; the
// clock that locks a film to a rotor follows its blades' azimuth in the film's convention (a blade at azimuth psi
// points along (0, sin psi, -cos psi) in the wake's frame: x downwind, y left, z up) through a third of a turn at a
// time; and a turbine's wakedness follows its inflow. Which turbines trail a wake: under the lens every
// one standing (a still rotor its parked film), the selected one alone; in the weather the nearest few turning. A
// parked film streams at the wind's speed.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseWakeFilm, type WakeFilmHeader } from '../../../src/present/render/splats/film';
import { WakeClock } from '../../../src/present/render/splats/wakesplats';
import { stillRate, turning, wakedness, wakeFilms, wakesWanted } from '../../../src/present/render/views/wakesplatview';
import type { Site } from '../../../src/libs/maritime/components';

/** A film of `np` particles (nseed x ne) and `samples` ages, its header as given (with the counts filled in). */
function film(over: Partial<WakeFilmHeader> | { spin: number } = {}, cut = 0): ArrayBuffer {
  const nseed = 2,
    ne = 3,
    samples = 4;

  const header = {
    version: 1,
    np: nseed * ne,
    samples,
    nseed,
    nstreak: 1,
    ne,
    de: 1 / 3,
    loop: 1,
    life: 1,
    d0: 0.05,
    g: 0.5,
    seeds: [
      [1, 0, 0.01, 1],
      [0.5, 2, 0.02, 0],
    ],
    hub: 1.25,
    ct: 0.78,
    cp: 0.48,
    tsr: 9,
    bounds: [0, -1, -1.2, 4, 1, 1],
    source: 'a test',
    ...over,
  };

  let text = JSON.stringify(header);

  while (text.length % 4) text += ' ';

  const n = nseed * ne * samples * 4,
    buf = new ArrayBuffer(12 + text.length + 2 * n - cut),
    dv = new DataView(buf);

  new Uint8Array(buf).set(new TextEncoder().encode('WSPL'), 0);
  dv.setUint32(4, 1, true);
  dv.setUint32(8, text.length, true);
  new Uint8Array(buf).set(new TextEncoder().encode(text), 12);

  return buf;
}

describe('a wake film', () => {
  it('is read with its header and its data', () => {
    const f = parseWakeFilm(film());

    expect(f.header.np).toBe(6);
    expect(f.header.seeds[1]).toEqual([0.5, 2, 0.02, 0]);
    expect(f.data.length).toBe(6 * 4 * 4);
  });

  it('is read at version 2, with its inflow and its velocity profiles', () => {
    const profiles = {
      x: [2, 4],
      y: [-1, 0, 1],
      dy: [
        [0, 0.4, 0],
        [0.1, 0.3, 0.1],
      ],
      z: [-1, 0, 1],
      dz: [
        [0, 0.4, 0],
        [0.1, 0.3, 0.1],
      ],
    };

    const buf = film({ version: 2, veer: 12, froude: 2, shear: 0.14, profiles });

    new DataView(buf).setUint32(4, 2, true);
    const f = parseWakeFilm(buf);

    expect(f.header.version).toBe(2);
    expect(f.header.froude).toBe(2);
    expect(f.header.profiles?.dy[1]).toEqual([0.1, 0.3, 0.1]);
  });

  it("says a parked rotor's film keeps its blades still (and a turning one's, by leaving it out, turns)", () => {
    expect(parseWakeFilm(film({ spin: 0 })).header.spin).toBe(0);
    expect(parseWakeFilm(film()).header.spin).toBeUndefined();
    expect(() => parseWakeFilm(film({ spin: 2 }))).toThrow();
  });

  it('is refused without its mark, at another version, cut short or inconsistent', () => {
    const bad = film();
    new Uint8Array(bad)[0] = 'X'.charCodeAt(0);
    expect(() => parseWakeFilm(bad)).toThrow(/not a wake film/);
    const v2 = film();
    new DataView(v2).setUint32(4, 3, true);
    expect(() => parseWakeFilm(v2)).toThrow(/version 3/);
    expect(() => parseWakeFilm(film({}, 8))).toThrow(/cut short/);
    expect(() => parseWakeFilm(film({ np: 7 }))).toThrow(/nseed x ne/);
    expect(() => parseWakeFilm(film({ seeds: [[1, 0, 0, 1]] }))).toThrow(/seeds/);
  });
});

describe("the film's clock", () => {
  const east = { x: 1, z: 0 };
  // facing downwind (east, world x) with y up, the wake's left (its +y) is north (world -z)
  const blade = (psi: number) => new THREE.Vector3(0, -Math.cos(psi), -Math.sin(psi));

  it('reads a blade in the film convention', () => {
    expect(WakeClock.azimuth(blade(0), east)).toBeCloseTo(0);
    expect(WakeClock.azimuth(blade(Math.PI / 2), east)).toBeCloseTo(Math.PI / 2);
    expect(WakeClock.azimuth(new THREE.Vector3(0, -1, 0), { x: 0, z: 1 })).toBeCloseTo(0);
  });

  it('follows the rotor through whole turns, whichever blade it is given', () => {
    const c = new WakeClock();
    let t = 0;

    for (let i = 0; i <= 300; i++) t = c.blade(blade(0.1 + (2 * Math.PI * i) / 100), east);
    // three turns on from where it started (any blade would do: a third of a turn looks the same)
    expect(t).toBeCloseTo(0.1 / (2 * Math.PI) + 3, 6);
    // the same rotor read off another blade (a third of a turn on) keeps the time modulo a third
    expect(((c.blade(blade(0.1 + (2 * Math.PI) / 3), east) - t) * 3) % 1).toBeCloseTo(0, 6);
  });

  it('stands still with the rotor', () => {
    const c = new WakeClock();
    const t0 = c.blade(blade(1), east);

    expect(c.blade(blade(1), east)).toBe(t0);
  });
});

describe("a farm's films", () => {
  it("are its turbine model's, the nearest of the three simulated", () => {
    expect(wakeFilms(18).free).toEqual(['wakes/t18-tips.wsplat', 'wakes/t18-mist.wsplat']);
    expect(wakeFilms(14).waked[0]).toBe('wakes/t15-waked-tips.wsplat');
    expect(wakeFilms(11).free[1]).toBe('wakes/t12-mist.wsplat');
  });

  it("are its hub height's where a model has films at two (Harmony's 18 MW on 180 m)", () => {
    expect(wakeFilms(18, 162).free[0]).toBe('wakes/t18-tips.wsplat');
    expect(wakeFilms(18, 180).free).toEqual(['wakes/t18-h180-tips.wsplat', 'wakes/t18-h180-mist.wsplat']);
    expect(wakeFilms(18, 175).waked[1]).toBe('wakes/t18-h180-waked-mist.wsplat');
    expect(wakeFilms(15, 180).free[0]).toBe('wakes/t15-tips.wsplat');
  });

  it('have a parked rotor for each model', () => {
    expect(wakeFilms(15).parked).toEqual(['wakes/t15-parked-tips.wsplat', 'wakes/t15-parked-mist.wsplat']);
    expect(wakeFilms(18, 180).parked[1]).toBe('wakes/t18-h180-parked-mist.wsplat');
  });
});

describe('the turbines that trail a wake', () => {
  const site = (id: string, x: number, o: Partial<Site> = {}): Site => ({
    id,
    name: id,
    x,
    z: 0,
    future: false,
    found: 2,
    stage: 6,
    live: true,
    run: true,
    ct: 0.78,
    u: 9,
    scour: 1,
    hole: 0,
    busy: null,
    depth: 30,
    ...o,
  });

  const farm = [
    site('T1', 0),
    site('T2', 1000),
    site('T3', 2000, { fault: 'f1', run: false, ct: 0 }),
    site('T4', 3000, { run: true, ct: 0, u: 2 }), // under its cut-in: still
    site('T5', 4000, { live: false, run: false, ct: 0 }), // up, waiting to be commissioned: still
    site('T6', 5000, { live: false, stage: 3, run: false }), // going up: none
    site('OSS', 6000, { station: true }),
  ];

  const ids = (w: ReturnType<typeof wakesWanted>) => w.map((x) => `${x.kind}:${x.site.id}`);
  const at = { x: 0, z: 0 };

  it('are, under the lens, every turbine standing: the turning ones running, the still ones parked', () => {
    expect(turning(farm[0])).toBe(true);
    expect(turning(farm[3])).toBe(false);
    expect(ids(wakesWanted(farm, { lens: true, natural: false, selected: null, focus: at }))).toEqual([
      'run:T1',
      'run:T2',
      'parked:T3',
      'parked:T4',
      'parked:T5',
    ]);
  });

  it('are the selected one alone (a still one by its parked wake), or all if the selection is not a turbine', () => {
    expect(ids(wakesWanted(farm, { lens: true, natural: true, selected: 'T2', focus: at }))).toEqual(['run:T2']);
    expect(ids(wakesWanted(farm, { lens: true, natural: false, selected: 'T3', focus: at }))).toEqual(['parked:T3']);
    expect(wakesWanted(farm, { lens: true, natural: false, selected: 'T6', focus: at })).toHaveLength(5);
  });

  it('are, in the weather, the nearest few turning ones (none without the lens or the weather)', () => {
    expect(ids(wakesWanted(farm, { lens: false, natural: true, selected: null, focus: { x: 1200, z: 0 } }))).toEqual([
      'run:T2',
      'run:T1',
    ]);
    expect(wakesWanted(farm, { lens: false, natural: false, selected: null, focus: at })).toEqual([]);
  });

  it("stream a parked rotor's film at the wind's speed (in the turning film's revolutions)", () => {
    // a revolution of a TSR 9 film streams 2 pi R / 9: at 9 m/s past a 120 m rotor, 0.107 of one a second
    expect(stillRate(9, 120)).toBeCloseTo((9 * 9) / (2 * Math.PI * 120), 9);
    expect(stillRate(0, 120)).toBe(0);
    expect(stillRate(-1, 120)).toBe(0);
  });
});

describe('wakedness', () => {
  it('is nothing in the free stream and everything deep in a wake', () => {
    expect(wakedness(10, 10)).toBe(0);
    expect(wakedness(9.7, 10)).toBe(0);
    expect(wakedness(7, 10)).toBe(1);
    expect(wakedness(8.8, 10)).toBeCloseTo(0.5);
    expect(wakedness(undefined, 10)).toBe(0);
  });
});
