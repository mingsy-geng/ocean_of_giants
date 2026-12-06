// The Chart Room: the chart is home for the whole phase. The toolbox runs
// down the left, the ledger and the compass sit on the right, the calendar strip across the top; the survey reveals,
// the concerns, the auctions and the month's meeting arrive as cards over the chart without leaving it. Thought
// bubbles say who minds what, where.
import { closest } from '../../../present/ui/dom';
import { draw, html, icon, nothing, type View } from '../../../present/ui/kit';
import {
  AUTO_GOALS,
  autoDraft,
  autoExport,
  autoStrings,
  faceName,
  modelOf,
  proposeEnvelope,
  removeString,
  removeTurbines,
  setModel,
  type Design,
  type DevGame,
  type Ledger,
  type WhyKey,
} from '../develop';
import { CardKit, cardView } from './cards';
import { ChartView } from './chart';
import { BubbleLayer, whoMinds, type Bubble } from './bubbles';
import { Copilot } from './copilot/panel';
import { chartRoomRegistries, isBuiltinCard, newRoomState, type Card, type RoomHost, type RoomState } from './model';
import { head, ledger, lenses as lensBar, strip, toolbox, why as whyCard, type Deltas } from './panels';
import '../../../present/theme/paper.css';
import './chartroom.css';
import { inFolder } from '../../../platform/content';

const WHY_KEYS: readonly WhyKey[] = ['p50', 'p90', 'capex', 'floor', 'lcoe', 'harmony', 'collisions', 'fishing'];

export class ChartRoom {
  readonly st: RoomState = newRoomState();
  readonly chart: ChartView;
  /** Its lenses, tools and cards: its own, and a mod's (`ModPlugin.chartroom`). */
  readonly reg = chartRoomRegistries();
  private el: Record<
    'head' | 'strip' | 'nav' | 'tools' | 'lenses' | 'ledger' | 'card' | 'why' | 'bubbles' | 'toast' | 'hint',
    HTMLElement
  >;
  private kit = new CardKit();
  /** The advisors' bubbles: draggable, naming and ringing what they mean. */
  private bubbleLayer: BubbleLayer;
  /** The copilot: proposes each decision and shows how it is done (off unless the player turns it on). */
  readonly copilot: Copilot;
  private deltas: Deltas | null = null;
  /** The bubbles of the last ledger. */
  private minds: { L: Ledger; list: Bubble[] } | null = null;
  private preview: { key: string; L: Ledger } | null = null;
  private lastPanel = 0;
  private lastCard = 0;
  /** A slider held under the pointer: its card and toolbox are not redrawn until it is let go (a redraw would drop it). */
  private sliding = false;
  /** The ledger line whose "Why?" is open (redrawn as the design changes). */
  private whyKey: WhyKey | null = null;
  private lastPreview = 0;
  private toastUntil = 0;

