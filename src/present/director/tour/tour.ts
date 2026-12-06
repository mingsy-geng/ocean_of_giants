// The Chart Room's tour: a narrated walk round the real Chart Room for a first-time player. Each step (from
// public/data/tutorial/tutorial.json) dims the room but one part of it, the spotlight, and an advisor explains it in
// their own voice (public/voice/tutorial/<id>.mp3), the music ducking under them. The tour only shows: it
// opens a card at most (a view, never a command), and keeps the room's keys and clicks to itself until it ends.
//   → / Enter / Space  next      ← back      Esc  end the tour
import { closest } from '../../ui/dom';
import { draw, html, icon, nothing, type View } from '../../ui/kit';
import { expectSchema, fromJSON, isJsonObject, lookup, type Json } from '../../../kernel';
import { TourFile, inFolder, type TourStep } from '../../../platform/content';
import './tour.css';
import { frames } from '../../lifecycle';
import { packFile } from '../../../platform/content';

export type { TourStep } from '../../../platform/content';

/** What the tour needs from the room it walks round. */
export interface TourHost {
  /** Open a Chart Room card (null: close it). */
  open(card: string | null): void;
  /** Speak a line; resolves when it ends. */
  say(src: string): Promise<void>;
  hush(): void;
  /** Lay the Chief Engineer's draft if the chart is empty (one stroke, undone by Undo). */
  draft(): void;
  /** Who each advisor is (develop.json's faces). */
  names: Record<string, string>;
  /** The tour ended (finished or skipped). */
  ended(): void;
}

const ROAD_LABEL = {
  bid: 'Bid',
  develop: 'Survey',
  engineer: 'Design',
  procure: 'Procure',
  fid: 'FID',
  construct: 'Construct',
  operate: 'Operate',
} satisfies Record<string, string>;

const VOICE_KEY = 'oceanofgiants-p08:tour-voice';

/** The tour's script: a pack's (its `tutorial`, as the narrative editor writes it), else the data folder's
 *  (null if it is missing or unreadable). */
export async function loadTour(packed?: Json): Promise<TourStep[] | null> {
  try {
    const own = isJsonObject(packed) ? packed : null,
      r = own ? null : await fetch(packFile('tutorial', 'tutorial.json'));

    if (r && !r.ok) return null;

    // checked as a tour's script: one that isn't says where, and there is no tour
    return expectSchema(TourFile, own ?? fromJSON(r ? await r.text() : 'null'), "the tour's script").steps;
  } catch (e) {
    console.warn('[tour]', e instanceof Error ? e.message : e);

    return null;
  }
}

export class Tour {
  private i = 0;
  private root: HTMLElement;
  private spot: HTMLElement;
  private card: HTMLElement;
  /** The tour's life while it runs: its key and its frames. */
  private life = new AbortController();
  private voiceOn = true;
  private readonly onKey = (e: KeyboardEvent) => this.key(e);

  constructor(
    private steps: TourStep[],
    private host: TourHost,
  ) {
    try {
      this.voiceOn = localStorage.getItem(VOICE_KEY) !== 'off';
    } catch {
      /* no storage: the voice on */
    }

    this.root = document.createElement('div');
    this.root.id = 'tour';
    const block = document.createElement('div');

    block.className = 'tour-block';
    this.spot = document.createElement('div');
    this.spot.className = 'tour-spot';
    this.card = document.createElement('section');
    this.card.className = 'tour-card paper';
    this.root.append(block, this.spot, this.card);
    this.root.addEventListener('click', (e) => this.click(e));
  }

  start(at = 0): void {
    document.body.appendChild(this.root);
    this.life = new AbortController();
    addEventListener('keydown', this.onKey, { capture: true, signal: this.life.signal });
    this.show(at);
    frames.add(() => this.place(), this.life.signal);
  }

  end(): void {
    this.life.abort(); // (its key and its frames go)
    this.host.hush();
    this.host.open(null);
    this.root.remove();
    this.host.ended();
  }

