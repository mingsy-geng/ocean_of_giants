// The operations report card: at the year's end, or any time
// with R. Availability three ways (did the turbines work; did they work when the wind blew; did they work when the
// hours were worth something), the energy waterfall from the wind's potential to what was sold, the faults' losses by
// class and by where the work stood, the money (net operating income, the score), month by month, what each of
// the O&M fleet did, what the Ops desk did (its resets, runs and bundling; the teams called back or left out; the
// mornings), and what the monitoring caught and how long jobs waited for parts.
import './opsreport.css';
import { MONTHS, reportCard, type ReportCard } from '../../queries';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { closest, eur, mount } from '../../../../present/ui/dom';
import { draw, html, nothing, svg, type View } from '../../../../present/ui/kit';
import { lookup } from '../../../../kernel';

/** What pays the farm, in a word: the CfD (the map's, or the one won at FID) or a corporate PPA. */
export const payer = (name: string): string => (name.includes('PPA') ? 'the PPA' : 'the CfD');

import { stretch } from '../../operate/books';

export { stretch };

export const COSTS = {
  vessels: 'Vessels: charters, fuel, port dues',
  technicians: 'Technicians',
  transmission: 'Transmission (TNUoS)',
  insurance: 'Insurance',
  control: 'Control room and management',
  parts: 'Parts and consumables',
  port: 'O&M base and warehouse',
  rent: 'Seabed rent (2% of revenue)',
  jackup: 'The jack-up: mobilisation and days',
  monitoring: 'Condition monitoring',
  spares: 'Spares on the shelf (their keep)',
  contractors: 'Summer contractors',
  warranty: 'Warranty penalties (services missed)',
  cables: 'Array cables: repairs, the survey, rock',
  safety: 'Incidents: the investigations',
  lds: 'The OEM’s damages (paid to us)',
} satisfies Record<string, string>;

const gwh = (mwh: number) => `${(mwh / 1000).toFixed(mwh >= 1e5 ? 0 : 1)} GWh`;

const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;

function waterfall(R: ReportCard): View {
  const W = 560,
    L = 150,
    rowH = 22,
    top = R.waterfall[0].mwh || 1,
    // (room to the right of the longest bar for its label: the gross's GWh and euros)
    x = (v: number) => L + ((W - L - 150) * v) / top;

  let level = 0;

  const rows = R.waterfall.map((s, i) => {
    const y = 4 + i * rowH,
      total = s.key === 'gross' || s.key === 'exported';

    const a = total ? 0 : level + s.mwh,
      b = total ? s.mwh : level;

    if (!total) level += s.mwh;
    else level = s.mwh;

    const value = s.eur == null ? '' : s.eur === 0 ? '€0' : eur(Math.abs(s.eur));

    return svg`<g><title>${s.why}</title><text x="${L - 6}" y="${y + 14}" text-anchor="end" class="lab">${s.label}</text>
      <rect x="${x(Math.min(a, b)).toFixed(1)}" y="${y + 3}" width="${Math.max(1, Math.abs(x(b) - x(a))).toFixed(1)}" height="${rowH - 7}" class="${total ? 'total' : s.key}"/>
      <text x="${(x(Math.max(a, b)) + 5).toFixed(1)}" y="${y + 14}" class="val">${total ? '' : '−'}${gwh(Math.abs(s.mwh))}${value ? ` · ${value}` : ''}</text></g>`;
  });

  return html`<svg viewBox="0 0 ${W} ${4 + R.waterfall.length * rowH}" class="fall">${rows}</svg>`;
}

/** The faults' losses, by a key: MWh and what they cost, the largest first. */
function lossTable(rows: ReportCard['lostByClass']): View {
  const all = rows.reduce((a, r) => a + r.eur, 0) || 1;

  return html`<table><tbody>${[...rows]
    .filter((r) => r.mwh > 0)
    .sort((a, b) => b.eur - a.eur)
    .map(
      (r) =>
        html`<tr><td>${r.label}</td><td class="n">${gwh(r.mwh)}</td><td class="n">${eur(r.eur)}</td><td><span class="bar"><i class="w" style="width:${(100 * r.eur) / all}%"></i></span></td></tr>`,
    )}</tbody></table>`;
}

