// Loads the core pack from public/data in Node, as the browser loads it over fetch.
import { readFileSync } from 'node:fs';
import { loadPacksSync, type Content } from '../../src/game/owf/content';
import { fromJSON, type Json } from '../../src/kernel';

const ROOT = new URL('../../public/data/', import.meta.url);

/** A file of the shipped data (`core/pack.json`...), parsed. */
export const readData = (p: string): Json => fromJSON(readFileSync(new URL(p, ROOT), 'utf8'));

let cached: Content | null = null;

export function coreContent(): Content {
  return (cached ??= loadPacksSync((p) => fromJSON(readFileSync(new URL(p, ROOT), 'utf8')), '', ['core']));
}

/** A fresh copy (tests that patch content). */
export function freshContent(packs: string[] = ['core'], root: URL = ROOT): Content {
  return loadPacksSync((p) => fromJSON(readFileSync(new URL(p, root), 'utf8')), '', packs);
}
