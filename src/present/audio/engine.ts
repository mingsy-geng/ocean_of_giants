// The game's sound: the audio engine and mixer round the soundscape. No middleware; starts on the first
// gesture. Every kind of sound has its own channel and volume (the sound menu), kept in this browser:
//   master
//   music      five music tracks (calm, busy, storm, night; a fanfare for First Power and the end), crossfaded by the
//              game's state (music.ts), ducked under the captains and the fanfare
//   voice      the captains on the ship's radio: band-passed, a squelch at each end, one voice at a time; a level
//              meter for the portrait's on-air light
//   ambience   the soundscape (soundscape.ts): the sea by the weather, the places, vessels, anchors, the hammer
//              above and below water, the curtain, marine life
//   machinery  sound loops, placed by the view like the soundscape's (the HDD rig and the pull-in winch
//              at the landfall too): jacking, a crane winch, rock in the fall pipe, the trencher's jets (underwater);
//              and the turbine whoosh (our recording) near a turning turbine in view
//   interface  cues: a call (a ship's bell), GO, an abort (the deck alarm), damage, a storm call, the
//              selection blip (synthesised)
import { crewByRole, crews, inPlay, vesselOf } from '../../game/owf/queries';
import type { Crew } from '../../libs/maritime/components';
import type { SimContext } from '../../libs/maritime/context';
import type { SoundPack } from '../../game/owf/content';
import { Loop, SoundScape, db, type IsleSand, type Listener, type SoundHost } from './soundscape';
import { levelsText, readLevelsFile } from './levels';

export const CHANNELS = ['master', 'music', 'voice', 'ambience', 'machinery', 'interface'] as const;

export type Channel = (typeof CHANNELS)[number];

const isChannel = (k: string): k is Channel => CHANNELS.some((c) => c === k);

const DEFAULT_VOL: Record<Channel, number> = {
  master: 0.85,
  music: 0.45,
  voice: 1.0,
  ambience: 0.8,
  machinery: 0.8,
  interface: 0.8,
};

/** Where the levels are kept (the main menu's and the Chart Room's music read them too: jukebox.ts). */
export const AUDIO_STORE = 'oceanOfGiants.v04.audio';

const STORE = AUDIO_STORE,
  OLDER = ['oceanOfGiants.v03.audio', 'oceanOfGiants.v02.audio']; // (an earlier build's levels carry over)

export const MUSIC = ['calm', 'busy', 'storm', 'night'] as const;

export type MusicState = (typeof MUSIC)[number];

/** The sound data from the content pack: the construction set's layers and one-shots (`v03`), the soundscape's set (`p02`). */
export interface AudioData {
  v03: SoundPack;
  p02: SoundPack;
  /** Where the sounds are, from the packs' assets (folders without the trailing slash). */
  files: AudioFiles;
}

/** The sound folders and files the packs declare (`assets.folders`, `assets.sounds`). */
export interface AudioFiles {
  p02: string;
  ambience: string;
  v03: string;
  music: string;
  voice: string;
  whoosh: string;
}

/** Settings kept in this browser (app/persistence.ts). */
export interface AudioStore {
  get(k: string): string | null;
  set(k: string, v: string): void;
}

