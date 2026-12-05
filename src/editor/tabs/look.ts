// The look's editor (docs/architecture.md section 9, item 7): the skin's tokens as a pack's theme
// (`extra.theme`: applied over the worn skin as you change them, and by any game that loads the pack), the lenses on
// and off, and the windows' layout kept (`extra.layout`: where the windows open).
import { fromJSON, isJsonObject, isString, objectOf, type Json } from '../../kernel';
import type { PatchOp } from '../../platform/content';
import { applyTheme } from '../../present/theme/theme';
import { useWindowLayout, windowLayout } from '../../present/ui/drag';
import { button, html, nothing, type View } from '../../present/ui/kit';
import type { EditorTab, TabContext } from '../tabs';
import { packFile } from '../../platform/content';

/** The tokens a skin may set (paper's, which sets them all), read once. */
let NAMES: string[] = [];
let filter = '';

async function names(): Promise<string[]> {
  if (NAMES.length) return NAMES;

  const r = await fetch(packFile('skins', 'paper/skin.json')),
    j = r.ok ? fromJSON(await r.text()) : null;

  NAMES = Object.keys(objectOf(objectOf(j).tokens));

  return NAMES;
}

const now = (k: string): string => getComputedStyle(document.documentElement).getPropertyValue(`--${k}`).trim();

/** Set a key under `extra`'s node `at` (made if it isn't there). */
function setIn(cx: TabContext, at: string, key: string, value: Json, label: string): void {
  const node = objectOf(cx.host.read('extra'))[at],
    ops: PatchOp[] = isJsonObject(node)
      ? [{ op: 'add', path: `/${at}/${key}`, value }]
      : [{ op: 'add', path: `/${at}`, value: { [key]: value } }];

  cx.edit('extra', ops, label);
}

/** The most tokens listed at once (a find narrows them). */
const SHOWN = 60;

function tokens(cx: TabContext): View {
  if (!NAMES.length) {
    void names().then(() => cx.render());

    return html`<small>Reading the tokens…</small>`;
  }

  const theme = objectOf(objectOf(cx.host.read('extra')).theme),
    found = NAMES.filter((k) => !filter || k.includes(filter)),
    shown = found.slice(0, SHOWN);

  return html`<input
      placeholder="Find a token (ink, accent, site-…)"
      .value=${filter}
      @input=${(e: Event) => {
        if (e.target instanceof HTMLInputElement) filter = e.target.value;
        cx.render();
      }}
    />
    ${shown.map((k) => {
      const v = isString(theme[k]) ? theme[k] : now(k),
        hex = /^#[0-9a-f]{6}$/i.test(v);

      const set = (e: Event): void => {
        if (!(e.target instanceof HTMLInputElement)) return;
        setIn(cx, 'theme', k, e.target.value, `the token ${k}: ${e.target.value}`);
        applyTheme(objectOf(cx.host.read('extra')).theme);
      };

      return html`<label class="ed-row"
        ><span class="ed-k">${k}${k in theme ? ' •' : ''}</span>
        ${hex ? html`<input type="color" .value=${v} @change=${set} />` : nothing}
        <input .value=${v} @change=${set}
      /></label>`;
    })}
    ${
      found.length > shown.length
        ? html`<small>${shown.length} of ${found.length} tokens shown: find one by its name for the rest</small>`
        : nothing
    }`;
}

export const lookTab: EditorTab = {
  id: 'look',
  label: 'Look',
  centre(cx) {
    const theme = objectOf(objectOf(cx.host.read('extra')).theme);

    return html`<div class="ed-cols">
        <div class="ed-col ed-scroll">
          <b>The skin's tokens</b> <small>(• set by this workspace, over the worn skin)</small>
          ${tokens(cx)}
          ${
            Object.keys(theme).length
              ? button({
                  label: 'Clear them',
                  click: () => {
                    // (the game puts the skin's tokens back as the theme goes: no reload)
                    cx.edit('extra', [{ op: 'remove', path: '/theme' }], 'clear the theme');
                  },
                })
              : nothing
          }
        </div>
        <div class="ed-col">
          <b>Lenses</b>
          ${cx.host.lenses().map((l) =>
            button({
              label: l.label,
              on: l.on,
              click: () => {
                cx.host.setLens(l.id);
                cx.render();
              },
            }),
          )}
          <b>Windows</b>
          ${button({
            label: 'Keep them where they are',
            title: 'Where the windows open, in this workspace (and any game that loads it)',
            click: () => {
              const at = Object.fromEntries(windowLayout());
              cx.edit(
                'extra',
                [{ op: 'add', path: '/layout', value: at }],
                `keep ${Object.keys(at).length} windows where they are`,
              );
              useWindowLayout(at);
            },
          })}
        </div>
      </div>
      <small class="ed-help">A token applies as you set it; the workspace keeps it (a theme over any skin).</small>`;
  },
};
