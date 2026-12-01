// What the app loads, from the packs' assets (manifest v2's `assets`): the diorama's models, a build pack's
// turbine, the seaweed atlas, and the sound folders. An asset no pack brings is an error that names it.
import { lookup } from '../kernel';
import type { Content } from '../game/owf/content';
import type { ModelAssets } from '../present/render/views/models';
import type { AudioData, AudioFiles } from '../present/audio/engine';

/** A pack's asset url by kind and key (an error names what no pack brings). */
function assetUrl(content: Content, kind: string, key: string): string {
  const ref = lookup(content.assets[kind] ?? {}, key);

  if (!ref) throw new Error(`no pack brings the asset ${kind}/${key}`);

  return ref.url;
}

/** The sound folders and files from the packs' assets. */
export function audioFiles(content: Content): AudioFiles {
  const f = (key: string): string => assetUrl(content, 'folders', key);

  return {
    p02: f('audio-p02'),
    ambience: f('audio-ambience'),
    v03: f('audio-v03'),
    music: f('music'),
    voice: f('voice'),
    whoosh: assetUrl(content, 'sounds', 'whoosh'),
  };
}

/** The diorama's models from the packs' assets; a build pack's turbine is one of `assets.turbines`. */
export function modelAssets(content: Content, T: { model: string; hub: number } | undefined): ModelAssets {
  const A = content.assets,
    url = (kind: string, key: string): string => assetUrl(content, kind, key);

  return {
    models: Object.fromEntries(Object.entries(A.models ?? {}).map(([k, r]) => [k, r.url])),
    turbine: T ? { url: url('turbines', T.model), hub: T.hub } : null,
    seaweed: { url: url('textures', 'seaweed'), meta: A.textures?.seaweed?.meta ?? url('textures', 'seaweed') },
  };
}

/** The audio engine's data: its two sound sets (`v03`, `p02`), and where their files are. */
export const audioData = (content: Content): AudioData => ({
  v03: content.audioV03,
  p02: content.audio,
  files: audioFiles(content),
});
