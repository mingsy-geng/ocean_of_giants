// The storm call: one call for the fleet, who goes in to port and who rides it out; it holds the clock.
// In the command desk and the fleet: the forecast's band on the peak and each vessel's chance of a sea past her
// limit (a storm called at 3.0 m can come at 4.44 m, and without these nothing in the call would show it); a revised call
// says so. In the fleet it doesn't hold the clock: it docks at the side and takes its defaults three hours out.
import { books, crewOf, stormOutlook, survivalHs, vesselOf, when } from '../../queries';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { mount } from '../../../../present/ui/dom';
import { button, draw, html, key as keyCap, nothing, pill, segmented } from '../../../../present/ui/kit';
import { nameOf, roleOf } from '../status';

export function makeStorm(hud: Hud): Panel {
  const { ctx } = hud;
  const el = mount(hud.root, 'div', 'storm', 'paper modal hidden');
  let key = '';

  return {
    update() {
      const g = ctx.game(),
        call = books(g).stormCall;

      if (!call) {
        el.classList.add('hidden');

        return;
      }

      el.classList.remove('hidden');

      const mode = ctx.app.mode,
        // (the outlook, shown in every way but classic, moves with the forecast: by the hour)
        k = `${JSON.stringify(call.choices)}|${mode === 'classic' ? '' : Math.floor(g.t)}`;

      el.classList.toggle('docked', mode === 'fleet');
      el.classList.toggle('modal', mode !== 'fleet');

      if (k === key) return;
      key = k;
      const O = mode === 'classic' ? null : stormOutlook(g, call);

      const rows = Object.entries(call.choices).map(([id, c]) => {
        const crew = crewOf(g, id),
          a = vesselOf(g, crew),
          where = a.alongside ? 'alongside' : a.stationary ? 'jacked up' : a.anchor ? 'at anchor' : 'at sea';

        const surv = survivalHs(g, crew),
          ex = O?.exceed[id];

        const ride = a.stationary ? 'stay jacked up' : crew.standby === 'anchor' ? 'ride at anchor' : 'ride out on DP';

        const choose = (choice: 'in' | 'ride'): void => {
          ctx.dispatch('setStormChoice', { crew: id, choice });
          key = '';
        };

        return html`<tr>
          <td><b>${nameOf(g, crew)}</b> <small>${roleOf(g, crew)}</small></td>
          <td>
            <small
              >${where} · survives Hs
              ${surv}${
                ex
                  ? html` ·
                    ${pill(`${Math.round(ex.p * 100)}% past it`, ex.p >= 0.2 ? 'no' : ex.p >= 0.05 ? 'mid' : 'ok')}`
                  : nothing
              }</small
            >
          </td>
          <td>
            ${segmented(
              [
                { id: 'in', label: 'In to port' },
                { id: 'ride', label: ride },
              ] as const,
              c,
              choose,
            )}
          </td>
        </tr>`;
      });

      const band = O
        ? html`<div class="band">
            Forecast peak: Hs ${O.peak.p50.toFixed(1)} m,
            <b>likely ${O.peak.p10.toFixed(1)} to ${O.peak.p90.toFixed(1)} m</b> (10th to 90th
            percentile)${
              mode === 'fleet'
                ? ` · defaults taken ${when(g, Math.max(g.t, call.start - 3))} (I in · O ride for the selection, G to confirm)`
                : nothing
            }
          </div>`
        : nothing;

      // the kit's renderer: every value escaped, only what changed redrawn
      draw(
        el,
        html`<h2>${call.revised ? 'Storm revised' : 'Storm coming'}</h2>
          <div>
            Hs <b>${call.peak.toFixed(1)} m</b> from <b>${when(g, call.start)}</b> to <b>${when(g, call.end)}</b>. Who
            goes in?
          </div>
          ${band}
          <small
            >Going in costs the transit both ways and the time sheltering; riding it out risks damage, and an anchor can
            drag. A jack-up standing on her legs rides it out but can't jack in Hs over 2 m. The defaults are by
            class.</small
          >
          <table>
            ${rows}
          </table>
          <div style="display:flex;gap:8px;justify-content:flex-end">
            ${button({ label: html`Confirm ${keyCap('G')}`, on: true, click: () => ctx.app.answerStorm() })}
          </div>`,
      );
    },
  };
}