  private show(i: number): void {
    this.i = Math.max(0, Math.min(this.steps.length - 1, i));

    const s = this.steps[this.i];

    // a card opens only when the top bar offers it (the Bid Room's is gone once the zone is won)
    this.host.open(s.open && document.querySelector(`#cr-nav [data-card='${s.open}']`) ? s.open : null);

    if (s.demo === 'draft') this.host.draft();

    this.card.classList.toggle('wide', Boolean(s.road));
    draw(this.card, this.cardView());
    this.speak();
    this.place();
  }

  /** The step's card: who speaks, the picture, the words, the dots, the buttons. */
  private cardView(): View {
    const s = this.steps[this.i],
      n = this.steps.length;

    const pic = s.road
      ? html`<div class="tour-road">${s.road.map((r, k) => html`<figure class="${k < 5 ? 'cr' : 'sea'}"><img src="${inFolder('art', `${r}.jpg`)}" alt=""><figcaption>${lookup(ROAD_LABEL, r) ?? r}</figcaption></figure>`)}</div><div class="tour-roadkey"><span class="cr">the Chart Room</span><span class="sea">the sea, in 3D</span></div>`
      : s.image
        ? html`<img class="tour-img" src="${inFolder('art', `${s.image}.jpg`)}" alt="">`
        : nothing;

    return html`<header><img class="tour-face" src="${inFolder('portraits', `advisors/${s.who}.webp`)}" alt=""><div><small>${this.host.names[s.who] ?? s.who}</small><h3>${s.title}</h3></div><span class="tour-n">${this.i + 1} / ${n}</span></header>
      ${pic}<p>${s.text}</p>
      <div class="tour-dots">${this.steps.map((_, k) => html`<i class="${k === this.i ? 'on' : k < this.i ? 'done' : ''}"></i>`)}</div>
      <footer>${this.i === n - 1 ? nothing : html`<button data-tour="skip">Skip the tour</button>`}<button data-tour="voice" title="The advisors’ voices">${this.voiceOn ? html`${icon('voice')} Voice` : html`${icon('voice-off')} Voice off`}</button><span></span>
        <button data-tour="back" ?disabled=${!this.i}>${icon('back')} Back</button><button data-tour="next" class="on">${this.i === n - 1 ? 'Start playing' : html`Next ${icon('next')}`}</button></footer>`;
  }

  private speak(): void {
    this.host.hush();
    this.setSpeaking(false);

    if (!this.voiceOn) return;
    const id = this.steps[this.i].id;
    this.setSpeaking(true);
    void this.host.say(inFolder('voice', `tutorial/${id}.mp3`)).then(() => {
      if (this.steps[this.i]?.id === id) this.setSpeaking(false);
    });
  }

  private setSpeaking(on: boolean): void {
    this.card.classList.toggle('speaking', on);
  }

