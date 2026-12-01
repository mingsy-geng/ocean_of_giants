// A mod's code built: mods/<id>/index.ts to public/mods/<id>/code/index.js, one ES module whose imports of the
// Mod API are types only (the game hands the API in). `oog mod build|dev`, the dev server (a stale mod's code built as
// the game asks for it) and `npm run build` (every mod) build it the same way.
import { build, type BuildOptions } from 'esbuild';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packFile } from '../src/platform/content/folders.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

export const modEntry = (id: string): string => `${ROOT}mods/${id}/index.ts`;

export const modOutput = (id: string): string => `${ROOT}public/${packFile('mods', `${id}/code/index.js`)}`;

/** esbuild's options for a mod. */
export function modOptions(id: string): BuildOptions {
  if (!/^[a-z0-9][a-z0-9.-]*$/.test(id)) throw new Error(`not a mod id: ${id}`);

  return {
    entryPoints: [modEntry(id)],
    outfile: modOutput(id),
    bundle: true,
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    external: ['@oog/api'],
    sourcemap: 'inline',
    logLevel: 'warning',
  };
}

/** The mods with code of their own (mods/<id>/index.ts). */
export const codeMods = (): string[] =>
  readdirSync(`${ROOT}mods`, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() && !d.name.startsWith('.') && existsSync(modEntry(d.name)) ? [d.name] : [],
  );

/** The newest change among a folder's TypeScript (its tests aside). */
function newest(dir: string): number {
  let t = 0;

  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);

    if (d.isDirectory()) t = Math.max(t, newest(p));
    else if (d.name.endsWith('.ts') && !d.name.endsWith('.test.ts')) t = Math.max(t, statSync(p).mtimeMs);
  }

  return t;
}

/** Whether a mod's built code is older than its source (or missing). */
export const stale = (id: string): boolean =>
  existsSync(modEntry(id)) &&
  (!existsSync(modOutput(id)) || statSync(modOutput(id)).mtimeMs < newest(`${ROOT}mods/${id}`));

/** Build a mod's code (if `onlyStale`, only when it is stale). Returns whether it built. */
export async function buildMod(id: string, onlyStale = false): Promise<boolean> {
  if (onlyStale && !stale(id)) return false;
  await build(modOptions(id));

  return true;
}
