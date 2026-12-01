// Small math shared by the sim and its views. Positions are { x, z } in drawn metres (x east, z south); headings:
// the bow points along (cos h, -sin h), a larger h turns to port.

/** A position on the sea (or the land): drawn metres east (x) and south (z). */
export interface P2 {
  x: number;
  z: number;
}

export interface Pose extends P2 {
  heading: number;
}

export const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));

export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

/** Hermite smoothstep of x between edges a and b (a may exceed b, for a falling step). */
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);

  return t * t * (3 - 2 * t);
};

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** An angle wrapped into (-π, π]. */
export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export const dist = (a: P2, b: P2): number => Math.hypot(a.x - b.x, a.z - b.z);

/** The unit vector from a toward b. */
export const unit = (a: P2, b: P2): P2 => {
  const d = dist(a, b) || 1;

  return { x: (b.x - a.x) / d, z: (b.z - a.z) / d };
};

/** The point m metres from a along unit direction d. */
export const along = (a: P2, d: P2, m: number): P2 => ({ x: a.x + d.x * m, z: a.z + d.z * m });

/** The heading of a direction (the convention above). */
export const headingOf = (d: P2): number => Math.atan2(-d.z, d.x);

/** Distance from p to the segment a-b. */
export function distToSegment(p: P2, a: P2, b: P2): number {
  const dx = b.x - a.x,
    dz = b.z - a.z,
    L2 = dx * dx + dz * dz || 1;

  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / L2));

  return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
}

/** Standard normal CDF (Abramowitz-Stegun 7.1.26 via erf), accurate to ~1e-7. */
export function phi(x: number): number {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);

  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);

  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}
