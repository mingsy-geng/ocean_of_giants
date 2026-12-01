// The music of the pages without the 3D world: the main menu's title theme and the Chart Room's
// (public/music/title.mp3 and chartroom.mp3), and the tutorial's narration. No Web Audio graph: one media
// element per track, its volume the 3D game's master × music levels (the sound menu's, kept under AUDIO_STORE), so
// a level set in one page holds in the others. A track that does not loop cleanly fades out over its last seconds
// and in again. Browsers start sound only after a gesture: the first click or key starts it.
import { AUDIO_STORE } from './engine';
import { levelsText, readLevelsFile } from './levels';
import { frames } from '../lifecycle';
import { inFolder } from '../../platform/content';

export type Track = 'title' | 'chartroom';

/** The levels the pages share with the 3D game's sound menu (0..1). */
export interface SoundLevels {
  master: number;
  music: number;
  voice: number;
}

const FADE_S = 2.5;

interface Levels {
  master: number;
  music: number;
  voice: number;
  muted: boolean;
  musicOn: boolean;
}

function readLevels(): Levels {
  const L: Levels = { master: 0.85, music: 0.45, voice: 1, muted: false, musicOn: true };

  try {
    const s = readLevelsFile(localStorage.getItem(AUDIO_STORE));

    L.master = s.vol?.master ?? L.master;
    L.music = s.vol?.music ?? L.music;
    L.voice = s.vol?.voice ?? L.voice;
    L.muted = s.muted === true;
    L.musicOn = s.music !== false;
  } catch {
    /* no storage: the defaults */
  }

  return L;
}

export class Jukebox {
  private el: HTMLAudioElement | null = null;
  private L = readLevels();
  /** 0..1: how far the music is lowered under a voice. */
  private ducked = 0;
  private duckTo = 0;
  private voice: HTMLAudioElement | null = null;
  private armed = false;
  /** The fades' frame subscription. */
  private offTick: (() => void) | null = null;

  constructor(
    private track: Track,
    /** The activity's life: the gesture's listeners and the fades go with it. */
    private signal?: AbortSignal,
  ) {}

  get musicOn(): boolean {
    return this.L.musicOn && !this.L.muted;
  }

  /** Start the track (now, or at the first gesture the browser allows sound after). */
  start(): void {
    if (this.el) return;
    const el = new Audio(inFolder('music', `${this.track}.mp3`));
    el.loop = true;
    el.volume = 0;
    this.el = el;
    this.play();
    this.offTick = frames.add(() => this.tick(), this.signal);
  }

  private play(): void {
    if (!this.el || !this.musicOn) return;
    this.el.play().catch(() => this.arm());
  }

  /** Wait for a gesture, then try again. */
  private arm(): void {
    if (this.armed) return;
    this.armed = true;

    const go = () => {
      removeEventListener('pointerdown', go, true);
      removeEventListener('keydown', go, true);
      this.armed = false;
      this.play();
    };

    addEventListener('pointerdown', go, { capture: true, signal: this.signal });
    addEventListener('keydown', go, { capture: true, signal: this.signal });
  }

  private tick(): void {
    const el = this.el;

    if (el) {
      // the duck eases in and out; the loop's seam is a fade
      this.ducked += (this.duckTo - this.ducked) * 0.08;

      const d = el.duration,
        t = el.currentTime,
        seam = Number.isFinite(d) && d > 4 * FADE_S ? Math.min(1, t / FADE_S, (d - t) / FADE_S) : 1;

      el.volume = Math.max(0, Math.min(1, this.L.master * this.L.music * seam * (1 - 0.65 * this.ducked)));
    }
  }

  /** Music on or off (kept with the sound menu's levels). */
  toggle(): boolean {
    // (muted, the music is off whatever its switch says: "music on" unmutes it in one press)
    this.L.musicOn = this.L.muted ? true : !this.L.musicOn;

    if (this.L.musicOn) this.L.muted = false;
    this.keep();
    this.voiceLevel();

    return this.musicOn;
  }

  /** Everything quiet, or not (M): the music and the voices. */
  toggleMute(): boolean {
    this.L.muted = !this.L.muted;
    this.keep();
    this.voiceLevel();

    return this.L.muted;
  }

  get muted(): boolean {
    return this.L.muted;
  }

  /** The three levels this page plays (0..1), as the 3D game's sound menu keeps them. */
  get levels(): SoundLevels {
    return { master: this.L.master, music: this.L.music, voice: this.L.voice };
  }

  setLevel(k: 'master' | 'music' | 'voice', v: number): void {
    this.L[k] = Math.max(0, Math.min(1, v));
    this.keep();
    this.voiceLevel();
  }

  /** A voice speaking now follows the levels as they change. */
  private voiceLevel(): void {
    if (this.voice) this.voice.volume = this.L.muted ? 0 : this.L.master * this.L.voice;
  }

  /** Keep the levels with the 3D game's (one sound menu for every page); start or stop the music to match. */
  private keep(): void {
    try {
      const s = readLevelsFile(localStorage.getItem(AUDIO_STORE));

      localStorage.setItem(
        AUDIO_STORE,
        levelsText({
          ...s,
          vol: { ...s.vol, master: this.L.master, music: this.L.music, voice: this.L.voice },
          music: this.L.musicOn,
          muted: this.L.muted,
        }),
      );
    } catch {
      /* no storage: for this page only */
    }

    if (this.musicOn) this.play();
    else this.el?.pause();
  }

  /** Speak a line (the tutorial's): the music ducks under it. Resolves when it ends (or fails). */
  say(src: string): Promise<void> {
    this.hush();
    const v = new Audio(src);
    v.volume = Math.max(0, Math.min(1, this.L.muted ? 0 : this.L.master * this.L.voice));
    this.voice = v;
    this.duckTo = 1;

    return new Promise((resolve) => {
      const end = () => {
        if (this.voice === v) {
          this.voice = null;
          this.duckTo = 0;
        }

        resolve();
      };

      v.addEventListener('ended', end);
      v.addEventListener('error', end);
      v.play().catch(end);
    });
  }

  /** Stop the line being spoken. */
  hush(): void {
    this.voice?.pause();
    this.voice = null;
    this.duckTo = 0;
  }

  stop(): void {
    this.offTick?.();
    this.hush();
    this.el?.pause();
    this.el = null;
  }
}
