// How to read the board: each part shown with its own swatch and
// said in a line or two.
import { html, icon, type View } from '../../../present/ui/kit';

const sw = (cls: string, w = 34, txt = ''): View =>
  html`<span class="sw seg ${cls}" style="width:${w}px">${txt}</span>`;

const chip = (c: string): View => html`<span class="chip ${c}">${c.toUpperCase()}</span>`;

export const BOARD_HELP = html`<div class="bhh"><h3>How to read the board</h3><span class="x" data-close="1" title="Close">${icon('close')}</span></div>
<div class="bhc">
 <section><h4>Time</h4>
  <p>Time runs left to right. The <b style="color:var(--warn)">orange line</b> is now; the bars, hours and days flow left past it as the clock runs.
  At <b>7 d</b> the next 24 hours take the left half (the detail you act on) and the rest of the week the right; <b>48 h</b> and <b>Now</b> (12 h) are even.
  <span class="sw" style="width:22px;height:10px;background:color-mix(in srgb, var(--x-5f5546) 25%, transparent)"></span> grey bands are night.</p></section>
 <section><h4>Weather: the top two rows</h4>
  <p><b>Wind</b> at the crane hook and <b>Waves</b> (significant height, Hs). The big number is now.
  <svg width="120" height="22" style="vertical-align:middle"><path d="M0 15 C20 12 35 6 60 9 S100 4 120 7 L120 15 C100 14 80 18 60 17 S20 19 0 18Z" fill="color-mix(in srgb, var(--x-46969b) 32%, transparent)"/><path d="M0 16 C20 14 35 9 60 13 S100 9 120 11" fill="none" stroke="var(--x-22343a)" stroke-width="1.5"/><line x1="0" x2="120" y1="5" y2="5" stroke="var(--x-c4453b)" stroke-dasharray="4 3"/></svg>
  the dark line is the forecast's middle, the band its range (P10 to P90): narrow is confident, wide is not, and it widens further out.
  The <b style="color:var(--x-c4453b)">dashed red line</b> is the limit of the vessel named at the top (<i>limits shown for …</i>: the one you selected, else the one with a call), for her next weather-limited step; ✓ or ✗ says whether she is within it now.
  Blue blocks on the waves row are rain (it cuts visibility); a coming storm is named in red, with the tide in the notes.</p></section>
 <section><h4>The fleet: a row per vessel in play</h4>
  <p>Grouped <b>Yours</b> (you give their GO), <b>Contractors</b> (they decide for themselves: auto-go at their own threshold) and the <b>Ops desk</b> (the crew boats and Beacon; click it to unfold).
  The chip: ${chip('call')} waiting for your GO (the row turns yellow) · ${chip('work')} at it · ${chip('wait')} ready but held, by the weather or by something she needs (the text says what) · ${chip('stby')} nothing to do.
  Then what she is doing now, the step's progress and the hours left in it.</p>
  <p>To the right, her plan as bars, step by step from now, each as long as the forecast's nights and weather would make it:
  ${sw('work', 34, 'lift')} <b>go</b>: the forecast keeps that step within her limits ·
  ${sw('marg', 34)} <b>marginal</b>: within them only part of the time ·
  ${sw('nogo', 34)} <b>no-go</b>: over them, so she will wait there ·
  <span class="sw seg transit" style="width:30px"></span> transit · <span class="sw seg standby" style="width:30px"></span> standing by ·
  <span class="sw seg away" style="width:30px"></span> away, off the map.
  Hover a bar for the step, its hours, start and end and how much of it is in limits. Click a row for her card; double-click to fly to her.</p></section>
 <section><h4>Joining: the bottom lane</h4>
  <p><b style="color:var(--x-c4453b)">⚑</b> flags for what comes onto the board: contractors called up and the hour they go on hire, vessels coming back from the yard or the quarry, the turbine makers' ships with sets for the quay.</p></section>
 <section class="how"><h4>Reading it for a call</h4>
  <p>Find the ${chip('call')} row. Run your eye along her bars to where they turn amber or red, then up to the weather rows over the same hours: is the band under her dashed line?
  Her card's dial says the same as a number (the chance the weather holds for the whole task). Wait, and the board shows when the next good window opens.</p></section>
</div>`;
