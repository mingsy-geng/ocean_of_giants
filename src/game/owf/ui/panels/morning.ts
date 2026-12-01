// The morning plan's card. At a morning
// worth your plan the clock stops and this opens over the sea:
//   yesterday     the handover: each boat's turbines planned (ticked where she put a team on), what was done, lost
//                 and spent, the backlog carried forward
//   why now       what makes this morning worth planning
//   the boats     each one's turbines for the day (the desk's proposal to start), where she is, the chance the sea
//                 lets her start and holds for her run, her technicians and her floor; hold her in port, or take a
//                 turbine off her (×)
//   waiting       the turbines with work no boat takes today: what, how long, what each loses an hour and what
//                 waiting for the next window costs; put one on a boat, or keep it for tomorrow (the desk won't)
// Sign it (Enter) and the boats go by it; "Desk plans it" puts the proposal back. Fold it to look at the sea first.
import './morning.css';
import { siteReq, type BoatPlan, type MorningView, type PlanSite } from '../../queries';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { closest, eur, eurHour, hrs, mount, pct } from '../../../../present/ui/dom';
import { draw, html, icon, join, nothing, type View } from '../../../../present/ui/kit';
import { found } from '../../../../kernel';

export interface MorningPanel extends Panel {
  /** Sign the plan as drafted (Enter). */
  signDraft(): void;
}

interface Draft {
  t: number;
  boats: Record<string, BoatPlan>;
  skip: Set<string>;
}

const hhmm = (h: number) =>
  `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60) % 60).padStart(2, '0')}`;

/** A fresh draft from the desk's proposal. */
function fromProposal(V: MorningView): Draft {
  return {
    t: V.t,
    boats: Object.fromEntries(V.boats.map((b) => [b.id, { sites: [...b.sites], hold: false, floor: V.floor }])),
    skip: new Set(),
  };
}

function handover(V: MorningView): View {
  const Y = V.yesterday;

  if (!Y) return html`<div class="hand none">The first morning of the year: no handover yet.</div>`;

  const boats = Y.boats
    .filter((b) => b.planned.length || b.extra.length || b.held)
    .map(
      (b) =>
        html`<span class="hb"><b>${b.name}</b> ${b.held ? html`<i>held in port</i>` : nothing}${join(
          b.planned.map((p) => html`<span class="${p.done ? 'ok' : 'no'}">${p.name} ${p.done ? '✓' : '✗'}</span>`),
          ' ',
        )}${b.extra.length ? html` <span class="ex">+ ${b.extra.join(', ')}</span>` : nothing}</span>`,
    );

  return html`<div class="hand"><b>Yesterday</b> (${Y.from}, planned by ${Y.by === 'you' ? 'you' : 'the desk'}): ${boats.length ? boats : 'no boat went out.'}
    <div class="sum">${Y.done} work order${Y.done === 1 ? '' : 's'} done · lost ${Y.lostMWh.toFixed(0)} MWh (${eur(Y.lostEur)}) to faults and stops · spent ${eur(Y.cost)} · backlog ${Y.backlog} (${Y.down} down)</div></div>`;
}

function chip(S: PlanSite | undefined, id: string, boat: string): View {
  if (!S) return nothing;

  return html`<span class="chip ${S.stops ? 'down' : 'runs'}" data-site="${id}" title="${S.what}"><b>${S.name}</b> ${S.stops ? `${eurHour(S.lostPerHour)} · ` : ''}${hrs(S.hours)} · ${S.techs}👷<a class="x" data-act="drop" data-boat="${boat}" data-site="${id}" title="Take it off her plan">×</a></span>`;
}

function boatView(V: MorningView, D: Draft, b: MorningView['boats'][number]): View {
  const P = D.boats[b.id],
    sites = P.sites.filter((x) => V.sites[x]),
    techs = sites.reduce((a, x) => a + (V.sites[x]?.techs ?? 0), 0),
    work = sites.reduce((a, x) => a + (V.sites[x]?.hours ?? 0), 0),
    over = techs > b.cap;

  const sea = b.out
    ? html`<span class="no">not available</span>`
    : html`start ${pct(b.start)}${b.sites.length ? ` · the sea holds ${pct(b.run)}` : ''}`;

  return html`<div class="boat ${P.hold ? 'held' : ''}">
    <div class="bh"><b>${b.name}</b> <small>${b.now} · ${sea}</small><span class="sp"></span>
      <span class="${over ? 'no' : ''}">${techs} of ${b.cap} technicians</span> · ${hrs(work)} of work
      <button data-act="floor" data-boat="${b.id}" title="Her floor: she calls her teams back when the sea reaches this share of her limit">floor ${pct(P.floor)}</button>
      <button data-act="hold" data-boat="${b.id}" class="${P.hold ? 'on' : ''}" title="Keep her in port (alongside, or on station) all day">${P.hold ? 'held' : 'hold'}</button></div>
    <div class="chips">${P.hold ? html`<i>held: she stays in today</i>` : sites.length ? sites.map((x) => chip(V.sites[x], x, b.id)) : html`<i>nothing on her list: the desk sends her where it is worth it</i>`}</div></div>`;
}

