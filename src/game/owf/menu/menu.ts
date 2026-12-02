// The main menu: the title over the key art, and the three ways into the farm's life: Develop (the Chart Room,
// lease to FID, with or without the tour), Construct (one of the pre-designed farms, or your own from FID, or the
// map's reference farm) and Operate (the built farm's year). Each leads on to the next: FID builds the farm, the
// finished campaign runs it. The menu only shows and asks; the app (src/app/menu.ts) goes where it is told.
import { closest } from '../../../present/ui/dom';
import { draw, html, icon, key, nothing, type View } from '../../../present/ui/kit';
import '../../../present/theme/paper.css';
import './menu.css';
import { inFolder } from '../../../platform/content';

/** A farm Construct can start from (public/data/farms/index.json, or the player's own pack). */
export interface FarmChoice {
  id: string;
  name: string;
  blurb: string;
  facts: string;
}

/** A new development's stakes: how much the sea's other users ask of the layout. */
export const STAKES_CHOICES = [
  {
    id: 'relaxed',
    label: 'Relaxed',
    tip: 'The fishers, the town and the birds ask less of your layout: for a first game',
  },
  { id: 'standard', label: 'Standard', tip: 'The sea as it is: every layout trades with someone' },
  { id: 'demanding', label: 'Demanding', tip: 'The sea’s other users ask more: a challenge' },
] as const;

export type StakesChoice = (typeof STAKES_CHOICES)[number]['id'];

export interface MenuModel {
  /** The Chart Room's saved game, if any: where it stands. */
  saved: string | null;
  /** A new development's stakes, and whether the copilot proposes each decision (the last ones chosen). */
  stakes: StakesChoice;
  copilot: boolean;
  farms: FarmChoice[];
  musicOn: boolean;
  /** The skin worn, by name (the footer's button opens the chooser). */
  skin: string;
  /** Whether the game can fill the screen here (the footer's Full screen button). */
  fullScreen: boolean;
}

export type MenuPick =
  | { go: 'develop'; fresh: boolean; tutorial: boolean; stakes: StakesChoice; copilot: boolean }
  | { go: 'construct'; farm: string }
  | { go: 'operate' }
  | { go: 'music' }
  | { go: 'skins' }
  | { go: 'fullscreen' };

const PHASES = [
  {
    id: 'develop',
    n: 'I',
    title: 'Develop',
    sub: 'From the seabed to FID',
    text: 'Win the zone, survey the sea, draw your farm, win its consent and its price, and push the button. Then build what you drew, and run it.',
  },
  {
    id: 'construct',
    n: 'II',
    title: 'Construct',
    sub: 'Build a farm that was designed',
    text: 'Take a farm through its campaign at sea: the vessels, the weather windows, the piles, the cables. Then run what you built.',
  },
  {
    id: 'operate',
    n: 'III',
    title: 'Operate',
    sub: 'Run a farm that is built',
    text: '36 turbines of 15 MW, 60 km off Cornwall: the faults, the crew boats, the storms and the money, for a year.',
  },
] as const;

export class MainMenu {
  private sub: 'main' | 'construct' = 'main';