/** What the desk did. */
function deskLines(R: ReportCard): View {
  const S = R.desk,
    opened = (k: string) => S.opened[k] ?? 0;

  return html`<ul class="desk">
    <li><b>${S.trips}</b> trips, <b>${S.resetsOk}</b> reset from shore (${S.trips ? Math.round((100 * S.resetsOk) / S.trips) : 0}%); ${S.toTeam} needed a team${S.blind || S.blindDamage ? `; ${S.blind} reset blind, ${S.blindDamage} of them did damage` : ''}</li>
    <li><b>${opened('inside') + opened('outside') + opened('small')}</b> work orders for a team (${opened('inside')} inside, ${opened('outside')} outside, ${opened('small')} small replacements); <b>${opened('large')}</b> large, for the jack-up (${S.jackups} booking${S.jackups === 1 ? '' : 's'}, ${S.jackupDays.toFixed(0)} days, ${eur(S.jackupCost)})</li>
    <li><b>${S.runs}</b> runs out, <b>${S.drops}</b> teams put on turbines (${R.transfersPerTurbineYear.toFixed(0)} a turbine a year${R.summerWinter > 0 ? `; the summer half ${R.summerWinter.toFixed(1)}× the winter's` : ''}), ${S.bundled} orders done on another's visit</li>
    <li><b>${S.recalls}</b> teams called back as the sea rose; ${S.rescues} fetched by Beacon instead; <b>${S.overnight}</b> left on a turbine while the boats went in (${S.strandedH.toFixed(0)} team-hours past the boat's limit)</li>
    <li>${S.minorsStopped} minors stopped their turbine while they waited</li>
    <li>Mornings: <b>${S.daysYou}</b> planned by you, ${S.daysDesk} by the desk; the storyteller ${R.story}</li></ul>`;
}

/** The summer: the service, the blades, the contractors, the birds. */
function summerLines(R: ReportCard): View {
  const S = R.season,
    W = R.waterfall,
    lost = (k: string) => -(W.find((x) => x.key === k)?.mwh ?? 0);

  return html`<ul class="desk">
    <li>The annual service: <b>${S.serviced}</b> of ${S.turbines} turbines${S.missed ? html`, <b class="no">${S.missed} missed</b> (${eur(S.penalties)})` : nothing}</li>
    <li>The blades: ${S.inspected} inspected by drone, ${S.repaired} repaired; erosion cost ${gwh(lost('erosion'))}${S.safeHours ? `; erosion-safe mode slowed the rotors ${S.safeHours.toFixed(0)} h` : ''}</li>
    <li>Contractors: ${S.contractorDays.toFixed(0)} days, ${eur(S.contractorCost)}</li>
    <li>Migration nights: ${S.birdNights} (${S.birdHours.toFixed(0)} h idle, ${gwh(lost('birds'))})</li></ul>`;
}

/** What the monitoring caught, and the parts' waits. */
function wearLines(R: ReportCard): View {
  const W = R.wear;

  return html`<ul class="desk">
    <li><b>${W.failures}</b> worn parts failed: <b>${W.right}</b> warnings right, <b>${W.false}</b> false, <b>${W.missed}</b> failures missed</li>
    <li>${W.inspections} inspected, ${W.exchanges} exchanged before failing; ${W.secondary} failures did secondary damage</li>
    <li>Large jobs waited ${W.partWaitDays.toFixed(0)} days for parts; ${W.kitWaits} small jobs waited for a kit</li></ul>`;
}

/** The crises: the cables, the export, the sky, the maker. */
function crisisLines(R: ReportCard): View {
  const C = R.crises,
    lost = (k: string) => -(R.waterfall.find((x) => x.key === k)?.mwh ?? 0);

  return html`<ul class="desk">
    <li>Array cables: <b>${C.cableFaults}</b> faults (${gwh(C.cableMWh)}${C.jointsLost ? `; ${C.jointsLost} joint${C.jointsLost > 1 ? 's' : ''} lost to the sea` : ''}), ${eur(C.repairCost)}${C.surveyed ? `; ${C.surveyed} surveyed, ${C.rocked} rocked (${eur(C.surveyCost + C.rockCost)})` : ''}</li>
    <li>The export: ${C.exportFaults} circuit fault${C.exportFaults === 1 ? '' : 's'}, ${C.transformerFaults} transformer${C.transformerFaults === 1 ? '' : 's'}; short ${gwh(lost('grid'))} (${eur(C.gridEur)})</li>
    <li>Lightning: <b>${C.strikes}</b> strikes, ${C.strikeDamage} damaged a blade${C.worse ? `, ${C.worse} grew into an exchange` : ''}</li>
    <li>Storms: ${C.storms} called; Beacon ${(C.shelterH / 24).toFixed(0)} days in port, ${C.roughH.toFixed(0)} h ridden out</li>
    <li>The serial defect: ${C.serialDefective + C.serialExchanged ? `${C.serialDefective} blades strengthened, ${C.serialExchanged} exchanged by the OEM` : 'none'}</li></ul>`;
}

/** The safety log: near misses by kind, the incidents; and the charters. */
function safetyLines(R: ReportCard): View {
  const Z = R.safety,
    inc = Z.incidents.map((x) => `${x.site} (${x.kind})`).join(', ');

  const charters = R.charters.rows
    .map((r) => `${r.name} ${r.days.toFixed(0)} days (${eur(r.days * r.dayRate)})`)
    .join(' · ');

  return html`<ul class="desk">
    <li>Near misses: <b>${Z.near}</b> (${Z.by.transfer} at a transfer near the limit, ${Z.by.late} a late pick-up, ${Z.by.rough} after a rough crossing, ${Z.by.ladder} on a fouled ladder) of ${Z.risky} risky moments</li>
    <li>Incidents: <b class="${Z.incidents.length ? 'no' : ''}">${Z.incidents.length}</b>${inc ? `: ${inc}` : ''}${Z.cost ? ` · ${eur(Z.cost)}` : ''}</li>
    <li>${Z.rough} teams crossed in a rough sea; ${Z.cleaned} ladders cleaned, ${Z.fouled} of ${Z.ladders} fouled now</li>
    <li>Charters: ${charters}</li></ul>`;
}

/** The warranty card: the OEM's count against its guarantee, and the end of the warranty previewed. */
function warranty(R: ReportCard, span: string): View {
  const W = R.crises.warranty,
    best = W.options.reduce((a, o) => (o.net < a.net ? o : a));

  const rows = W.options.map(
    (o) =>
      html`<tr class=${o === best ? 'best' : nothing}><td>${o.label}<br><small>${o.guarantee}</small></td><td class="n">${eur(o.fee)}</td><td class="n">${o.lds ? `−${eur(o.lds)}` : '–'}</td><td class="n"><b>${eur(o.net)}</b></td></tr>`,
  );

  return html`<div class="wcard"><div><small>The OEM’s availability (its count)</small><b class="${W.tba < W.warranted ? 'no' : ''}">${pct(W.tba, 2)}</b><span>warranted ${pct(W.warranted, 0)} · ${W.downH.toFixed(0)} turbine-hours counted against it; ${W.reliefH.toFixed(0)} excused as relief (a fault waiting in a sea past the contract’s), ${W.excludedH.toFixed(0)} excluded (the serial defect, lightning)</span></div>
    <div><small>Damages due to us</small><b>${eur(W.lds)}</b><span>of a cap of ${eur(W.cap)} (a share of the fee, ${eur(W.fee)} this ${span}). The cables, the export, the price and the birds are ours.</span></div></div>
    <table class="warranty"><tr><th>After year 5</th><th>fee</th><th>damages</th><th>net</th></tr>${rows}</table>
    <small>This year’s turbines and weather, priced each way. In-house carries no guarantee: every stop is yours.</small>`;
}

export interface OpsReport extends Panel {
  show(): void;
}

export function makeOpsReport(hud: Hud): OpsReport {
  const { ctx } = hud;
  const el = mount(hud.root, 'div', 'opsReport', 'paper modal hidden');

  el.addEventListener('click', (e) => {
    if (closest(e, '[data-close]')) el.classList.add('hidden');

    if (closest(e, '[data-again]')) ctx.app.restart(ctx.app.seed + 1, 3, true, 'operate');
  });

  return {
    close() {
      if (el.classList.contains('hidden')) return false;
      el.classList.add('hidden');

      return true;
    },
    show() {
      hud.clearPops(); // (on top of any pop-up)

      const g = ctx.game(),
        R = reportCard(g);

      const months = R.months.map(
        (m) =>
          html`<tr><td>${MONTHS[m.month - 1]}</td><td class="n">${gwh(m.exportedMWh)}</td><td class="n">${pct(m.capacityFactor, 0)}</td><td class="n">${eur(m.revenue)}</td><td class="n">${eur(m.costs)}</td><td class="n">${pct(m.availability)}</td><td class="n">${eur(m.lostFaultsEur)}</td><td class="n">${m.negativeH.toFixed(0)} h</td><td class="n">${m.meanHs.toFixed(1)} m</td><td class="n">${pct(m.ctv, 0)} · ${pct(m.sov, 0)}</td></tr>`,
      );

      const fleet = R.fleet.map((f) => {
        const all = f.work + f.transit + f.waiting + f.idle || 1;

        return html`<tr><td>${f.name}</td><td class="n">${(f.work / 24).toFixed(0)} d</td><td class="n">${(f.transit / 24).toFixed(0)} d</td><td class="n">${(f.waiting / 24).toFixed(0)} d</td><td class="n">${(f.idle / 24).toFixed(0)} d</td><td><span class="bar"><i class="w" style="width:${(100 * f.work) / all}%"></i><i class="t" style="width:${(100 * f.transit) / all}%"></i><i class="q" style="width:${(100 * f.waiting) / all}%"></i></span></td></tr>`;
      });

      const costs = Object.entries(R.costs)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => html`<tr><td>${lookup(COSTS, k) ?? k}</td><td class="n">${eur(v)}</td></tr>`);

      const span = stretch(g.scenario.id);

      draw(
        el,
        html`<h2>${R.done ? `The ${span}’s report card` : `The ${span} so far`} <small>${R.from} to ${R.to} · ${R.days.toFixed(0)} days · ${R.ratedMW} MW</small></h2>
      <div class="avail">
        <div><small>Time-based availability</small><b>${pct(R.availability.time, 2)}</b><span>Did the turbines work? Turbine-hours not lost to a fault.</span></div>
        <div><small>Energy-based (production)</small><b>${pct(R.availability.energy, 2)}</b><span>Did they work when the wind blew? The energy the stops cost, against what the farm could make.</span></div>
        <div><small>Market-based</small><b>${pct(R.availability.market, 2)}</b><span>Did they work when the hours were worth something? A stop below zero costs nothing.</span></div>
        <div class="net"><small>Net operating income (the score)</small><b>${eur(R.net)}</b><span>${eur(R.revenue)} of revenue less ${eur(R.cost)} of O&amp;M: ${eur(R.perMW)}/MW a year, €${R.perMWh.toFixed(1)}/MWh.</span></div>
      </div>
      <div class="cols"><div><h3>From the wind to the grid</h3>${waterfall(R)}
        <small>Capacity factor ${pct(R.capacityFactor)} · ${R.faults} faults · the price below zero for ${R.negativeHours.toFixed(0)} h in ${R.negativeRuns} runs · ${R.cutoutHours.toFixed(0)} h above cut-out. Hover a bar for what it is.</small></div>
        <div><h3>The money</h3><table><tr><td><b>Revenue</b> (${payer(g.content.operations.contract.name).slice(4)} at €${g.content.operations.contract.strike_eur}/MWh)</td><td class="n"><b>${eur(R.revenue)}</b></td></tr>${costs}<tr><td><b>O&amp;M in all</b></td><td class="n"><b>${eur(R.cost)}</b></td></tr></table>
        <h3>The fleet</h3><table class="fleet"><tr><th></th><th>work</th><th>under way</th><th>waiting</th><th>idle</th><th></th></tr>${fleet}</table>
        <small>Waiting: with a job, held by the sea or the night.</small></div></div>
      <div class="cols"><div><h3>What the faults cost, by class</h3>${lossTable(R.lostByClass)}
        <h3>…and where the work stood</h3>${lossTable(R.lostByStage)}</div>
        <div><h3>The Ops desk</h3>${deskLines(R)}<h3>Wear and warning</h3>${wearLines(R)}${span === 'winter' ? nothing : html`<h3>The summer</h3>${summerLines(R)}`}</div></div>
      <div class="cols"><div><h3>The crises</h3>${crisisLines(R)}<h3>Safety and the charters</h3>${safetyLines(R)}</div>
        <div><h3>The warranty card</h3>${warranty(R, span)}</div></div>
      <h3>Month by month</h3><table class="months"><tr><th></th><th>sold</th><th>CF</th><th>revenue</th><th>O&amp;M</th><th>available</th><th>faults cost</th><th>price &lt; 0</th><th>mean Hs</th><th>CTV · SOV hours</th></tr>${months}</table>
      <div class="btns"><button data-close="1">Back to the sea</button>${R.done ? html`<button data-again="1" class="on">Another ${span} (new weather)</button>` : nothing}</div>`,
      );
      el.classList.remove('hidden');
    },
  };
}
