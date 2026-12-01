// The copilot: an optional advisor at the Chart Room's side, as in Civilization: it proposes decisions (their
// trade-offs described) and carries out the player's answer, to help a player ease into the game. Whenever the
// game moves on, it asks the planner (plan.ts) for the next decision: its options scored against the player's
// targets, the best recommended, each with its reasons. "Show me" plays the chosen option's steps on the real controls (driver.ts),
// then says how to do it yourself next time. "Not now" puts that decision off until the month turns. The Targets card
// sets what the recommendations must meet. It never acts unasked.
import './copilot.css';
import { closest } from '../../../../present/ui/dom';
import { draw, html, icon, nothing, type View } from '../../../../present/ui/kit';
import { inFolder } from '../../../../platform/content';
import type { Design, DevGame, Ledger } from '../../develop';
import { Driver, type DriverChart } from './driver';
import { copyOf, tryOn } from './measure';
import { propose, type Option, type Proposal, type Step } from './plan';
import { TARGETS, TARGET_IDS, defaultTargets, readTargets, withTarget } from './targets';
import type { TargetId, Targets } from './types';

/** What the copilot needs of the room. */
export interface CopilotHost {
  game(): DevGame;
  ledger(): Ledger;
  ledgerOf(d: Design): Ledger;
  spacingD(): number;
  /** Advisors' names, for the face's title. */
  faceName(id: string): string;
  /** The player's targets as kept (JSON, or none), and keeping them. */
  targetsKept(): string | null;
  keepTargets(json: string): void;
}

/** How long the "done: next time…" line stays (ms). */
const DONE_MS = 7000;

/** Let the page draw between pieces of the planner's work. */
const pause = (): Promise<void> =>
  new Promise((res) => {
    setTimeout(res, 0);
  });

export class Copilot {
  private driver: Driver;
  private on = false;
  /** Folded to a pill (the chart wanted). */
  private folded = false;
  /** Held while another guide speaks (the tour). */
  private held = false;
  /** The Targets card open. */
  private setting = false;
  private proposal: Proposal | null = null;
  private key = '';
  /** The planner at work (the key it works for). */
  private thinking: string | null = null;
  /** Put off: until the month turns (null), or while the proposal's `until` holds. */
  private declined = new Map<string, string | null>();
  private declinedMonth = -1;
  private playing: { option: Option; i: number; step: Step | null; n: number } | null = null;
  private done: { label: string; learn: string; why: string | null; until: number } | null = null;
  private lastDraw = 0;

  constructor(
    private el: HTMLElement,
    private host: CopilotHost,
    chart: DriverChart,
    signal: AbortSignal,
  ) {
    this.driver = new Driver(chart, el.parentElement ?? document.body);
    el.addEventListener('click', (e) => this.click(e), { signal });
    el.addEventListener('change', (e) => this.change(e), { signal });
    signal.addEventListener('abort', () => this.driver.remove());
  }

  get isOn(): boolean {
    return this.on;
  }

  setOn(on: boolean): void {
    this.on = on;
    this.folded = false;

    if (!on) this.driver.stop();
    this.key = '';
    this.render();
  }

  /** Hold the copilot (the tour is speaking), or let it go on. */
  hold(held: boolean): void {
    this.held = held;
    this.render();
  }

  private targets(): Targets {
    return readTargets(this.host.game(), this.host.targetsKept());
  }

  /** A few times a second: a new proposal when the game (or a target) moved on. */
  tick(now: number): void {
    if (!this.on || this.held) {
      this.el.classList.add('hidden');

      return;
    }

    if (this.done && now > this.done.until) {
      this.done = null;
      this.key = '';
    }

    if (!this.playing && !this.done) {
      const G = this.host.game(),
        s = G.s;

      // (a month turned: what was put off for the month is asked again)
      if (s.month !== this.declinedMonth) {
        for (const [id, until] of this.declined) if (until === null) this.declined.delete(id);
        this.declinedMonth = s.month;
      }

      const L = this.host.ledger(),
        targets = this.targets(),
        key = digest(G, L, this.declined, targets);

      if (key !== this.key) {
        this.key = key;
        this.thinking = key;
        this.render();
        void this.work(G, L, targets, key);
      }
    }

    // (the playing step's line, and the done line's clock)
    if ((this.playing || this.done) && now - this.lastDraw > 250) this.render();
  }

  /** Ask the planner, and show its answer if the game hasn't moved on meanwhile. */
  private async work(G: DevGame, L: Ledger, targets: Targets, key: string): Promise<void> {
    let p: Proposal | null = null;

    try {
      p = await propose(G, L, {
        ledgerOf: (d) => this.host.ledgerOf(d),
        spacingD: this.host.spacingD(),
        targets,
        declined: this.declined,
        pause,
      });
    } catch {
      console.warn('[copilot] the planner failed; nothing proposed');
    }

    // (the game moved on while it worked: that answer is stale, and a new one is on its way)
    if (this.thinking !== key) return;
    this.thinking = null;
    this.proposal = p;
    this.render();
  }

