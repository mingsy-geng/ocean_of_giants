// Shire's card: the jacket barge and her tug, with her own skipper, who takes his orders from Atlas's captain (so the
// card has no calls or orders of its own: they go through Atlas).
import { crewByRole, site, tow, towVessel, when } from '../queries';
import type { SimContext } from '../../../libs/maritime/context';
import type { Tow } from '../../../libs/maritime/components';
import type { UiApp } from '../../../present/ui/context';
import { html, icon, type View } from '../../../present/ui/kit';
import { lower } from '../../../kernel';

/** `portrait`: the wheelhouse's canvas, drawn into the card's head. */
export function towCard(g: SimContext, app: UiApp, portrait: HTMLElement): View {
  const t = tow(g),
    a = towVessel(g),
    cap = app.captains.tow,
    boss = crewByRole(g, 'sscv'),
    bc = app.captains.sscv;

  const pieceSite = t.piece ? site(g, t.piece.site) : undefined,
    piece = t.piece ? `the ${pieceSite?.name ?? t.piece.site} ${t.piece.kind}` : null,
    at = t.site ? site(g, t.site)?.name : undefined;

  const what = (
    {
      loading: piece ? `At the fabrication yard, loading ${piece}` : 'At the fabrication yard, loading the next piece',
      port: piece ? `In the harbour with ${piece} aboard` : 'In the harbour, empty',
      out: `Towing ${piece ?? 'the barge'} out to ${at}`,
      waiting: `Holding off ${at} until Atlas is on station`,
      in: `Towing in beside Atlas at ${at}`,
      moored: t.cargo > 0 ? `Moored beside Atlas at ${at}: the lift is hers` : `Moored beside Atlas at ${at}, empty`,
      back:
        t.cargo > 0
          ? `Back to the harbour with ${piece}, out of the weather`
          : 'Back to the harbour for the next piece',
    } satisfies Record<Tow['mode'], string>
  )[t.mode];

  const sub =
    t.mode === 'loading'
      ? `back from the yard ${when(g, t.readyAt)} (off the map)`
      : a.hidden
        ? 'off the map'
        : (
            {
              out: 'under tow',
              back: 'under tow',
              in: 'under tow, at a crawl',
              waiting: 'holding position',
              moored: 'moored alongside Atlas',
              port: 'in the harbour',
            } satisfies Record<Exclude<Tow['mode'], 'loading'>, string>
          )[t.mode];

  const st = boss?.plan[boss.i];

  const orders = boss?.onHire
    ? `${bc ? bc.name.replace('Captain', 'Capt.') : 'Atlas'}: ${st ? lower(st.label) : boss.why || 'standing by'}`
    : 'Atlas is not yet on hire';

  const where = a.hidden
    ? 'off the map'
    : t.mode === 'moored'
      ? 'alongside Atlas'
      : t.mode === 'waiting'
        ? 'holding position'
        : 'under tow';

  return html`<div class="head">${portrait}<div class="who">
        <h3>Shire <span class="badge c" data-c="boss" title="Her orders come from Atlas's captain: open Atlas">▸ Atlas's orders</span><span class="x" data-c="close" title="Close (Esc)">${icon('close')}</span></h3>
        <div class="sub">Jacket barge and tug${cap ? ` · ${cap.name.replace('Skipper', 'Skr.')}` : ''} · ${where}</div>
        <div class="radio">${app.lastLine.tow ? `“${app.lastLine.tow}”` : ''}</div></div></div>
      <div class="sec"><b>${what}</b><br><small>${sub}</small></div>
      <div class="sec"><small style="font-weight:700;letter-spacing:.06em;color:var(--ink)">ORDERS FROM ATLAS</small><br><small>${orders}</small>
        <div class="btns"><button data-c="boss" title="Give Atlas her orders: the barge follows">Atlas's card</button><span class="sp"></span>${a.hidden ? '' : html`<button data-c="look" title="Look (L)">Look <span class="k">L</span></button>`}</div></div>
      <div class="nums"><span>in Atlas's day rate</span><span>${t.cargo > 0 && piece ? piece : 'no piece aboard'}</span><span class="r">tows below Hs ${g.content.rules.limits.tow?.hs ?? '?'} m</span></div>`;
}
