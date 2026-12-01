// The lifecycle's guard rail (docs/architecture.md section 12): every listener the interface puts on
// the window or the document takes its activity's signal, and every animation goes through the page's one frame
// loop, so an activity that unmounts leaves nothing behind.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = new URL('../../../src/', import.meta.url).pathname;
const DIRS = ['game/owf/ui', 'game/owf/chartroom', 'game/owf/menu', 'present', 'shell'];

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);

    return statSync(p).isDirectory() ? walk(p) : [p];
  });

/** A call `addEventListener(` on the window (bare) or the document, with the text of its arguments. */
function globalListeners(text: string): string[] {
  const out: string[] = [];
  const re = /(?:^|[^.\w])(addEventListener|document\.addEventListener|window\.addEventListener)\(/g;

  for (const m of text.matchAll(re)) {
    let depth = 1,
      i = (m.index ?? 0) + m[0].length;

    for (; i < text.length && depth; i++) depth += text[i] === '(' ? 1 : text[i] === ')' ? -1 : 0;
    out.push(text.slice(m.index, i));
  }

  return out;
}

describe('the lifecycle', () => {
  const files = [...DIRS.flatMap((d) => walk(join(SRC, d))), join(SRC, 'main.ts')].filter((f) => f.endsWith('.ts'));

  it('every listener on the window or the document takes a signal', () => {
    const bare: string[] = [];

    for (const f of files)
      for (const call of globalListeners(readFileSync(f, 'utf8')))
        if (!call.includes('signal')) bare.push(`${relative(SRC, f)}: ${call.split('\n')[0]}`);

    expect(bare).toEqual([]);
  });

  it('every animation goes through the one frame loop', () => {
    const raf = files.flatMap((f) =>
      relative(SRC, f) === 'present/lifecycle.ts' || !readFileSync(f, 'utf8').includes('requestAnimationFrame(')
        ? []
        : [relative(SRC, f)],
    );

    expect(raf).toEqual([]);
  });
});