  private render(): void {
    this.lastDraw = performance.now();
    this.el.classList.toggle('hidden', !this.on || this.held);
    this.el.classList.toggle('playing', !!this.playing);

    if (!this.on || this.held) return;

    draw(this.el, this.view());
  }

  private face(who: string): View {
    return html`<img class="face" src="${inFolder('portraits', `advisors/${who}.webp`)}" alt="" title="${this.host.faceName(who)}">`;
  }

  private view(): View {
    const head = html`<div class="cp-bar"><b>${icon('copilot')} Copilot</b><span></span><button data-cp-targets class="${this.setting ? 'on' : ''}" title="What my recommendations must meet">Targets</button><button data-cp-fold title="${this.folded ? 'Open the copilot' : 'Fold the copilot away'}">${this.folded ? 'Open' : 'Fold'}</button><button data-cp-off title="Turn the copilot off (the top bar’s Copilot turns it on)">${icon('close')}</button></div>`;

    if (this.setting) return html`${head}${this.targetsCard()}`;

    if (this.playing) {
      const p = this.playing;

      return html`${head}<div class="cp-play"><p>Showing you: <b>${p.option.label}</b></p>
        <p class="cp-step">${p.i + 1} of ${p.n}: ${p.step?.say ?? ''}</p>
        <div class="cp-acts"><button data-cp-faster title="Play the rest faster">Faster</button><button data-cp-now title="Do the rest at once, without the show">Finish it now</button><button data-cp-stop title="Stop here (Undo takes back a drawing)">Stop</button></div></div>`;
    }

    if (this.done)
      return html`${head}<div class="cp-done">${this.done.why ? html`<p class="no">I stopped: ${this.done.why}.</p>` : html`<p class="ok">Done: ${this.done.label}.</p>`}<p><b>Next time, yourself:</b> ${this.done.learn}</p><div class="cp-acts"><button data-cp-ok class="on">Next</button></div></div>`;

    if (this.thinking && !this.proposal) return html`${head}<p class="cp-quiet">Working it out…</p>`;

    const p = this.proposal;

    if (!p) return html`${head}<p class="cp-quiet">Nothing to propose just now.</p>`;

    if (this.folded) return html`${head}<p class="cp-quiet">${p.title}</p>`;

    return html`${head}<div class="cp-who">${this.face(p.who)}<div><h3>${p.title}</h3><p>${p.text}</p>${p.why ? html`<p class="cp-why">${p.why}</p>` : nothing}</div></div>
      ${this.thinking ? html`<p class="cp-quiet">Working it out again…</p>` : nothing}
      ${p.noneMeets ? html`<p class="cp-none">No option meets every target: the best compromise is first. (Targets, above, to change them.)</p>` : nothing}
      <div class="cp-opts">${p.options.map((o) => this.option(o))}</div>
      ${p.confidence ? html`<p class="cp-conf">${p.confidence}</p>` : nothing}
      <div class="cp-acts"><button data-cp-later title="Put this off until next month">Not now</button></div>`;
  }

  private option(o: Option): View {
    return html`<div class="cp-opt ${o.recommended ? 'rec' : ''}">
      <div class="cp-label"><b>${o.label}</b>${o.recommended ? html`<span class="cp-rec">recommended</span>` : nothing}</div>
      ${o.lines.length ? html`<ul class="cp-lines">${o.lines.map((l) => html`<li class="${l.met ? 'met' : 'miss'}">${l.text}</li>`)}</ul>` : nothing}
      ${o.pros.length ? html`<ul class="pros">${o.pros.map((x) => html`<li>${x}</li>`)}</ul>` : nothing}
      ${o.cons.length ? html`<ul class="cons">${o.cons.map((x) => html`<li>${x}</li>`)}</ul>` : nothing}
      <button data-cp-do="${o.id}" class="${o.recommended ? 'on' : ''}" title="${o.learn}">${o.steps.length ? 'Show me' : 'Choose this'}</button></div>`;
  }

  /** The Targets card: a field for each, its default beside it. */
  private targetsCard(): View {
    const G = this.host.game(),
      t = this.targets(),
      base = defaultTargets(G);

    const field = (k: TargetId): View => {
      const def = TARGETS[k];

      if (k === 'budget')
        return html`<label class="cp-t"><span>${def.label}</span><input type="checkbox" data-cp-target="budget" ?checked=${t.budget > 0} .checked=${t.budget > 0}></label>`;

      const pc = k === 'lease' || k === 'cfd' || k === 'irr',
        shown = pc ? Math.round(t[k] * 1000) / 10 : t[k];

      return html`<label class="cp-t"><span>${def.label}</span><input type="number" data-cp-target="${k}" min="${pc ? def.min * 100 : def.min}" max="${pc ? def.max * 100 : def.max}" step="${pc ? def.step * 100 : def.step}" .value=${String(shown)}>${pc ? '%' : k === 'floor' ? '€/MWh' : ''} <small>default ${def.show(base[k])}</small></label>`;
    };

    return html`<div class="cp-targets"><p>My recommendations meet these first; an option that misses one says by how much.</p>
      ${TARGET_IDS.map(field)}
      <div class="cp-acts"><button data-cp-reset>The defaults</button><button data-cp-targets class="on">Done</button></div></div>`;
  }

