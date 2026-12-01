import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Two suites: `fast` (unit tests and 6-turbine campaigns: the pre-push hook and `npm run verify`) and `slow`
// (36-turbine campaigns and many seeds: `npm run test:slow`). The sim runs in Node: no DOM, no WebGL.
export default defineConfig({
  // A mod's one import (docs/architecture.md section 3).
  resolve: { alias: { '@oog/api': fileURLToPath(new URL('./src/api/index.ts', import.meta.url)) } },
  test: {
    environment: 'node',
    projects: [
      {
        extends: true,
        test: {
          name: 'fast',
          include: ['tests/**/*.test.ts'],
          exclude: ['tests/**/*.slow.test.ts'],
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: { name: 'slow', include: ['tests/**/*.slow.test.ts'], testTimeout: 1_200_000 },
      },
      // a module's own tests (`module.check` runs them: mods/<id>/test, mods/.scratch/<id>/test)
      { extends: true, test: { name: 'mods', include: ['mods/**/*.test.ts'], testTimeout: 120_000 } },
    ],
    coverage: {
      provider: 'v8',
      include: [
        'src/kernel/**',
        'src/platform/**',
        'src/libs/**',
        ...['session', 'construct', 'operate', 'develop', 'queries', 'content'].map((d) => `src/game/owf/${d}/**`),
      ],
      reporter: ['text-summary', 'html'],
      thresholds: { 'src/kernel/**': { lines: 75 }, 'src/libs/**': { lines: 75 }, 'src/game/**': { lines: 75 } },
    },
  },
});