  constructor(
    root: HTMLElement,
    private host: RoomHost,
  ) {
    draw(
      root,
      html`<div id="cr">
      <header id="cr-top" class="paper"><div id="cr-head"></div><div id="cr-strip"></div><div id="cr-nav"></div></header>
      <aside id="cr-tools" class="paper"></aside>
      <main id="cr-main"><canvas id="cr-canvas"></canvas><div id="cr-lenses"></div><div id="cr-bubbles"></div><div id="cr-hint"></div></main>
      <aside id="cr-ledger" class="paper"></aside>
      <section id="cr-card" class="paper hidden"></section>
      <section id="cr-copilot" class="paper hidden"></section>
      <div id="cr-why" class="paper hidden"></div>
      <div id="cr-toast" class="hidden"></div>
    </div>`,
    );

    const q = (id: string) => {
      const e = document.getElementById(id);

      if (!e) throw new Error(`the Chart Room has no #${id}`);

      return e;
    };

    this.el = {
      head: q('cr-head'),
      strip: q('cr-strip'),
      nav: q('cr-nav'),
      tools: q('cr-tools'),
      lenses: q('cr-lenses'),
      ledger: q('cr-ledger'),
      card: q('cr-card'),
      why: q('cr-why'),
      bubbles: q('cr-bubbles'),
      toast: q('cr-toast'),
      hint: q('cr-hint'),
    };

    const canvas = q('cr-canvas');

    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('no chart canvas');
    this.chart = new ChartView(canvas, host, this.st, this.reg);
    this.chart.onChange = () => this.refresh(true);
    // (a click on a bubble that means a turbine selects it: the Select tool shows it)
    this.bubbleLayer = new BubbleLayer(
      this.el.bubbles,
      (id) => {
        this.st.tool = 'select';
        this.st.selected = id;
        this.refresh(true);
      },
      host.life.signal,
    );
    this.copilot = new Copilot(
      q('cr-copilot'),
      {
        game: () => host.game(),
        ledger: () => host.ledger(),
        ledgerOf: (d) => host.ledgerOf(d),
        spacingD: () => this.st.spacingD,
        faceName: (id) => faceName(host.game().D, id),
        targetsKept: () => host.copilotTargets,
        keepTargets: (json) => host.keepCopilotTargets(json),
      },
      this.chart,
      host.life.signal,
    );
    this.copilot.setOn(host.copilotOn);
    root.addEventListener('copilot-off', () => {
      host.setCopilot(false);
      this.refresh(false);
    });
    root.addEventListener('click', (e) => this.click(e));
    root.addEventListener('input', (e) => this.input(e));
    root.addEventListener('pointerdown', (e) => {
      if (e.target instanceof HTMLInputElement && e.target.type === 'range') this.sliding = true;
    });

    // (a drag the browser takes back, a pointercancel, ends a slide as a let-go does)
    for (const end of ['pointerup', 'pointercancel'])
      addEventListener(
        end,
        () => {
          if (!this.sliding) return;
          this.sliding = false;
          this.refresh(true);
        },
        { signal: host.life.signal },
      );
    addEventListener('keydown', (e) => this.key(e), { signal: host.life.signal });
    addEventListener('resize', () => this.resize(), { signal: host.life.signal });
    const s = host.game().s;
    this.open(
      s.stage === 'lease' || s.stage === 'lost' ? 'lease' : s.dossier ? 'dossier' : s.agenda.length ? 'meeting' : null,
    );
    // (measured once the top bar and the strip are drawn: before, the chart's area reads taller than it is)
    this.resize();
  }

  resize(): void {
    const m = document.getElementById('cr-main');

    if (m) this.chart.resize(m.clientWidth, m.clientHeight);
    this.measureTop();
  }

  /** The top bar's height, for the cards placed under it (it wraps taller in a small window). */
  private measureTop(): void {
    const top = document.getElementById('cr-top'),
      cr = document.getElementById('cr');

    if (top && cr) cr.style.setProperty('--cr-top-h', `${Math.round(top.getBoundingClientRect().bottom)}px`);
  }

  /** The design changed: show what it did. */
  stroke(before: Ledger, label: string): void {
    this.deltas = { label, before, at: performance.now() };
    this.refresh(true);
  }

  toast(text: string, ms = 3500): void {
    this.el.toast.textContent = text;
    this.el.toast.classList.remove('hidden');
    this.toastUntil = performance.now() + ms;
  }

  /** Open a card by its name (the tour's): an unknown name closes the card. */
  openCard(name: string | null): void {
    this.open(name ? toCard(name) : null);
  }

  open(card: Card | null): void {
    this.st.card = card;
    this.el.why.classList.add('hidden');
    this.refresh(true);
  }

  /** Every frame: the chart; a few times a second: the panels and the bubbles. */
  frame(now: number): void {
    this.chart.render();
    this.bubbles(now);
    this.copilot.tick(now);

    if (now > this.toastUntil) this.el.toast.classList.add('hidden');

    if (now - this.lastPanel > 180) this.refresh(false);
  }

  private pendingLedger(now: number): Ledger | null {
    const p = this.chart.pending;

    if (!p) {
      this.preview = null;

      return null;
    }

    // (every turbine's place: a drag moves any one of them, not just the last)
    const key = `${p.model}:${p.hub}:${p.turbines.map((t) => `${t.x},${t.z}`).join(';')}`;

    if (this.preview?.key === key) return this.preview.L;

    if (now - this.lastPreview < 260) return this.preview?.L ?? null;
    this.lastPreview = now;
    this.preview = { key, L: this.host.ledgerOf(p) };

    return this.preview.L;
  }

