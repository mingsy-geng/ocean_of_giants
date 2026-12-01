// Versions and ranges, as much of semver as packs need: `*`, an exact version, `^x.y.z` (the same major;
// below 1.0, the same minor), `~x.y.z` (the same minor) and `>=x.y.z`. A missing minor or patch reads as 0.

/** The Mod API's version: a pack's `api` range is checked against it (src/api re-exports it). */
export const MOD_API_VERSION = '1.0.0';

const parse = (v: string): [number, number, number] => {
  const [a = 0, b = 0, c = 0] = v
    .replace(/^v/, '')
    .split('-')[0]
    .split('.')
    .map((x) => Number(x) || 0);

  return [a, b, c];
};

const cmp = (x: [number, number, number], y: [number, number, number]): number =>
  x[0] - y[0] || x[1] - y[1] || x[2] - y[2];

/** Does `version` fall in `range`? */
export function satisfies(version: string, range: string): boolean {
  const r = range.trim();

  if (r === '*' || r === '') return true;

  const v = parse(version);

  if (r.startsWith('>=')) return cmp(v, parse(r.slice(2))) >= 0;

  if (r.startsWith('^')) {
    const lo = parse(r.slice(1));

    if (cmp(v, lo) < 0) return false;

    return lo[0] > 0 ? v[0] === lo[0] : v[0] === 0 && v[1] === lo[1];
  }

  if (r.startsWith('~')) {
    const lo = parse(r.slice(1));

    return cmp(v, lo) >= 0 && v[0] === lo[0] && v[1] === lo[1];
  }

  return cmp(v, parse(r)) === 0;
}
