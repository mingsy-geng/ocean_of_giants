// The fleet's editor (docs/architecture.md section 9, item 4): the vessel classes, the roles, the roster
// and the captains. Each item opens in the inspector; a vessel's class and role are picked from the tables, a class's
// model from the assets; a class or a vessel is copied to make a new one, and taken away again while nothing sails as
// it (a class no vessel has; a vessel not yet in the world); "Show" finds a vessel in the world. A class's numbers
// apply as they change (her next plan takes them); a new vessel or a new model, on the next game.
import { isString, objectOf, type Json } from '../../kernel';
import type { PatchOp } from '../../platform/content';
import { button, html, nothing, type View } from '../../present/ui/kit';
import type { EditorTab, TabContext } from '../tabs';

const list = (v: Json | undefined): Json[] => (Array.isArray(v) ? v : []);

const text = (v: Json | undefined, d = ''): string => (isString(v) ? v : d);

/** A choice from a table's keys, as an edit at `path`. */
function picker(cx: TabContext, path: string, now: string, keys: string[], label: string): View {
  return html`<select
    title=${label}
    @change=${(e: Event) => {
      if (e.target instanceof HTMLSelectElement)
        cx.edit('fleet', [{ op: 'replace', path, value: e.target.value }], `${label}: ${e.target.value}`);
    }}
  >
    ${keys.map((k) => html`<option .value=${k} ?selected=${k === now}>${k}</option>`)}
  </select>`;
}

/** A new id not in `taken`, from `base` (its number, if it ends in one, the next: ctv1 -> ctv2). */
export function freshId(base: string, taken: readonly string[]): string {
  const stem = base.replace(/\d+$/, '') || base;

  for (let n = 2; ; n++) if (!taken.includes(`${stem}${n}`)) return `${stem}${n}`;
}

/** The classes something sails as: the roster's vessels', and the operations' own boats'. */
function classesSailed(cx: TabContext, F: Record<string, Json>): Set<string> {
  const O = objectOf(cx.host.read('operations')),
    boats = [objectOf(objectOf(O.techs).boat), objectOf(objectOf(O.charters).swath)];

  return new Set(
    [...list(F.roster), ...boats].flatMap((v) => {
      const c = objectOf(v).class;

      return isString(c) ? [c] : [];
    }),
  );
}

function classes(cx: TabContext, F: Record<string, Json>, models: string[]): View {
  const C = objectOf(F.classes),
    sailed = classesSailed(cx, F);

  return html`<div class="ed-col">
    <b>Classes</b>
    ${Object.entries(C).map(([id, c]) => {
      const model = objectOf(c).model;

      return html`<div class="ed-line">
        <a
          href="#"
          @click=${(e: Event) => {
            e.preventDefault();
            cx.select('fleet', `/classes/${id}`, `Class ${id}`);
          }}
          >${text(objectOf(c).label, id)}</a
        >
        <small>${id}</small>
        <select
          title="Her model"
          @change=${(e: Event) => {
            if (!(e.target instanceof HTMLSelectElement)) return;
            const v = e.target.value === '' ? null : e.target.value;
            cx.edit(
              'fleet',
              [{ op: 'replace', path: `/classes/${id}/model`, value: v }],
              `${id}'s model: ${v ?? 'none'}`,
            );
          }}
        >
          <option value="" ?selected=${model === null}>(no model)</option>
          ${models.map((m) => html`<option .value=${m} ?selected=${m === model}>${m}</option>`)}
        </select>
        ${button({
          label: '⧉',
          title: 'Copy: a new class like this one',
          click: () => {
            const nid = freshId(id, Object.keys(C));
            cx.edit(
              'fleet',
              [
                {
                  op: 'add',
                  path: `/classes/${nid}`,
                  value: { ...objectOf(c), label: `${text(objectOf(c).label, id)} (copy)` },
                },
              ],
              `copy the class ${id} as ${nid}`,
            );
          },
        })}
        ${
          sailed.has(id)
            ? nothing
            : button({
                label: '×',
                title: 'Take it away (no vessel sails as it)',
                click: () => cx.edit('fleet', [{ op: 'remove', path: `/classes/${id}` }], `take the class ${id} away`),
              })
        }
      </div>`;
    })}
  </div>`;
}

