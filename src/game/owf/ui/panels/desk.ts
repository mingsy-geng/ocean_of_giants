// The desk: your vessels by exception. Each with what she costs an hour, when her next call
// should come, and her standing order (click to change it: ask me, careful, balanced, bold); the calm windows ahead
// for those waiting on a call, each a chip that arms her GO for it; the storm watch; what your standing orders did;
// and the storms' logbooks. It answers three needs: price the wait, standing orders and a
// review by exception, and a next event for the quiet hours.
import './desk.css';
import {
  JOBS,
  books,
  callKey,
  crewBurn,
  crews,
  inPlay,
  needsGo,
  nextCallAt,
  opportunities,
  sequenceConfidence,
  waitingBehind,
  when,
  type Opportunity,
} from '../../queries';
import type { StandingOrder } from '../../../../libs/maritime/components';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { closest, eur, mount } from '../../../../present/ui/dom';
import { draw, html, icon, join } from '../../../../present/ui/kit';
import { crewStatus, nameOf } from '../status';
import { found } from '../../../../kernel';

/** The standing orders on offer: GO by herself at goAt or more, wait by herself under waitBelow, else ask you. */
export const DOCTRINES = {
  ask: { label: 'Ask me', order: null },
  careful: { label: 'Careful', order: { goAt: 0.85, waitBelow: 0.6 } },
  balanced: { label: 'Balanced', order: { goAt: 0.7, waitBelow: 0.45 } },
  bold: { label: 'Bold', order: { goAt: 0.55, waitBelow: 0.3 } },
} satisfies Record<string, { label: string; order: StandingOrder | null }>;

type Doctrine = keyof typeof DOCTRINES;

const ORDER_CYCLE: Doctrine[] = ['ask', 'careful', 'balanced', 'bold'];

/** Which doctrine an order is (armed GOs and others: null). */
function doctrineOf(o: StandingOrder | null | undefined): Doctrine | null {
  if (!o) return 'ask';

  if (o.once) return null;

  return (
    ORDER_CYCLE.find((k) => {
      const d = DOCTRINES[k].order;

      return d && d.goAt === o.goAt && d.waitBelow === o.waitBelow;
    }) ?? null
  );
}

/** Euros an hour, as the desk shows them: €2.4k. */
export const kEur = (x: number): string => `€${(x / 1000).toFixed(1)}k`;

/** The calm windows' bar: a call reaching this, within this many hours. */
const CALM_P = 0.8,
  CALM_H = 72;

/** The desk folded to a line (C, or its ▾), remembered in this browser. */
const FOLD_KEY = 'oceanofgiants-p08:desk-folded';

function readFolded(): boolean {
  try {
    return localStorage.getItem(FOLD_KEY) === '1';
  } catch {
    return false;
  }
}

export interface Desk extends Panel {
  toggleFold(): void;
}

