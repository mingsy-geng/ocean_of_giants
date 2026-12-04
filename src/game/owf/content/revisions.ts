// The game's content with revisions (platform/content/revisions.ts): a key read as plain data and swapped
// whole, each value checked against its key's schema (Content's properties) first.
import { Content } from './types';
import { ContentRevisions } from '../../../platform/content';
import { fromJSON, issues, lookup, toJSON, uncommented, type Json } from '../../../kernel';

/** `check`: the game's own check of an edit, past the schema (session/content-check.ts). */
export function contentRevisions(
  content: Content,
  check?: (key: string, before: Json, after: Json) => string | null,
): ContentRevisions {
  return new ContentRevisions({
    get: (key) => {
      const v = Object.entries(content).find(([k]) => k === key)?.[1];

      return v === undefined ? undefined : fromJSON(toJSON(v));
    },
    set: (key, value) => {
      const schema = lookup(Content.properties, key);

      if (!schema) throw new Error(`no content key '${key}'`);

      const found = issues(schema, uncommented(value), 3);

      if (found.length) throw new Error(`content '${key}' ${found.map((f) => `${f.path}: ${f.message}`).join('; ')}`);
      Object.assign(content, { [key]: value });
    },
    schemaOf: (key) => lookup(Content.properties, key),
    check,
  });
}
