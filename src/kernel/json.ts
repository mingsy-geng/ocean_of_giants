// Plain JSON data: what content packs, saves, settings and snapshots are made of. Data from outside (a file, a save, the
// browser's storage) comes in as Json; the type guards here are where code checks it before reading it as the game's
// own types. Numbers include Infinity and NaN, which codec.ts carries through JSON text.

export type Json = null | boolean | number | string | Json[] | JsonObject;

export interface JsonObject {
  [key: string]: Json;
}

export const isJsonObject = (v: Json | undefined): v is JsonObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export const isString = <T>(v: T | string): v is string => typeof v === 'string';

export const isNumber = <T>(v: T | number): v is number => typeof v === 'number';

/** A value read as an object: itself, or {} when it is not one (a table's read that must be one). */
export const objectOf = (v: Json | undefined): JsonObject => (isJsonObject(v) ? v : {});

/** The value at a JSON pointer (`/fleet/0/name`) within `v`. */
export function valueAt(v: Json | undefined, path: string): Json | undefined {
  let at = v;

  for (const raw of path.split('/').slice(1)) {
    const k = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    at = Array.isArray(at) ? at[Number(k)] : isJsonObject(at) ? at[k] : undefined;
  }

  return at;
}
