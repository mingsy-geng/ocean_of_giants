// The site's job menu (right-click a site): every job there, who does it, and Next / Queue for each; shift-right-
// click queues the site for the selected vessel.
import './sitemenu.css';
import { crewOf, siteJobs, siteReq, surveyed } from '../../queries';
import type { Site } from '../../../../libs/maritime/components';
import type { OrderResult } from '../../queries';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { closest, dataOf, mount, word } from '../../../../present/ui/dom';
import { draw, html, icon, nothing } from '../../../../present/ui/kit';
import { nameOf } from '../status';

export interface SiteMenu extends Panel {
  open(s: Site, x: number, y: number): void;
  /** Queue a site for the selected vessel (shift-right-click). */
  queue(s: Site): void;
}

/** The toast for an order's result. */
export function orderToast(name: string, siteName: string, mode: 'next' | 'queue', r: OrderResult): string {
  return !r.ok
    ? (r.why ?? '')
    : r.cancelled
      ? `${name}: ${siteName} taken off her list`
      : r.already
        ? `${name} is already on ${siteName}`
        : r.now
          ? `${name}: to ${siteName} now`
          : mode === 'queue'
            ? `${name}: ${siteName} queued (#${r.pos} on her list)`
            : `${name}: ${siteName} next, after this job (or when its ${r.kind} is ready)`;
}

export function makeSiteMenu(hud: Hud): SiteMenu {
  const { ctx } = hud;
  const el = mount(document.body, 'div', 'sitemenu', 'paper hidden');

  let siteId: string | null = null,
    t = 0;

  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('click', (e) => {
    const b = closest(e, '[data-job]');

    if (!b || !siteId) return;

    if (b.dataset.job === 'close') {
      close();

      return;
    }

    const mode = word(b.dataset.job, ['next', 'queue'] as const);

    if (!mode) return;

    const g = ctx.game(),
      s = siteReq(g, siteId),
      id = dataOf(b, 'v');

    const r = ctx.dispatch('order', { crew: id, site: s.id, mode });
    hud.toast(orderToast(nameOf(g, id), s.name, mode, r));
    render();
  });

  function close(): boolean {
    const was = siteId !== null;
    siteId = null;
    el.classList.add('hidden');

    return was;
  }

  // (Shire's orders go through Atlas)
  const selected = () => (ctx.app.sel === 'tow' ? 'sscv' : ctx.app.sel);

  function render(): void {
    if (!siteId) return;

    const g = ctx.game(),
      s = siteReq(g, siteId),
      sel = selected(),
      jobs = siteJobs(g, s);

    const nextJob = jobs.find((j) => !j.done);

    const rows = jobs.map((j) => {
      const c = crewOf(g, j.crew);

      const st = j.done
        ? '✓ done'
        : j.active
          ? `under way: ${c.plan[c.i]?.label ?? ''}`
          : j.pos >= 0
            ? `on ${j.name}'s list (${j.pos === 0 ? 'next' : `#${j.pos + 1}`})`
            : !j.onHire
              ? `${j.name} is not on hire yet`
              : j === nextJob
                ? 'the next job here'
                : '';

      const btns =
        j.done || j.active
          ? nothing
          : html`<span><button data-job="next" data-v="${j.crew}" title="${j.name}: this site next (now, if she hasn't started her job)">Next</button><button data-job="queue" data-v="${j.crew}" title="Add it to the end of ${j.name}'s list">${j.pos >= 0 ? 'Unlist' : 'Queue'}</button></span>`;

      return html`<div class="job ${j.done ? 'done' : ''} ${j.crew === sel ? 'sel' : ''}"><span class="what"><b>${j.label}</b> · ${j.name}</span>${btns}${st ? html`<span class="st">${st}</span>` : nothing}</div>`;
    });

    draw(
      el,
      html`<h3>${s.name} <small>depth ${s.depth.toFixed(0)} m${surveyed(g, s) ? '' : ' (chart: not yet surveyed)'}</small><span class="x" data-job="close" title="Close (Esc)">${icon('close')}</span></h3>${rows}
      <div class="foot">Next: her next job (she turns for it now if she hasn't started her current one). Queue: after the others on her list. Shift-right-click a site: queue it for the selected vessel.</div>`,
    );
  }

  return {
    open(s, x, y) {
      siteId = s.id;
      render();
      el.classList.remove('hidden');

      const W = innerWidth,
        H = innerHeight,
        w = el.offsetWidth || 330,
        h = el.offsetHeight || 260;

      el.style.left = `${Math.max(8, Math.min(W - w - 8, x + 12))}px`;
      el.style.top = `${Math.max(8, Math.min(H - h - 8, y - 20))}px`;
    },
    queue(s) {
      const id = selected();

      if (!id) return;

      const g = ctx.game(),
        r = ctx.dispatch('order', { crew: id, site: s.id, mode: 'queue' });

      hud.toast(orderToast(nameOf(g, id), s.name, 'queue', r));
    },
    close,
    update(dt) {
      t += dt;

      if (t > 0.2) {
        t = 0;
        render();
      }
    },
  };
}