  private change(e: Event): void {
    const el = e.target;

    if (!(el instanceof HTMLInputElement)) return;
    const k = TARGET_IDS.find((x) => x === el.dataset.cpTarget);

    if (!k) return;

    const pc = k === 'lease' || k === 'cfd' || k === 'irr',
      v = k === 'budget' ? (el.checked ? 1 : 0) : Number(el.value) / (pc ? 100 : 1);

    if (!Number.isFinite(v)) return;
    this.host.keepTargets(JSON.stringify(withTarget(this.targets(), k, v)));
    this.key = '';
    this.render();
  }

  private click(e: MouseEvent): void {
    if (closest(e, '[data-cp-off]')) {
      this.setOn(false);
      this.el.dispatchEvent(new CustomEvent('copilot-off', { bubbles: true }));

      return;
    }

    if (closest(e, '[data-cp-targets]')) {
      this.setting = !this.setting;
      this.render();

      return;
    }

    if (closest(e, '[data-cp-reset]')) {
      this.host.keepTargets(JSON.stringify(defaultTargets(this.host.game())));
      this.key = '';
      this.render();

      return;
    }

    if (closest(e, '[data-cp-fold]')) {
      this.folded = !this.folded;
      this.render();

      return;
    }

    if (closest(e, '[data-cp-ok]')) {
      this.done = null;
      this.key = '';
    }

    if (closest(e, '[data-cp-faster]')) this.driver.faster();

    if (closest(e, '[data-cp-now]')) this.driver.finishNow();

    if (closest(e, '[data-cp-stop]')) this.driver.stop();

    if (closest(e, '[data-cp-later]') && this.proposal) {
      this.declined.set(this.proposal.id, this.proposal.until ?? null);
      this.key = '';
    }

    const id = closest(e, '[data-cp-do]')?.dataset.cpDo,
      o = id ? this.proposal?.options.find((x) => x.id === id) : undefined;

    if (o && !this.thinking) void this.carry(o);
  }

  /** Carry an option out on the controls, then say how to do it yourself. */
  private async carry(o: Option): Promise<void> {
    const p = this.proposal;

    // (an option with nothing to do: the decision is taken, put off for the month)
    if (!o.steps.length) {
      if (p) this.declined.set(p.id, p.until ?? null);
      this.done = { label: o.label, learn: o.learn, why: null, until: performance.now() + DONE_MS };
      this.render();

      return;
    }

    this.playing = { option: o, i: 0, step: null, n: o.steps.length };
    this.render();
    const before = copyOf(this.host.game());

    const why = await this.driver.run(o.steps, (i, step) => {
      if (this.playing) this.playing = { ...this.playing, i, step };
      this.render();
    });

    if (!why && p) check(`${p.id}/${o.id}`, before, o, this.host.game());

    this.playing = null;
    this.proposal = null;
    this.done = { label: o.label, learn: o.learn, why, until: performance.now() + DONE_MS };
    this.key = '';
    this.render();
  }
}

/** The steps played and the commands they stand for, compared: the game the
 *  pointer left against the copy the commands make from where it started. A difference is a step that does something
 *  else than its candidate was measured on: warned, and kept for the tests (`window.__copilotChecks`). */
function check(id: string, before: DevGame, o: Option, after: DevGame): void {
  const want = tryOn(before, o.cmds),
    same = (a: DevGame) => JSON.stringify({ ...a.s, log: [] });

  const ok = !('why' in want) && same(want.G) === same(after);

  if (!ok) console.warn(`[copilot] ${id}: the steps did not do what the commands do`);
  window.__copilotChecks = [...(window.__copilotChecks ?? []), { id, ok }];
}

declare global {
  interface Window {
    /** The copilot's checks of played steps against their commands, for the tests. */
    __copilotChecks?: { id: string; ok: boolean }[];
  }
}

/** What the next proposal depends on, as a key: a change means the planner looks again. */
function digest(G: DevGame, L: Ledger, declined: ReadonlyMap<string, string | null>, t: Targets): string {
  const s = G.s,
    d = s.design;

  return JSON.stringify([
    s.stage,
    s.month,
    s.known.desk,
    s.lease.bids.length,
    s.agenda.map((a) => a.id),
    d.turbines.length,
    d.hub,
    d.strings.map((x) => x.ids.length),
    d.exportVia.length,
    d.giveBack.length,
    L.concerns,
    Math.round(L.floor * 10),
    s.campaigns.map((c) => `${c.kind}${c.done}`),
    s.known.geo.reduce((a, b) => a + b, 0),
    s.consent.stage,
    s.consent.envelope != null,
    Object.values(s.consent.concerns).map((c) => `${c.raised}${c.answered.length}${c.contested}`),
    s.cfd.open,
    s.packages.map((p) => `${p.state}${p.renegotiated ? 'r' : ''}`),
    s.slots.map((x) => x.holder),
    s.grid.applied,
    [...declined],
    t,
  ]);
}
