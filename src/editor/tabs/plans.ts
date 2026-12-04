// The plans editor (docs/architecture.md section 9, item 6): a role's plan
// composed from step types, as data (the fleet's `roles.<id>.plan`, run by libs/maritime/jobs/data-plan.ts). Steps are
// added, ordered and taken away here, each opened in the inspector; a sail step's point is a handle on the chart and in
// the world. A vessel with the role works through them in turn, and takes an edit at her next step. Roles with code
// show here too: their plans are their code's.
import { isJsonObject, isNumber, isString, objectOf, type Json } from '../../kernel';
import type { PatchOp } from '../../platform/content';
import { button, html, nothing, type View } from '../../present/ui/kit';
import type { MapHandle } from '../map-handles';
import type { EditorTab, TabContext } from '../tabs';

const steps = (cx: TabContext, role: string): Json[] => {
  const p = objectOf(objectOf(objectOf(cx.host.read('fleet')).roles)[role]).plan;

  return Array.isArray(p) ? p : [];
};

/** The role being edited (kept while the editor lives). */
let current = '';

const NEW_PLAN: Json[] = [
  { sail: { x: -1800, z: 1400 }, label: 'out to the first point' },
  { work: 'standby', label: 'standing by', hours: 2, act: 'standby' },
  { sail: { x: 1800, z: 1400 }, label: 'over to the second point' },
  { work: 'standby', label: 'standing by', hours: 2, act: 'standby' },
];

function stepLine(cx: TabContext, role: string, all: Json[], i: number, types: string[], limits: string[]): View {
  const s = objectOf(all[i]),
    path = `/roles/${role}/plan/${i}`,
    sail = isJsonObject(s.sail) || s.sail === 'quay';

  const move = (to: number): PatchOp[] => [
    { op: 'remove', path },
    { op: 'add', path: `/roles/${role}/plan/${to}`, value: all[i] ?? null },
  ];

  const choose = (field: string, keys: string[], now: string, none: string): View =>
    html`<select
      @change=${(e: Event) => {
        if (!(e.target instanceof HTMLSelectElement)) return;
        const v = e.target.value;
        cx.edit(
          'fleet',
          v ? [{ op: 'add', path: `${path}/${field}`, value: v }] : [{ op: 'remove', path: `${path}/${field}` }],
          `${role}'s step ${i + 1}: ${field} ${v || none}`,
        );
      }}
    >
      <option value="" ?selected=${!now}>${none}</option>
      ${keys.map((k) => html`<option .value=${k} ?selected=${k === now}>${k}</option>`)}
    </select>`;

  return html`<div class="ed-line">
    <span>${i + 1}.</span>
    <a
      href="#"
      @click=${(e: Event) => {
        e.preventDefault();
        cx.select('fleet', path, `${role}: step ${i + 1}`);
      }}
      >${sail ? '⛵' : '⚒'} ${isString(s.label) ? s.label : '?'}</a
    >
    ${sail ? nothing : choose('type', types, isString(s.type) ? s.type : '', 'work')}
    ${sail ? nothing : choose('limit', limits, isString(s.limit) ? s.limit : '', 'no limit')}
    ${i > 0 ? button({ label: '↑', click: () => cx.edit('fleet', move(i - 1), `${role}: step ${i + 1} up`) }) : nothing}
    ${i < all.length - 1 ? button({ label: '↓', click: () => cx.edit('fleet', move(i + 1), `${role}: step ${i + 1} down`) }) : nothing}
    ${button({ label: '×', click: () => cx.edit('fleet', [{ op: 'remove', path }], `${role}: take step ${i + 1} away`) })}
  </div>`;
}

export const plansTab: EditorTab = {
  id: 'plans',
  label: 'Plans',
  // (the open plan's sail points, to drag)
  handles(cx) {
    if (!current) return [];

    return steps(cx, current).flatMap((s, i): MapHandle[] => {
      const to = objectOf(s).sail;

      if (!isJsonObject(to) || !isNumber(to.x) || !isNumber(to.z)) return [];

      return [
        {
          id: `plan:${current}:${i}`,
          kind: 'anchorage',
          label: `${current}'s step ${i + 1}`,
          at: { x: to.x, z: to.z },
          path: `/roles/${current}/plan/${i}/sail`,
          target: 'fleet',
          move: (p) => [
            {
              op: 'replace',
              path: `/roles/${current}/plan/${i}/sail`,
              value: { x: Math.round(p.x), z: Math.round(p.z) },
            },
          ],
        },
      ];
    });
  },
  centre(cx) {
    const F = objectOf(cx.host.read('fleet')),
      roles = objectOf(F.roles),
      withPlan = Object.keys(roles).filter((r) => Array.isArray(objectOf(roles[r]).plan)),
      coded = Object.keys(roles).filter((r) => !withPlan.includes(r)),
      types = cx.host.stepTypes(),
      limits = Object.keys(objectOf(objectOf(cx.host.read('rules')).limits));

    if (current && !withPlan.includes(current)) current = '';

    const all = current ? steps(cx, current) : [],
      crew = (Array.isArray(F.roster) ? F.roster : []).flatMap((r) => {
        const v = objectOf(r);

        return v.role === current && isString(v.id) ? [v.id] : [];
      });

    const pick = (r: string) => () => {
      current = r;
      cx.render();
      cx.host.gizmos?.sync(); // (the world's gizmos are the new role's steps)
    };

    const newRole = (): void => {
      let n = 1;

      while (`patrol${n}` in roles) n++;
      current = `patrol${n}`;
      cx.edit(
        'fleet',
        [{ op: 'add', path: `/roles/${current}`, value: { label: `Patrol ${n}`, plan: NEW_PLAN } }],
        `a new role with a plan, ${current}`,
      );
    };

    return html`<div class="ed-cols">
        <div class="ed-col">
          <div class="ed-line">
            <b>Plans as data</b>
            ${withPlan.map((r) => button({ label: r, on: r === current, click: pick(r) }))}
            ${button({ label: '+ New role', click: newRole })}
          </div>
          ${current ? cx.chart() : nothing}
          <small>In code: ${coded.join(', ')}</small>
        </div>
        <div class="ed-col ed-scroll">
          ${
            current
              ? html`<b>${current}</b>
                  <small
                    >${crew.length ? `sailed by ${crew.join(', ')}` : 'no vessel has this role yet: give one it in the Fleet tab'}</small
                  >
                  ${all.map((_, i) => stepLine(cx, current, all, i, types, limits))}
                  ${all.length ? nothing : html`<div class="warn">! No steps: a vessel with this role does nothing</div>`}
                  ${button({
                    label: '+ Sail',
                    click: () =>
                      cx.edit(
                        'fleet',
                        [
                          {
                            op: 'add',
                            path: `/roles/${current}/plan/-`,
                            value: { sail: { x: 0, z: 1500 }, label: 'sail' },
                          },
                        ],
                        `${current}: a sail step`,
                      ),
                  })}
                  ${button({
                    label: '+ Work',
                    click: () =>
                      cx.edit(
                        'fleet',
                        [
                          {
                            op: 'add',
                            path: `/roles/${current}/plan/-`,
                            value: { work: 'standby', label: 'work', hours: 1, act: 'standby' },
                          },
                        ],
                        `${current}: a work step`,
                      ),
                  })} `
              : html`<small>Pick a plan, or make a new role with one.</small>`
          }
        </div>
      </div>
      <small class="ed-help"
        >She works through the steps in turn, and again; an edit takes effect at her next step. Drag a sail step's point
        on the chart or in the world. A step's type is a registered step type (a mod adds more).</small
      >`;
  },
};