  /** Light the step's target and set the card beside it, inside the window. */
  private place(): void {
    const s = this.steps[this.i];

    if (!s) return;

    this.card.style.width = ''; // (its own width, unless a small window narrows it below)

    const t = s.target ? document.querySelector<HTMLElement>(s.target) : null,
      r = t?.getBoundingClientRect(),
      W = innerWidth,
      H = innerHeight,
      cw = this.card.offsetWidth,
      ch = this.card.offsetHeight,
      gap = 16;

    if (!r || r.width === 0) {
      this.root.classList.add('free');
      this.card.style.left = `${Math.round((W - cw) / 2)}px`;
      this.card.style.top = `${Math.round((H - ch) / 2)}px`;

      return;
    }

    this.root.classList.remove('free');
    const pad = 6;
    Object.assign(this.spot.style, {
      left: `${r.left - pad}px`,
      top: `${r.top - pad}px`,
      width: `${r.width + 2 * pad}px`,
      height: `${r.height + 2 * pad}px`,
    });

    // beside it where there is room (right, left, below, above), else over the middle of it; a small window: narrower
    // beside it rather than over it
    const roomR = W - r.right - gap - 12,
      roomL = r.left - gap - 12,
      side = Math.max(roomR, roomL);

    if (cw > side && side >= 300 && r.bottom + gap + ch >= H && r.top - gap - ch <= 0) {
      this.card.style.width = `${Math.floor(side)}px`;

      const nh = this.card.offsetHeight,
        nx = roomR >= roomL ? r.right + gap : r.left - gap - side;

      this.card.style.left = `${Math.round(nx)}px`;
      this.card.style.top = `${Math.round(Math.max(12, Math.min(H - nh - 12, r.top)))}px`;

      return;
    }

    let x: number, y: number;

    if (r.right + gap + cw < W) [x, y] = [r.right + gap, r.top];
    else if (r.left - gap - cw > 0) [x, y] = [r.left - gap - cw, r.top];
    else if (r.bottom + gap + ch < H) [x, y] = [r.left + r.width / 2 - cw / 2, r.bottom + gap];
    else if (r.top - gap - ch > 0) [x, y] = [r.left + r.width / 2 - cw / 2, r.top - gap - ch];
    else [x, y] = [r.left + r.width / 2 - cw / 2, r.top + r.height / 2 - ch / 2];

    this.card.style.left = `${Math.round(Math.max(12, Math.min(W - cw - 12, x)))}px`;
    this.card.style.top = `${Math.round(Math.max(12, Math.min(H - ch - 12, y)))}px`;
  }

  private click(e: MouseEvent): void {
    const a = closest(e, '[data-tour]')?.dataset.tour;

    if (a === 'next') this.next();
    else if (a === 'back') this.show(this.i - 1);
    else if (a === 'skip') this.end();
    else if (a === 'voice') {
      this.voiceOn = !this.voiceOn;

      try {
        localStorage.setItem(VOICE_KEY, this.voiceOn ? 'on' : 'off');
      } catch {
        /* for this tour only */
      }

      draw(this.card, this.cardView());

      if (this.voiceOn) this.speak();
      else {
        this.host.hush();
        this.setSpeaking(false);
      }
    }
  }

  private next(): void {
    if (this.i >= this.steps.length - 1) this.end();
    else this.show(this.i + 1);
  }

  /** The room's keys wait while the tour is on. */
  private key(e: KeyboardEvent): void {
    e.stopPropagation();
    const k = e.key;

    if (k === 'ArrowRight' || k === 'Enter' || k === ' ') this.next();
    else if (k === 'ArrowLeft') {
      if (this.i > 0) this.show(this.i - 1); // (the first step has no step before it to go back to)
    } else if (k === 'Escape') this.end();
    else return;

    e.preventDefault();
  }
}

/** A first visit: offer the tour (a note at the foot of the room; of `within`, the chart, when
 *  given, so it covers none of the panels beside it). */
/** Offer the tour; returns a way to take the offer back unanswered (the player moved on without it: declined). */
export function offerTour(onTake: () => void, onDecline: () => void, within: HTMLElement | null = null): () => void {
  const el = document.createElement('div');
  el.id = 'tour-offer';
  el.className = 'paper';
  draw(
    el,
    html`<img src="${inFolder('portraits', 'advisors/cfo.webp')}" alt=""><span><b>First time in the Chart Room?</b> The CFO and the Chief Engineer can show you round: three minutes, spoken.</span><button data-take class="on">Take the tour</button><button data-no>No thanks</button>`,
  );
  el.addEventListener('click', (e) => {
    if (closest(e, '[data-take]')) {
      el.remove();
      onTake();
    }

    if (closest(e, '[data-no]')) {
      el.remove();
      onDecline();
    }
  });
  (within ?? document.body).appendChild(el);

  return () => {
    if (!el.isConnected) return;
    el.remove();
    onDecline();
  };
}
