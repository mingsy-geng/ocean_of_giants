// The game's content with revisions (platform/content/revisions.ts): a key read as plain data and swapped
// whole, each value checked against its key's schema (Content's properties) first.
import { Content } from './types';
import { ContentRevisions } from '../../../platform/content';
import { fromJSON, issues, lookup, toJSON, uncommented } from '../../../kernel';

export function contentRevisions(content: Content): ContentRevisions {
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
  });
}