  refresh(force: boolean): void {
    const now = performance.now();
    this.lastPanel = now;

    const G = this.host.game(),
      L = this.host.ledger(),
      s = G.s,
      st = this.st;

    // the zone lost, the design built or walked from, or the option run out: the Drawing Board is closed
    const cr = document.getElementById('cr');

    cr?.classList.toggle('over', s.stage !== 'lease' && s.stage !== 'develop' && s.stage !== 'fid');
    cr?.classList.toggle('lost', s.stage === 'lost');
    draw(this.el.head, head(G));
    draw(this.el.strip, strip(G));
    const n = s.agenda.length;

    draw(
      this.el.nav,
      html`${s.stage === 'lease' || s.stage === 'lost' ? html`<button data-card="lease" class="on">The Bid Room</button>` : ''}
      ${
        s.stage === 'lost'
          ? ''
          : html`<button data-card="meeting" class="${n ? 'hot' : ''}">The board${n ? ` (${n})` : ''}</button>
      <button data-card="surveys">Surveys</button><button data-card="consent">Consent</button><button data-card="procure">Procurement</button>`
      }
      ${s.cfd.open != null ? html`<button data-card="cfd" class="hot">The CfD round</button>` : s.cfd.rounds.length ? html`<button data-card="cfd">CfD</button>` : ''}
      ${s.stage === 'lost' ? '' : html`<button data-card="fid">FID</button>`}${s.dossier ? html`<button data-card="dossier" class="on">The dossier</button>` : ''}${this.modCards()}
      <button data-next class="on" ?disabled=${s.stage !== 'develop'} title="Run the months until the board has something to hear (N)">Next month ${icon('next')}</button>
      <button data-copilot class="${this.copilot.isOn ? 'on' : ''}" title="The copilot: an advisor proposes each decision with its trade-offs, and shows you how it is done">${icon('copilot')} Copilot</button><button data-save title="Save (also every month)">${icon('saves')} Save</button><button data-music title="Sound: the music, the voices, mute (M, J)">${icon('sound')}${this.host.musicOn ? nothing : ' off'}</button><button data-skins title="The look of the panels: the skin (${this.host.skinName})">${icon('skin')} Skin</button><button data-tutorial title="A narrated tour of the Chart Room">${icon('tutorial')} Tutorial</button><button data-card="help" title="The keys">${icon('help')}</button><button data-menu title="The main menu (the game is saved)">${icon('main-menu')} Menu</button>`,
    );

    if (!this.holding(this.el.tools)) draw(this.el.tools, toolbox(G, st, this.reg));
    draw(this.el.lenses, lensBar(st, this.reg));
    this.chart.view.top = this.el.lenses.offsetHeight + 8;
    draw(this.el.ledger, ledger(G, L, this.deltas, this.pendingLedger(now), now));
    draw(this.el.hint, this.hint());

    if (force && !this.el.why.classList.contains('hidden')) this.drawWhy();

    // (an open card is redrawn on a change, and once a second for its clocks; not every refresh)
    if (force || (st.card && now - this.lastCard > 1000)) {
      this.lastCard = now;
      this.renderCard();
    }
  }

  private drawWhy(): void {
    if (this.whyKey)
      draw(
        this.el.why,
        html`<button class="x" data-whyclose title="Close">${icon('close')}</button>${whyCard(this.host.ledger(), this.whyKey)}`,
      );
  }

  /** Is a slider in this panel being dragged? */
  /** The cards mods add, as buttons on the top bar. */
  private modCards(): View[] {
    return this.reg.cards
      .entries()
      .flatMap(([id, c]) =>
        isBuiltinCard(id) || !c.view ? [] : [html`<button data-card="${id}">${c.label}</button>`],
      );
  }

  private holding(el: HTMLElement): boolean {
    return this.sliding && el.contains(document.activeElement);
  }

