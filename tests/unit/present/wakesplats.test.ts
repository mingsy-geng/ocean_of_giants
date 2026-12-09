// The wake films (present/render/splats): the .wsplat reader refuses what is not a film and reads what is; the
// clock that locks a film to a rotor follows its blades' azimuth in the film's convention (a blade at azimuth psi
// points along (0, sin psi, -cos psi) in the wake's frame: x downwind, y left, z up) through a third of a turn at a
// time; and a turbine's wakedness follows its inflow.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseWakeFilm, type WakeFilmHeader } from '../../../src/present/render/splats/film';
import { WakeClock } from '../../../src/present/render/splats/wakesplats';
import { wakedness, wakeFilms } from '../../../src/present/render/views/wakesplatview';

/** A film of `np` particles (nseed x ne) and `samples` ages, its header as given (with the counts filled in). */
function film(over: Partial<WakeFilmHeader> = {}, cut = 0): ArrayBuffer {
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
