#!/usr/bin/env node
// The preview's captured clip (a JSON array of JPEG data URLs, from tools/snap.mjs) as numbered files, for ffmpeg:
//   node tools/wake-splats/frames.mjs clip.json outdir
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [src, dir] = process.argv.slice(2);
const urls = JSON.parse(readFileSync(src, 'utf8'));

mkdirSync(dir, { recursive: true });

urls.forEach((u, i) => {
  writeFileSync(join(dir, `f${String(i).padStart(4, '0')}.jpg`), Buffer.from(u.split(',')[1], 'base64'));
});

console.log(`${urls.length} frames in ${dir}`);
