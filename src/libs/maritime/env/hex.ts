// Pointy-top hex grid in axial coordinates (q, r); x east, z south; `size` = centre-to-corner.
// https://www.redblobgames.com/grids/hexagons/ conventions.
import type { P2 } from '../../../kernel';

export const SQRT3 = Math.sqrt(3);

export interface Axial {
  q: number;
  r: number;
}

export function axialToWorld(q: number, r: number, size: number): P2 {
  return { x: size * SQRT3 * (q + r / 2), z: size * 1.5 * r };
}

export function axialRound(q: number, r: number): Axial {
  const s = -q - r;

  let rq = Math.round(q),
    rr = Math.round(r);

  const rs = Math.round(s);

  const dq = Math.abs(rq - q),
    dr = Math.abs(rr - r),
    ds = Math.abs(rs - s);

  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;

  return { q: rq, r: rr };
}

export function worldToAxial(x: number, z: number, size: number): Axial {
  return axialRound(((SQRT3 / 3) * x - z / 3) / size, ((2 / 3) * z) / size);
}

export function hexDistance(a: Axial, b: Axial): number {
  return (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
}

export function cellsWithin(radius: number): Axial[] {
  const out: Axial[] = [];

  for (let q = -radius; q <= radius; q++)
    for (let r = Math.max(-radius, -q - radius); r <= Math.min(radius, -q + radius); r++) out.push({ q, r });

  return out;
}

export const hexKey = (q: number, r: number): string => `${q},${r}`;
