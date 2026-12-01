// The radio line (top left): the last captain's line, then the last log entries; click it for the log. Under it the
// notices: calls that don't hold the clock (the zone, a fault, an exposed cable, a breach, scour), each with its
// advisor's portrait and its actions.
import './radio.css';
import { LOG, NOTICES, when } from '../../queries';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { closest, dataOf, mount } from '../../../../present/ui/dom';
import { draw, html, icon, nothing } from '../../../../present/ui/kit';
import { lookup } from '../../../../kernel';
import { inFolder } from '../../../../platform/content';

const ADVISORS = {
  biologist: ['marine-biologist', 'The marine biologist'],
  ops: ['head-of-operations', 'Head of operations'],
  fisher: ['fisher-captain', 'The fishers'],
} satisfies Record<string, [string, string]>;

export function makeRadio(hud: Hud): Panel {
  const { ctx } = hud;
  const radio = mount(hud.root, 'div', 'radio', 'paper');
  radio.title = 'The radio and the log: click to open the log';
  const notices = mount(hud.root, 'div', 'notices');
  radio.addEventListener('click', () => hud.toggle('log', fillLog));
  notices.addEventListener('click', (e) => {
    const n = closest(e, '[data-notice]');

    if (n) {
      ctx.dispatch('answerNotice', {
        key: dataOf(n, 'notice'),
        action: closest(e, '[data-a]')?.dataset.a ?? 'dismiss',
      });
      lastNotices = null;
    }
  });

  let radioKey = '',
    lastNotices: string | null = null;

  function fillLog(): void {
    const g = ctx.game(),
      L = g.store.resource(LOG);

    const el = document.getElementById('log');

    if (el)
      draw(
        el,
        html`<h3>Log</h3>${L.slice(-160)
          .reverse()
          .map(
            (e) =>
              html`<div class="e ${e.kind}"><span class="t">${when(g, e.t)}</span>${e.who ? html`<b>${e.who}</b>: ` : nothing}${e.text}</div>`,
          )}`,
      );
  }

  return {
    update() {
      const g = ctx.game(),
        L = g.store.resource(LOG),
        said = ctx.app.lastSaid;

      // the radio line: the last captain's line, then the last log entries
      const key = `${L.length}:${said?.t}`;

      if (key !== radioKey) {
        radioKey = key;
        const last = L.slice(-2).reverse();
        draw(
          radio,
          html`${said ? html`<span class="t">${said.when}</span> <b>${said.who}:</b> <span class="q">“${said.text}”</span>` : nothing}
      ${last.map((e, i) => html`${i ? ' ' : nothing}<span class="t e">· ${when(g, e.t).slice(-5)} ${e.who ? `${e.who}: ` : nothing}${e.text}</span>`)} <span class="t lg">${icon('log')} log</span>`,
        );
      }

      // the notices
      const list = g.store.resource(NOTICES).slice(-4);
      const nk = list.map((n) => n.key).join('|');

      if (nk === lastNotices) return;
      lastNotices = nk;
      draw(
        notices,
        html`${list.map((n) => {
          const adv = n.advisor ? lookup(ADVISORS, n.advisor) : undefined;

          const cls =
            n.kind === 'breach' || n.kind === 'damage' || n.kind === 'scour'
              ? 'bad'
              : n.kind === 'fault'
                ? 'fault'
                : '';

          return html`<div class="notice ${cls}" data-notice="${n.key}">${adv ? html`<img src="${inFolder('portraits', `advisors/${adv[0]}.webp`)}" title="${adv[1]}">` : html`<img src="${inFolder('portraits', 'advisors/community-officer.webp')}">`}
        <span class="x" title="Dismiss">${icon('close')}</span>${n.text}${n.actions ? html`<div class="acts">${n.actions.map((a) => html`<button data-a="${a.id}">${a.label}</button>`)}</div>` : nothing}</div>`;
        })}`,
      );
    },
  };
}

/** The log pop-up (filled by the radio line when it opens). */
export function makeLog(hud: Hud): Panel {
  mount(hud.root, 'div', 'log', 'paper hidden');

  return {};
}