export function makeDesk(hud: Hud): Desk {
  const { ctx } = hud;
  const el = mount(hud.root, 'div', 'desk', 'paper');
  let folded = readFolded();

  const toggleFold = () => {
    folded = !folded;
    el.classList.toggle('folded', folded);

    try {
      localStorage.setItem(FOLD_KEY, folded ? '1' : '0');
    } catch {
      // (no storage here: the fold lasts this session)
    }
  };

  el.classList.toggle('folded', folded);

  let opps: Opportunity[] = [],
    oppsKey = '',
    oppsAt = 0;

  el.addEventListener('click', (e) => {
    const g = ctx.game(),
      t = closest(e, '[data-act]');

    if (!t) return;

    const id = t.dataset.id ?? '',
      act = t.dataset.act;

    if (act === 'fold') toggleFold();

    if (act === 'sel') ctx.app.select(id);

    if (act === 'order') {
      const c = crews(g).find((x) => x.id === id);

      if (!c) return;

      const now = doctrineOf(c.order),
        next = ORDER_CYCLE[(ORDER_CYCLE.indexOf(now ?? 'bold') + 1) % ORDER_CYCLE.length];

      const r = ctx.dispatch('setOrder', { crew: id, order: DOCTRINES[next].order });

      hud.toast(r.ok ? `${nameOf(g, c)}: ${DOCTRINES[next].label}${orderLine(DOCTRINES[next].order)}` : (r.why ?? ''));
      oppsKey = '';
    }

    if (act === 'arm' || act === 'disarm') {
      const c = crews(g).find((x) => x.id === id),
        o = opps.find((x) => x.crew === id);

      if (!c) return;

      if (act === 'disarm') ctx.dispatch('setOrder', { crew: id, order: null });
      else if (o) {
        const at = Math.max(0.5, o.p - 0.02);
        ctx.dispatch('setOrder', { crew: id, order: { goAt: at, waitBelow: at, once: true, key: callKey(c) } });
        ctx.time.acknowledge(id);
        hud.toast(`${nameOf(g, c)}: GO armed for ${when(g, o.start)} at ${Math.round(at * 100)}%; the clock runs on`);
      }

      oppsKey = '';
    }

    if (act === 'log') hud.get('stormlog')?.show(+id);
  });

  const orderLine = (o: StandingOrder | null) =>
    o
      ? `: GO by herself at ${Math.round(o.goAt * 100)}%+, wait by herself under ${Math.round(o.waitBelow * 100)}%`
      : ': every call is yours';

  return {
    toggleFold,
    update() {
      const g = ctx.game(),
        B = books(g);

      const mine = crews(g).filter((c) => c.manual && !c.finished && (inPlay(g, c) || c.offHire || !c.onHire));

      // the calm windows: a scan of the forecast (up to ~15 ms), again on a new hour or call, at most once a second
      const key = `${Math.floor(g.t)}|${mine.map((c) => `${callKey(c)}${c.order?.goAt ?? ''}`).join(',')}`,
        now = performance.now();

      if ((key !== oppsKey && now - oppsAt > 1000) || now - oppsAt > 4000) {
        opps = opportunities(g, CALM_P, CALM_H);
        oppsKey = key;
        oppsAt = now;
      }

      const rows = mine.map((c) => {
        const st = crewStatus(g, c),
          next = nextCallAt(g, c),
          d = doctrineOf(c.order),
          armed = !!c.order?.once;

        const nextTxt = !inPlay(g, c)
          ? 'off hire: mobilise on her card'
          : needsGo(g, c)
            ? `call now · ${Math.round(sequenceConfidence(g, c).p * 100)}%`
            : next != null
              ? `next call ~${when(g, next)}`
              : 'no call ahead in her plan';

        const behind = inPlay(g, c) ? waitingBehind(g, c) : [];

        return html`<div class="row ${needsGo(g, c) ? 'call' : ''}">
            <a data-act="sel" data-id="${c.id}"><b>◆ ${nameOf(g, c)}</b></a><span class="burn">${c.onHire ? `${kEur(crewBurn(g, c))}/h` : ''}</span>
            <div class="sub">${st.act}</div>
            <div class="sub">${nextTxt}${behind.length ? html` · <span class="behind">${behind.length} waiting on her</span>` : ''}</div>
            <div class="sub"><a data-act="order" data-id="${c.id}" class="ord" title="Her standing order: click to change">${armed ? 'GO armed ✓' : d ? DOCTRINES[d].label : 'custom'}</a></div>
          </div>`;
      });

      const calm = opps.map((o) => {
        const c = found(
            crews(g).find((x) => x.id === o.crew),
            `crew ${o.crew}`,
          ),
          armed = !!c.order?.once;

        return html`<div class="chip ${armed ? 'armed' : ''}"><b>${nameOf(g, c)}</b> ${Math.round(o.p * 100)}% from ${when(g, o.start)} <small>(now ${Math.round(o.now * 100)}%)</small>
            ${armed ? html`<a data-act="disarm" data-id="${c.id}">disarm</a>` : html`<a data-act="arm" data-id="${c.id}" title="GO by herself when the call reaches it; the clock runs on meanwhile">arm GO</a>`}</div>`;
      });

      // the storm watch, and the logbooks of the storms gone by
      const s = B.storms.at(-1),
        rev = s?.revisions?.at(-1),
        S = g.content.rules.storm;

      const endNow = s ? (rev ? (rev.end ?? s.end) : s.end) : 0;

      const watch =
        s && g.t < endNow + S.clear_h
          ? html`<div class="watch"><b>Storm watch</b> · called Hs ${s.peak.toFixed(1)} m${
              rev
                ? rev.end == null
                  ? html` · <b>called off</b> (now ${rev.peak.toFixed(1)} m)`
                  : html` · now <b>Hs ${rev.peak.toFixed(1)} m</b> until ${when(g, rev.end)}`
                : ` · ${when(g, s.start)} to ${when(g, s.end)}`
            }</div>`
          : '';

      const logs = B.storms
        .map((x, i) => ({ x, i }))
        .filter(({ x }) => x.answeredAt != null && g.t > (x.revisions?.at(-1)?.end ?? x.end) + S.clear_h)
        .map(({ i }) => html`<a data-act="log" data-id="${i}">storm ${i + 1}</a>`);

      const gos = g.store.resource(JOBS).gos.filter((x) => x.source === 'order'),
        burnMine = mine.reduce((sum, c) => sum + crewBurn(g, c), 0);

      const burnBehind = mine
        .filter((c) => inPlay(g, c))
        .flatMap((c) => waitingBehind(g, c))
        .filter((c, i, l) => l.indexOf(c) === i)
        .reduce((sum, c) => sum + crewBurn(g, c), 0);

      const calls = mine.filter((c) => inPlay(g, c) && needsGo(g, c)).length;

      if (folded) {
        // folded: one line, what would make you open it
        draw(
          el,
          html`<h3><a data-act="fold" class="fold" title="Open the desk (C)">${icon('unfold')}</a> The desk <small>${join(
            [
              calls ? html`<b class="hot">${calls} call${calls === 1 ? '' : 's'}</b>` : 'no calls',
              opps.length ? `${opps.length} calm window${opps.length === 1 ? '' : 's'}` : '',
              watch ? html`<b class="hot">storm watch</b>` : '',
              `${eur(burnMine * 24)}/day`,
            ].filter(Boolean),
            ' · ',
          )}</small></h3>`,
        );

        return;
      }

      draw(
        el,
        html`<h3><a data-act="fold" class="fold" title="Fold the desk to a line (C)">${icon('fold')}</a> The desk <small>your vessels, by exception</small></h3>${rows.length ? rows : html`<div class="sub">None of yours yet.</div>`}
        ${calm.length ? html`<div class="sec"><small class="cap">CALM WINDOWS · ≥${Math.round(CALM_P * 100)}% within ${CALM_H} h</small>${calm}</div>` : ''}
        ${watch}
        <div class="sec foot"><span>Yours ${eur(burnMine * 24)}/day${burnBehind > 0 ? ` · waiting on them ${eur(burnBehind * 24)}/day` : ''}</span>
        ${gos.length ? html`<span>Standing orders: ${gos.length} GO${gos.length === 1 ? '' : 's'}, ${gos.filter((x) => x.outcome === 'completed').length} done, ${gos.filter((x) => x.outcome === 'aborted').length} aborted</span>` : ''}
        ${logs.length ? html`<span>Logbook: ${join(logs, ' · ')}</span>` : ''}</div>`,
      );
    },
  };
}