  private hint(): View {
    const st = this.st,
      t = this.reg.tools.get(st.tool),
      G = this.host.game(),
      m = modelOf(G.D, G.s.design);

    const picked =
        st.tool === 'select' && st.selectedString
          ? G.s.design.strings.find((s) => s.id === st.selectedString)
          : undefined,
      from = st.stringFrom ? G.s.design.strings.find((s) => s.id === st.stringFrom) : undefined,
      on = st.stringIds.length + (from?.ids.length ?? 0);

    const extra = picked
      ? html` · <b>string ${picked.id}: ${picked.ids.length} turbines, ${picked.ids.length * m.rated} of ${m.per_string * m.rated} MW</b>. <kbd>Delete</kbd> takes its cable out; the String tool from its far end carries it on.`
      : st.tool === 'string' && (st.stringIds.length || from)
        ? html` · <b>${on * m.rated} of ${m.per_string * m.rated} MW</b> on ${from ? `string ${from.id}, carried on` : 'this string'}`
        : st.tool === 'ring' && st.ringFrom
          ? ` · from ${st.ringFrom}: now another string’s far end`
          : st.tool === 'export' && st.exportPts.length
            ? ` · ${st.exportPts.length} bends: Enter to lay it`
            : '';

    return html`${t?.tip ?? ''}${extra} <small>Drag the open sea to pan (right-drag with any tool), wheel to zoom.</small>`;
  }

  private renderCard(): void {
    const card = this.st.card,
      el = this.el.card;

    if (!card) {
      el.classList.add('hidden');

      return;
    }

    const G = this.host.game(),
      L = this.host.ledger();

    this.kit = new CardKit();

    // a mod's card draws itself; the room's own, as they did
    let view: View | string = isBuiltinCard(card)
      ? cardView(card, G, L, this.kit)
      : (this.reg.cards.get(card)?.view?.(G, L) ?? nothing);

    if (card === 'model') view = this.modelCard();
    else if (card === 'auto') view = this.autoCard();
    else if (card === 'blueprints') view = this.blueprintsCard();
    else if (card === 'help') view = HELP;

    // keep a number the player is typing
    // (only a box being typed in: a radio or a slider with the focus must still see the card redrawn)
    const f = document.activeElement,
      typing = f instanceof HTMLInputElement && /^(text|number)$/.test(f.type) && el.contains(f);

    if (!typing && !this.holding(el)) {
      const key = f instanceof HTMLInputElement && el.contains(f) ? keyOf(f) : null;

      draw(el, html`<button class="x" data-close title="Close (Esc)">${icon('close')}</button>${view}`);

      // (a slider moved by its arrow keys keeps the focus across the redraw)
      if (key) el.querySelector<HTMLElement>(key)?.focus();
    }

    el.classList.remove('hidden');
    el.dataset.open = card; // (which card is open, for the copilot's hands)
    el.classList.toggle(
      'wide',
      card === 'fid' || card === 'dossier' || card === 'procure' || card === 'blueprints' || card === 'consent',
    );
    this.feeYear();
  }

  private modelCard(): View {
    const G = this.host.game(),
      d = G.s.design;

    return html`<h2>The turbine</h2><p>The era’s catalogue. Fewer, bigger turbines mean fewer foundations and collisions, but they are seen farther, and an unproven model widens the bands.</p>
      ${G.D.turbines.map((t) => html`<label class="pick"><input type="radio" name="model" data-model="${t.id}" ?checked=${d.model === t.id} .checked=${d.model === t.id}> <b>${t.name}</b> ${t.rated} MW · ${t.D} m rotor · €${(t.price_eur / 1e6).toFixed(1)}M · ${t.per_string} a string${t.proven ? '' : html` · <span class="warn">unproven</span>`}</label>`)}
      <label class="pick">Hub height <b>${d.hub} m</b> <input type="range" min="${modelOf(G.D, d).hub}" max="${modelOf(G.D, d).hub_max}" step="1" value="${d.hub}" .value=${String(d.hub)} data-hub> <small>a higher hub: more steel, a little more wind, fewer collisions (the birds fly below it)</small></label>`;
  }

  private autoCard(): View {
    const blurb = {
      cheapest: 'tight and near the landfall: the strongest bid',
      energy: 'out to the zone’s edges, the fewest wakes',
      kindest: 'fewer, taller, far from the town, a corridor for the fishers, rings',
    };

    return html`<h2>The Chief Engineer’s drafts</h2><p><img class="face" src="${inFolder('portraits', 'advisors/chief-engineer.webp')}" alt=""> I’ll draft one for the goal you pick. You edit it: there is no right answer, only trades.</p>
      ${AUTO_GOALS.map((g) => html`<div class="srv"><div><b>${g}</b><br><small>${blurb[g]}</small></div><div><button data-auto="${g}" class="on">Draft it</button></div></div>`)}
      <div class="acts"><button data-autostrings="0">Strings for my turbines (radial)</button><button data-autostrings="1">… with rings</button><button data-autoexport>Route the export round the reef</button></div>`;
  }

