/** A cheap hash of a point to [0, 1) (the shader-style fract(sin)), for scattering the land's and the creatures' detail. */
export const hash2 = (x: number, y: number): number => {
  const t = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;

  return t - Math.floor(t);
};
