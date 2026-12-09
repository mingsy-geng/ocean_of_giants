// The lens legend (above the board): what each lens draws, and the chart's colours when the camera is on the chart.
import { SITE_COLORS, CABLE_COLORS } from '../../content';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { mount } from '../../../../present/ui/dom';
import { draw, html, type View } from '../../../../present/ui/kit';

/** The panels a way to play stands on the left above the board, where the legend would go: it goes beside them. */
const BESIDE = '#desk, #opsDesk';

export function makeLegend(hud: Hud): Panel {
  const { ctx } = hud;
  const el = mount(hud.root, 'div', 'legend', 'paper hidden');
  let key = '';
  const it = (t: string, style: string): View => html`<div class="li"><i style="${style}"></i><span>${t}</span></div>`;

  return {
    update() {
      const L = ctx.app.lens,
        secs: [string, string, View[]][] = [];

      if (L.under)
        secs.push([
          'Underwater lens',
          '',
          [
            it('the seabed as surveyed; unsurveyed ground in fog', 'border-top:3px dotted var(--x-22343a)'),
            it('cables: laid orange · buried cream · live gold', 'border-top:2px dashed var(--x-e0a030)'),
            it('scour rock round each pile', 'height:8px;background:var(--x-8a8478)'),
            it('habitats: seagrass, kelp, growth on the foundations', 'height:8px;background:var(--good)'),
            it('animals: hover for the species and what it hears', 'border-top:2px solid var(--bad)'),
          ],
        ]);

      if (L.wake && !L.under) {
        const one = ctx.view.selectedSite,
          sheet: View[] = ctx.view.wakePrefs.sheet
            ? [
                it(
                  'at hub height, the wind deficit: none to deep',
                  'height:10px;background:linear-gradient(90deg,var(--x-bfe3df),var(--x-24386e))',
                ),
                it(
                  'streaks drift at the local wind speed; slow streaks are waked air',
                  'border-top:2px solid var(--x-e8f2f2)',
                ),
              ]
            : [];

        secs.push([
          'Wake lens',
          one ? '· one turbine' : '· every turbine',
          [
            it('each turbine’s wake in 3D (Shift+K: smoke or flow)', 'border-top:3px solid var(--x-e8f2f2)'),
            it('a stopped rotor: the wind streaming past its still blades', 'border-top:2px dashed var(--x-e8f2f2)'),
            it(
              one ? 'click open water for every wake again' : 'click a turbine: its SCADA reading, its wake alone',
              '',
            ),
            ...sheet,
            it('the farm’s wake loss is in the ribbon', ''),
          ],
        ]);
      }

      if (L.noise)
        secs.push([
          'Noise lens',
          L.under ? '· underwater' : '',
          [
            it('bubble curtain rings, air on', 'border-top:2px solid var(--x-9fb8bc)'),
            it('observers’ 500 m zone (while they watch)', 'border-top:2px dashed var(--x-9fb8bc)'),
            it('porpoises disturbed (the zone shrinks with the curtain)', 'border-top:2px dashed var(--warn)'),
            it('an animal group fleeing · hover for what it hears', 'border-top:2px solid var(--bad)'),
          ],
        ]);

      if (L.survey)
        secs.push([
          'Survey lens',
          '',
          [
            it('surveyed: the true seabed', 'height:8px;background:var(--x-4f9aa0)'),
            it('not surveyed: the chart under fog', 'border-top:3px dotted var(--x-22343a)'),
            it('drag a box on the sea: Sounder surveys it (her day rate while she works)', ''),
          ],
        ]);

      if (ctx.camera.mode === 'chart') {
        const st = ['future', 'monopile', 'tp', 'building', 'installed', 'live'] as const,
          w = 100 / st.length;

        secs.unshift([
          'Chart',
          '· sites and cables',
          [
            it(
              'sites: planned · pile in · TP on · turbine going up · installed · live',
              `width:60px;height:9px;background:linear-gradient(90deg,${st.map((k, i) => `var(--${SITE_COLORS[k]}) ${i * w}% ${(i + 1) * w}%`).join(',')});border:1px solid color-mix(in srgb, var(--ink) 20%, transparent)`,
            ),
            it('cable planned, not yet laid', `border-top:2px solid var(--x-d8ccb6)`),
            it('cable laid, exposed on the seabed', `height:5px;background:var(--${CABLE_COLORS.laid})`),
            it(
              'cable buried (by the trencher, or ploughed in as laid)',
              `height:5px;background:var(--${CABLE_COLORS.buried})`,
            ),
            it('cable live, carrying power', `height:5px;background:var(--${CABLE_COLORS.live})`),
            it('cable damaged', `height:5px;background:var(--${CABLE_COLORS.damaged})`),
            it(
              'an end pulled in (to its J-tube, or ashore)',
              'width:9px;height:9px;flex:none;background:var(--ink);border-radius:1px',
            ),
          ],
        ]);
      }

      const k = `${secs.map((s) => s[0]).join()}:${ctx.view.wakePrefs.sheet}:${ctx.view.selectedSite}`;
      el.classList.toggle('hidden', !secs.length);
      const board = hud.get('board');
      const boardH = !board || board.folded() ? 62 : board.el.offsetHeight || 302;
      el.style.bottom = `${boardH + 19}px`;

      // beside the desk on the left above the board (the command desk, the Ops desk), not over it
      const desk = [...hud.root.querySelectorAll<HTMLElement>(BESIDE)].find(
        (d) => d.offsetParent !== null && !d.classList.contains('hidden'),
      );

      el.style.left = desk ? `${desk.offsetLeft + desk.offsetWidth + 10}px` : '';

      if (k === key) return;
      key = k;
      draw(
        el,
        html`${secs.map(
          ([t, sub, items]) =>
            html`<div><h3>${t} <small style="font-family:var(--font-display);color:var(--x-8a6a1a)">${sub}</small></h3>${items}</div>`,
        )}`,
      );
    },
  };
}
