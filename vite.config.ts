import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { oogDev } from './tools/oog-dev';

// The game is a static site: relative asset paths so the build runs from any folder (the desktop shell serves it
// from a local port), and everything under public/ (models, audio, voices, music, data packs) is copied as-is.
export default defineConfig({
  base: './',
  publicDir: 'public',
  // the dev server's oog endpoints: the editors' workspace written out as a mod
  plugins: [oogDev()],
  // A mod's one import (docs/architecture.md section 3).
  resolve: { alias: { '@oog/api': fileURLToPath(new URL('./src/api/index.ts', import.meta.url)) } },
  // (the tests' coverage report is written here: watching it reloaded an open game on every test run)
  server: { port: 8808, host: '127.0.0.1', watch: { ignored: ['**/coverage/**', '**/dist/**'] } },
  preview: { port: 8808, host: '127.0.0.1' },
  build: { target: 'es2022', outDir: 'dist', sourcemap: true, chunkSizeWarningLimit: 2000 },
});