function roster(cx: TabContext, F: Record<string, Json>): View {
  const R = list(F.roster),
    classIds = Object.keys(objectOf(F.classes)),
    roleIds = Object.keys(objectOf(F.roles)),
    ids = R.map((r) => text(objectOf(r).id));

  return html`<div class="ed-col">
    <b>The roster</b>
    ${R.map((r, i) => {
      const v = objectOf(r),
        id = text(v.id),
        here = cx.host.entities().find((e) => e.id === id);

      return html`<div class="ed-line">
        <a
          href="#"
          @click=${(e: Event) => {
            e.preventDefault();
            cx.select('fleet', `/roster/${i}`, text(v.name, id));
          }}
          >${text(v.name, id)}</a
        >
        ${picker(cx, `/roster/${i}/class`, text(v.class), classIds, `${id}'s class`)}
        ${picker(cx, `/roster/${i}/role`, text(v.role), roleIds, `${id}'s role`)}
        ${here?.at ? button({ label: '◎', title: 'Show her in the world', click: () => here.at && cx.host.focus(here.at) }) : nothing}
        ${button({
          label: '⧉',
          title: 'Copy: another vessel like her (she sails from the next game)',
          click: () => {
            const nid = freshId(id, ids),
              terms = objectOf(objectOf(cx.host.read('rules')).vessels)[id];

            // (her terms first: a vessel sails on her terms in the rules, copied from hers; the two, one step)
            cx.editAll([
              ...(terms === undefined
                ? []
                : [
                    {
                      target: 'rules',
                      ops: [{ op: 'add', path: `/vessels/${nid}`, value: terms }] satisfies PatchOp[],
                      label: `${nid}'s terms, as ${id}'s`,
                    },
                  ]),
              {
                target: 'fleet',
                ops: [{ op: 'add', path: '/roster/-', value: { ...v, id: nid, name: `${text(v.name, id)} II` } }],
                label: `a new vessel, ${nid}`,
              },
            ]);
          },
        })}
        ${
          here
            ? nothing
            : button({
                label: '×',
                title: 'Take her away (she is not in the world yet: she would sail from the next game)',
                click: () => {
                  const termed = objectOf(objectOf(cx.host.read('rules')).vessels)[id] !== undefined;

                  cx.editAll([
                    { target: 'fleet', ops: [{ op: 'remove', path: `/roster/${i}` }], label: `take ${id} away` },
                    ...(termed
                      ? [
                          {
                            target: 'rules',
                            ops: [{ op: 'remove', path: `/vessels/${id}` }] satisfies PatchOp[],
                            label: `${id}'s terms taken away`,
                          },
                        ]
                      : []),
                  ]);
                },
              })
        }
      </div>`;
    })}
  </div>`;
}

function captains(cx: TabContext): View {
  const C = objectOf(cx.host.read('captains'));

  return html`<div class="ed-col">
    <b>Captains</b>
    ${Object.entries(C).map(
      ([id, c]) =>
        html`<div class="ed-line">
          <a
            href="#"
            @click=${(e: Event) => {
              e.preventDefault();
              cx.select('captains', `/${id}`, `Captain ${text(objectOf(c).name, id)}`);
            }}
            >${text(objectOf(c).name, id)}</a
          >
          <small>${text(objectOf(c).vessel)}</small>
        </div>`,
    )}
  </div>`;
}

export const fleetTab: EditorTab = {
  id: 'fleet',
  label: 'Fleet',
  centre(cx) {
    const F = objectOf(cx.host.read('fleet')),
      models = Object.keys(objectOf(objectOf(cx.host.read('assets')).models));

    return html`<div class="ed-cols">${classes(cx, F, models)} ${roster(cx, F)} ${captains(cx)}</div>
      <small class="ed-help"
        >A class's numbers apply as they change (her next plan takes them); a new vessel or model sails from the next
        game (New game with it). Roles: ${Object.keys(objectOf(F.roles)).join(', ')}.</small
      >`;
  },
};