function waiting(V: MorningView, D: Draft): View {
  const onBoat = new Set(Object.values(D.boats).flatMap((b) => b.sites)),
    left = Object.values(V.sites).filter((s) => !onBoat.has(s.id)),
    // (the summer campaigns' turbines as one line: they go when there is room; the season board has them)
    campaign = left.filter((s) => s.campaign).length,
    more = campaign
      ? html`<div class="none">and ${campaign} turbine${campaign > 1 ? 's' : ''} with only the summer's campaign work (the season board, S): put one on a boat to take it today</div>`
      : nothing,
    rows = left
      .filter((s) => !s.campaign || D.skip.has(s.id))
      .sort((a, b) => b.lostPerHour - a.lostPerHour || b.hours - a.hours),
    can = V.boats.filter((b) => !b.out && !D.boats[b.id].hold);

  if (!rows.length) return html`<div class="none">Nothing waiting: every job with a team is on a boat.</div>${more}`;

  return html`<table><tbody>${rows.map(
    (
      s,
    ) => html`<tr class="${s.stops ? 'down' : 'runs'}"><td class="t" data-site="${s.id}">${s.name}</td><td>${s.what}<div class="st">${hrs(s.hours)}, ${s.techs} technicians${s.wind < 20 ? `, wind ≤ ${s.wind} m/s` : ''}${s.stops ? html` · next window ${s.nextLabel}: <b class="loss">${eur(s.waitCost)}</b> lost by then` : ' · runs meanwhile'}</div></td>
      <td class="n">${s.stops ? html`<b class="loss">${eurHour(s.lostPerHour)}</b>` : nothing}</td>
      <td class="acts">${can.map((b) => html`<button data-act="add" data-boat="${b.id}" data-site="${s.id}">→ ${b.name}</button>`)}
      <label title="The desk won't send a team today: it waits for tomorrow's plan"><input type="checkbox" data-act="skip" data-site="${s.id}" ?checked=${D.skip.has(s.id)} .checked=${D.skip.has(s.id)}> tomorrow</label></td></tr>`,
  )}</tbody></table>${more}`;
}

export function makeMorning(hud: Hud): MorningPanel {
  const { ctx } = hud;
  const el = mount(hud.root, 'section', 'morning', 'paper hidden');

  let D: Draft | null = null,
    V: MorningView | null = null,
    folded = false,
    dirty = true;

  const sign = () => {
    const M = ctx.app.morning;

    if (!M?.open || !D) return;
    M.sign({ boats: D.boats, skip: [...D.skip] });
    D = null;
    V = null;
  };

  el.addEventListener('click', (e) => {
    const t = closest(e, '[data-act]'),
      act = t?.dataset.act,
      boat = t?.dataset.boat ?? '',
      site = t?.dataset.site ?? '';

    if (!V || !D) return;

    if (act === 'sign') sign();
    else if (act === 'desk') D = fromProposal(V);
    else if (act === 'fold') folded = !folded;
    else if (act === 'every') {
      const M = ctx.app.morning;

      if (M) M.skipQuiet = !M.skipQuiet;
    } else if (act === 'hold') D.boats[boat].hold = !D.boats[boat].hold;
    else if (act === 'floor') {
      const F = V.floors,
        i = F.indexOf(D.boats[boat].floor);

      D.boats[boat].floor = F[(i + 1) % F.length];
    } else if (act === 'drop') D.boats[boat].sites = D.boats[boat].sites.filter((x) => x !== site);
    else if (act === 'add') {
      for (const b of Object.values(D.boats)) b.sites = b.sites.filter((x) => x !== site);
      D.boats[boat].sites.push(site);
      D.skip.delete(site);
    } else if (act === 'skip') {
      if (D.skip.has(site)) D.skip.delete(site);
      else D.skip.add(site);
    } else {
      const id = closest(e, '[data-site]')?.dataset.site;

      if (id) {
        const s = siteReq(ctx.game(), id);
        ctx.camera.jumpTo(s.x, s.z, { dist: 900, pitch: 0.38, to3d: true });
      }

      return;
    }

    dirty = true;
  });

  function render(): void {
    if (!V || !D) return;

    const M = found(ctx.app.morning, 'the morning plan'),
      plan = V,
      board = D;

    el.classList.toggle('folded', folded);
    draw(
      el,
      html`<div class="hd"><h3>The morning plan <small>${V.date} · 06:00 · sunrise ${hhmm(V.sunrise)}, sunset ${hhmm(V.sunset)}${M.skipped ? ` · the desk planned the last ${M.skipped} quiet morning${M.skipped > 1 ? 's' : ''}` : ''}</small></h3><span class="sp"></span>
        <button data-act="fold" title="${folded ? 'Open the plan' : 'Fold it to look at the sea'}">${icon(folded ? 'unfold-up' : 'fold')}</button></div>
      <div class="body">${handover(V)}
        <div class="why"><b>Why this morning:</b> ${V.reasons.join('; ')}.</div>
        <div class="sec">The boats <small>the desk's proposal: change it, or sign it as it is</small></div>
        ${V.boats.map((b) => boatView(plan, board, b))}
        <div class="sec">Waiting <small>work no boat takes today, the most at stake first</small></div>
        <div class="rows">${waiting(V, D)}</div></div>
      <div class="ft"><label><input type="checkbox" data-act="every" ?checked=${!M.skipQuiet} .checked=${!M.skipQuiet}> stop every morning</label><span class="sp"></span>
        <button data-act="desk" title="Back to the desk's proposal">Desk plans it</button>
        <button data-act="sign" class="go" title="The boats go by it (Enter)">Sign the plan ⏎</button></div>`,
    );
  }

  return {
    signDraft: sign,
    update() {
      const open = ctx.app.morning?.open ?? null;

      el.classList.toggle('hidden', !open);

      if (!open) {
        D = null;
        V = null;

        return;
      }

      if (!V || V.t !== open.t) {
        V = open;
        D = fromProposal(open);
        folded = false;
        dirty = true;
      }

      if (!dirty) return;
      dirty = false;
      render();
    },
  };
}
