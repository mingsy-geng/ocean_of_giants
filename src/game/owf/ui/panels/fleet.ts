// The real-time strategy HUD: rings round the selected vessels and the box being dragged, the
// command card at the bottom (the selection as chips, the orders with their keys, the control groups, what the
// selection burns an hour), and the alerts down the left, newest first (click one, or press comma, to go to it).
// The chart panel bottom right is the minimap. The fleet's state and actions are the app's (UiFleet); this draws them.
import './fleet.css';
import { books, crewBurn, crewOf, crews, helmRefusal, inPlay, needsGo, vesselOf, when } from '../../queries';
import type { FleetAction } from '../../../../present/ui/context';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { closest, dataOf, mount, word } from '../../../../present/ui/dom';
import { draw, html, nothing } from '../../../../present/ui/kit';
import { crewStatus, nameOf } from '../status';

const ACTIONS = ['go', 'wait', 'hold', 'port', 'release', 'auto', 'stormIn', 'stormRide'] as const;

/** The command card's buttons: label, key, what it does. */
const BUTTONS = {
  go: ['GO', 'G', 'GO on the selected calls (none selected: the oldest call)'],
  wait: ['Wait', 'W', 'Wait: the selected calls stop alerting until they change'],
  hold: ['Hold', 'S', 'Stop and hold position here, until released'],
  port: ['Port', 'R', 'In to port (her berth, or the anchorage), until released'],
  release: ['Release', 'E', 'Back to her own work'],
  auto: ['Auto', 'A', 'Hand to the contractor: GO by herself at 70% (again: yours)'],
  stormIn: ['Storm: in', 'I', 'The storm call: the selected go in to port'],
  stormRide: ['Storm: ride', 'O', 'The storm call: the selected ride it out'],
} satisfies Record<FleetAction, [string, string, string]>;

