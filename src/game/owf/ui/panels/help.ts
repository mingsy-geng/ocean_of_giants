// Help (H; shown at the start, with the farm's size and Continue) and the report card at the end of the campaign.
import type { Summary } from '../../queries';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { closest, eur, mount, go } from '../../../../present/ui/dom';
import { draw, html, icon, join, nothing, type View } from '../../../../present/ui/kit';
import { lookup } from '../../../../kernel';
import type { ContractDef, ScenarioDef } from '../../content';
import { modsTail, toMenu } from '../address';

/** The start card for a year of operations, its summer campaign, or its first winter. */
/** Which contract pays: the reference farm's AR7 CfD, or the farm's own from FID (handoff.ts names it). */
function contractWords(c: ContractDef): string {
  return c.name === 'CfD (AR7)'
    ? 'a CfD, AR7’s £91.20 in 2024 prices'
    : c.name === 'a corporate PPA'
      ? 'a corporate PPA, signed at FID'
      : c.name.includes('floor')
        ? 'no CfD yet: the 3D check runs on the design’s strike floor'
        : 'your CfD, won in the round before FID';
}

/** `cont`: the Continue button (the autosave), or nothing. */
/** A way to play as the start card shows it (the registered ways: the app's `owf.modes` and any a mod adds). */
interface WayText {
  id: string;
  label: string;
  blurb: string;
  keys: View | string;
}

