// The goals' "Why?" (click a goal on the ribbon): the cost and its ledger, the farm or the export system, the quay
// and where everything comes from, wildlife, the consent, the whole farm's progress.
import {
  allCables,
  books,
  burnRate,
  crewByRole,
  crews,
  exportCables,
  exportLive,
  exportSteps,
  nextDelivery,
  opsNow,
  reportCard,
  summary,
  totalCost,
  turbineSites,
  vesselOf,
  when,
} from '../../queries';
import { FARM, WIND } from '../../../../libs/maritime/components';
import type { Site } from '../../../../libs/maritime/components';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { eur, mount } from '../../../../present/ui/dom';
import { draw, html, nothing, type View } from '../../../../present/ui/kit';
import { nameOf } from '../status';
import { COSTS } from './opsreport';
import { found, lookup } from '../../../../kernel';
import { SHORE } from '../../components';

const LEDGER = {
  dayRates: 'Day rates',
  fuel: 'Fuel',
  dues: 'Port dues',
  mitigation: 'Mitigation',
  rock: 'Scour rock',
  guard: 'Guard vessels',
  damage: 'Damage and repairs',
  checks: 'Design checks',
} satisfies Record<string, string>;

export function makeWhy(hud: Hud): Panel & { open(k?: string): void } {
  const { ctx } = hud;
  const el = mount(hud.root, 'div', 'why', 'paper pop hidden');

  function view(k: string): View {
    const g = ctx.game(),
      B = books(g),
      S = summary(g),
      sites = turbineSites(g);

    const R = g.content.rules;

    if (k === 'cost')
      return html`<h3>Cost so far · ${eur(totalCost(g))}</h3><small>The score: build the whole farm at the least cost (no revenue, no budget yet).</small><table style="width:100%;font-size:12px;margin-top:6px"><tbody>${Object.entries(
        B.ledger,
      )
        .filter(([, v]) => v > 0)
        .map(
          ([k2, v]) => html`<tr><td>${lookup(LEDGER, k2) ?? k2}</td><td style="text-align:right">${eur(v)}</td></tr>`,
        )}</tbody></table>
        <small>Now ${eur(burnRate(g))} a day: ${crews(g)
          .filter((c) => c.onHire)
          .map((c) => `${nameOf(g, c)} ${eur(c.dayRate)}`)
          .join(', ')}</small>`;

    if (k === 'farm') {
      const E = S.energy,
        F = g.store.resource(FARM),
        sh = g.store.resource(SHORE);

      return exportLive(g)
        ? html`<h3>The farm</h3>${(F.new ?? 0).toFixed(0)} MW from ${sites.filter((s) => s.run).length} of ${sites.filter((s) => s.live).length} commissioned turbines; the wind ${g.store.resource(WIND).from}° at ${g.windNow().hub.toFixed(1)} m/s at hub height. Wake loss ${(F.loss * 100).toFixed(1)}% (the K lens).<br>
          Exported so far: ${(E.new / 1000).toFixed(2)} GWh. Lost to faults ${E.lostFaults.toFixed(0)} MWh, to safety stops ${E.lostStops.toFixed(0)} MWh. Availability ${(E.availability * 100).toFixed(1)}%.<br><small>Reported in MWh, not money . Energised from shore ${B.exportLiveT == null ? '' : when(g, B.exportLiveT)}.</small>`
        : html`<h3>The export system</h3><small>No turbine can be commissioned until the farm can export: the landfall, the two substations and the cable between, energised from shore.</small>
          ${exportSteps(g).map((e) => html`<div>${e.done ? html`<span class="ok">✓</span>` : '·'} ${e.label}</div>`)}
          <small>Export cable: ${exportCables(g)
            .map((e) => `${Math.round(e.laid * 100)}%`)
            .join(' and ')} laid · HDD ${Math.round(sh.hdd * 100)}% · joint bay ${Math.round(sh.tjb * 100)}%</small>`;
    }

    if (k === 'quay') {
      const nd = nextDelivery(g),
        bg = crewByRole(g, 'barge');

      let back = '';

      if (bg?.away) {
        const st = bg.plan[bg.i];
        back = `; away loading, back ${when(g, vesselOf(g, bg).hidden && st ? g.t + Math.max(0, st.hours - bg.progress) : g.t)}`;
      }

      return html`<h3>The quay and where everything comes from</h3>Nothing was ready at the start: <b>${B.stock} monopiles</b> and <b>${B.sets} turbine sets</b> are on the quay now.
        <ul style="margin:4px 0;padding-left:16px">
        <li><b>Turbine sets</b> (a tower, a nacelle with its hub, three blades): built by the turbine maker and shipped to this quay, the marshalling port, four at a time: ${B.supplied.sets} of ${B.need.sets} delivered${nd ? `, the next ${nd.sets} ${when(g, nd.t)}` : ''}. Sea Giant loads them here.</li>
        <li><b>Monopiles</b>: rolled at the fabricator up the coast; Carrier fetches three a trip (${B.supplied.piles} of ${B.need.piles} so far${back}). Anvil loads them here.</li>
        <li><b>Transition pieces</b>: from the TP yard to the east, off the map. Heron loads four there and takes them straight out to the piles: they never come through this quay.</li>
        <li><b>Jackets and topsides</b> (the OSS, the RCS, the two deep sites): from the fabrication yard, one piece a trip on Atlas's barge, Shire.</li>
        <li><b>Cable</b>: the array cable on Spindle's carousel, loaded here; the export cable comes with Lodestar from the cable factory, both lengths aboard. <b>Rock</b>: Rockfall's quarry.</li>
        <li><b>Fuel, stores and crews</b>: bunkered and changed here on a port call, or brought out by the crew boats (every two weeks).</li></ul>`;
    }

    if (k === 'wildlife') {
      const rows = g.marine
        .census()
        .map(
          (c) =>
            html`<tr><td>${c.label}</td><td>${c.n}</td><td>${c.disturbed}</td><td>${c.tts}</td><td>${c.pts}</td></tr>`,
        );

      return html`<h3>Wildlife</h3><table style="width:100%;font-size:11.5px"><tr><td></td><td>seen</td><td>fleeing</td><td>TTS</td><td>PTS</td></tr>${rows}</table><small>Animal-hours displaced: ${S.wildlife.displacedAnimalH}. TTS: temporary hearing loss; PTS: permanent (a breach for a marine mammal).</small>`;
    }

    if (k === 'consent')
      return html`<h3>The consent</h3><ol style="margin:4px 0;padding-left:18px"><li>The watch: 500 m clear for 30 min; observers by day in Beaufort 4 or less, PAM otherwise.</li><li>Noise at 750 m under ${R.consent.noise_cap_db} dB SEL (a curtain needed).</li><li>No permanent hearing injury to a marine mammal.</li><li>One hammer at a time.</li></ol>
        ${B.consent.breaches.length ? B.consent.breaches.map((b) => html`<div class="no">${when(g, b.t)}: ${b.why}</div>`) : html`<span class="ok">Kept so far.</span>`}<br><small>A breach stops piling for ${R.consent.breach_stop_h} h and costs Harmony.</small>`;

    if (k === 'power') {
      const n = (f: (s: Site) => boolean) => sites.filter(f).length,
        arr = allCables(g).filter((c) => !c.export),
        cab = (st: string) => arr.filter((c) => c.state === st).length,
        N = sites.length;

      return html`<h3>The whole farm · ${N} turbines</h3><table style="width:100%;font-size:12px">
        <tr><td>Foundations in (${n((s) => !!s.jacket)} on jackets)</td><td class="n">${n((s) => s.found >= 1 || !!s.jkt?.set)} / ${N}</td></tr>
        <tr><td>Transition pieces on</td><td class="n">${n((s) => s.found >= 2)} / ${N}</td></tr>
        <tr><td>Scour rock placed</td><td class="n">${n((s) => s.scour >= 1)} / ${N}</td></tr>
        <tr><td>Array cables laid · buried</td><td class="n">${cab('laid') + cab('buried')} · ${cab('buried')} / ${N}</td></tr>
        <tr><td>Turbines installed</td><td class="n">${n((s) => (s.stage ?? 0) >= 6)} / ${N}</td></tr>
        <tr><td>Commissioned and exporting</td><td class="n">${n((s) => !!s.live)} / ${N}</td></tr></table>
        <small>The chain at each site: curtain → pile → rock and TP → cable laid → buried → turbine → commissioned (once the export system is live).</small>`;
    }

    if (k.startsWith('ops')) return opsWhy(k);

    return nothing;
  }

  /** The goals while operating. */
  function opsWhy(k: string): View {
    const g = ctx.game(),
      N = opsNow(g),
      R = reportCard(g),
      OP = g.content.operations,
      w = g.windNow();

    if (k === 'opsOutput')
      return html`<h3>Output · ${N.mw.toFixed(0)} MW of ${N.ratedMW}</h3>The wind ${g.store.resource(WIND).from}° at ${w.hub.toFixed(1)} m/s at hub height (${g.scenario.turbine?.hub ?? 150} m); the turbines reach rated (${g.scenario.turbine?.rated ?? 15} MW) at ~10.6 m/s and park above 25. Their wakes take ${(N.wakeLoss * 100).toFixed(1)}% now (the K lens).<br>
        So far: ${(
          found(
            R.waterfall.find((s) => s.key === 'exported'),
            'the energy exported',
          ).mwh / 1000
        ).toFixed(
          1,
        )} GWh sold, a capacity factor of ${(R.capacityFactor * 100).toFixed(0)}%. ${(OP.electrical_loss * 100).toFixed(1)}% is lost between the turbines and the grid.`;

    if (k === 'opsTurbines')
      return html`<h3>Turbines · ${N.running} of ${N.turbines} running</h3>${N.faulted ? `${N.faulted} down with a fault, losing ${eur(N.lostPerHour)} an hour at the strike.` : 'None down with a fault.'} Five classes of fault: <b>a trip</b> (the desk resets it from shore, four times in five), and work orders for a team: <b>a repair inside</b> (the wind under 20 m/s), <b>outside</b> (12 m/s, by day), <b>a small replacement</b> with the turbine's own crane (10 m/s), and <b>a large one</b>, a jack-up's job. Some minors let the turbine run until a team comes.<br>
        The Ops desk (left) plans each boat's run by its standing orders: the turbines losing most first, every order on a turbine in one visit, a crew boat in Hs 1.5 m (1.2 at night), Beacon's gangway in Hs 3 m. In winter a fault can wait days for the sea.<br>
        <small>Rates after Carroll 2016, Walgern 2025 and SPARTA, ×1.5 in Year 1 (infant mortality). Hover the farm strip for each turbine.</small>`;

    if (k === 'opsPrice')
      return html`<h3>Price · €${N.price.toFixed(0)}/MWh</h3>The GB market's price this hour, fitted to Elexon's 2024-25 data: dearer on winter evenings, cheaper in a windy, sunny weekend's afternoon. ${OP.contract.name.includes('PPA') ? html`<b>The corporate PPA</b>` : html`<b>The contract for difference</b> (${OP.contract.name})`} pays the farm <b>€${OP.contract.strike_eur}/MWh</b> whatever the price, <b>except in an hour it is below zero</b>, when it pays nothing: the farm stops then (the desk's standing order), and stopping costs nothing.<br>
        So far: ${R.negativeHours.toFixed(0)} h below zero, in ${R.negativeRuns} runs. <small>The day-ahead auction publishes tomorrow's prices at 11:00 UTC (the price strip).</small>`;

    if (k === 'opsAvail')
      return html`<h3>Availability · ${(R.availability.time * 100).toFixed(1)}%</h3><table style="width:100%;font-size:12px">
        <tr><td>Time-based: the turbine-hours not lost to a fault</td><td class="n">${(R.availability.time * 100).toFixed(2)}%</td></tr>
        <tr><td>Energy-based: the energy the stops cost, against what the farm could make</td><td class="n">${(R.availability.energy * 100).toFixed(2)}%</td></tr>
        <tr><td>Market-based: what the stops cost in money (nothing below zero)</td><td class="n">${(R.availability.market * 100).toFixed(2)}%</td></tr></table>
        <small>UK farms reach 92-95% energy-based (SPARTA). The gaps between the three are the score of good timing.</small>`;

    return html`<h3>Revenue and O&amp;M · net ${eur(R.net)}</h3>The score is the net operating income: ${eur(R.revenue)} of revenue less ${eur(R.cost)} of O&amp;M so far (${eur(R.perMW)}/MW a year at this rate).
      <table style="width:100%;font-size:12px;margin-top:4px"><tbody>${Object.entries(R.costs)
        .sort((a, b) => b[1] - a[1])
        .map(
          ([k2, v]) => html`<tr><td>${lookup(COSTS, k2) ?? k2}</td><td class="n">${eur(v)}</td></tr>`,
        )}</tbody></table><small>R: the report card.</small>`;
  }

  let shown = '';

  return {
    open(k = 'cost') {
      const was = !el.classList.contains('hidden');
      draw(el, view(k));

      // another goal while it is open: switch to it (the same one again closes it)
      if (was && shown !== k) {
        shown = k;

        return;
      }

      shown = k;
      hud.toggle('why');
    },
  };
}
