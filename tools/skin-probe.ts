// Skin coverage: every screen under the probe skin (tools/skin-probe.js), headless, against a running
// dev server. Exits 1 if any element shows a colour no token gave.
//   node tools/skin-probe.ts [http://127.0.0.1:8808/]
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isNumber, isString, objectOf } from '../src/kernel/json.ts';
import { parseJson } from './targets.ts';

const base = process.argv[2] ?? 'http://127.0.0.1:8808/';
const probe = readFileSync(new URL('./skin-probe.js', import.meta.url), 'utf8');
const snap = new URL('./snap.mjs', import.meta.url).pathname;
const out = mkdtempSync(join(tmpdir(), 'skin-probe-'));

const SCREENS = {
  menu: '',
  chartroom: '?mode=develop&new=1&seed=7',
  construct: '?mode=classic&seed=7&at=30',
  operate: '?mode=operate&seed=7',
};

let failed = 0;

for (const [name, q] of Object.entries(SCREENS)) {
  const json = join(out, `${name}.json`);
  execFileSync('node', [snap, `${base}${q}`, '-', '--wait', '9000', '--step', probe, json], { stdio: 'ignore' });

  const r = objectOf(parseJson(readFileSync(json, 'utf8'))),
    count = isNumber(r.count) ? r.count : 0,
    tokens = isNumber(r.tokens) ? r.tokens : 0,
    elements = isNumber(r.elements) ? r.elements : 0;

  console.log(`${name}: ${tokens} tokens probed over ${elements} elements; ${count} literal colours`);

  for (const l of Array.isArray(r.literals) ? r.literals.filter(isString) : []) console.log(`  ${l}`);
  failed += count;
}

rmSync(out, { recursive: true, force: true });

process.exit(failed ? 1 : 0);
