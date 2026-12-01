// The skin chooser on a page that has no Settings window (the main menu, the Chart Room): shown and hidden by
// its button (or Esc, or a click elsewhere), each skin a button, the one worn marked once it is on.
import './skin-panel.css';
import { SKINS } from '../theme/skin';
import { draw, html, type View } from './kit';

/** What the chooser needs of its page: the skin worn, and wearing another (resolved once it is on). */
export interface SkinHost {
  readonly skin: string;
  setSkin(id: string): Promise<void>;
}

/** The skins as buttons, the worn one on (Settings in the 3D game draws the same row). */
export const skinChoices = (worn: string): View =>
  html`<div class="skin-list">${SKINS.map((k) => html`<button data-skin=${k.id} class=${worn === k.id ? 'on' : ''}>${k.name}</button>`)}</div>`;

export class SkinPanel {
  private el = document.createElement('div');

  /** `where`: its place on the page (a style); `opener`: the button that toggles it (a press there is not "a click
   *  elsewhere"); `changed`: the page's own button to redraw (it names the skin worn). */
  constructor(
    private h: SkinHost,
    private where: string,
    opener: string,
    private changed?: () => void,
    signal?: AbortSignal,
  ) {
    this.el.className = 'skin-wrap hidden';
    document.body.appendChild(this.el);
    this.el.addEventListener(
      'click',
      (e) => {
        const id = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-skin]')?.dataset.skin : undefined;

        if (id)
          void h.setSkin(id).then(() => {
            this.draw();
            this.changed?.();
          });
      },
      { signal },
    );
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
    this.draw();
  }

  toggle(): void {
    this.el.classList.toggle('hidden');
    this.draw();
  }

  close(): void {
    this.el.classList.add('hidden');
  }

  private draw(): void {
    draw(this.el, html`<div class="skin-pick paper" style=${this.where}><b>Skin</b>${skinChoices(this.h.skin)}</div>`);
  }
}