function operateCard(
  first: boolean,
  sc: ScenarioDef,
  contract: ContractDef,
  cont: View,
  ways: readonly WayText[],
): View {
  const operate = ways.find((w) => w.id === 'operate') ?? { id: 'operate', label: 'Operate', blurb: '', keys: '' };

  const id = sc.id,
    own = sc.farm.layout === 'custom' && sc.turbine,
    farm = own
      ? html`<b>${sc.farm.custom?.sites.length ?? 0} turbines of ${sc.turbine?.rated ?? 15} MW</b> (${sc.turbine?.name ?? ''}), the farm you built`
      : html`<b>36 turbines of 15 MW</b>`;

  // (a pack's farm in a season too: develop-check-summer)
  const summer = id.endsWith('summer'),
    winter = id.endsWith('winter');

  const which = html`<p class="modes">${join(
    (
      [
        ['year', 'The full year, from 1 October', !summer && !winter],
        ['winter', 'The first winter, 1 October to 1 April', winter],
        ['summer', 'The summer campaign, 1 April to 30 September', summer],
      ] as const
    ).map(([k, label, on]) => html`<button data-season="${k}" class="${on ? 'on' : ''}">${label}</button>`),
    ' ',
  )}</p>`;

  const intro = summer
    ? 'Run its summer: every turbine’s annual service by 30 September, the blades, the contractors, with the winter’s backlog still open.'
    : winter
      ? 'Get it through its first winter: the windows rare, the days short, the output high, the faults of a new farm, and the storms.'
      : html`Run it for a year. <b>The full year</b> brings its crises: a cable, the export, the OEM’s bulletin.`;

  return html`<h2>${summer ? 'The summer campaign' : winter ? 'The first winter' : 'The full year'}</h2>
      <p>The farm is built: ${farm}, 60 km off north Cornwall, exporting from <b>06:00 on ${summer ? '1 April' : '1 October'}</b>. ${intro} <b>The score is money</b>: revenue less the cost of running it (net operating income).</p>${first ? which : nothing}
      <ul><li><b>The contract</b> (${contractWords(contract)}) pays <b>€${contract.strike_eur.toFixed(contract.strike_eur % 1 ? 2 : 0)} for every MWh</b>, and <b>nothing in an hour the price is below zero</b>. So a turbine down in a gale loses ~€${(Math.round(((own ? (sc.turbine?.rated ?? 15) : 15) * contract.strike_eur) / 100) * 100).toLocaleString('en-GB')} an hour, one down on a calm afternoon almost nothing, and the farm stops by itself when the price goes negative: stopping then is free.</li>
      <li><b>The sea sets the windows.</b> The weather is a year off Cornwall, fitted to 20 years of ERA5: a crew boat (Hs 1.5 m) gets a full day's window on <b>1 day in 8 in January and 3 in 5 in July</b>; Beacon's gangway (Hs 3 m) on about half the winter's days.</li>
      <li><b>Turbines fault</b>, in five classes: a trip the desk resets from shore, and work orders for a team (a repair inside or outside, a small replacement with the turbine's crane, a large one for the jack-up), each with its wind limit. <b>The Ops desk</b> (left) plans the boats' runs by <b>your standing orders</b>: how many resets before a team, repeat trips, bundling the minors, stopping below zero. Each shows what it did. In winter the faults wait for the sea.</li>
      <li><b>The morning plan</b> (06:00): the clock stops at a morning worth your plan, with the desk's proposal for each boat. Put a turbine on another boat, keep one for tomorrow, hold a boat in port, set how close to her limit she works; then sign it (<kbd>Enter</kbd>). A quiet morning the desk plans for you (tick <i>stop every morning</i> to see them all). It opens with yesterday's handover. A storyteller spaces the faults (the desk's <i>Storyteller</i> order).</li>
      <li><b>Wear and warning</b>: the drivetrain's parts wear with the wind. <b>Condition monitoring</b> warns months ahead (or misses, or cries wolf, by its sensitivity); the Ops desk's <b>Health</b> page lets you inspect, plan the exchange, derate or watch. <b>Stores</b>: when the jack-up <b>Osprey</b> is booked (at once, or a batch), and the spares on the shelf; without a part a large job waits for it.</li>
      <li><b>The summer</b> (<kbd>S</kbd>, the season board): <b>the annual service</b> (the warranty's: every turbine by 30 September; its start, order and whether it waits for cheap hours are yours), <b>the blades</b> (rain erodes their edges; drones see how far from June; a repair needs a calm, dry, warm day: 15 °C is a summer's), <b>contractors</b> to book (cheaper early) and the <b>migration nights</b> the biologist calls, when the farm idles and stop-work is free.</li>
      <li><b>Crises</b>: an <b>array cable</b> fails and takes its string off (the record from the build says which: left exposed, laid rough, repaired); the repair is a chain (locate, a spread, Spindle's joint in a window), and the season board's <b>survey</b> finds the shallow ones to rock. <b>The export</b> (a circuit, a transformer) caps the farm. <b>Lightning</b> strikes in heavy rain; <b>storms</b> send Beacon in (or she rides them out); the OEM's <b>bulletin</b> after a blade fails has every turbine inspected. The desk's orders say how to meet each. The report card's <b>warranty card</b> counts the OEM's availability, its damages, and prices the end of the warranty.</li>
      <li><b>The fleet</b>: Swift and Tern are ours; on the season board (S) charter <b>Beacon</b> (€40k a day, Hs 3 m, a month's notice) and <b>Petrel</b>, a SWATH crew boat (€7k a day, Hs 2 m, two weeks'), each for the winter, the summer or both. Sixty km out, an Atlantic winter without Beacon is hard.</li>
      <li><b>Safety</b>: the captains never pass their limits, but near the limit, picking up late as the sea rises, after a rough crossing or on a weed-fouled ladder, there are <b>near misses</b>, and the crew chief says so. A run of them brings an <b>incident</b>. The desk's orders: a <b>margin</b> on transfers, and <b>clean the ladders</b>.</li>
      <li><b>The Control Room</b> (bottom): the farm strip, 72 h of access, 48 h of prices (the day-ahead auction's to tomorrow from 11:00), and the books. <b>R</b> opens the report card: availability three ways, the energy waterfall, the money, month by month.</li></ul>
      <p><b>${operate.label}.</b> <small>${operate.blurb}</small>${
        first
          ? html` <small>Other ways to play build the farm: ${join(
              ways.flatMap((w) =>
                w.id === 'operate' ? [] : [html`<button data-mode="${w.id}" title="${w.blurb}">${w.label}</button>`],
              ),
              ' ',
            )}</small>`
          : nothing
      }</p>
      <p>${operate.keys}</p>
      <div class="cta"><button data-menu style="margin-right:auto" title="${first ? '' : 'The game is saved as you leave (the autosave)'}">${icon('main-menu')} Main menu</button>${cont}<button data-start="1" class="on">${first ? (summer ? 'Start the summer' : winter ? 'Start the winter' : 'Start the year') : 'Back to the sea'}</button></div>`;
}

