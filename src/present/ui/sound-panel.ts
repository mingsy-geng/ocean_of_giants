// The sound panel on a page: shown and hidden by its button (or Esc, or a click elsewhere), kept in step with M
// and J.
import { bindSound, soundPanel, type SoundHost } from './sound';
import { draw } from './kit';

export class SoundPanel {
  private el = document.createElement('div');

  /** `opener`: the button that toggles it (a press there is not "a click elsewhere"); `changed`: the page's own
   *  sound button to redraw at once (M, J, the panel's buttons). */
  constructor(
    private h: SoundHost,
    private where: string,
    opener: string,
    changed?: () => void,
    /** The activity's life: the panel's listeners go with it. */
    signal?: AbortSignal,
  ) {
    this.el.className = 'snd-wrap hidden';
    document.body.appendChild(this.el);
    bindSound(
      this.el,
      h,
      () => {
        this.draw();
        changed?.();
      },
      signal,
    );
    this.draw();
    addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') this.close();
      },
      { signal },
    );
    addEventListener(
      'pointerdown',
      (e) => {
        const t = e.target instanceof Element ? e.target : null;

        if (!this.el.contains(t) && !t?.closest(opener)) this.close();
      },
      { signal },
    );
  }

  toggle(): void {
    this.el.classList.toggle('hidden');
    this.draw();
  }

  close(): void {
    this.el.classList.add('hidden');
  }

  private draw(): void {
    draw(this.el, soundPanel(this.h));
    const p = this.el.firstElementChild;

    // where it was dragged stays: its place is set, its drag offset kept
    if (p instanceof HTMLElement) {
      const moved = p.style.translate;
      p.style.cssText = this.where;
      p.style.translate = moved;
    }
  }
}
