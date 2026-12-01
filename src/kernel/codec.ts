// Encodings for saves: JSON that keeps Infinity and NaN (the marine sim and some clocks use them), and run-length
// coding for large byte grids (the survey's coverage: a million cells, mostly empty or full).

import { isNumber, isString, type Json } from './json';
import { lookup } from './lookup';

const NUM = { '∞': Infinity, '-∞': -Infinity, NaN: NaN } satisfies Record<string, number>;

/** Plain data (a save, a snapshot) as JSON text, Infinity and NaN kept as strings. */
export function toJSON<T>(value: T, space?: number): string {
  const replacer = (_k: string, v: Json | undefined) =>
    isNumber(v) && !Number.isFinite(v) ? (Number.isNaN(v) ? 'NaN' : v > 0 ? '∞' : '-∞') : v;

  return JSON.stringify(value, replacer, space);
}

/** JSON text back to plain data, Infinity and NaN restored: Json, for the caller to check before using it. */
export function fromJSON(text: string): Json {
  const reviver = (_k: string, v: Json) => (isString(v) ? (lookup(NUM, v) ?? v) : v);

  // SAFETY: JSON.parse returns JSON values, and the reviver only swaps strings for numbers.
  return JSON.parse(text, reviver) as Json;
}

/** Any value as plain JSON (a copy, Infinity and NaN kept; undefined is null): what a log or an answer carries. */
export const plain = <T>(v: T): Json => (v === undefined ? null : fromJSON(toJSON(v)));

/** A value as text: a string as itself, anything else as its JSON. */
export const textOf = (v: Json | undefined): string => (isString(v) ? v : toJSON(v ?? null));

/** Run-length code bytes as (value, count ≤ 255) pairs, base64. */
export function rle(bytes: Uint8Array): string {
  const out: number[] = [];

  for (let i = 0; i < bytes.length;) {
    const v = bytes[i];
    let n = 1;

    while (n < 255 && i + n < bytes.length && bytes[i + n] === v) n++;
    out.push(v, n);
    i += n;
  }

  let s = '';

  for (let i = 0; i < out.length; i += 8192) s += String.fromCharCode(...out.slice(i, i + 8192));

  return btoa(s);
}

/** Decode `rle()` into `into` (which must be large enough). */
export function unrle(b64: string, into: Uint8Array): Uint8Array {
  const s = atob(b64);
  let k = 0;

  for (let i = 0; i + 1 < s.length; i += 2) {
    const v = s.charCodeAt(i),
      n = s.charCodeAt(i + 1);

    into.fill(v, k, k + n);
    k += n;
  }

  return into;
}
