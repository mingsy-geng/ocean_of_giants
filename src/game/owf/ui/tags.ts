// In-world tags: a small paper tag over every vessel in play, yours marked ◆, her verb
// and target and a progress bar (Anvil driving −3,3); sun-yellow with a call; the selected vessel's ringed. By
// distance: near the full tag, mid the name and verb, far a dot coloured by her state. Site labels where they
// matter: the next pile, Atlas's jacket (on its barge while it is towed out), a turbine stopped for a lift, a fault on
// the old farm, the noise lens's zone.
import './panels/tags.css';
import { FAULTS, crewByRole, crews, hoseAt, inPlay, site, tow, towVessel, turbineSites, vesselOf } from '../queries';
import type { P2 } from '../../../libs/maritime/components';
import type { Hud, Panel } from '../../../present/ui/hud';
import { closest, dataOf, mount } from '../../../present/ui/dom';
import { draw, html, nothing, type View } from '../../../present/ui/kit';
import { crewStatus, nameOf, taskName } from './status';

export interface Tags extends Panel {
  on: boolean;
}

const shortAct = (s: string) =>
  s
    .replace(/^the /, '')
    .replace(/Drive the monopile/i, 'driving')
    .replace(/ at (−?\d)/, ' $1')
    .slice(0, 42);

/** A vessel's tag where it goes: its anchor (HUD px, before the zoom: centre and bottom), half its width, its height. */
interface Placed {
  el: HTMLElement;
  x: number;
  y: number;
  hw: number;
  h: number;
}

/** The tags placed: vessels lying close (alongside at the quay, a crew boat at a vessel) have theirs stacked, each over
 *  any lower one it would cover. */
function stack(placed: Placed[]): void {
  placed.sort((a, b) => b.y - a.y);

  for (const [i, t] of placed.entries()) {
    for (const o of placed.slice(0, i))
      if (Math.abs(t.x - o.x) < t.hw + o.hw + 2 && t.y > o.y - o.h - 2 && t.y - t.h < o.y + 2) t.y = o.y - o.h - 2;

    t.el.style.transform = `translate(${t.x.toFixed(1)}px, ${t.y.toFixed(1)}px) translate(-50%, -100%)`;
  }
}