export class AudioEngine implements SoundHost {
  readonly channels = CHANNELS;
  ready = false;
  muted = false;
  musicOn = true;
  vol: Record<Channel, number> = { ...DEFAULT_VOL };
  readonly scape: SoundScape;
  ctx!: AudioContext;
  /** The captain on the air, and her voice. */
  speaker: string | null = null;
  private voice: AudioBufferSourceNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private clips = new Map<string, Promise<AudioBuffer | null>>();
  private loading = new Set<string>();
  private lastLine: Record<string, number> = {};
  private master!: GainNode;
  private ambBus!: GainNode;
  private machBus!: GainNode;
  private uiBus!: GainNode;
  private machLP!: BiquadFilterNode;
  private machSurf!: GainNode;
  private machUnder!: GainNode;
  private mach!: Record<'jacking' | 'winch' | 'rock' | 'trencher' | 'whoosh' | 'hdd' | 'pullWinch', Loop>;
  private musicVol!: GainNode;
  private musicBus!: GainNode;
  private duck!: GainNode;
  private tracks: Record<string, { el: HTMLAudioElement; g: GainNode; stop?: ReturnType<typeof setTimeout> }> = {};
  musicState: MusicState | null = null;
  private wantMusic: MusicState | null = null;
  private voiceBus!: GainNode;
  private meter!: AnalyserNode;
  private meterBuf = new Float32Array(512);
  private radioIn!: GainNode;

  /** The activity is unmounting: stop every sound and let the browser have the audio device back. */
  close(): void {
    void this.ctx?.close();
  }

  constructor(
    private data: AudioData,
    sand: IsleSand,
    private store: AudioStore | null = null,
  ) {
    try {
      const s = readLevelsFile(store?.get(STORE) ?? OLDER.map((k) => store?.get(k)).find(Boolean));

      for (const c of CHANNELS) {
        const v = s.vol?.[c];

        if (v !== undefined) this.vol[c] = v;
      }

      this.muted = s.muted === true;
      this.musicOn = s.music !== false;
    } catch {
      /* no storage */
    }

    this.scape = new SoundScape(data.p02, sand, data.files);
  }

  private save(): void {
    this.store?.set(STORE, levelsText({ vol: this.vol, muted: this.muted, music: this.musicOn }));
  }

  async init(): Promise<void> {
    if (this.ready || this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();

      return;
    }

    const c = (this.ctx = new AudioContext());
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : this.vol.master;
    this.master.connect(c.destination);

    const bus = (v: number) => {
      const g = c.createGain();
      g.gain.value = v;
      g.connect(this.master);

      return g;
    };

    this.ambBus = bus(this.vol.ambience);
    this.machBus = bus(this.vol.machinery);
    this.uiBus = bus(this.vol.interface);
    this.initMusic();
    this.initVoice();
    this.scape.start(c, this.ambBus);
    // machinery: muffled underwater with the rest of the surface (the soundscape's low-pass), the trencher underwater
    this.machLP = c.createBiquadFilter();
    this.machLP.type = 'lowpass';
    this.machLP.frequency.value = 20000;
    this.machLP.connect(this.machBus);
    this.machSurf = c.createGain();
    this.machSurf.connect(this.machLP);
    this.machUnder = c.createGain();
    this.machUnder.connect(this.machBus);
    const L = (name: string, b: AudioNode = this.machSurf) => new Loop(this, name, b);
    this.mach = {
      jacking: L('jacking'),
      winch: L('crane-winch'),
      rock: L('fallpipe-rock'),
      trencher: L('trencher-jets', this.machUnder),
      whoosh: L('@whoosh'),
      hdd: L('hdd-rig'),
      pullWinch: L('crane-winch'),
    };
    this.ready = true;
    this.setMusic(this.wantMusic ?? 'calm');
  }

  /** A decoded buffer by name (the `v03` set's, or the whoosh), loading on the first ask. */
  buffer(name: string): AudioBuffer | null {
    const b = this.buffers.get(name);

    if (b) return b;

    if (!this.loading.has(name)) {
      this.loading.add(name);
      const url = name === '@whoosh' ? this.data.files.whoosh : `${this.data.files.v03}/${name}.ogg`;
      fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));

