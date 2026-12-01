// The game's reactions, as subscribers to the sim's events: the
// interface cues, the captains on the radio (yours, the selected one, or any when work resumes after the weather; not
// too often, one voice at a time, never in a turn-based advance), the toasts, the report at the end, and the music
// by the game's state (storm when the sea is up, night after dark, busy while your vessels lift or pile, calm).
import { books, crewOf, crews, site, vesselOf, when } from '../game/owf/queries';
import type { Crew } from '../libs/maritime/components';
import type { Game } from '../game/owf/session/game';
import type { CaptainDef } from '../game/owf/content';
import type { AudioEngine } from '../present/audio/engine';
import type { TimeController } from './time';
import { found } from '../kernel';

/** What the director needs from the app. */
export interface DirectorHost {
  readonly game: Game;
  readonly audio: AudioEngine;
  readonly time: TimeController;
  readonly captains: Record<string, CaptainDef>;
  readonly sel: string | null;
  readonly night: number;
  lastLine: Record<string, string>;
  lastSaid: { who: string; text: string; when: string; t: number } | null;
  toast(text: string, ms?: number): void;
  report(): void;
}

const siteName = (g: Game, id: string) => site(g, id)?.name ?? id;

export class Director {
  private reacted: Record<string, number> = {};
  private musicWant: string | null = null;
  private musicSince = 0;
  private unbind: (() => void)[] = [];

  constructor(private host: DirectorHost) {
    this.bind();
  }

  private bind(): void {
    const h = this.host,
      g = h.game,
      E = g.events,
      A = h.audio,
      on = this.unbind;

    const crew = (id: string) => crewOf(g, id);
    const vname = (c: Crew) => vesselOf(g, c).name;
    on.push(E.on('decision', (e) => this.react(crew(e.crew), 'select', 25)));
    on.push(
      E.on('step.abort', (e) => {
        A.abort();
        this.react(crew(e.crew), 'stop');
      }),
    );
    on.push(E.on('step.hold', (e) => this.react(crew(e.crew), 'stop')));
    on.push(E.on('step.resume', (e) => this.react(crew(e.crew), 'resume', 20, true)));
    on.push(
      E.on('go', (e) => {
        if (e.source === 'auto') this.react(crew(e.crew), 'go', 30);
      }),
    );
    on.push(E.on('damage', () => A.damage()));
    on.push(E.on('breach', () => A.abort()));
    on.push(
      E.on('storm', () => {
        A.storm();
        h.toast('Storm coming: your call on who goes in');
      }),
    );
    on.push(
      E.on('mobilise', (e) => {
        h.toast(`${vname(crew(e.crew))} on hire: on the board`);
        this.react(crew(e.crew), 'select', 0, true);
      }),
    );
    on.push(E.on('callup', (e) => h.toast(`${vname(crew(e.crew))} called up: on hire ${when(g, e.joinAt)}`)));
    on.push(E.on('delivery', (d) => h.toast(`${d.sets} turbine sets delivered to the quay`)));
    // Shire's skipper, when the barge sails or runs from a storm
    on.push(E.on('tow', (ev) => this.react({ id: 'tow', manual: false }, ev, 8, ev === 'stop')));
    on.push(
      E.on('topside', (e) => {
        A.go();
        h.toast(`The ${siteName(g, e.site)} topside is on its jacket`);
      }),
    );
    on.push(
      E.on('shoreEnd', () => {
        h.toast('The export cable is ashore');
        const c = crews(g).find((x) => x.role === 'crew');

        if (c) this.react(c, 'go', 0, true);
      }),
    );
    on.push(
      E.on('exportLive', () => {
        A.fanfare();
        h.toast('The export system is energised from shore: the farm can take power', 4500);
      }),
    );
    on.push(
      E.on('firstPower', (e) => {
        A.fanfare();
        h.toast(`First Power at ${siteName(g, e.site)}!`, 4000);
      }),
    );
    on.push(
      E.on('phase.complete', () => {
        A.fanfare();
        h.time.paused = true;
        setTimeout(() => h.report(), 1500);
      }),
    );
  }

  dispose(): void {
    for (const u of this.unbind) u();
    this.unbind = [];
  }

  /** A captain speaks up: yours, the selected one, or (any) when work resumes after the weather. */
  react(c: { id: string; manual: boolean } | undefined, event: string, every = 8, any = false): void {
    const h = this.host;

    if (!c || !(any || c.manual || h.sel === c.id) || h.audio.talking) return;

    if (h.time.mode !== 'real') return;

    const k = `${c.id}:${event}`,
      now = performance.now() / 1000;

    if (now - (this.reacted[k] ?? -1e9) < every) return;

    if (any && now - (this.reacted.any ?? -1e9) < 6) return;
    this.reacted[k] = now;

    if (any) this.reacted.any = now;
    void this.say(c.id, event);
  }

  /** A captain says a line of an event's (on the radio, and on her card and the radio line). */
  async say(id: string, event: string): Promise<void> {
    const h = this.host,
      cap = h.captains[id],
      lines = cap?.lines[event];

    if (!cap || !lines?.length) return;
    const n = await h.audio.say(id, event, lines.length);

    if (n < 0) return;
    const text = found(lines[n], `${id}'s ${event} line ${n}`);
    h.lastLine[id] = text;
    h.lastSaid = {
      who: cap.name.replace(/^(Captain|Skipper) /, ''),
      text,
      when: when(h.game, h.game.t).slice(-5),
      t: performance.now(),
    };
  }

  /** The music by the game's state, held for 8 s before it changes. */
  music(): void {
    const h = this.host,
      g = h.game,
      wn = g.windNow();

    const busy = crews(g).some(
      (c) => c.manual && c.state === 'working' && ['lift', 'jack', 'pile'].includes(c.plan[c.i]?.act ?? ''),
    );

    // (off Cornwall in winter the sea is over 2 m most days; the storm music is for a gale)
    const rough = g.calendar ? wn.hs > 4.5 || wn.hook > 20 : wn.hs > 2.2 || wn.hook > 13;

    const want = rough || books(g).stormCall ? 'storm' : h.night > 0.6 ? 'night' : busy ? 'busy' : 'calm';

    const now = performance.now() / 1000;

    if (want !== this.musicWant) {
      this.musicWant = want;
      this.musicSince = now;
    }

    if (now - this.musicSince > 8 || !h.audio.musicState) h.audio.setMusic(want);
  }
}