export function makeTags(hud: Hud): Tags {
  const { ctx } = hud;
  const root = mount(hud.root, 'div', 'tags');
  const tags = new Map<string, HTMLElement & { _h?: string }>();
  const labels: (HTMLElement & { _h?: string })[] = [];
  root.addEventListener('click', (e) => {
    const t = closest(e, '[data-sp]');

    if (t) ctx.app.select(dataOf(t, 'sp'));
  });
  root.addEventListener('dblclick', (e) => {
    const t = closest(e, '[data-sp]');

    if (t) ctx.app.lookAt(t.dataset.sp);
  });

  // is a HUD y (before the zoom) under the board, where it covers the sea?
  const behindBoard = (y: number): boolean => {
    const board = document.getElementById('board');

    return !!board && !board.classList.contains('hidden') && y > board.getBoundingClientRect().top / hud.k;
  };

  // screen position (HUD px, before the zoom) of a world point, or null behind the camera / off screen
  const screen = (x: number, y: number, z: number) => {
    const p = ctx.camera.project(x, y, z);

    return p && { x: p.x / hud.k, y: p.y / hud.k };
  };

  const self: Tags = {
    on: true,
    update() {
      const g = ctx.game(),
        cam = ctx.camera,
        onChart = cam.mode === 'chart',
        dist = cam.reach;

      const show = self.on && !ctx.app.lens.under;
      const seen = new Set<string>();
      // (placed after: a tag that would lie over another is stacked above it)
      const placed: Placed[] = [];

      if (show)
        for (const c of crews(g)) {
          if (!inPlay(g, c)) continue;
          const a = vesselOf(g, c);

          const h =
            (c.role === 'wtiv' || c.role === 'tpj'
              ? (a.jack ?? 0) > 0.5
                ? 70
                : 45
              : c.role === 'sscv'
                ? 70
                : c.role === 'ctv'
                  ? 14
                  : 34) * (onChart ? 2.2 : 1); // (the chart's tokens are bigger)

          const p = screen(a.pos.x, h, a.pos.z);

          if (!p) continue;
          seen.add(c.id);

          const s = crewStatus(g, c),
            cp = cam.position,
            d = Math.hypot(cp.x - a.pos.x, cp.z - a.pos.z, cp.y);

          const lod = onChart
            ? cam.chartWidth < 16000
              ? 'mid'
              : 'far'
            : d < 4500
              ? 'near'
              : d < 10000
                ? 'mid'
                : 'far';

          let el = tags.get(c.id);

          if (!el) {
            el = document.createElement('div');
            el.dataset.sp = c.id;
            root.appendChild(el);
            tags.set(c.id, el);
          }

          const mine = c.manual ? '◆ ' : '',
            name = nameOf(g, c);

          let view: View = nothing,
            key = '',
            cls = `tag ${lod === 'near' ? '' : lod} ${s.chip === 'call' ? 'call' : ''} ${ctx.app.sel === c.id ? 'sel' : ''}`;

          if (lod === 'far') cls += ` ${s.chip === 'call' ? 'wait' : s.chip}`;
          else {
            const verb = s.chip === 'call' ? `call: ${taskName(g, c)}` : shortAct(s.act),
              pct = lod === 'near' && s.prog != null ? Math.round(s.prog * 100) : null;

            key = `${mine}|${name}|${lod}|${verb}|${pct}`;
            view = html`${mine}<b>${name}</b>${lod === 'near' ? ` · ${verb}` : nothing}${pct != null ? html`<span class="p" style="--v:${pct}%"></span>` : nothing}`;
          }

          // (drawn only when what it says changed: there is one a vessel, each frame)
          if (el._h !== key) {
            draw(el, view);
            el._h = key;
          }

          if (el.className !== cls) el.className = cls;
          // (kept inside the window, and hidden where the board covers the sea rather than sliced by it)

          const hw = el.offsetWidth / 2,
            tx = Math.max(hw + 4, Math.min(innerWidth / hud.k - hw - 4, p.x)),
            ty = Math.max(el.offsetHeight + 4, p.y),
            under = behindBoard(p.y);

          el.style.visibility = under ? 'hidden' : '';
          placed.push({ el, x: tx, y: ty, hw, h: el.offsetHeight });
          el.title = `${name}: ${s.act}`;
        }

      stack(placed);

      for (const [id, el] of tags)
        if (!seen.has(id)) {
          el.remove();
          tags.delete(id);
        }

      siteLabels(show && dist < (onChart ? 12000 : 9000));
    },
  };

  // Labels on the sea where they matter.
  function siteLabels(show: boolean): void {
    // (each where it belongs on the sea: its site, or what carries it)
    const out: { at: P2; key: string; view: View }[] = [];

    if (show) {
      const g = ctx.game(),
        fiv = crewByRole(g, 'fiv'),
        ns = fiv?.task?.site ? site(g, fiv.task.site) : undefined;

      if (ns && ns.found === 0) {
        const curtain = hoseAt(g, ns.id)?.rings.every((r) => r.laid >= 1) ? '' : ' · curtain first';

        out.push({ at: ns, key: `pile|${ns.name}|${curtain}`, view: html`${ns.name} · <b>next pile</b>${curtain}` });
      }

      const at = crewByRole(g, 'sscv'),
        js = at?.task?.site ? site(g, at.task.site) : undefined;

      if (js?.jkt && !js.jkt.grouted) {
        const step = js.jkt.set ? `pin piles ${js.jkt.legs} of 4` : 'barge tow',
          t = tow(g),
          barge = towVessel(g);

        // (the jacket still on its barge out on the map: the label rides with it)
        const riding =
          !js.jkt.set && t.cargo > 0 && t.piece?.site === js.id && t.piece.kind === 'jacket' && !barge.hidden;

        out.push({
          at: riding ? barge.pos : js,
          key: `jacket|${js.name}|${step}`,
          view: html`${js.name} · <b>jacket</b> · ${step}`,
        });
      }

      const faults = g.store.resource(FAULTS);

      for (const s of turbineSites(g)) {
        const f = s.fault ? faults.find((x) => x.id === s.fault) : undefined;

        // (in operations a turbine also stops for the price, which needs no tag, and for a team's work)
        if (s.fault) {
          const kind = f?.kind ?? 'fault';

          out.push({ at: s, key: `fault|${s.name}|${kind}`, view: html`${s.name} · <b>${kind}</b>` });
        } else if (s.stopped === 'work')
          out.push({ at: s, key: `work|${s.name}`, view: html`${s.name} · <b>a team at work</b>` });
        else if (s.stopped && s.stopped !== 'price')
          out.push({ at: s, key: `stop|${s.name}`, view: html`${s.name} stopped for the lifts` });
        else if (s.build && s.found >= 1 && s.scour < 1 && s.hole > 0.3) {
          const hole = Math.round(s.hole * 100);

          out.push({ at: s, key: `hole|${s.name}|${hole}`, view: html`${s.name} · scour hole ${hole}%` });
        }
      }
    }

    while (labels.length < out.length) labels.push(mount(root, 'div', '', 'lbl'));
    labels.forEach((d, i) => {
      const o = out[i];
      const p = o && screen(o.at.x, 0, o.at.z + 40);
      d.style.display = p ? '' : 'none';

      if (!o || !p) return;

      if (d._h !== o.key) {
        draw(d, o.view);
        d._h = o.key;
      }

      // (kept inside the window, and hidden behind the board, as the vessels' tags are)
      const x = Math.max(4, Math.min(innerWidth / hud.k - d.offsetWidth - 4, p.x - 30));

      d.style.visibility = behindBoard(p.y) ? 'hidden' : '';
      d.style.transform = `translate(${x.toFixed(1)}px, ${(p.y + 6).toFixed(1)}px)`;
    });
  }

  return self;
}
