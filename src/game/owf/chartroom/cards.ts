// The cards over the chart: the Bid Room, the month's
// meeting (the advisors speak in turn, each call with its price now and its worth at FID), the surveys, the Consent
// Table, the Procurement Desk, the CfD round, the FID board and the dossier. Their buttons carry commands; the room
// dispatches them.
import { html, join, nothing, type View } from '../../../present/ui/kit';
import { found } from '../../../kernel';
import { INDEX_IDS, type IndexId } from '../content';
import {
  CONCERN_IDS,
  PACKAGE_IDS,
  SUMMER,
  hasCpt,
  sunkSpent,
  applyBlockers,
  calendarOf,
  cptTargets,
  faceName,
  fidSheet,
  ledgerOf,
  mappedCluster,
  monthLabel,
  outsideEnvelope,
  packageValue,
  premiumOf,
  proposeEnvelope,
  readiness,
  running,
  surveyBlockers,
  type DevCommand,
  type DevGame,
  type Ledger,
} from '../develop';
import type { Card } from './model';
import { inFolder } from '../../../platform/content';

const M = (x: number) => `€${(x / 1e6).toFixed(Math.abs(x) >= 1e8 ? 0 : 1)}M`;

const face = (id: string, D: DevGame['D']) =>
  html`<img class="face" src="${inFolder('portraits', `advisors/${id}.webp`)}" alt="${faceName(D, id)}" title="${faceName(D, id)}">`;

/** Builds a card's HTML, keeping each button's command by key. */
export class CardKit {
  readonly cmds = new Map<string, DevCommand>();
  /** A command to follow a button's own when it succeeds (a board choice, then the item settled). */
  readonly after = new Map<string, DevCommand>();
  private n = 0;

  btn(label: View | string, cmd: DevCommand, cls = '', title = '', disabled = false, after?: DevCommand): View {
    const k = `c${this.n++}`;
    this.cmds.set(k, cmd);

    if (after) this.after.set(k, after);

    return html`<button data-c="${k}" class="${cls}" title="${title}" ?disabled=${disabled}>${label}</button>`;
  }
}

export function cardView(card: Card, G: DevGame, L: Ledger, kit: CardKit): View {
  switch (card) {
    case 'lease':
      return leaseCard(G, kit);
    case 'meeting':
      return meetingCard(G, kit);
    case 'surveys':
      return surveysCard(G, L, kit);
    case 'consent':
      return consentCard(G, L, kit);
    case 'procure':
      return procureCard(G, kit);
    case 'cfd':
      return cfdCard(G, L, kit);
    case 'fid':
      return fidCard(G, kit);
    case 'dossier':
      return dossierCard(G);
    default:
      return nothing; // (blueprints, the model, auto and help are the room's own; a mod's card draws itself)
  }
}

