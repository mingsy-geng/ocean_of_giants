// Smooth value noise on a coarse lattice, for the chart's terrain patches (hills, forests): seeded, so the same
// map always grows the same patches.
import * as THREE from 'three';
import { upsert } from '../../kernel';

/** A noise field over the world (0..1), from a seeded random; `cell` is the lattice's spacing (m). */
export function vnoise(rand: () => number, cell = 1400): (x: number, z: number) => number {
  const g = new Map<string, number>();

  const at = (i: number, j: number) => {
    const k = `${i},${j}`;

    return upsert(g, k, rand);
  };

  return (x, z) => {
    const fx = x / cell,
      fz = z / cell,
      i = Math.floor(fx),
      j = Math.floor(fz),
      u = fx - i,
      v = fz - j;

    const s = (t: number) => t * t * (3 - 2 * t);

    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(at(i, j), at(i + 1, j), s(u)),
      THREE.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), s(u)),
      s(v),
    );
  };
}
