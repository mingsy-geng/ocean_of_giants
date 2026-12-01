// Oxlint: the vendored anti-slop rules (tools/oxlint/anti-slop, see its UPSTREAM.md), run beside ESLint.
// ESLint keeps the type-checked rules and the architecture's layer boundaries; anti-slop rejects low-evidence
// patterns ESLint has no rule for: unjustified `as` casts, `unknown`/`object` contracts, open dictionaries,
// eager filter/map passes and cramped statements.
import { defineConfig } from 'oxlint';

export default defineConfig({
  ignorePatterns: [
    '.agent/**',
    '.agents/**',
    '.claude/**',
    '.codex/**',
    '.continue/**',
    '.cursor/**',
    '.opencode/**',
    '.pi/**',
    '.roo/**',
    '.windsurf/**',
    'node_modules/**',
    'mods/.scratch/**',
    '.oog/**',
    'dist/**',
    'coverage/**',
    'public/**',
    'desktop/**',
    'video/**',
    'tests/fixtures/**',
    '.husky/**',
    'tools/oxlint/anti-slop/**',
  ],
  jsPlugins: [{ name: 'anti-slop', specifier: './tools/oxlint/anti-slop/index.ts' }],
  rules: {
    'oxc/no-accumulating-spread': 'error',
    'anti-slop/no-array-filter-map': 'error',
    'anti-slop/no-chained-type-assertions': 'error',
    'anti-slop/no-conditional-empty-object-spread': 'error',
    'anti-slop/no-known-value-widening': 'error',
    'anti-slop/no-module-mocking': 'error',
    'anti-slop/no-object-parameters': 'error',
    'anti-slop/no-reduce-accumulator-copy': 'error',
    'anti-slop/no-reflect-apply': 'error',
    'anti-slop/no-reflect-get': 'error',
    // typeof is allowed inside type guards (kernel/json.ts), the checks at the boundaries
    'anti-slop/no-runtime-typeof': ['error', { allowInTypeGuards: true }],
    'anti-slop/no-shape-in-symbol-names': 'error',
    'anti-slop/no-unknown-parameters': 'error',
    'anti-slop/no-unknown-returns': 'error',
    'anti-slop/no-unknown-type-aliases': 'error',
    'anti-slop/no-unsafe-dictionary-type': 'error',
    'anti-slop/no-widen-then-assert': 'error',
    'anti-slop/require-readable-spacing': 'error',
    'anti-slop/require-safety-comment-for-type-assertion': 'error',
  },
});
