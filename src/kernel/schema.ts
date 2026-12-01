// Schemas (docs/architecture.md section 4): every contract is a TypeBox schema, which is JSON Schema, and
// its type derives from it (`Static<typeof S>`). Validation, the editors' forms, the agents' tools and the reference
// all read the same schema. This module holds the kernel's shared pieces: plain JSON, a point, a description added
// to a schema, and the check that names the path of what is wrong.
import { CloneType, Kind, Type, TypeRegistry, type Static, type TObject, type TSchema } from '@sinclair/typebox';
import { TypeCompiler, type TypeCheck } from '@sinclair/typebox/compiler';
import { TypeSystemPolicy } from '@sinclair/typebox/system';
import { isJsonObject, type Json, type JsonObject } from './json';

/** The schema with a description (what an inspector shows and the reference prints). */
export const doc = <T extends TSchema>(schema: T, description: string): T => CloneType(schema, { description });

// The sim's numbers may be Infinity (an open timer) or NaN, which a save keeps as text (codec.ts): a number is any
// number.
TypeSystemPolicy.AllowNaN = true;

// Plain JSON as kinds of their own, so their types are the kernel's `Json` and `JsonObject` (a TypeBox recursive
// union would type them anew). They read as JSON Schema's `{}` and `{ "type": "object" }`.
TypeRegistry.Set('Json', () => true);

TypeRegistry.Set('JsonObject', (_schema, value) => value instanceof Object && !Array.isArray(value));

/** Any JSON value (a mod's extra data, a script's arguments): a value parsed from JSON always is one. */
export const TJson = Type.Unsafe<Json>({ [Kind]: 'Json', default: null });

/** A JSON object of any shape. */
export const TJsonObject = Type.Unsafe<JsonObject>({ [Kind]: 'JsonObject', type: 'object', default: {} });

/** A point on the sea: metres east (x) and south (z) of the farm's centre. */
export const TP2 = Type.Object({ x: Type.Number(), z: Type.Number() });

/** A position and a heading (radians; the bow along (cos h, -sin h)). */
export const TPose = Type.Object({ x: Type.Number(), z: Type.Number(), heading: Type.Number() });

/**
 * Plain JSON without its comment keys. Data files explain themselves in keys starting with `_` (`_note`, `_ref`,
 * `_tbc`...), even inside tables keyed by id; the schemas describe the data, so a check sets the comments aside.
 */
export function uncommented(j: Json): Json {
  if (Array.isArray(j)) return j.map(uncommented);

  if (!isJsonObject(j)) return j;

  const out: JsonObject = {};

  for (const [key, v] of Object.entries(j)) if (!key.startsWith('_')) out[key] = uncommented(v);

  return out;
}

/** A wrong value: where (a JSON pointer) and why. */
export interface SchemaIssue {
  path: string;
  message: string;
}

const compiled = new WeakMap<TSchema, TypeCheck<TSchema>>();

function checker<T extends TSchema>(schema: T): TypeCheck<T> {
  const c = compiled.get(schema);

  if (c) {
    // SAFETY: the map is keyed by the schema itself, so its checker is that schema's
    return c as TypeCheck<T>;
  }

  const made = TypeCompiler.Compile(schema);
  compiled.set(schema, made);

  return made;
}

/** Is `value` what `schema` describes? */
export const conforms = <T extends TSchema, V>(schema: T, value: V): value is V & Static<T> =>
  checker(schema).Check(value);

/** What is wrong with `value` against `schema`: the first `max` issues, each at its path (empty when it conforms). */
export function issues<T extends TSchema, V>(schema: T, value: V, max = 8): SchemaIssue[] {
  const out: SchemaIssue[] = [];

  for (const e of checker(schema).Errors(value)) {
    out.push({ path: e.path || '/', message: e.message });

    if (out.length >= max) break;
  }

  return out;
}

/** A check of values by key against a table of schemas (the commands', the events'): what is wrong with
 *  a value against its key's schema (the first issue), or null; a key the table hasn't passes. */
export type TableCheck = <V>(key: string, value: V) => string | null;

export function tableCheck(table: TObject): TableCheck {
  const props = table.properties;

  return (key, value) => {
    const s = Object.hasOwn(props, key) ? props[key] : undefined;

    if (!s || conforms(s, value)) return null;
    const [first] = issues(s, value, 1);

    return first ? `${first.path} ${first.message}` : 'does not match its schema';
  };
}

/** The value, as the schema's type, or an error naming `where` and the paths of what is wrong. */
export function expectSchema<T extends TSchema, V>(schema: T, value: V, where: string): Static<T> {
  if (conforms(schema, value)) return value;

  const list = issues(schema, value)
    .map((i) => `${i.path}: ${i.message}`)
    .join('; ');

  throw new Error(`${where}: ${list}`);
}