function leaseCard(G: DevGame, kit: CardKit): View {
  const s = G.s,
    L = G.D.lease,
    est = s.lease.estimate,
    lo = est * (1 - 1.28 * s.lease.sd),
    hi = est * (1 + 1.28 * s.lease.sd);

  if (s.lease.bids.length) {
    const mine = found(
        s.lease.bids.find((b) => b.yours),
        'your bid',
      ),
      top = s.lease.bids[0];

    return html`<h2>The envelopes are open</h2>
      <table class="tbl"><tbody>${s.lease.bids.map((b, i) => html`<tr class="${b.yours ? 'you' : ''}"><td>${i + 1}</td><td>${b.name}</td><td>€${Math.round(b.bid / 1000)}k a MW a year</td></tr>`)}</tbody></table>
      <p>${mine === top ? html`${face('cfo', G.D)} We won, by ${(((mine.bid - s.lease.bids[1].bid) / s.lease.bids[1].bid) * 100).toFixed(1)}%. Whoever wins a sealed round is whoever guessed highest; I hope we didn't guess too high.` : html`${face('rival-ceo', G.D)} ${top.name} took the zone. Try another sea (a new seed), or the same one again.`}</p>
      <div class="acts">${s.stage === 'lost' ? html`<button data-restart="${G.s.seed + 1}" class="on">Another zone (seed ${G.s.seed + 1})</button><button data-restart="${G.s.seed}">The same zone again</button>` : html`<button data-close class="on">To the Chart Room</button>`}</div>`;
  }

  return html`<h2>The Bid Room: the East Front</h2>
    <p>${face('cfo', G.D)} The Crown's round: <b>highest option fee wins</b>, sealed. The fee is paid <b>every year</b> until we sign the lease at FID: bid high and every slow month hurts (Round 4 cleared at £76–154k a MW a year).</p>
    <p>My estimate of what the zone can bear: <b>€${Math.round(est / 1000)}k</b> a MW a year, and it could be anything from €${Math.round(lo / 1000)}k to €${Math.round(hi / 1000)}k. ${s.known.desk ? 'The desk study is in.' : `A desk study (€${(L.desk_cost_eur / 1e6).toFixed(1)}M) would narrow that, and show who else bought the data pack.`}</p>
    <p><b>Against us:</b> ${join(
      G.D.rivals.map((r) => html`${r.name} <small>(${r.style})</small>`),
      ' · ',
    )}${s.known.desk ? html` <small>— all four bought the data pack.</small>` : ''}</p>
    <label class="bid">Our bid <input type="number" min="${L.min_bid / 1000}" step="1" value="${Math.round(est / 1000)}" data-leasebid> €k a MW a year <small>= <span data-feeyear></span> a year</small></label>
    <div class="acts">${s.known.desk ? '' : kit.btn('Buy the desk study', { type: 'desk' })}<button data-seal class="on">Seal the envelope</button></div>`;
}

function meetingCard(G: DevGame, kit: CardKit): View {
  const s = G.s;

  if (!s.agenda.length) return html`<h2>${monthLabel(G.D, s.month)}</h2><p>Nothing for the board this month.</p>`;

  return html`<h2>The board, ${monthLabel(G.D, s.month)}</h2>${s.agenda.map(
    (
      a,
    ) => html`<div class="item">${face(a.who, G.D)}<div><h3>${a.title}</h3><p>${join(a.text.split('\n'), html`<br>`)}</p>
      ${a.choices.length ? html`<div class="choices">${a.choices.map((c) => html`<div>${kit.btn(c.label, c.cmd, 'on', '', false, { type: 'dismiss', item: a.id })} <small>${c.cost} · <i>worth:</i> ${c.worth}</small></div>`)}</div>` : ''}
      <div class="acts">${a.kind === 'auction' && s.cfd.open != null ? html`<button data-card="cfd" class="on">To the Bid Room</button>` : ''}${a.kind === 'deadline' ? html`<button data-card="consent">To the Consent Table</button>` : ''}${a.kind === 'slot' || a.kind === 'trigger' ? html`<button data-card="procure">To the Procurement Desk</button>` : ''}${kit.btn('Noted', { type: 'dismiss', item: a.id })}</div></div></div>`,
  )}`;
}

function surveysCard(G: DevGame, L: Ledger, kit: CardKit): View {
  const s = G.s,
    S = (k: string) =>
      found(
        G.D.surveys.find((x) => x.id === k),
        `survey '${k}'`,
      ),
    mappedShare = s.known.geo.reduce((a, b) => a + b, 0) / s.known.geo.length;

  const winter = !SUMMER.includes(calendarOf(G.D, s.month).month);

  const order = (
    kind: 'geo' | 'cpt' | 'lidar' | 'birds',
    label: string,
    months: number,
    price: string,
    alt?: { label: string; months: number },
  ) => {
    const why = surveyBlockers(G, kind, -1),
      // (a summer survey ordered in winter waits for the season, and says so)
      state = S(kind).summer && winter ? 'ordered: sails when the summer opens' : 'running';

    return html`<div class="srv"><div><b>${S(kind).name}</b> <small>${S(kind).crew}</small><br><small>${S(kind).text}</small></div>
      <div>${running(G, kind) ? html`<span class="ok">${state}</span>` : html`${kit.btn(label, { type: 'survey', kind, months, cluster: -1 }, 'on', why.join('; '), why.length > 0)}${alt && !why.length ? html` ${kit.btn(alt.label, { type: 'survey', kind, months: alt.months, cluster: -1 }, '', 'Half the wind record, half the price: a second year can follow')}` : ''}`}<br><small>${price}</small></div></div>`;
  };

  const band = L.energy.p50 > 0 ? (L.energy.p90 / L.energy.p50).toFixed(3) : '— (no draft yet)',
    cpts = cptTargets(G).length;

  const near = G.zone.contacts.filter((c) => mappedCluster(G, c.i) && !s.known.investigated.includes(c.i));

  return html`<h2>Surveys <small>what each costs, and what it is worth at FID</small></h2>
    <p>${face('chief-engineer', G.D)} Two clocks no money shortens: the lidar and the birds. The summer (April–September) is the only season for the seabed.</p>
    ${s.known.lidar >= 24 ? '' : s.known.lidar >= 12 ? order('lidar', 'A second year (12 months)', 24, `€0.33M a month · ${s.known.lidar} months in hand · P90/P50 now ${band}`) : order('lidar', 'Moor the buoy (24 months)', 24, `€0.3M, then €0.33M a month · ${s.known.lidar} months in hand · P90/P50 now ${band}`, { label: '12 months', months: 12 })}
    ${order('birds', 'Start the flights', 24, `€0.13M a month · ${s.known.birds} of 24 flights`)}
    ${order('geo', 'Send Sounder', 2, `€2.2M · ${Math.round(mappedShare * 100)}% mapped`)}
    ${order('cpt', cpts ? `Push ${cpts} CPT${cpts === 1 ? '' : 's'}` : 'No CPTs to push', 2, `${cpts ? `€${((cpts * S('cpt').cost_eur + 300000) / 1e6).toFixed(1)}M · ` : ''}${L.turbines.filter((t) => t.known).length} of ${L.n} turbines' ground known`)}
    <div class="srv"><div><b>Contact investigation</b> <small>an ROV spread, €0.45M a cluster</small><br><small>${L.env.contacts ? `${L.env.contacts} clusters touch the draft and are not investigated.` : 'No uninvestigated cluster touches the draft.'} Clear munitions: ${kit.btn(s.uxoLoud ? 'high order (fast, loud)' : 'low order (quiet)', { type: 'uxo', loud: !s.uxoLoud }, '', 'Low order is quiet and slow; high order is fast, and the porpoises hear it')}</small></div>
      <div>${
        near.length
          ? join(
              near.map((c) =>
                kit.btn(
                  `#${c.i + 1}`,
                  { type: 'survey', kind: 'rov', months: 1, cluster: c.i },
                  '',
                  `${c.pts.length} contacts`,
                  surveyBlockers(G, 'rov', c.i).length > 0,
                ),
              ),
              ' ',
            )
          : html`<small>none mapped</small>`
      }</div></div>`;
}

function consentCard(G: DevGame, L: Ledger, kit: CardKit): View {
  const s = G.s,
    c = s.consent,
    env = c.envelope ?? proposeEnvelope(G),
    open = c.stage === 'none' || c.stage === 'refused',
    blockers = applyBlockers(G),
    out = outsideEnvelope(G);

  const timeline =
    c.applied != null
      ? html`<p><small>Applied ${monthLabel(G.D, c.applied)} · accepted ${monthLabel(G.D, c.accept)} · examination to ${monthLabel(G.D, c.examEnd)} · recommendation ${monthLabel(G.D, c.rec)} · <b>decision ${monthLabel(G.D, c.decision)}</b>${c.slipped ? ` (slipped ${c.slipped} months)` : ''}</small></p>`
      : '';

  const cards = CONCERN_IDS.map((id) => {
    const def = found(
        G.D.consent.concerns.find((x) => x.id === id),
        `concern '${id}'`,
      ),
      card = c.concerns[id],
      sev = L.concerns[id],
      shown = card.raised || (c.applied == null && sev > 0);

    if (!shown) return nothing;
    const decided = c.stage === 'consented' || c.stage === 'refused';

    return html`<div class="concern ${card.raised ? '' : 'pre'}">${face(def.face, G.D)}<div><h3>${def.title} <span class="sev">${'●'.repeat(Math.max(0, Math.min(3, sev)))}${'○'.repeat(Math.max(0, 3 - sev))}</span> <small>${def.from}</small></h3>
      <p><i>“${def.text}”</i></p>
      ${
        card.raised
          ? html`<div class="mits">${join(
              def.mitigations.map((m) =>
                kit.btn(
                  `${card.answered.includes(m.id) ? '✓ ' : ''}${m.label}`,
                  { type: 'mitigate', concern: id, mitigation: m.id, on: !card.answered.includes(m.id) },
                  card.answered.includes(m.id) ? 'on' : '',
                  `${m.capex_eur ? `${M(m.capex_eur)} ` : ''}${m.opex_eur ? `${M(m.opex_eur)} a year ` : ''}${m.yield ? `${(m.yield * 100).toFixed(1)}% yield ` : ''}· Harmony +${m.harmony}: ${m.condition}`,
                  decided,
                ),
              ),
              ' ',
            )} ${kit.btn(card.contested ? (card.outcome === 'condition' ? 'Contested: lost' : card.outcome === 'dismissed' ? '✓ Contested: won' : '✓ Contested') : 'Contest it', { type: 'contest', concern: id, on: !card.contested }, card.contested ? 'on' : '', 'The examiner decides: a condition, or nothing', decided)}</div>`
          : html`<small>Will be raised if we apply with this draft. The Drawing Board can answer it: move, raise, give back.</small>`
      }
      ${card.outcome ? html`<small>${card.outcome === 'dismissed' ? 'The examiner sided with us.' : 'A condition of the consent.'}</small>` : ''}</div></div>`;
  });

  return html`<h2>The Consent Table <small>${c.stage === 'none' ? 'preparing the case' : c.stage}</small></h2>
    <p>${face('community-officer', G.D)} We apply for an <b>envelope</b>: the most turbines, the tallest tip, the models. Ask wide and it is assessed at its worst; ask tight and engineering has no room later.</p>
    <div class="env">Envelope: <label>turbines ≤ <input type="number" data-env="n" value="${env.maxTurbines}" .value=${String(env.maxTurbines)} ?disabled=${!open}></label>
      <label>tip ≤ <input type="number" data-env="tip" value="${env.maxTip}" .value=${String(env.maxTip)} ?disabled=${!open}> m</label>
      <label title="Room to change the turbine after consent; assessed at the tallest one's worst case"><input type="checkbox" data-env="both" ?checked=${env.models.length > 1} .checked=${env.models.length > 1} ?disabled=${!open}> any model</label>
      ${c.envelope ? '' : html`<small>(proposed: the draft and a margin; not set yet)</small>`}
      ${c.variation != null ? html`<p class="no">A variation to the consent is examined, to <b>${monthLabel(G.D, c.variation)}</b>: FID waits on it. Bring the design back inside the envelope to withdraw it.</p>` : ''}
      ${open ? html`<button data-env-set>Set the envelope</button><button data-env-propose>Draft + margin</button>` : ''} ${out.length ? html`<span class="no">⚠ ${out.join('; ')}</span>` : c.envelope ? html`<span class="ok">the draft fits</span>` : ''}</div>
    ${open ? html`<div class="acts">${kit.btn('Apply for consent', { type: 'apply' }, 'on', blockers.join('; '), blockers.length > 0)} <small>${blockers.length ? `Not yet: ${blockers.join('; ')}` : `€${(G.D.consent.apply_eur / 1e6).toFixed(0)}M; about 16 months to a decision`}</small></div>` : timeline}
    ${cards.some((x) => x !== nothing) ? cards : html`<p><small>No concerns yet: draw a draft, and finish the counts.</small></p>`}`;
}

function spark(G: DevGame, k: IndexId): View {
  const h = G.s.indices.history.map((x) => x[k]).slice(-36);

  if (h.length < 2) return nothing;

  const lo = Math.min(...h),
    hi = Math.max(...h),
    w = 90;

  return html`<svg viewBox="0 0 ${w} 22" class="spark"><polyline fill="none" stroke="var(--accent)" stroke-width="1.5" points="${h.map((v, i) => `${(i / (h.length - 1)) * w},${20 - ((v - lo) / Math.max(1e-9, hi - lo)) * 18}`).join(' ')}"/></svg>`;
}

function procureCard(G: DevGame, kit: CardKit): View {
  const s = G.s,
    year = calendarOf(G.D, s.month).year;

  const idx = INDEX_IDS.map((k) => {
    const v = s.indices.value[k],
      def = G.D.indices[k],
      t = s.triggers.find((x) => x.index === k);

    return html`<tr><td>${def.label}</td><td>${k === 'rate' ? `${(v * 100).toFixed(2)}%` : `${((v / def.start - 1) * 100).toFixed(1)}%`}</td><td>${spark(G, k)}</td><td>${kit.btn(t ? `call me at ±${Math.round(t.pct * 100)}% ✓` : 'set a 5% trigger', { type: 'trigger', index: k, pct: t ? 0 : 0.05 }, t ? 'on' : '')}</td></tr>`;
  });

  const pk = PACKAGE_IDS.map((id) => {
    const st = found(
        s.packages.find((p) => p.id === id),
        `package '${id}'`,
      ),
      def = found(
        G.D.packages.find((p) => p.id === id),
        `package '${id}'`,
      ),
      val = packageValue(G, id);

    return html`<tr><td><b>${def.name}</b><br><small>${def.text}</small></td><td>${M(val)}</td><td>${st.state}${st.state === 'fixed' ? html` <small>(${((st.locked - 1) * 100).toFixed(1)}%)</small>` : ''}</td>
      <td>${st.state === 'open' ? kit.btn('Reserve', { type: 'package', id, action: 'reserve' }, '', `${(def.deposit * 100).toFixed(0)}% deposit (${M(def.deposit * val)}), lost if we walk`) : ''}
      ${st.state !== 'fixed' ? kit.btn('Fix', { type: 'package', id, action: 'fix' }, '', `Lock the price at a ${(premiumOf(G, id) * 100).toFixed(0)}% premium: its cost band closes`) : ''}
      ${st.state === 'reserved' ? kit.btn('Release', { type: 'package', id, action: 'release' }, '', 'Lose the deposit') : ''}</td></tr>`;
  });

  const slots = join(
    s.slots.map(
      (x) =>
        html`<span class="slot ${x.holder === 'you' && x.year > year ? 'you' : x.holder ? 'taken' : ''}">Y${x.year} ${
          x.holder === 'you'
            ? x.year > year
              ? html`✓ ours ${kit.btn('give it up', { type: 'slot', year: x.year, on: false }, '', 'Lose the €9M deposit')}`
              : 'ours, passed unused'
            : x.holder
              ? (G.D.rivals.find((r) => r.id === x.holder)?.name ?? x.holder)
              : x.year > year
                ? kit.btn('book €9M', { type: 'slot', year: x.year, on: true })
                : '—'
        }</span>`,
    ),
    ' ',
  );

  return html`<h2>The Procurement Desk</h2>
    <p>${face('cfo', G.D)} Each package is <b>open</b> (it follows its index, and its slot can go), <b>reserved</b> (a deposit holds it) or <b>fixed</b> (the price locked at a premium; its band closes).</p>
    <table class="tbl"><tbody>${idx}</tbody></table>
    <table class="tbl"><tbody>${pk}</tbody></table>
    <p><b>The jack-up’s summers</b> <small>(the Global Vessel Calendar)</small><br>${slots}</p>${
      s.overBudget === 2
        ? html`<p><b>The budget:</b> a quarter over; the board wants a partner. ${kit.btn('Bring in a partner', { type: 'partner' }, 'on', `€${(G.D.start.partner.budget_eur / 1e6).toFixed(0)}M more, for €${(G.D.start.partner.price_eur / 1e6).toFixed(0)}M (sunk)`)}</p>`
        : ''
    }
    <p><b>Contract style:</b> ${kit.btn('Multi-contract', { type: 'contract', epci: false }, s.epci ? '' : 'on', 'Cheaper; the interfaces are ours')} ${kit.btn('EPCI wrap', { type: 'contract', epci: true }, s.epci ? 'on' : '', `${(G.D.construct.epci_premium * 100).toFixed(0)}% on the installation's day rates; the bank lends ~${(G.D.bank.epci_gearing * 100).toFixed(0)}% more`)}</p>
    <p><b>The grid:</b> ${s.grid.year ? `a connection in Year ${s.grid.year}${s.grid.slips ? ` (slipped ${s.grid.slips}×)` : ''}` : s.grid.applied != null ? 'in the queue (the consent application moves us up)' : kit.btn('Apply for a connection', { type: 'grid' }, 'on')} · <b>Revenue:</b> ${s.cfd.won ? `€${s.cfd.won.strike.toFixed(2)}${s.cfd.ppa ? ' (a PPA)' : ` (CfD, delivery Year ${s.cfd.won.delivery})`}` : html`the CfD round each April once the application is accepted · ${kit.btn('Sign a corporate PPA instead', { type: 'ppa' }, '', `€${G.D.bank.ppa_price_eur}; the bank lends ~20% less`)}`}</p>`;
}

function cfdCard(G: DevGame, L: Ledger, kit: CardKit): View {
  const s = G.s,
    last = s.cfd.rounds.at(-1);

  const result = last
    ? html`<h3>${monthLabel(G.D, last.month)}: cleared at ${last.clearing != null ? `€${last.clearing.toFixed(2)}` : '—'}${last.raised ? ' (the budget was raised)' : ''}, budget ${last.budgetMw} MW</h3>
      <table class="tbl"><tbody>${last.lines.map((l) => html`<tr class="${l.yours ? 'you' : ''}"><td>${l.name}</td><td>${l.mw} MW</td><td>€${l.bid.toFixed(2)}</td><td>${l.won ? html`<span class="ok">in</span>` : html`<span class="no">out</span>`}</td></tr>`)}</tbody></table>`
    : '';

  if (s.cfd.open == null)
    return html`<h2>The CfD round</h2>${result || html`<p>No round is open. It opens each April once the application is accepted.</p>`}`;

  return html`<h2>The CfD round is open</h2>
    <p>${face('minister', G.D)} A sealed strike for ${Math.round(L.mw) || G.D.zone.capacity_mw} MW (the farm as drawn), at or under <b>€${G.D.cfd.ceiling_eur}</b>. Pay-as-clear: every winner gets the last price accepted. I set the budget once I've seen the bids.</p>
    <p>${face('cfo', G.D)} Our strike floor is <b>€${L.floor.toFixed(1)}</b>: under it we don't make the hurdle. Bid to win, and the curse comes home at FID.</p>
    <label class="bid">Our strike €<input type="number" step="0.5" min="40" max="${G.D.cfd.ceiling_eur}" value="${Math.min(G.D.cfd.ceiling_eur, Math.ceil(L.floor))}" data-strike> a MWh</label>
    <div class="acts"><button data-seal-cfd class="on">Seal it</button>${kit.btn('Sit this round out', { type: 'cfdBid', strike: null })}</div>${result}`;
}

function fidCard(G: DevGame, kit: CardKit): View {
  const s = G.s,
    r = readiness(G),
    L = ledgerOf(G),
    sh = fidSheet(G, L),
    at = s.stage === 'fid',
    ready = r.every((x) => x.ok || x.soft);

  const list = r.map(
    (x) =>
      html`<div class="${x.ok ? 'ok' : x.soft ? 'warn' : 'no'}">${x.ok ? '✓' : x.soft ? '!' : '✗'} ${x.label} <small>${x.why}</small></div>`,
  );

  return html`<h2>${at ? 'The FID board' : 'The road to FID'}</h2>
    <div class="cols"><div>${list}</div>
    <div><h3>The bank’s term sheet</h3>
      <div class="row"><span>Capex (P50)</span><b>${M(L.capex.total)}</b></div>
      <div class="row"><span>+ contingency (open bands)</span><b>${M(L.capex.contingency)}</b></div>
      <div class="row"><span>Debt (on the P90 at DSCR ${G.D.bank.dscr})</span><b>${M(sh.debt)} · ${(sh.gearing * 100).toFixed(0)}%</b></div>
      <div class="row"><span>Rate</span><b>${(sh.rate * 100).toFixed(2)}%</b></div>
      <div class="row"><span>Equity at FID (+ ${M(sunkSpent(s))} spent before it)</span><b>${M(sh.equity)}</b></div>
      <div class="row big"><span>Equity return</span><b class="${sh.irr >= G.D.bank.hurdle ? 'ok' : 'no'}">${(sh.irr * 100).toFixed(1)}%</b></div>
      <small>against the board’s hurdle of ${(G.D.bank.hurdle * 100).toFixed(0)}%, at ${s.cfd.won ? `€${s.cfd.won.strike.toFixed(2)}` : 'the ceiling (no contract yet)'}</small></div></div>
    ${
      at
        ? html`<div class="voices">${face('cfo', G.D)}<p>${sh.irr >= G.D.bank.hurdle ? 'It clears the hurdle. Push the button.' : 'It is under the hurdle. The board will ask why.'}</p>${face('chief-engineer', G.D)}<p>${L.turbines.every((t) => hasCpt(G.D, s.known, t)) ? 'Every foundation has its CPT.' : `${L.turbines.filter((t) => !hasCpt(G.D, s.known, t)).length} foundations go to Construct without a CPT.`}</p>${face('head-of-operations', G.D)}<p>${L.rings ? `${L.rings} rings: the bank counts them, but in the water the strings run radial, so a cable fault still takes one off for weeks.` : 'All radial: a cable fault takes a string off for weeks.'}</p></div>
      <div class="acts">${kit.btn('GO', { type: 'fid', choice: 'go', pkg: null }, 'go on', ready ? '' : 'Not ready: see the list', !ready)} ${kit.btn('Delay a month', { type: 'fid', choice: 'delay', pkg: null })} ${join(
        PACKAGE_IDS.map((p) =>
          s.packages.find((x) => x.id === p)?.renegotiated
            ? html`<button disabled title="Asked once already">${p}: asked</button>`
            : kit.btn(
                `Renegotiate ${p}`,
                { type: 'fid', choice: 'renegotiate', pkg: p },
                '',
                'Once a package: a month, and maybe 2–4% off',
              ),
        ),
        ' ',
      )} ${kit.btn('Walk away', { type: 'fid', choice: 'walk', pkg: null }, 'warn')}</div>`
        : html`<div class="acts">${kit.btn('Call the FID board', { type: 'fid', choice: 'open', pkg: null }, 'on', '', !ready)}</div>`
    }`;
}

/** The dossier's "spent before FID", every line of it (they add up to its total). */
const SPENT_ROWS = [
  ['fee', 'The lease fee'],
  ['surveys', 'Surveys'],
  ['consent', 'Consent'],
  ['team', 'The team'],
  ['deposits', 'Deposits (part of the packages’ price)'],
  ['forfeited', 'Deposits lost'],
  ['partner', 'The partner’s price'],
] as const;

function dossierCard(G: DevGame): View {
  const d = G.s.dossier;

  if (!d) return html`<h2>The dossier</h2><p>Not yet: it is written at FID.</p>`;
  const built = G.s.stage === 'built';

  return html`<h2>The dossier <small>${d.verdict}</small></h2>
    <div class="cols"><div>
      <div class="row big"><span>Equity return</span><b class="${d.irr >= d.hurdle ? 'ok' : 'no'}">${(d.irr * 100).toFixed(1)}%</b></div>
      <div class="row"><span>Hurdle</span><b>${(d.hurdle * 100).toFixed(0)}%</b></div>
      <div class="row"><span>Strike</span><b>€${d.strike.toFixed(2)}</b></div>
      <div class="row"><span>Lease to FID</span><b>${d.months} months</b> <small>(a careful run: ~54)</small></div>
      <div class="row"><span>P50 / P90 at FID</span><b>${(d.p50 / 1000).toFixed(0)} / ${(d.p90 / 1000).toFixed(0)} GWh</b></div>
      <div class="row"><span>The sea's truth (hindsight)</span><b>${(d.hindP50 / 1000).toFixed(0)} GWh</b></div>
      <div class="row"><span>Harmony</span><b>${d.harmony.toFixed(0)}</b></div>
      <h3>Spent before FID</h3>
      ${SPENT_ROWS.map(([k, label]) => html`<div class="row"><span>${label}</span><b>${M(d.spent[k] ?? 0)}</b></div>`)}
    </div><div>
      <h3>What it was worth</h3>${d.worth.map((w) => html`<div class="row"><span>${w.label}</span><b>${w.value}</b></div>`)}
      <h3>The long shadows</h3><ul>${d.shadows.map((x) => html`<li>${x}</li>`)}</ul>
    </div></div>
    <div class="acts">${built ? html`<button data-build3d class="on">Build it: the construction campaign</button><button data-check3d>See it in the 3D sea</button>` : ''}<button data-restart="${G.s.seed + 1}">A new zone</button></div>`;
}