  private blueprintsCard(): View {
    const G = this.host.game(),
      bs = G.s.blueprints,
      cur = this.host.ledger();

    const col = (name: string, L: Ledger) =>
      html`<td><b>${name}</b><br>${L.n} × ${L.model.rated} MW<br>P50 ${(L.energy.p50 / 1000).toFixed(0)} GWh<br>capex €${(L.capex.total / 1e6).toFixed(0)}M<br>floor <b>€${L.floor.toFixed(1)}</b><br>Harmony ${L.harmony.toFixed(0)}<br>collisions ${L.env.collisions.toFixed(0)}<br>seen ${L.env.seen.stives?.strong ?? 0}<br><small>Y${Math.round(L.compass.yield)} V${Math.round(L.compass.value)} R${Math.round(L.compass.resilience)} H${Math.round(L.compass.harmony)}</small></td>`;

    return html`<h2>Blueprints</h2><p>Keep the designs you can’t choose between; compare them; make one the draft.</p>
      <div class="acts"><input type="text" placeholder="Name it (e.g. A · Tight)" data-bpname> <button data-bpsave class="on">Save the draft</button></div>
      <table class="tbl cmp"><tr>${col('The draft', cur)}${bs.map((b) => col(b.name, this.host.ledgerOf(b.design)))}</tr>
      <tr><td></td>${bs.map((_, i) => html`<td><button data-bpload="${i}">Make it the draft</button> <button data-bpdel="${i}" title="Delete this blueprint">${icon('remove')}</button></td>`)}</tr></table>`;
  }

  private feeYear(): void {
    const inp = this.el.card.querySelector<HTMLInputElement>('[data-leasebid]'),
      out = this.el.card.querySelector('[data-feeyear]');

    if (inp && out)
      out.textContent =
        +inp.value > 0 ? `€${((+inp.value * 1000 * this.host.game().D.zone.capacity_mw) / 1e6).toFixed(1)}M` : '—';
  }

  /** Run the months to the board's next business, and say how many passed (it can be a year and a half). */
  private next(): void {
    const before = this.host.game().s.month;

    if (!this.act({ type: 'next' })) return;
    const n = this.host.game().s.month - before;

    if (n > 1) this.toast(`${n} months passed: the board had nothing to hear until now.`, 5000);
  }

  /** Dispatch a command and show where it leads; whether it was done. */
  private act(cmd: Parameters<RoomHost['dispatch']>[0]): boolean {
    const r = this.host.dispatch(cmd);

    if (!r.ok && r.why) this.toast(r.why);
    this.follow(cmd);

    return r.ok;
  }

  /** Show where a command leads: the card it opens (the room's own buttons', and one that came another way, an
   *  agent's over the protocol, as the page saw it in the log). */
  follow(cmd: Parameters<RoomHost['dispatch']>[0]): void {
    const G = this.host.game();

    if (cmd.type === 'leaseBid' || cmd.type === 'desk') this.open('lease');
    else if (cmd.type === 'next' || (cmd.type === 'fid' && cmd.choice === 'delay'))
      this.open(G.s.agenda.length ? 'meeting' : null);
    else if (cmd.type === 'fid' && (cmd.choice === 'go' || cmd.choice === 'walk')) this.open('dossier');
    else if (cmd.type === 'fid' && cmd.choice === 'open') this.open('fid');
    else if (cmd.type === 'cfdBid') this.open('cfd');
    else if (cmd.type === 'dismiss' && !G.s.agenda.length) this.open(null);
    else this.refresh(true);
  }

  private click(e: MouseEvent): void {
    const G = this.host.game(),
      d = G.s.design;

    // a card's command, a tool, a lens: each is the whole click
    if (this.clickCommand(e) || this.clickTool(e) || this.clickLens(e)) return;

    // the rest, in this order (one click may answer more than one)
    this.clickRoom(e, d);
    this.clickBids(e, G, d);
    this.clickWhy(e);
    this.clickDrafts(e, G, d);
  }