export function makeHelp(hud: Hud): Panel & {
  open(first?: boolean): void;
  readonly shown: boolean;
  /** Open as the start card (its button starts the clock), not as help in the middle of a game. */
  readonly first: boolean;
  hide(): void;
} {
  const app = hud.ctx.app;
  const el = mount(hud.root, 'div', 'help', 'paper modal');
  let first = true;
  el.addEventListener('click', (e) => {
    const r = closest(e, '[data-rings]');

    if (r && Number(r.dataset.rings) !== app.rings) {
      app.restart(app.seed, Number(r.dataset.rings), false);

      return;
    }

    // operating: the year, or its summer (another scenario: the game starts again)
    const season = closest(e, '[data-season]')?.dataset.season;

    if (season) {
      const q = new URLSearchParams(location.search);
      q.set('mode', 'operate');
      q.set('season', season);
      go(`?${q}`);

      return;
    }

    const m = app.ways().find((w) => w.id === closest(e, '[data-mode]')?.dataset.mode)?.id;

    if (m && m !== app.mode) {
      if (app.chooseMode(m)) panel.open(true);
      else app.restart(app.seed, app.rings, false, m);

      return;
    }

    // the early phases: the Chart Room (another app: the page changes)
    if (closest(e, '[data-develop]')) {
      go(`?mode=develop${modsTail()}`);

      return;
    }

    // the main menu (another app: the page changes)
    if (closest(e, '[data-menu]')) {
      toMenu();

      return;
    }

    if (closest(e, '[data-start]')) {
      el.classList.add('hidden');

      // (help in the middle of a game closes as it was: a paused game stays paused)
      if (first) app.start();
    }

    if (closest(e, '[data-continue]')) app.loadGame('auto');
  });

  const panel = {
    get shown() {
      return !el.classList.contains('hidden');
    },
    get first() {
      return first;
    },
    hide() {
      el.classList.add('hidden');
    },
    open(asStart = false) {
      first = asStart;
      el.classList.remove('hidden');

      const R = app.rings,
        sizes = [
          [1, 6],
          [2, 18],
          [3, 36],
        ],
        auto = first ? app.slotInfo('auto') : null;

      if (app.mode === 'operate') {
        draw(
          el,
          operateCard(
            first,
            hud.ctx.game().scenario,
            hud.ctx.game().content.operations.contract,
            auto
              ? html`<button data-continue="1" title="Load the autosave">Continue the saved game: ${auto.clock}${auto.revenue === undefined ? `, ${auto.live}/${auto.sites} live` : `, ${eur(auto.revenue)} earned`}</button>`
              : nothing,
            app.ways(),
          ),
        );

        return;
      }

      const sc = hud.ctx.game().scenario,
        ways = app.ways(),
        way = ways.find((w) => w.id === app.mode) ?? ways[0] ?? { id: app.mode, label: app.mode, blurb: '', keys: '' };

      draw(
        el,
        html`<h2>${sc.turbine ? 'Your farm, from FID' : 'The whole farm'}</h2>${packNote(sc)}
      <p>Build an offshore wind farm from bare seabed to power, <b>at the least cost</b>. Nothing is installed and nothing is ready: the monopiles come by barge, the turbines by the maker's ships. Every vessel's day rate runs from the day she's on hire until she's done, working or waiting.</p>
      <ul><li><b>The export system first:</b> the landfall crew drills under the beach; Atlas sets the substations (OSS and RCS); Lodestar pulls the export cable ashore on a high tide and lays it out to them; Beacon's teams hook them up. No turbine exports until it is energised from shore.</li>
      <li><b>The chain at each site:</b> curtain → pile → scour rock and TP → cable laid → buried → turbine → commissioned. Two deep sites get jackets, set and pinned by Atlas.</li>
      <li>${
        app.mode === 'fleet'
          ? html`<b>Every vessel is yours</b> (◆) but the Ops desk's crew boats: each waits for your GO, and <b>a call does not hold the clock</b>: it waits as an alert while her day rate runs. Sea Giant and Anvil wait off hire until you mobilise them on their card; the others are called up when their work is near. A storm call takes its defaults three hours out if you leave it.`
          : html`<b>Your vessels</b> (Sea Giant and Anvil, ◆) wait off hire until you mobilise them on their card: bring them on when their work is near. Your calls: GO or Wait on the forecast; a call holds the clock. The contractors are called up when their work is near and go by themselves at 70%.`
      }${app.mode === 'watch' ? html` <b>In the Watch</b> every vessel but the Ops desk's is yours, and you answer her calls ahead of time: your watch plan is her standing order for those 12 hours.` : nothing}${app.mode === 'command' ? html` <b>The desk</b> (left) gives each of yours a standing order and shows the calm windows ahead; a call shows what waiting costs; a storm is watched after you answer it, and logged when it has passed.` : nothing}</li>
      <li><b>Night and weather slow work</b> before they stop it. Lifts abort in a gust; cable work and the hammer pause. <b>The consent:</b> the watch, a noise cap at 750 m, no permanent injury to a marine mammal, one hammer at a time.</li>
      <li><b>Clocks:</b> a bare pile scours; an unburied cable can be snagged. A storm call comes once per storm. Turbines already turning can fault: the Ops desk sends a crew boat.</li></ul>
      ${first ? html`<p><button data-develop>The Chart Room: from the seabed to FID</button></p>` : nothing}
      ${
        first
          ? html`<p class="modes">Way to play: ${join(
              ways.map(
                (w) =>
                  html`<button data-mode="${w.id}" class="${app.mode === w.id ? 'on' : ''}" title="${w.blurb}">${w.label}</button>`,
              ),
              ' ',
            )}<br><small>${way.blurb}</small></p>`
          : html`<p><b>${way.label}.</b> <small>${way.blurb}</small></p>`
      }
      ${
        first && hud.ctx.game().scenario.farm.layout !== 'custom'
          ? html`<p>Farm size: ${join(
              sizes.map(
                ([r, n]) =>
                  html`<button data-rings="${r}" class="${R === r ? 'on' : ''}">${n} turbines${r === 3 ? ' (the whole farm)' : ''}</button>`,
              ),
              ' ',
            )}<br><small>The whole farm takes a season: three to five months of game time.</small></p>`
          : nothing
      }
      <p>${way.keys}</p>
      <div class="cta"><button data-menu style="margin-right:auto" title="${first ? '' : 'The game is saved as you leave (the autosave)'}">${icon('main-menu')} Main menu</button>${first && auto ? html`<button data-continue="1" title="Load the autosave">Continue the saved game: ${auto.clock}, ${auto.live}/${auto.sites} live</button>` : nothing}<button data-start="1" class="on">${first ? 'Start the campaign' : 'Back to the sea'}</button></div>`,
      );
    },
  };

  panel.open(true);

  return panel;
}

/** What the Chart Room's build pack brings to the campaign: the turbine, the ground, the consent's conditions. */
function packNote(sc: ScenarioDef): View {
  const T = sc.turbine,
    C = sc.consent;

  if (!T) return nothing;

  const sites = sc.farm.custom?.sites ?? [],
    blind = sites.filter((x) => !x.surveyed && x.ground && x.ground !== 'sand').length;

  return html`<p class="pack"><b>Your design:</b> ${sites.length} × ${T.name} (${T.rated} MW, ${T.D} m rotor, hub ${T.hub} m), your strings, your jackets. <b>The ground</b> sets each pile's drive${blind ? `; ${blind} stand on harder ground no CPT has seen, where a pile may refuse` : ''}. The campaign opens on 1 May of Year ${sc.contract?.installYear ?? '?'}, Sea Giant's booked summer: past September her charter runs on at a premium. ${sc.contract?.epci ? html`<b>An EPCI wrap:</b> no interfaces to manage, and every day rate carries its margin.` : html`<b>Multi-contract:</b> cheaper, but each foundation is handed over to the next package before the turbine and the cables can start.`}${sc.exportRoute ? ` The export cable follows your route (${sc.exportRoute.km.toFixed(0)} km).` : ''}${C?.conditions.length ? html` <b>The consent's conditions:</b> ${C.conditions.join('; ')}.` : nothing}</p>`;
}

const LEDGER = {
  dayRates: 'Day rates',
  fuel: 'Fuel',
  dues: 'Port dues',
  mitigation: 'Mitigation packages',
  rock: 'Scour rock',
  guard: 'Guard vessels',
  damage: 'Damage and repairs',
  checks: 'Design checks',
} satisfies Record<string, string>;

/** Where the built farm runs: the same farm (the player's pack, or the pre-designed one) in its year of
 *  operations, or the reference farm's year. */
export function operateHref(): string {
  const q = new URLSearchParams(location.search),
    out = new URLSearchParams({ mode: 'operate' });

  if (q.has('pack')) {
    out.set('pack', 'check');
    out.set('built', '1'); // (not the 3D check: the farm, built)
  }

  const farm = q.get('farm');

  if (farm && q.has('pack')) out.set('farm', farm);

  return `?${out}${modsTail()}`;
}

/** The report's way on to operations: the farm just built, or (a smaller campaign of the reference farm) the whole
 *  farm, which is the one the year of operations runs. */
function operateButton(rings: number): View {
  const whole = rings < 3 && !new URLSearchParams(location.search).has('pack');

  return whole
    ? html`<button data-operate="1" class="on" title="The year of operations runs the whole reference farm (36 turbines), not the smaller one built here">Operate the whole farm ▶</button>`
    : html`<button data-operate="1" class="on" title="The year of operations, on the farm you just built">Operate this farm ▶</button>`;
}

export function makeReport(hud: Hud): Panel & { show(S: Summary): void } {
  const app = hud.ctx.app;
  const el = mount(hud.root, 'div', 'report', 'paper modal hidden');
  el.addEventListener('click', (e) => {
    if (closest(e, '[data-again]')) app.restart(app.seed + 1);

    if (closest(e, '[data-close]')) el.classList.add('hidden');

    // the farm is built: run it
    if (closest(e, '[data-operate]')) go(operateHref());

    if (closest(e, '[data-menu]')) toMenu();
  });

  return {
    show(S) {
      hud.clearPops(); // (on top of any pop-up)
      const bySp = Object.values(S.bySpread).sort((a, b) => b.cost - a.cost);

      const harm =
        Object.entries(S.wildlife.harm)
          .map(([k, v]) => `${k}: TTS ${v.tts}, PTS ${v.pts}`)
          .join(' · ') || 'no hearing injuries';

      draw(
        el,
        html`<h2>${S.done ? `The farm is complete: ${S.target} turbines exporting` : 'The campaign so far'}</h2>
      <div class="cols"><div><small>Total cost (the score)</small><div class="big">${eur(S.cost)}</div>
        <table><tbody>${Object.entries(S.ledger)
          .filter(([, v]) => v > 0)
          .map(
            ([k, v]) => html`<tr><td>${lookup(LEDGER, k) ?? k}</td><td class="n">${eur(v)}</td></tr>`,
          )}</tbody></table>
        <h3 style="margin-top:8px">By vessel</h3><table><tbody>${bySp.map((s) => html`<tr><td>${s.name}${s.manual ? ' ◆' : ''}</td><td class="n">${eur(s.cost)}</td><td class="n"><small>WOW ${s.wow} h</small></td></tr>`)}</tbody></table></div>
      <div><table><tr><td>Days</td><td class="n">${S.days.toFixed(1)}</td></tr><tr><td>Export system live · First Power</td><td class="n">${S.exportLiveDay ? `Day ${S.exportLiveDay.toFixed(1)}` : '—'} · ${S.firstPowerDay ? `Day ${S.firstPowerDay.toFixed(1)}` : '—'}</td></tr>
        <tr><td>Waiting on weather (all)</td><td class="n">${Math.round(S.wow)} h</td></tr><tr><td>Idle in good weather (yours)</td><td class="n">${Math.round(S.idleGood)} h</td></tr>
        <tr><td>Aborts · pauses</td><td class="n">${S.aborts} · ${S.holds}</td></tr><tr><td>Hours lost to night · weather</td><td class="n">${Math.round(S.lostNight)} · ${Math.round(S.lostWx)}</td></tr>
        <tr><td>Your GO calls (mean confidence)</td><td class="n">${S.gos} (${S.meanGoConfidence == null ? '—' : `${Math.round(S.meanGoConfidence * 100)}%`})</td></tr>
        <tr><td>Blades damaged · cables damaged</td><td class="n">${S.damages} · ${S.cablesDamaged}</td></tr><tr><td>Storm calls</td><td class="n">${S.storms}</td></tr>
        <tr><td>Consent breaches</td><td class="n">${S.breaches}</td></tr><tr><td>Faults on the turning turbines (fixed)</td><td class="n">${S.faults} (${S.faultsFixed})</td></tr>
        <tr><td>Energy exported during the build</td><td class="n">${(S.energy.new / 1000).toFixed(1)} GWh</td></tr>
        <tr><td>Lost to faults · stops</td><td class="n">${S.energy.lostFaults.toFixed(0)} · ${S.energy.lostStops.toFixed(0)} MWh</td></tr><tr><td>Availability (commissioned turbines)</td><td class="n">${(S.energy.availability * 100).toFixed(1)}%</td></tr>
        <tr><td>Wildlife</td><td class="n"><small>${harm} · ${S.wildlife.displacedAnimalH} animal-hours displaced</small></td></tr></table></div></div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button data-menu style="margin-right:auto">${icon('main-menu')} Main menu</button><button data-close="1">Look around</button><button data-again="1" class="${S.done ? '' : 'on'}">Play again (new weather)</button>${S.done ? operateButton(app.rings) : nothing}</div>`,
      );
      el.classList.remove('hidden');
    },
  };
}
