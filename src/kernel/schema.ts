// Schemas (docs/architecture.md section 4): every contract is a TypeBox schema, which is JSON Schema, and
// its type derives from it (`Static<typeof S>`). Validation, the editors' forms, the agents' tools and the reference
// all read the same schema. This module holds the kernel's shared pieces: plain JSON, a point, a description added
// to a schema, and the check that names the path of what is wrong.
import {
  CloneType,
  Kind,
  KindGuard,
  Type,
  TypeRegistry,
  type Static,
  type TLiteral,
  type TObject,
  type TSchema,
} from '@sinclair/typebox';
import { TypeCompiler, ValueErrorType, type TypeCheck, type ValueError } from '@sinclair/typebox/compiler';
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

/** A literal as a message quotes it ('next', 0.8). */
const quoted = (s: TLiteral): string => (KindGuard.IsLiteralString(s) ? `'${s.const}'` : String(s.const));

/** The literals a schema allows, if it allows only literals ('next' | 'queue'), or null. */
function literalsOf(s: TSchema | undefined): string[] | null {
  if (KindGuard.IsLiteral(s)) return [quoted(s)];

  if (!KindGuard.IsUnion(s)) return null;
  const all = s.anyOf.map(literalsOf);

  return all.every((l) => l !== null) ? all.flat() : null;
}

/** The kinds of JSON a schema takes, in words ("Expected an object or null"); a union's, each of its members'. */
function kindNames(s: TSchema): string[] {
  if (KindGuard.IsUnion(s)) return s.anyOf.flatMap(kindNames);

  if (KindGuard.IsLiteral(s)) return [quoted(s)];

  if (KindGuard.IsObject(s) || KindGuard.IsRecord(s)) return ['an object'];

  if (KindGuard.IsArray(s)) return ['an array'];

  if (KindGuard.IsNull(s)) return ['null'];

  if (KindGuard.IsString(s)) return ['a string'];

  if (KindGuard.IsNumber(s) || KindGuard.IsInteger(s)) return ['a number'];

  return [KindGuard.IsBoolean(s) ? 'a boolean' : 'a value'];
}

/** The key a union's object members are told apart by (`{ key: 'a', … } | { key: 'b' | 'c', … }`), if they have one. */
function tagOf(members: TSchema[]): string | null {
  const [first, ...rest] = members;

  if (!KindGuard.IsObject(first) || !rest.length || !rest.every(KindGuard.IsObject)) return null;

  return (
    Object.keys(first.properties).find((k) =>
      members.every((m) => KindGuard.IsObject(m) && literalsOf(m.properties[k]) !== null),
    ) ?? null
  );
}

/** A checker's error with its union's members' errors read out (the checker hands each member's once). */
interface Miss {
  path: string;
  type: ValueErrorType;
  message: string;
  schema: TSchema;
  /** A union's: each member's errors, in the order of its `anyOf`. */
  members: Miss[][];
}

const missOf = (e: ValueError): Miss => ({
  path: e.path,
  type: e.type,
  message: e.message,
  schema: e.schema,
  members: e.errors.map((it) => [...it].map(missOf)),
});

/** The errors that say a value is not even of a schema's kind (not an object, not null, not that literal). */
const KIND_ERRORS: ReadonlySet<ValueErrorType> = new Set([
  ValueErrorType.Object,
  ValueErrorType.Null,
  ValueErrorType.String,
  ValueErrorType.Number,
  ValueErrorType.Integer,
  ValueErrorType.Boolean,
  ValueErrorType.Array,
  ValueErrorType.Literal,
  ValueErrorType.Kind,
]);

/** Whether a union's member takes the value's kind: none of its errors at the union's own place says it does not
 *  (a union within, if none of its own members does). */
const ofKind = (misses: Miss[], path: string): boolean =>
  !misses.some(
    (x) =>
      x.path === path &&
      (KIND_ERRORS.has(x.type) || (x.type === ValueErrorType.Union && !x.members.some((m) => ofKind(m, path)))),
  );

/**
 * An issue as the checker found it, a union's explained. Against a union the checker says only "Expected union
 * value", which names nothing to mend; this finds the member the value was meant for (by its tag, `{ kind: 'hold' }`,
 * or the one it misses least, among those of its kind) and says what is wrong against that one, or lists what the
 * value may be (its literals, its tag's values, its kinds).
 */
function explained(e: Miss): SchemaIssue {
  const at = e.path || '/';

  // (the checker's own words for these name nothing a reader knows: "Expected required property", "Expected never")
  if (e.type === ValueErrorType.ObjectRequiredProperty) return { path: at, message: 'Missing (required)' };

  if (e.type === ValueErrorType.Never) return { path: at, message: 'Unexpected property (none is taken here)' };

  if (e.type !== ValueErrorType.Union || !KindGuard.IsUnion(e.schema)) return { path: at, message: e.message };

  const members = e.schema.anyOf,
    literals = literalsOf(e.schema);

  if (literals) return { path: at, message: `Expected one of ${literals.join(', ')}` };

  // the members of the value's kind (an object for an object); none: what kinds it may be
  const fit = members.flatMap((_, i) => (ofKind(e.members[i] ?? [], e.path) ? [i] : []));

  if (!fit.length) return { path: at, message: `Expected ${[...new Set(kindNames(e.schema))].join(' or ')}` };

  const tag = tagOf(fit.map((i) => members[i])),
    tagAt = `${e.path}/${tag ?? ''}`,
    misses = (i: number): Miss[] => e.members[i] ?? [];

  // a tagged union: the member whose tag the value has, or the tag's values; else the member it misses least
  const meant = tag
    ? fit.find((i) => !misses(i).some((x) => x.path === tagAt))
    : fit.reduce((a, b) => (misses(b).length < misses(a).length ? b : a));

  if (meant === undefined) {
    const values = fit.flatMap((i) => {
      const m = members[i];

      return KindGuard.IsObject(m) && tag ? (literalsOf(m.properties[tag]) ?? []) : [];
    });

    return { path: tagAt, message: `Expected one of ${[...new Set(values)].join(', ')}` };
  }

  const [first] = misses(meant);

  return first ? explained(first) : { path: at, message: e.message };
}

/** What is wrong with `value` against `schema`: the first `max` issues, each at its path (empty when it conforms); a
 *  union's said against the member the value was meant for. */
export function issues<T extends TSchema, V>(schema: T, value: V, max = 8): SchemaIssue[] {
  const out: SchemaIssue[] = [];

  for (const e of checker(schema).Errors(value)) {
    out.push(explained(missOf(e)));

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