  /** A card's command, and its follow-up if it went through. */
  private clickCommand(e: MouseEvent): boolean {
    const c = closest(e, '[data-c]')?.dataset.c;

    if (!c) return false;

    const cmd = this.kit.cmds.get(c),
      after = this.kit.after.get(c); // (read first: acting redraws the card, and its kit)

    if (cmd && this.act(cmd) && after) this.act(after);

    return true;
  }

  private clickTool(e: MouseEvent): boolean {
    const tool = closest(e, '[data-tool]')?.dataset.tool;

    if (!tool || !this.reg.tools.has(tool)) return false;

    this.chart.cancel();
    this.st.tool = tool;
    this.refresh(false);

    return true;
  }

  private clickLens(e: MouseEvent): boolean {
    const lens = closest(e, '[data-lens]')?.dataset.lens;

    if (!lens || !this.reg.lenses.has(lens)) return false;

    this.st.lens = lens;
    this.refresh(false);

    return true;
  }

  /** The room's own buttons: a corridor to draw, the cards, the month, saving, the draft, the menu, the 3D views. */
  private clickRoom(e: MouseEvent, d: Design): void {
    const H = this.host,
      st = this.st;

    const give = closest(e, '[data-give]')?.dataset.give;

    if (give === 'fishing' || give === 'shipping' || give === 'birds') st.give = give;
    const card = closest(e, '[data-card]')?.dataset.card;

    if (card) this.open(st.card === card ? null : this.reg.cards.has(card) ? card : null);

    if (closest(e, '[data-close]')) this.open(null);

    if (closest(e, '[data-next]')) this.next();

    if (closest(e, '[data-save]')) {
      H.save();
      this.toast('Saved.');
    }

    if (closest(e, '[data-copilot]')) {
      const on = !this.copilot.isOn;
      this.copilot.setOn(on);
      H.setCopilot(on);
      this.refresh(false);
    }

    if (closest(e, '[data-undo]')) H.undo();

    if (closest(e, '[data-fit]')) this.chart.fit();

    if (closest(e, '[data-clear]')) {
      if (d.turbines.length || d.giveBack.length || d.exportVia.length)
        H.draw({ ...d, turbines: [], strings: [], giveBack: [], exportVia: [] }, 'the draft cleared');
      else this.toast('The draft is already empty.');
    }

    for (const [sel, run] of [
      ['[data-tutorial]', () => H.tutorial()],
      ['[data-menu]', () => H.menu()],
      ['[data-music]', () => H.sound()],
      ['[data-skins]', () => H.skins()],
      ['[data-check3d]', () => H.check3d()],
      ['[data-build3d]', () => H.build3d()],
    ] as const)
      if (closest(e, sel)) run();

    const restart = closest(e, '[data-restart]')?.dataset.restart;

    if (restart) H.restart(+restart);
  }

  /** The bids sealed (the lease, the CfD) and the envelope set or proposed. */
  private clickBids(e: MouseEvent, G: DevGame, d: Design): void {
    const field = (sel: string) => this.el.card.querySelector<HTMLInputElement>(sel);

    if (closest(e, '[data-seal]')) this.act({ type: 'leaseBid', fee: +(field('[data-leasebid]')?.value ?? 0) * 1000 });

    if (closest(e, '[data-seal-cfd]')) this.act({ type: 'cfdBid', strike: +(field('[data-strike]')?.value ?? 0) });

    if (!closest(e, '[data-env-set]') && !closest(e, '[data-env-propose]')) return;

    const n = field('[data-env="n"]'),
      tip = field('[data-env="tip"]'),
      both = field('[data-env="both"]')?.checked;

    // (both models: room to change the turbine later, assessed at the tallest's worst case)
    const env = closest(e, '[data-env-propose]')
      ? undefined
      : {
          maxTurbines: +(n?.value ?? 0),
          maxTip: +(tip?.value ?? 0),
          models: both ? G.D.turbines.map((m) => m.id) : [d.model],
        };

    this.act({ type: 'envelope', envelope: env ?? proposeEnvelope(G) });
  }

