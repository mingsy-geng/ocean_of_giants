// The ribbon (top): the brand and the clock; the goals (power, the export system or the farm's output, the quay,
// wildlife, the consent, the cost so far); the time controls with the held hatch; save, settings, sound, help.
// Operating, the clock is the calendar's and the goals are the farm's output, its turbines, the price, the
// availability and the money.
import './ribbon.css';
import {
  books,
  burnRate,
  clock,
  exportLive,
  exportSteps,
  nextDelivery,
  opsNow,
  totalCost,
  turbineSites,
  when,
} from '../../queries';
import { FARM, MARINE_BOOKS } from '../../../../libs/maritime/components';
import type { Hud, Panel } from '../../../../present/ui/hud';
import { byId, closest, eur, eurHour, mount, setText, word } from '../../../../present/ui/dom';
import { draw, html, icon, type View } from '../../../../present/ui/kit';
import { nameOf } from '../status';
import { payer } from './opsreport';
import { calendarOf } from '../../../../libs/maritime/env/calendar';
import { found } from '../../../../kernel';

const ROSE = html`<svg viewBox="-16 -16 32 32"><circle r="14" fill="none" stroke="var(--ink)" stroke-width="2"/><path d="M0 -13 L3 0 L0 13 L-3 0Z" fill="var(--ink)"/><path d="M-13 0 L0 -3 L13 0 L0 3Z" fill="var(--sepia)"/></svg>`;

const BUILD_GOALS = html`
      <div class="goal" data-why="power"><small>Power</small><b id="gPower">0 / 36</b><span class="glyphs" id="glyphs"></span></div>
      <div class="goal" data-why="farm"><small id="gFarmT">Export system</small><b id="gFarm"></b> <small id="gFarm2"></small></div>
      <div class="goal" data-why="quay"><small id="gQuayT">Quay</small><b id="gQuay"></b> <small id="gQuay2"></small></div>
      <div class="goal" data-why="wildlife"><small>Wildlife</small><b id="gWild" class="ok">0 hurt</b> <small id="gWild2"></small></div>
      <div class="goal" data-why="consent"><small>Consent</small><b id="gConsent" class="ok">✓ kept</b></div>
      <div class="goal" data-why="cost"><small id="gCostT">Cost so far</small><b id="gCost">€0</b><small id="gCost2"></small></div>`;

/** Operating: the farm's output and turbines, the price, availability, the money. */
const OPS_GOALS = html`
      <div class="goal" data-why="opsOutput"><small>Output</small><b id="oOut">0 MW</b> <small id="oOut2"></small></div>
      <div class="goal" data-why="opsTurbines"><small>Turbines</small><b id="oTurb"></b> <small id="oTurb2"></small></div>
      <div class="goal" data-why="opsPrice"><small>Price</small><b id="oPrice"></b> <small id="oPrice2"></small></div>
      <div class="goal" data-why="opsAvail"><small>Availability</small><b id="oAvail"></b> <small>time-based</small></div>
      <div class="goal" data-why="opsMoney"><small>Revenue · O&amp;M</small><b id="oRev"></b> <small id="oRev2"></small></div>`;

const shell = (operate: boolean): View => html`
    <div class="brand" title="Ocean of Giants">${ROSE}<div><b>Ocean of Giants</b><small>v1.0</small></div></div>
    <i class="sep"></i>
    <div class="clock"><b id="clk">Day 1 · 06:00</b><small id="clk2"></small></div>
    <i class="sep"></i>
    <div class="goals">${operate ? OPS_GOALS : BUILD_GOALS}
    </div>
    <div class="time">
      <span class="tempo" id="tempo"></span>
      <button class="round big" id="playBtn" data-act="play" title="Play or pause (Space)"></button>
      <span class="pills" id="speeds"></span>
      <span class="switch" id="mode"><span data-mode="real" class="on">Real time</span><span data-mode="turn">Turns</span></span>
      <button class="day hidden" data-act="day" title="Advance one day (Space, in Turns)">+1 day</button>
    </div>
    <i class="sep"></i>
    <button class="round" data-act="saves" title="Save and load (Ctrl+S: quick save)">${icon('saves')}</button>
    <button class="round" data-act="settings" title="Settings">${icon('settings')}</button>
    <button class="round" data-act="sound" title="Sound (M mutes)">${icon('sound')}</button>
    <button class="round" data-act="help" title="Help (H)">${icon('help')}</button>`;

