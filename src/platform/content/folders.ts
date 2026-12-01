// Where the packs keep their folders of files (`assets.folders`: portraits, art, music, voice): the page's
// activities find a file by its folder through these, so a pack can move a folder or bring its own (a mod's music, a
// skin's portraits). Set as an activity mounts, from its content; before that (a test), a folder is its own name.
import type { PackAssets } from './packs';

let FOLDERS = new Map<string, string>();

/** The folders of the content an activity mounts with. */
export function useFolders(assets: PackAssets): void {
  FOLDERS = new Map(Object.entries(assets.folders ?? {}).map(([k, r]) => [k, r.url.replace(/\/$/, '')]));
}

/** Where each kind of pack lives, under the page's root (docs/architecture.md section 6, where packs
 *  live): served as files by the dev server, the desktop build and any static host, so a pack is fetched as it is.
 *  Every address of a pack is made here, so a move is this table. */
export const PACK_DIRS = {
  core: 'data/core',
  farms: 'data/farms',
  skins: 'data/skins',
  experiences: 'data/experiences',
  capture: 'data/capture',
  tutorial: 'data/tutorial',
  mods: 'mods',
} as const;

/** A file of a kind of pack: `packFile('farms', 'index.json')` is 'data/farms/index.json'. */
export const packFile = (kind: keyof typeof PACK_DIRS, file: string): string => `${PACK_DIRS[kind]}/${file}`;

/** A file in one of the packs' folders: `inFolder('portraits', 'advisors/cfo.webp')`. */
export const inFolder = (folder: string, file: string): string => `${FOLDERS.get(folder) ?? folder}/${file}`;