  /** A number's "Why?", opened or closed. */
  private clickWhy(e: MouseEvent): void {
    const why = WHY_KEYS.find((k) => k === closest(e, '[data-why]')?.dataset.why);

    if (why) {
      this.whyKey = why;
      this.drawWhy();
      this.el.why.classList.remove('hidden');
    }

    if (closest(e, '[data-whyclose]')) this.el.why.classList.add('hidden');
  }

  /** The Chief Engineer's drafts (a layout, the strings, the export route) and the blueprints. */
  private clickDrafts(e: MouseEvent, G: DevGame, d: Design): void {
    const H = this.host;
    const auto = AUTO_GOALS.find((g) => g === closest(e, '[data-auto]')?.dataset.auto);

    if (auto) H.draw(autoDraft(G.D, G.zone, auto), `the ${auto} draft`);
    const rs = closest(e, '[data-autostrings]')?.dataset.autostrings;

    if (rs != null) H.draw({ ...autoStrings(G.D, d, rs === '1'), exportVia: d.exportVia }, 'the strings');

    if (closest(e, '[data-autoexport]')) H.draw({ ...d, exportVia: autoExport(G.D, d) }, 'the export route');

    if (closest(e, '[data-bpsave]')) {
      const name = this.el.card.querySelector<HTMLInputElement>('[data-bpname]')?.value ?? '';
      this.act({ type: 'blueprint', op: 'save', name, i: 0 });
    }

    const load = closest(e, '[data-bpload]')?.dataset.bpload;

    // (loading a blueprint is a stroke on the chart: Ctrl+Z takes it back)
    const bp = load == null ? undefined : G.s.blueprints[+load];

    if (bp) H.draw(bp.design, `the blueprint “${bp.name}”`);
    const del = closest(e, '[data-bpdel]')?.dataset.bpdel;

    if (del != null) this.act({ type: 'blueprint', op: 'delete', name: '', i: +del });
  }

  private input(e: Event): void {
    const t = e.target;

    if (!(t instanceof HTMLInputElement)) return;

    const G = this.host.game(),
      d = G.s.design;

    if (t.dataset.spacing != null) this.st.spacingD = +t.value;

    if (t.dataset.model) this.host.draw(setModel(G.D, d, t.dataset.model), 'the model');

    if (t.dataset.hub != null) this.host.draw(setModel(G.D, d, d.model, +t.value), 'the hub height');

    if (t.dataset.leasebid != null) this.feeYear();

    // (a slider's panel waits for the pointer to let go before it redraws: its readout follows it now)
    if (t.type === 'range') {
      const b = t.closest('label')?.querySelector('b');

      if (b)
        b.textContent = (b.textContent ?? '').replace(/^\d+(\.\d+)?/, (_n, f: string | undefined) =>
          (+t.value).toFixed(f ? f.length - 1 : 0),
        );
    }

    this.refresh(false);
  }

  private key(e: KeyboardEvent): void {
    const st = this.st,
      H = this.host,
      k = e.key,
      field = e.target;

    // (a box being typed in keeps its keys, and a slider or a choice its arrows and Space; Esc is always the room's)
    if (
      field instanceof HTMLInputElement &&
      k !== 'Escape' &&
      (/^(text|number)$/.test(field.type) || /^(Arrow|Home$|End$|Page| $)/.test(k))
    )
      return;

    if ((e.ctrlKey || e.metaKey) && (k.toLowerCase() === 'y' || (k.toLowerCase() === 'z' && e.shiftKey))) {
      e.preventDefault();
      H.redo();

      return;
    }

    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') {
      e.preventDefault();
      H.undo();

      return;
    }

    if (k === 'Escape') {
      if (st.stringIds.length || st.stringFrom || st.exportPts.length || st.ringFrom) this.chart.cancel();
      else this.open(null);

      return;
    }

    if (k === 'Enter') {
      this.chart.finish();

      return;
    }

    if ((k === 'Delete' || k === 'Backspace') && st.selected) {
      const before = H.game().s.design;
      H.draw(removeTurbines(before, [st.selected]), `${st.selected} removed`);
      st.selected = null;

      return;
    }