  constructor(
    private root: HTMLElement,
    private model: MenuModel,
    private onPick: (p: MenuPick) => void,
    /** The menu's life: its key goes with it. */
    signal?: AbortSignal,
    /** A new development's options changed: remember them. */
    private onOptions: (o: { stakes: StakesChoice; copilot: boolean }) => void = () => {},
  ) {
    root.addEventListener('click', (e) => this.click(e));
    addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && this.sub !== 'main') this.show('main');
      },
      { signal },
    );
    this.show('main');
  }

  private show(sub: 'main' | 'construct'): void {
    this.sub = sub;
    const m = this.model;

    const card = (p: (typeof PHASES)[number]): View => {
      const acts =
        p.id === 'develop'
          ? html`${m.saved ? html`<button data-go="develop" class="on">Continue <small>${m.saved}</small></button>` : nothing}
             <div class="mm-opts"><span title="How much the sea’s other users ask of your layout">Stakeholders</span>${STAKES_CHOICES.map((s) => html`<button data-stakes="${s.id}" class="${m.stakes === s.id ? 'on' : ''}" title="${s.tip}">${s.label}</button>`)}</div>
             <label class="mm-opts" title="An advisor proposes each decision with its trade-offs, and shows you how it is done on the real controls"><input type="checkbox" data-copilot ?checked=${m.copilot} .checked=${m.copilot}> Copilot: advisors propose, and show how</label>
             <button data-go="develop-new" class="${m.saved ? '' : 'on'}">New development</button>
             <button data-go="develop-tour" title="A narrated tour of the Chart Room before you start">New, with the tutorial</button>`
          : p.id === 'construct'
            ? html`<button data-go="construct" class="on">Choose a farm…</button>`
            : html`<button data-go="operate" class="on">Take over the farm</button>`;

      return html`<article class="mm-phase" data-phase="${p.id}">
        <div class="mm-art" style="background-image:url('${inFolder('art', `${p.id}.jpg`)}')"><span class="mm-n">${p.n}</span></div>
        <div class="mm-body"><h2>${p.title}</h2><div class="mm-sub">${p.sub}</div><p>${p.text}</p><div class="mm-acts">${acts}</div></div>
      </article>`;
    };

    const farms = html`<div class="mm-farms paper">
        <button class="x" data-back title="Back (Esc)">${icon('close')}</button>
        <h2>Construct: choose a farm</h2>
        <p>Each was taken through development to FID: its layout, its turbine, its ground, its consent’s conditions, its contract style and its strike. When the last turbine exports, run it.</p>
        ${m.farms.map(
          (f) =>
            html`<button class="mm-farm" data-farm="${f.id}"><b>${f.name}</b><span>${f.blurb}</span><small>${f.facts}</small></button>`,
        )}
      </div>`;

    draw(
      this.root,
      html`<div id="mm">
      <div class="mm-sky"></div>
      <header class="mm-head">
        <svg class="mm-rose" viewBox="-16 -16 32 32" aria-hidden="true"><circle r="14" fill="none" stroke="currentColor" stroke-width="2"/><path d="M0 -13 L3 0 L0 13 L-3 0Z" fill="currentColor"/><path d="M-13 0 L0 -3 L13 0 L0 3Z" fill="var(--x-c9a66b)"/></svg>
        <h1>Ocean of Giants</h1>
        <div class="mm-tag">An offshore wind farm, from the seabed to the first power and beyond</div>
      </header>
      <main class="mm-road">${PHASES.map((p, i) => html`${i ? html`<div class="mm-arrow" aria-hidden="true">➜</div>` : nothing}${card(p)}`)}</main>
      <footer class="mm-foot"><button data-music title="The music, the voices, mute (M, J)">${icon('sound')} Sound</button><button data-skins title="The look of the panels: the skin">${icon('skin')} Skin: ${m.skin}</button>${m.fullScreen ? html`<button data-fullscreen title="The game over the whole screen, or back in its window (F11)">Full screen ${key('F11')}</button>` : nothing}<span>v1.0</span></footer>
      ${sub === 'construct' ? html`<div class="mm-scrim" data-back></div>${farms}` : nothing}
    </div>`,
    );
  }

  private click(e: MouseEvent): void {
    const go = closest(e, '[data-go]')?.dataset.go;

    const m = this.model,
      dev = { go: 'develop', stakes: m.stakes, copilot: m.copilot } as const;

    if (go === 'develop') this.onPick({ ...dev, fresh: false, tutorial: false });
    else if (go === 'develop-new') this.onPick({ ...dev, fresh: true, tutorial: false });
    else if (go === 'develop-tour') this.onPick({ ...dev, fresh: true, tutorial: true });
    else if (go === 'operate') this.onPick({ go: 'operate' });
    else if (go === 'construct') this.show('construct');

    // a new development's options: kept for the next game too
    const stakes = STAKES_CHOICES.find((s) => s.id === closest(e, '[data-stakes]')?.dataset.stakes)?.id;

    if (stakes) {
      m.stakes = stakes;
      this.onOptions({ stakes, copilot: m.copilot });
      this.show(this.sub);
    }

    if (e.target instanceof HTMLInputElement && e.target.matches('[data-copilot]')) {
      m.copilot = e.target.checked;
      this.onOptions({ stakes: m.stakes, copilot: m.copilot });
    }

    const farm = closest(e, '[data-farm]')?.dataset.farm;

    if (farm) this.onPick({ go: 'construct', farm });

    if (closest(e, '[data-back]') && !closest(e, '.mm-farm')) this.show('main');

    if (closest(e, '[data-music]')) this.onPick({ go: 'music' });

    if (closest(e, '[data-skins]')) this.onPick({ go: 'skins' });

    if (closest(e, '[data-fullscreen]')) this.onPick({ go: 'fullscreen' });
  }

  /** Another skin worn: the footer names it. */
  skinWorn(name: string): void {
    this.model = { ...this.model, skin: name };
    this.show(this.sub);
  }
}
