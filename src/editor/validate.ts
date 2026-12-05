// Validation (docs/architecture.md section 9): the schema's errors and the validators' warnings, live,
// each linked to its item (a target and a path within it). The schema says what a value may be; a validator says
// what makes sense on the map (a berth in the water, the coast running one way, the harbour on the shore): the maritime
// library's map checks, which the game also holds an edit to.
import { issues, uncommented, type Json } from '../kernel';
import type { TSchema } from '@sinclair/typebox';
import type { MapGeometry } from '../libs/maritime/map';
import { mapIssues } from '../libs/maritime/map-check';

export interface Problem {
  target: string;
  path: string;
  level: 'error' | 'warn';
  message: string;
}

/** The schema's errors in a target's value. */
export function schemaProblems(target: string, schema: TSchema | undefined, value: Json | undefined): Problem[] {
  if (!schema || value === undefined) return [];

  // (the notes, `_note` and the like, are no schema's)
  return issues(schema, uncommented(value), 12).map((i) => ({
    target,
    path: i.path,
    level: 'error',
    message: i.message,
  }));
}

/** Every problem of a map: its checks' (libs/maritime/map-check.ts: an edit that makes a new error is refused). */
export const mapProblems = (map: MapGeometry, target: string): Problem[] =>
  mapIssues(map.def).map((i) => ({ target, ...i }));