export function makeFleet(hud: Hud): Panel {
  const { ctx } = hud;
  const fx = mount(hud.root, 'div', 'fleetfx');
  const card = mount(hud.root, 'div', 'fleetcard', 'paper');
  const alerts = mount(hud.root, 'div', 'alerts');
  const rings = new Map<string, HTMLElement>();
  const box = mount(fx, 'div', '', 'marquee hidden');

  card.addEventListener('click', (e) => {
    const F = ctx.app.fleet;

    if (!F) return;

    const b = closest(e, '[data-a]'),
      chip = closest(e, '[data-sel]'),
      grp = closest(e, '[data-g]');

    const action = word(b?.dataset.a, ACTIONS);

    if (action) F.act(action);

    if (chip) F.select([dataOf(chip, 'sel')], e instanceof MouseEvent && e.shiftKey);

    if (grp) F.select(F.groups[dataOf(grp, 'g')] ?? []);
  });
  alerts.addEventListener('click', (e) => {
    const a = closest(e, '[data-k]');

    if (a) ctx.app.fleet?.jump(a.dataset.k);
  });

  return {
    update() {
      const F = ctx.app.fleet,
        g = ctx.game();

      if (!F) return;

      // the rings round the selection, on the sea (HUD px, before the zoom)
      const seen = new Set<string>();

      for (const id of F.selection) {
        const a = vesselOf(g, id);

        if (a.hidden) continue;
        const p = ctx.camera.project(a.pos.x, 8, a.pos.z);

        if (!p) continue;
        seen.add(id);
        let r = rings.get(id);

        if (!r) {
          r = mount(fx, 'div', '', 'ring');
          rings.set(id, r);
        }

        const size = Math.max(26, Math.min(90, (g.cls(a).hull * 2600) / Math.max(300, ctx.camera.reach)));
        r.style.transform = `translate(${p.x / hud.k - size / 2}px, ${p.y / hud.k - size / 2}px)`;
        r.style.width = r.style.height = `${size}px`;
        r.classList.toggle('call', needsGo(g, crewOf(g, id)));
      }

      for (const [id, r] of rings)
        if (!seen.has(id)) {
          r.remove();
          rings.delete(id);
        }

      const m = F.marquee;
      box.classList.toggle('hidden', !m);

      if (m) {
        box.style.transform = `translate(${m.x0 / hud.k}px, ${m.y0 / hud.k}px)`;
        box.style.width = `${(m.x1 - m.x0) / hud.k}px`;
        box.style.height = `${(m.y1 - m.y0) / hud.k}px`;
      }

      // the command card
      const sel = F.selection.map((id) => crewOf(g, id)),
        storm = books(g).stormCall;

      const chips = sel.slice(0, 14).map((c) => {
        const st = crewStatus(g, c),
          helm = c.helm ? (c.helm.kind === 'hold' ? '⚑' : '⚓') : '';

        return html`<div class="chip ${st.chip}" data-sel="${c.id}" title="${nameOf(g, c)}: ${st.act}"><b>${c.manual ? '◆' : '◇'} ${nameOf(g, c)}</b>${helm ? html` <span class="helm">${helm}</span>` : nothing}
            <small>${st.act.slice(0, 34)}</small>${st.prog != null ? html`<i class="bar"><i style="width:${Math.round(st.prog * 100)}%"></i></i>` : nothing}</div>`;
      });

      const count = (a: FleetAction): number =>
        a === 'go' || a === 'wait'
          ? sel.filter((c) => needsGo(g, c)).length
          : a === 'release'
            ? sel.filter((c) => c.helm).length
            : a === 'hold' || a === 'port'
              ? sel.filter((c) => !helmRefusal(g, c)).length
              : a === 'stormIn' || a === 'stormRide'
                ? storm
                  ? sel.filter((c) => c.id in storm.choices).length
                  : 0
                : sel.length;

      const btns = ACTIONS.flatMap((a) => {
        if (a.startsWith('storm') && !storm) return [];

        const [label, key, tip] = BUTTONS[a],
          n = count(a);

        return [
          html`<button data-a="${a}" ?disabled=${!(n || (a === 'go' && !sel.length))} title="${tip} (${key})">${label}${n && sel.length > 1 ? html` <small>${n}</small>` : nothing} <span class="k">${key}</span></button>`,
        ];
      });

      const groups = Object.entries(F.groups)
        .filter(([, ids]) => ids.length)
        .sort(([a], [b]) => +a - +b)
        .map(
          ([k, ids]) =>
            html`<a data-g="${k}" title="Group ${k}: ${ids.map((id) => nameOf(g, id)).join(', ')}">${k}<small>${ids.length}</small></a>`,
        );

      const waiting = ctx.time.unanswered(),
        calls = waiting.length,
        mine = crews(g).filter((c) => inPlay(g, c) && c.manual),
        burn = sel.reduce((s, c) => s + crewBurn(g, c), 0),
        idle = waiting.reduce((s, c) => s + crewBurn(g, c), 0);

      draw(
        card,
        html`<div class="sel">${chips.length ? chips : html`<div class="none">Click a vessel, or Ctrl+drag a box on the sea. Ctrl-click: her whole class. Right-click a site: its job for them; the open sea: hold there.</div>`}</div>
        <div class="cmds">${btns}</div>
        <div class="foot"><span class="groups">${groups.length ? groups : html`<small>Ctrl+1–9: a control group</small>`}</span>
          <span>${sel.length ? `${sel.length} selected · €${(burn / 1000).toFixed(1)}k/h` : `${mine.length} yours in play`}</span>
          <span class="${calls ? 'hot' : ''}">${calls} call${calls === 1 ? '' : 's'} waiting${calls ? ` · €${(idle / 1000).toFixed(1)}k/h idle (.)` : ''}</span></div>`,
      );

      draw(
        alerts,
        html`${F.alerts.map(
          (a) =>
            html`<div class="al ${a.kind}" data-k="${a.key}"><span class="t">${when(g, a.t).replace(/^Day /, 'D')}</span> ${a.text}</div>`,
        )}${F.alerts.length ? html`<div class="hint"><kbd>,</kbd> the newest · <kbd>.</kbd> the next call</div>` : nothing}`,
      );
    },
  };
}