          return r.arrayBuffer();
        })
        .then((a) => this.ctx.decodeAudioData(a))
        .then((buf) => this.buffers.set(name, buf))
        .catch(() => {
          /* not generated: the cue falls back to a tone */
        });
    }

    return null;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.save();

    if (this.ready) this.master.gain.setTargetAtTime(m ? 0 : this.vol.master, this.ctx.currentTime, 0.1);
  }
  setVolume(k: string, v: number): void {
    if (!isChannel(k)) return;
    this.vol[k] = v;
    this.save();

    if (!this.ready) return;

    const node = (
      {
        master: this.master,
        music: this.musicVol,
        voice: this.voiceBus,
        ambience: this.ambBus,
        machinery: this.machBus,
        interface: this.uiBus,
      } satisfies Record<Channel, GainNode | undefined>
    )[k];

    if (k === 'master' && this.muted) return;
    node?.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
  }

  // ---- music ----
  private initMusic(): void {
    const c = this.ctx;
    this.musicVol = c.createGain();
    this.musicVol.gain.value = this.vol.music;
    this.musicVol.connect(this.master);
    this.musicBus = c.createGain();
    this.duck = c.createGain();
    this.musicBus.connect(this.duck).connect(this.musicVol);

    for (const id of [...MUSIC, 'fanfare']) {
      const el = new Audio(`${this.data.files.music}/${id}.mp3`);
      el.loop = id !== 'fanfare';
      el.preload = id === 'calm' ? 'auto' : 'none';
      const g = c.createGain();
      g.gain.value = 0;
      c.createMediaElementSource(el)
        .connect(g)
        .connect(id === 'fanfare' ? this.musicVol : this.musicBus);
      this.tracks[id] = { el, g };
    }
  }
  setMusic(state: MusicState): void {
    this.wantMusic = state;

    if (!this.ready || state === this.musicState) return;
    this.musicState = state;
    const t = this.ctx.currentTime;

    for (const id of MUSIC) {
      const tr = this.tracks[id],
        on = id === state && this.musicOn;

      tr.g.gain.cancelScheduledValues(t);
      tr.g.gain.setTargetAtTime(on ? 1 : 0, t, 1.0);
      clearTimeout(tr.stop);

      if (on) tr.el.play().catch(() => {});
      else
        tr.stop = setTimeout(() => {
          if (this.musicState !== id) tr.el.pause();
        }, 5000);
    }
  }
  setMusicOn(on: boolean): void {
    this.musicOn = on;
    this.save();
    const s = this.musicState;
    this.musicState = null;
    this.setMusic(s ?? 'calm');
  }
  fanfare(): void {
    if (!this.ready || this.muted) return;

    const tr = this.tracks.fanfare,
      t = this.ctx.currentTime;

    tr.el.currentTime = 0;
    tr.g.gain.setValueAtTime(0.9, t);
    tr.el.play().catch(() => {});
    this.duck.gain.setTargetAtTime(0.15, t, 0.3);
    this.duck.gain.setTargetAtTime(1, t + 15, 1.5);
  }

  // ---- the captains on the radio ----
  private initVoice(): void {
    const c = this.ctx;
    this.voiceBus = c.createGain();
    this.voiceBus.gain.value = this.vol.voice;
    this.voiceBus.connect(this.master);
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 320;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3600;
    const pk = c.createBiquadFilter();
    pk.type = 'peaking';
    pk.frequency.value = 1700;
    pk.gain.value = 4;
    pk.Q.value = 0.8;

    const drive = c.createWaveShaper(),
      curve = new Float32Array(1024);

    for (let i = 0; i < 1024; i++) {
      const x = i / 511.5 - 1;
      curve[i] = Math.tanh(x * 1.8) / Math.tanh(1.8);
    }

    drive.curve = curve;
    this.meter = c.createAnalyser();
    this.meter.fftSize = 512;
    this.radioIn = c.createGain();
    this.radioIn.connect(hp).connect(lp).connect(pk).connect(drive).connect(this.voiceBus);
    this.radioIn.connect(this.meter);
  }
  private clip(name: string): Promise<AudioBuffer | null> {
    let p = this.clips.get(name);

    if (!p) {
      p = fetch(`${this.data.files.voice}/${name}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => this.ctx.decodeAudioData(b))
        .catch(() => null);
      this.clips.set(name, p);
    }

    return p;
  }
  /** Is a captain talking now? */
  get talking(): boolean {
    return !!this.voice;
  }
  /** Say a line: the captain's id, the event, how many lines it has; one voice at a time. Returns the line or -1. */
  async say(captain: string, event: string, count: number): Promise<number> {
    if (!this.ready || this.muted || !count) return -1;
    const key = `${captain}_${event}`;
    let n = Math.floor(Math.random() * count);

    if (count > 1 && n === this.lastLine[key]) n = (n + 1) % count;
    this.lastLine[key] = n;
    const buf = await this.clip(`${key}${n}`);

    if (!buf) return -1;

    const c = this.ctx,
      t = c.currentTime + 0.09;

    if (this.voice)
      try {
        this.voice.stop();
      } catch {
        /* stopped */
      }

    const s = c.createBufferSource();
    s.buffer = buf;
    s.connect(this.radioIn);
    s.start(t);
    this.voice = s;
    this.speaker = captain;
    this.squelch(c.currentTime, 0.07);
    this.squelch(t + buf.duration + 0.02, 0.09);
    this.duck.gain.setTargetAtTime(0.35, c.currentTime, 0.08);
    s.onended = () => {
      if (this.voice !== s) return;
      this.voice = null;
      this.speaker = null;
      this.duck.gain.setTargetAtTime(1, c.currentTime + 0.3, 0.5);
    };

    return n;
  }
  private squelch(t0: number, dur: number): void {
    const c = this.ctx,
      len = Math.floor(c.sampleRate * dur),
      b = c.createBuffer(1, len, c.sampleRate),
      d = b.getChannelData(0);

    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);

    const s = c.createBufferSource(),
      f = c.createBiquadFilter(),
      g = c.createGain();

    s.buffer = b;
    f.type = 'bandpass';
    f.frequency.value = 2400;
    f.Q.value = 1.2;
    g.gain.value = 0.05;
    s.connect(f).connect(g).connect(this.voiceBus);
    s.start(t0);
  }
  voiceLevel(): number {
    if (!this.ready || !this.voice) return 0;
    this.meter.getFloatTimeDomainData(this.meterBuf);
    let e = 0;

    for (const v of this.meterBuf) e += v * v;

    return Math.min(1, Math.sqrt(e / this.meterBuf.length) * 6);
  }

  // ---- cues: the one-shots, a synthesised tone until they load ----
  private cue(name: string, fallback?: () => void): void {
    if (!this.ready || this.muted) return;

    const shot = this.data.v03.oneshots?.[name],
      n = shot?.takes?.length ?? 0;

    const buf = n ? this.buffer(`${name}-${1 + Math.floor(Math.random() * n)}`) : null;

    if (!buf) {
      fallback?.();

      return;
    }

    const s = this.ctx.createBufferSource(),
      g = this.ctx.createGain();

    s.buffer = buf;
    g.gain.value = db(shot?.gain_db ?? -4);
    s.connect(g).connect(this.uiBus);
    s.start();
  }
  /** Load the cues ahead of their first use. */
  warm(): void {
    for (const [k, v] of Object.entries(this.data.v03.oneshots ?? {}))
      for (let i = 1; i <= (v.takes?.length ?? 0); i++) this.buffer(`${k}-${i}`);
  }
  private tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.08): void {
    if (!this.ready || this.muted) return;

    const c = this.ctx,
      o = c.createOscillator(),
      g = c.createGain(),
      t0 = c.currentTime + start;

    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.uiBus);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }
  blip(): void {
    this.tone(880, 0, 0.06, 'square', 0.02);
  }
  decision(): void {
    this.cue('cue-call', () => {
      this.tone(660, 0, 0.25);
      this.tone(880, 0.14, 0.35);
    });
  }
  go(): void {
    this.cue('cue-go', () => {
      this.tone(523, 0, 0.12, 'triangle', 0.07);
      this.tone(784, 0.08, 0.3, 'triangle', 0.07);
    });
  }
  abort(): void {
    this.cue('cue-abort', () => {
      this.tone(440, 0, 0.25, 'sawtooth', 0.04);
      this.tone(330, 0.2, 0.4, 'sawtooth', 0.04);
    });
  }
  damage(): void {
    this.cue('cue-damage', () => {
      this.tone(110, 0, 0.6, 'sawtooth', 0.08);
      this.tone(82, 0.15, 0.8, 'square', 0.05);
    });
  }
  storm(): void {
    this.cue('cue-storm', () => this.tone(70, 0, 1.6, 'sawtooth', 0.05));
  }

  /** Each frame: the soundscape and the machinery at work near the view; whoosh: a turning turbine close in view. */
  update(dt: number, v: Listener, g: SimContext, whoosh: { near: number; rpm: number }): void {
    if (!this.ready || this.ctx.state !== 'running') return;
    this.scape.update(dt, v, g);

    const t = this.ctx.currentTime,
      U = v.underwater,
      place = (p: { x: number; z: number }, ref = 1) => this.scape.place(p.x, p.z, v, ref);

    this.machLP.frequency.setTargetAtTime(U ? 380 : 20000, t, 0.3);

    // the nearest of each machine at work
    const best = (f: (c: Crew) => boolean | undefined) => {
      let o: { c: Crew; q: ReturnType<typeof place> } | null = null;

      for (const c of crews(g)) {
        if (!inPlay(g, c) || !f(c)) continue;
        const q = place(vesselOf(g, c).pos);

        if (!o || q.att > o.q.att) o = { c, q };
      }

      return o;
    };

    const step = (c: Crew | undefined) => (c?.state === 'working' ? c.plan[c.i] : undefined);

    const jack = best((c) => {
      const s = step(c);

      return s?.act === 'jack' && s.id.startsWith('jack');
    });

    this.mach.jacking.set(jack ? db(-6) * jack.q.att : 0, jack?.q.pan ?? 0);

    const lift = best(
      (c) =>
        (step(c)?.act === 'lift' && ['wtiv', 'tpj', 'sscv'].includes(c.role)) ||
        (c.id === 'wtiv' && step(c)?.id === 'load'),
    );

    this.mach.winch.set(lift ? db(-8) * lift.q.att : 0, lift?.q.pan ?? 0, 0.95 + 0.05 * Math.sin(t * 0.4));
    const rock = best((c) => c.role === 'fpv' && vesselOf(g, c).dumping);
    this.mach.rock.set(rock ? db(-7) * rock.q.att : 0, rock?.q.pan ?? 0);
    const tr = best((c) => c.role === 'tsv' && vesselOf(g, c).tool?.jetting);

    const tool = tr && vesselOf(g, tr.c).tool,
      qt = tool && this.scape.place(tool.x, tool.z, v, 3);

    this.mach.trencher.set(qt && U ? db(-6) * qt.att : 0, qt?.pan ?? 0);

    // the landfall: the HDD rig while the crew drills; the pull-in winch while the export cable comes ashore
    const crew = crewByRole(g, 'crew'),
      lode = crewByRole(g, 'eclv'),
      lf = crew ? place(vesselOf(g, crew).pos, 1.5) : { att: 0, pan: 0 };

    this.mach.hdd.set(step(crew)?.id === 'hdd' ? db(-7) * lf.att : 0, lf.pan);
    this.mach.pullWinch.set(step(lode)?.id === 'shore' ? db(-9) * lf.att : 0, lf.pan, 0.85);
    // the whoosh: a live turbine turning close in view (full within 150 m of the rotor, gone by 450 m)
    this.mach.whoosh.set(db(-3) * whoosh.near, 0, Math.max(0.3, whoosh.rpm / 10.9));
  }
}