/** "07:42": an hour of the day. */
const hhmm = (h: number) =>
  `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;

export function makeRibbon(hud: Hud): Panel {
  const { ctx } = hud,
    time = ctx.time,
    operate = ctx.app.mode === 'operate';

  const el = mount(hud.root, 'header', 'ribbon', 'paper');

  draw(el, shell(operate));
  draw(byId('playBtn'), icon('play'));
  draw(
    byId('speeds'),
    html`${time.speedLabels.map(
      (l, i) => html`<button data-speed="${i}" title="${time.speeds[i]} game h per second">${l}</button>`,
    )}`,
  );
  el.addEventListener('click', (e) => {
    const act = closest(e, '[data-act]')?.dataset.act;

    if (act === 'play') time.togglePause();
    else if (act === 'day') time.request(24);
    else if (act === 'settings' || act === 'saves' || act === 'sound' || act === 'help')
      hud.get(act === 'sound' ? 'audioMenu' : act)?.open();
    const sp = closest(e, '[data-speed]');

    if (sp) time.setSpeed(Number(sp.dataset.speed));
    const md = closest(e, '[data-mode]');

    const mode = word(md?.dataset.mode, ['real', 'turn'] as const);

    if (mode) time.setMode(mode);
    const why = closest(e, '[data-why]');

    if (why) hud.get('why')?.open(why.dataset.why);
  });
  const glyphs = document.getElementById('glyphs');

  /** The build's goals. */
  function buildGoals(): void {
    const g = ctx.game(),
      c = clock(g),
      B = books(g);

    setText('clk', `Day ${c.day} · ${c.hh}:${c.mm}`);
    setText(
      'clk2',
      `${ctx.view.night > 0.5 ? '☾ sunrise 04:36' : '☀ sunset 21:42'} · day ${Math.floor(g.t / 24) + 1} of the build`,
    );

    const sites = turbineSites(g),
      built = sites.filter((s) => s.build),
      live = built.filter((s) => s.live).length;

    setText('gPower', `${live} / ${built.length}`);
    glyphs?.classList.toggle('many', built.length > 12);

    if (glyphs)
      draw(
        glyphs,
        html`${built.map((s) => {
          const st = s.stage ?? 0,
            k = s.live ? 5 : st >= 6 ? 4 : st > 0 ? 3 : s.found >= 2 ? 2 : s.found >= 1 || s.jkt?.set ? 1 : 0;

          return html`<i class="s${k}" title="${s.name}"></i>`;
        })}`,
      );

    const F = g.store.resource(FARM),
      running = sites.filter((s) => s.live),
      avail = running.length ? running.filter((s) => s.run).length / running.length : 1;

    if (exportLive(g)) {
      // the farm turning: its output, its wake loss
      setText('gFarmT', F.loss >= 0.0005 ? `Farm · wake −${(F.loss * 100).toFixed(1)}%` : 'Farm · no wake yet');
      setText('gFarm', `${(F.new ?? 0).toFixed(0)} MW`);
      setText('gFarm2', `${Math.round(avail * 100)}% avail.`);
    } else {
      // until then: the export system's steps
      const x = exportSteps(g),
        done = x.filter((e) => e.done).length;

      setText('gFarmT', 'Export system');
      setText('gFarm', `${done} / ${x.length}`);
      setText('gFarm2', x.find((e) => !e.done)?.label ?? '');
    }

    const nd = nextDelivery(g);
    setText('gQuay', `${B.stock} piles · ${B.sets} sets`);
    setText('gQuay2', nd ? `ship ${when(g, nd.t)}` : 'all delivered');

    let hurt = 0,
      fleeing = 0;

    for (const v of Object.values(g.store.resource(MARINE_BOOKS).harm)) hurt += v.tts + v.pts;

    for (const m of g.marine.groups()) if (m.fear && g.content.species[m.sp]?.kind !== 'reef') fleeing++;
    setText('gWild', `${hurt} hurt`);
    byId('gWild').className = hurt ? 'warn' : 'ok';
    setText('gWild2', `${fleeing} fleeing`);

    const br = B.consent.breaches.length,
      stop = g.t < B.consent.stopUntil;

    setText('gConsent', br ? `✗ ${br} breach${br > 1 ? 'es' : ''}${stop ? ' · stop' : ''}` : '✓ kept');
    byId('gConsent').className = br ? 'no' : 'ok';
    setText('gCost', eur(totalCost(g)));
    setText('gCost2', ` · ${eur(burnRate(g))} a day`);
  }

  /** The goals while operating. */
  function opsGoals(): void {
    const g = ctx.game(),
      N = opsNow(g),
      d = calendarOf(g).date(g.t);

    setText('clk', `${N.date} · ${hhmm(d.hour)}`);
    setText('clk2', `☀ ${hhmm(N.sunrise)}–${hhmm(N.sunset)} · day ${N.day} of ${N.days}`);
    setText('oOut', `${N.mw.toFixed(0)} MW`);
    setText(
      'oOut2',
      `of ${N.ratedMW} · ${N.mw > 0.05 * N.ratedMW ? (N.wakeLoss >= 0.0005 ? `wake −${(N.wakeLoss * 100).toFixed(1)}%` : 'no wake yet') : 'a light wind'}`,
    );
    setText('oTurb', `${N.running} / ${N.turbines}`);
    setText(
      'oTurb2',
      N.curtailed
        ? 'stopped: price < 0'
        : N.faulted
          ? `${N.faulted} down · ${eurHour(N.lostPerHour)}`
          : 'all available',
    );
    byId('oTurb').className = N.faulted && !N.curtailed ? 'warn' : 'ok';
    setText('oPrice', `€${N.price.toFixed(0)}/MWh`);
    setText(
      'oPrice2',
      N.negative
        ? `below zero: ${payer(g.content.operations.contract.name)} pays nothing`
        : `${payer(g.content.operations.contract.name)} pays €${g.content.operations.contract.strike_eur}`,
    );
    byId('oPrice').className = N.negative ? 'no' : '';
    setText('oAvail', `${(N.availability * 100).toFixed(1)}%`);
    setText('oRev', `${eur(N.revenue)} · ${eur(N.costs)}`);
    setText('oRev2', `net ${eur(N.revenue - N.costs)}`);
  }

  /** The time controls: the held hatch, the tempo, play or pause, the speeds and the mode. */
  function controls(): void {
    const g = ctx.game(),
      B = books(g);

    const held = time.mode === 'real' && time.paused && time.autoPaused;
    const callers = time.unanswered().map((c2) => nameOf(g, c2));
    draw(
      byId('tempo'),
      held
        ? html`held: ${callers.join(', ') || (B.stormCall ? 'the storm call' : 'a call')}<br>then ${time.speedLabels[time.speed]}`
        : html`${time.tempoNote || (time.paused && time.mode === 'real' ? 'paused' : '')}`,
    );
    draw(byId('playBtn'), icon(time.paused && time.mode === 'real' ? 'play' : 'pause'));
    el.querySelectorAll<HTMLElement>('[data-speed]').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.speed) === time.speed && time.mode === 'real');
      b.classList.toggle('held', held && Number(b.dataset.speed) === time.speed);
    });
    el.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) =>
      b.classList.toggle('on', b.dataset.mode === time.mode),
    );
    found(el.querySelector('[data-act=day]'), 'the +1 day button').classList.toggle('hidden', time.mode !== 'turn');
  }

  return {
    update() {
      if (operate) opsGoals();
      else buildGoals();
      controls();
    },
  };
}
