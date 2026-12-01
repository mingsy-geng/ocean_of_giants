// The sound panel of the pages without the 3D world (the main menu, the Chart Room): the music on or off, mute,
// and the levels the 3D game's sound menu keeps (master, music, voice). M mutes, J the music, on these pages too.
import { html, type View } from './kit';
import './sound.css';

/** The levels (0..1) the pages share with the 3D game's sound menu. */
export interface SoundLevels {
  master: number;
  music: number;
  voice: number;
}

/** What the panel drives (the page's jukebox). */
export interface SoundHost {
  readonly musicOn: boolean;
  readonly muted: boolean;
  readonly levels: SoundLevels;
  toggle(): boolean;
  toggleMute(): boolean;
  setLevel(k: 'master' | 'music' | 'voice', v: number): void;
}

const LEVELS = [
  ['master', 'Master'],
  ['music', 'Music'],
  ['voice', 'Voices'],
] as const;

export function soundPanel(h: SoundHost): View {
  return html`<div class="snd paper"><b>Sound</b>
    ${LEVELS.map(([k, label]) => html`<label>${label} <input type="range" min="0" max="100" .value=${String(Math.round(h.levels[k] * 100))} value="${Math.round(h.levels[k] * 100)}" data-snd="${k}"></label>`)}
    <div class="snd-row"><button data-snd-music>${h.musicOn ? 'Music off' : 'Music on'} <span class="k">J</span></button><button data-snd-mute>${h.muted ? 'Unmute' : 'Mute'} <span class="k">M</span></button></div></div>`;
}

/** Wire a panel's controls (input and click on `root`), and M and J on the window. */
export function bindSound(root: HTMLElement, h: SoundHost, redraw: () => void, signal?: AbortSignal): void {
  root.addEventListener('input', (e) => {
    const t = e.target;
    const k = t instanceof HTMLInputElement ? t.dataset.snd : undefined;

    if (t instanceof HTMLInputElement && (k === 'master' || k === 'music' || k === 'voice'))
      h.setLevel(k, +t.value / 100);
  });
  root.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;

    if (t?.closest('[data-snd-music]')) {
      h.toggle();
      redraw();
    }

    if (t?.closest('[data-snd-mute]')) {
      h.toggleMute();
      redraw();
    }
  });
  addEventListener(
    'keydown',
    (e) => {
      if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === 'j' || e.key === 'J') h.toggle();
      else if (e.key === 'm' || e.key === 'M') h.toggleMute();
      else return;

      redraw();
    },
    { signal },
  );
}
