// The renderer's ratchet: markup reaches the page through the kit's renderer (present/ui/kit.ts:
// lit-html, every value escaped), not through HTML strings: no
// file may write one.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = new URL('../../../src/', import.meta.url).pathname;

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);

    return statSync(p).isDirectory() ? walk(p) : [p];
  });

describe('the renderer', () => {
  it('no file writes HTML strings', () => {
    const writing = walk(SRC)
      .filter(
        (f) =>
          f.endsWith('.ts') &&
          /innerHTML\s*=|outerHTML\s*=|setHtml(Id)?\(|insertAdjacentHTML|createContextualFragment|document\.write\(/.test(
            readFileSync(f, 'utf8'),
          ),
      )
      .map((f) => relative(SRC, f))
      .sort();

    expect(writing).toEqual([]);
  });
});
