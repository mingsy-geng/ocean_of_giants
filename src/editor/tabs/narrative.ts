// The narrative's editor (docs/architecture.md section 9, item 8): the captains' lines (the content's
// `captains`), a demo's beats and the Chart Room's tour. A demo or the tour is brought into the workspace (`extra`:
// `experiences.<id>`, `tutorial`) to edit with its schema; "Play" runs the beats with the director, here; a game that
// loads the workspace walks its tour (the Chart Room reads a pack's `tutorial` first). Edited lines have no voice
// until its recording is made again: the captions say them.
import { fromJSON, isJsonObject, isString, objectOf, type Json } from '../../kernel';
import { Experience, TourFile, packFile } from '../../platform/content';
import { button, html, nothing, type View } from '../../present/ui/kit';
import type { EditorTab, TabContext } from '../tabs';

const DEMOS = ['turbine-demo', 'sandbox', 'game'];

let part: 'captains' | 'demo' | 'tour' = 'captains',
  demo = 'turbine-demo';

/** The files on their way into the workspace (a second click while one comes brings it in once). */
const coming = new Set<string>();

/** Bring a file into the workspace's `extra` at `path` (its parent made if need be). */
async function bringIn(cx: TabContext, url: string, at: string[], label: string): Promise<void> {
  if (coming.has(url)) return;
  coming.add(url);

  try {
    await bringFile(cx, url, at, label);
  } finally {
    coming.delete(url);
  }
}

async function bringFile(cx: TabContext, url: string, at: string[], label: string): Promise<void> {
  const r = await fetch(url);

  if (!r.ok) {
    cx.say(`${url}: ${r.status}`);

    return;
  }

  const value = fromJSON(await r.text()),
    extra = objectOf(cx.host.read('extra')),
    [first, second] = at;

  if (!first) return;

  const ops =
    second && !isJsonObject(extra[first])
      ? [{ op: 'add' as const, path: `/${first}`, value: { [second]: value } }]
      : [{ op: 'add' as const, path: `/${at.join('/')}`, value }];

  cx.edit('extra', ops, label);
}

const nameOf = (c: Json, id: string): string => {
  const n = objectOf(c).name;

  return isString(n) ? n : id;
};

function captains(cx: TabContext): View {
  const C = objectOf(cx.host.read('captains'));

  return html`${Object.entries(C).map(
    ([id, c]) =>
      html`<div class="ed-line">
          <a
            href="#"
            @click=${(e: Event) => {
              e.preventDefault();
              cx.select('captains', `/${id}/lines`, `${nameOf(c, id)}'s lines`);
            }}
            >${nameOf(c, id)}</a
          >
          <small>${Object.keys(objectOf(objectOf(c).lines)).join(', ')}</small>
        </div>`,
  )}
    <small class="ed-help"
      >Pick a captain: their lines by moment (select, go, weather, stop…) open on the right.</small
    >`;
}

function beats(cx: TabContext): View {
  const exp = objectOf(objectOf(cx.host.read('extra')).experiences)[demo];

  return html`<label class="ed-row"
      ><span class="ed-k">Experience</span>
      <select
        @change=${(e: Event) => {
          if (e.target instanceof HTMLSelectElement) demo = e.target.value;
          cx.render();
        }}
      >
        ${DEMOS.map((d) => html`<option .value=${d} ?selected=${d === demo}>${d}</option>`)}
      </select></label
    >
    ${
      exp === undefined
        ? button({
            label: `Bring ${demo} in to edit`,
            click: () =>
              void bringIn(
                cx,
                packFile('experiences', `${demo}.json`),
                ['experiences', demo],
                `bring the experience ${demo} in`,
              ),
          })
        : html`${button({
            label: '▶ Play its beats',
            click: () => {
              const why = cx.host.playBeats(objectOf(exp).beats ?? []);
              cx.say(why ? `Can't play: ${why}` : `Playing ${demo}'s beats.`);
            },
          })}
            <div class="ed-form">${cx.formWith(Experience, 'extra', `/experiences/${demo}`, demo)}</div>`
    }`;
}

function tour(cx: TabContext): View {
  const t = objectOf(cx.host.read('extra')).tutorial;

  return t === undefined
    ? html`<p>The Chart Room's tour: bring it in to edit its steps (who speaks, what they say, what they light).</p>
        ${button({ label: 'Bring the tour in to edit', click: () => void bringIn(cx, packFile('tutorial', 'tutorial.json'), ['tutorial'], 'bring the tour in') })}`
    : html`<div class="ed-form">${cx.formWith(TourFile, 'extra', '/tutorial', 'The tour')}</div>
        <small class="ed-help">A Chart Room on the workspace walks this tour (?mode=develop&mods=@workspace).</small>`;
}

export const narrativeTab: EditorTab = {
  id: 'narrative',
  label: 'Narrative',
  centre(cx) {
    const tabs = [
      ['captains', "Captains' lines"],
      ['demo', "A demo's beats"],
      ['tour', 'The tour'],
    ] as const;

    return html`<div class="ed-line">
        ${tabs.map(([id, label]) =>
          button({
            label,
            on: part === id,
            click: () => {
              part = id;
              cx.render();
            },
          }),
        )}
      </div>
      ${part === 'captains' ? captains(cx) : part === 'demo' ? beats(cx) : tour(cx)}
      ${part === 'captains' ? nothing : html`<small class="ed-help">Edited text has no voice until it is spoken again: its caption says it.</small>`}`;
  },
};