    // a string picked with Select: its cable taken out, its turbines left for another
    if ((k === 'Delete' || k === 'Backspace') && st.selectedString) {
      H.draw(removeString(H.game().s.design, st.selectedString), `string ${st.selectedString} taken out`);
      st.selectedString = null;

      return;
    }

    if (k === 'n' || k === 'N') {
      this.next();

      return;
    }

    const tool = this.reg.tools.entries().find(([, t]) => t.key.toLowerCase() === k.toLowerCase());

    if (tool) {
      this.chart.cancel();
      st.tool = tool[0];
    }

    const li = +k,
      lenses = this.reg.lenses.keys();

    if (li >= 1 && li <= lenses.length) st.lens = lenses[li - 1] ?? st.lens;
    this.refresh(false);
  }

  /** Who minds what, where (bubbles.ts): over the chart as it is now. */
  private bubbles(now: number): void {
    const L = this.host.ledger();

    // (who minds what is worked out once a ledger: the fishers try layouts to say what would content them)
    if (this.minds?.L !== L) this.minds = { L, list: whoMinds(this.host.game(), L) };
    this.bubbleLayer.show(this.minds.list, this.chart.view, now);
  }
}

const toCard = (c: string): Card | null =>
  (
    [
      'meeting',
      'lease',
      'surveys',
      'consent',
      'procure',
      'cfd',
      'fid',
      'dossier',
      'blueprints',
      'model',
      'auto',
      'help',
    ] as const
  ).find((x) => x === c) ?? null;

const HELP = html`<h2>The Chart Room</h2>
  <p>From the seabed to FID: <b>you pay to narrow the bands, and the bank lends on them.</b> Win the zone in the Bid Room; start the clocks (the lidar, the birds); map the seabed in the summers; draw your farm; apply for consent; win the CfD; fix the packages; push the button.</p>
  <p><b>The Drawing Board</b> (left): Select <kbd>Q</kbd>, Turbine <kbd>T</kbd>, Row <kbd>R</kbd>, Fill <kbd>F</kbd>, Erase <kbd>E</kbd>, String <kbd>S</kbd> (click turbines out from the substation, or from a string’s far end to carry it on; <kbd>Enter</kbd> lays it), Ring <kbd>G</kbd>, Substation <kbd>O</kbd>, Export <kbd>X</kbd> (click its bends, <kbd>Enter</kbd> lays it), Give back <kbd>B</kbd> (Erase on a corridor takes it back). <kbd>Delete</kbd> or <kbd>Backspace</kbd> removes the selected turbine, or the string whose cable you clicked with Select (drag the substation with Select to move it); <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes, <kbd>Ctrl</kbd>+<kbd>Y</kbd> redoes; <kbd>Esc</kbd> drops a string or an export half laid, or closes the card.</p>
  <p><kbd>M</kbd> mutes, <kbd>J</kbd> turns the music on or off; ♪ at the top has the levels. <kbd>F11</kbd>: full screen, and back.</p>
  <p><b>The lenses</b> (over the chart): <kbd>1</kbd>–<kbd>9</kbd>. Grey is fog: no survey has looked there.</p>
  <p><b>The ledger</b> (right) prices every stroke: green helps, red hurts; <b>?</b> says why. The <b>strike floor</b> is the lowest CfD price this design can take at the board’s hurdle. The compass has four points and no design reaches them all.</p>
  <p><kbd>N</kbd> runs the months until the board has something to hear. Dragging the open sea pans (right-drag or <kbd>Space</kbd>-drag with any tool); the wheel zooms.</p>
  <p><b>The copilot</b> (<b>Copilot</b> at the top): an advisor proposes each decision with what every way through it gains and costs; <b>Show me</b> carries your choice out on these same controls, so you see how, and it says how to do it yourself next time.</p>
  <p><button data-tutorial class="on">Take the narrated tour</button> (the <b>Tutorial</b> button at the top, any time)</p>`;

/** A selector for the same control after a redraw: its first data attribute (data-hub, data-spacing, …). */
function keyOf(el: HTMLInputElement): string | null {
  const k = Object.keys(el.dataset)[0];

  if (!k) return null;
  const attr = k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

  return el.type === 'radio' ? `[data-${attr}="${el.dataset[k] ?? ''}"]` : `[data-${attr}]`;
}
