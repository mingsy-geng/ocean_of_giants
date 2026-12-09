// The HUD, round the sea:
//   top           the ribbon: the brand and the clock; the goals (power: the farm's turbines exporting; the export system
//                 until it is live, then the farm's output; the quay's stock;
//                 wildlife, the consent, the cost so far: the score); the time controls with the held hatch
//   top left      the radio line (the last captain's line and the log) and the notices that don't hold the clock
//   top right     the compact unit card (card.ts)
//   bottom        the board (board.ts), folded to a strip underwater
//   bottom right  the chart and the lenses (chartpanel.ts)
//   on the sea    the tags (tags.ts)
// and the pop-ups: the storm call, the report card, the log, settings, the sound menu, help, the goals' "Why?".
// The HUD is a registry of panels (UI_PANELS), each owning its markup, styles and update; the HUD lays them out
// at 1600 x 900 zoomed to the window, and owns the tooltip, the toast and the pop-ups' rule (one open at a time).
// A plugin adds a panel to the app's panel registry (`app.present.panels.add`).
import '../theme/paper.css';
import type { UiContext } from './context';
import { byId, mount } from './dom';
import { isString, type Registry } from '../../kernel';
import { draw, html, type View } from './kit';

/** A part of the HUD. */
export interface Panel {
  /** Each frame (dt: real seconds). */
  update?(dt: number): void;
  /** Esc: close it if it is open (true if it was). */
  close?(): boolean;
}

export interface PanelDef {
  id: string;
  make(hud: Hud): Panel;
}

/** The panels the HUD can be asked for (`hud.get(id)`), by id, as the game and the shell
 *  declare them (module augmentation, as the maritime library's GameTypes): each declared kind is what its maker
 *  returns (`PanelsMadeBy`). A mod's panels are plain Panels, registered by `{ id, make }`. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- (filled by the game's and the shell's augmentations)
export interface HudPanels {}

/** The panels a table of makers makes, by id: `{ board: makeBoard }` → `{ board: Board }`. */
export type PanelsMadeBy<T> = { [K in keyof T]: T[K] extends (hud: Hud) => infer P ? P : never };

/** The defs `panelDef` made: only theirs are handed out as their declared kind. */
const DECLARED = new WeakSet<PanelDef>();

/** A declared panel's def: `make` must return the kind declared for `id`. */
export function panelDef<K extends keyof HudPanels>(id: K, make: (hud: Hud) => HudPanels[K] & Panel): PanelDef {
  const def = { id, make };
  DECLARED.add(def);

  return def;
}

/** The HUD's panels in their stacking order: a registry the app owns (the built-in panels are
 *  `owf.ui`'s, a mod's are its own), not a module-level table. */
export type PanelRegistry = Registry<PanelDef>;

/** The pop-ups only one of which is open at a time. */
const POPS = ['settings', 'wakeMenu', 'audioMenu', 'log', 'why', 'saves'];

export class Hud {
  readonly root: HTMLElement;
  /** The HUD's zoom (laid out at 1600 x 900). */
  k = 1;
  private panels = new Map<string, Panel>();
  private defs = new Map<string, PanelDef>();
  private els = new Map<string, Element[]>();
  private toastEl: HTMLElement;
  private tipEl: HTMLElement;
  private toastT: ReturnType<typeof setTimeout> | undefined;

  constructor(
    readonly ctx: UiContext,
    defs: PanelRegistry,
    parent: HTMLElement = document.body,
  ) {
    this.root = document.getElementById('hud') ?? mount(parent, 'div', 'hud');

    for (const def of defs.values()) this.make(def);
    this.tipEl = mount(this.root, 'div', 'tip', 'hidden');
    this.toastEl = mount(this.root, 'div', 'toast');
    this.resize();
    addEventListener('resize', () => this.resize(), { signal: ctx.app.life.signal });
  }

  /** A panel added once the HUD is up (a way to play's), stacked under `before`'s and under the tip and toast. */
  add(def: PanelDef, before?: string): void {
    if (this.panels.has(def.id)) return;

    const added = this.make(def);
    const at = (before && document.getElementById(before)) || this.tipEl;

    for (const el of added) this.root.insertBefore(el, at);
  }

  /** Make a panel, keeping the elements it put on the HUD (so it can be taken off again). */
  private make(def: PanelDef): Element[] {
    const was = new Set(this.root.children);
    this.panels.set(def.id, def.make(this));
    this.defs.set(def.id, def);
    const added = Array.from(this.root.children).filter((el) => !was.has(el)); // (a copy: moving them reorders the live list)
    this.els.set(def.id, added);

    return added;
  }

  /** Take a panel off the HUD (a mod unloaded or reloaded): its elements go with it. */
  remove(id: string): void {
    for (const el of this.els.get(id) ?? []) el.remove();
    this.els.delete(id);
    this.panels.delete(id);
    this.defs.delete(id);
  }

  /** A declared panel by id (the board, the card...), if it is up and was made by its declared maker. */
  get<K extends keyof HudPanels>(id: K): HudPanels[K] | undefined {
    const def = this.defs.get(id);

    if (!def || !DECLARED.has(def)) return undefined;

    // SAFETY: a def in DECLARED came from panelDef(id, make), whose make was checked to return HudPanels[id]
    return this.panels.get(id) as HudPanels[K] | undefined;
  }

  /** The HUD is laid out at 1600 x 900 and zoomed to the window. */
  resize(): void {
    this.k = Math.max(0.62, Math.min(1.6, Math.min(innerWidth / 1600, innerHeight / 900)));
    document.documentElement.style.setProperty('--k', this.k.toFixed(4));
  }

  update(dt: number): void {
    for (const p of this.panels.values()) p.update?.(dt);
  }

  /** Open or close a pop-up (closing the others); fill it as it opens. */
  toggle(id: string, fill?: () => void): void {
    const el = byId(id),
      open = el.classList.contains('hidden');

    for (const s of POPS) if (s !== id) document.getElementById(s)?.classList.add('hidden');
    el.classList.toggle('hidden', !open);

    if (open) fill?.();
  }
  /** A modal coming up (a report card): the pop-ups over it close, so it is on top. */
  clearPops(): void {
    for (const s of [...POPS, 'boardHelp']) document.getElementById(s)?.classList.add('hidden');
    this.tip(null); // (a tooltip left from the sea would sit over the card)
  }
  /** Esc: close every pop-up; true if any was open. */
  closePops(): boolean {
    let any = false;

    for (const s of [...POPS, 'boardHelp', 'report', 'opsReport']) {
      const el = document.getElementById(s);

      if (!el) continue;

      if (!el.classList.contains('hidden')) any = true;
      el.classList.add('hidden');
    }

    for (const p of this.panels.values()) if (p.close?.()) any = true;

    return any;
  }

  toast(text: string, ms = 2600): void {
    if (!this.ctx.app.ready) return; // (not for events in a jump ahead at boot)
    const t = this.toastEl;
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove('show'), ms);
  }

  /** The tooltip at a screen point (its view, or plain text), or hidden. */
  tip(view: View | string | null, x = 0, y = 0): void {
    const t = this.tipEl;

    if (!view) {
      t.classList.add('hidden');

      return;
    }

    draw(t, isString(view) ? html`${view}` : view);
    t.classList.remove('hidden');
    t.style.transform = `translate(${(x / this.k + 14).toFixed(0)}px, ${(y / this.k + 12).toFixed(0)}px)`;
  }
}
