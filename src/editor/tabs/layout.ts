// The layout's editor (docs/architecture.md section 9, item 5): the Drawing Board in 3D. The scenario's
// farm drawn by hand (its `custom` layout): each turbine a handle on the chart and in the world (snapped to the hex
// grid's centres if chosen), its foundation (a monopile or a jacket) and its array cable's parent picked here, turbines
// added and taken away. A farm of hex rings is first copied as drawn. The world's turbines stand where they were
// built; the new layout is built by the next game (New game with it).
import { isNumber, isString, objectOf, type Json, type P2 } from '../../kernel';
import type { PatchOp } from '../../platform/content';
import { button, html, nothing, type View } from '../../present/ui/kit';
import type { MapHandle } from '../map-handles';
import type { EditorTab, TabContext } from '../tabs';

// (plain data: an edit's value)
type DrawnSite = { id: string; x: number; z: number; jacket: boolean };

type DrawnCable = { child: string; parent: string };

const num = (v: Json | undefined): number => (isNumber(v) ? v : 0);

const sitesOf = (custom: Record<string, Json>): DrawnSite[] =>
  (Array.isArray(custom.sites) ? custom.sites : []).map((s) => {
    const o = objectOf(s);

    return { id: isString(o.id) ? o.id : '?', x: num(o.x), z: num(o.z), jacket: o.jacket === true };
  });

const cablesOf = (custom: Record<string, Json>): DrawnCable[] =>
  (Array.isArray(custom.cables) ? custom.cables : []).map((c) => {
    const o = objectOf(c);

    // (kept in their places, a broken one too: an edit names a cable by its index)
    return { child: isString(o.child) ? o.child : '', parent: isString(o.parent) ? o.parent : '' };
  });

/** The farm as the scenario has it: its layout, and the drawn sites and cables if it is drawn. */
interface DrawnFarm {
  custom: boolean;
  /** A drawn farm is kept (the farm went back to its hex rings since). */
  kept: boolean;
  sites: DrawnSite[];
  cables: DrawnCable[];
}

function farmOf(cx: TabContext): DrawnFarm {
  const F = objectOf(objectOf(cx.host.read(cx.host.scenarioTarget())).farm),
    C = objectOf(F.custom);

  return { custom: F.layout === 'custom', kept: F.custom !== undefined, sites: sitesOf(C), cables: cablesOf(C) };
}

/** What a layout gets wrong: turbines too close, a cable that doesn't reach a substation. */
export function layoutProblems(sites: readonly DrawnSite[], cables: readonly DrawnCable[], minGap: number): string[] {
  const out: string[] = [],
    ids = new Set(sites.map((s) => s.id)),
    up = new Map(cables.flatMap((c) => (c.child && c.parent ? [[c.child, c.parent] as const] : [])));

  for (let i = 0; i < sites.length; i++)
    for (let j = i + 1; j < sites.length; j++) {
      const a = sites[i],
        b = sites[j];

      if (a && b && Math.hypot(a.x - b.x, a.z - b.z) < minGap)
        out.push(`${a.id} and ${b.id} are ${Math.round(Math.hypot(a.x - b.x, a.z - b.z))} m apart (under ${minGap} m)`);
    }

  for (const s of sites) {
    const seen = new Set<string>();
    let at = s.id;

    while (ids.has(at) && !seen.has(at)) {
      seen.add(at);
      at = up.get(at) ?? '';
    }

    if (ids.has(at)) out.push(`${s.id}'s cable goes round in a loop`);
    else if (!at) out.push(`${s.id} has no array cable to a substation`);
  }

  return out;
}

/** The ops that take turbine `i` away: its cable with it, and any cable it carried handed to its own parent. */
function removeOps(sites: readonly DrawnSite[], cables: readonly DrawnCable[], i: number): PatchOp[] {
  const id = sites[i]?.id ?? '',
    up = cables.find((c) => c.child === id)?.parent ?? '',
    next = cables.flatMap((c) => (c.child === id ? [] : [c.parent === id ? { child: c.child, parent: up } : c]));

  return [
    { op: 'remove', path: `/farm/custom/sites/${i}` },
    { op: 'replace', path: '/farm/custom/cables', value: next.filter((c) => c.parent) },
  ];
}

function handles(cx: TabContext): MapHandle[] {
  const f = farmOf(cx),
    target = cx.host.scenarioTarget();

  if (!f.custom) return [];

  return f.sites.map((s, i) => ({
    id: `site:${s.id}`,
    kind: 'site',
    label: `Turbine ${s.id}`,
    at: { x: s.x, z: s.z },
    path: `/farm/custom/sites/${i}`,
    target,
    move: (to: P2): PatchOp[] => [
      { op: 'replace', path: `/farm/custom/sites/${i}/x`, value: Math.round(to.x) },
      { op: 'replace', path: `/farm/custom/sites/${i}/z`, value: Math.round(to.z) },
    ],
    remove: () => removeOps(f.sites, f.cables, i),
  }));
}

function drawn(cx: TabContext, sites: DrawnSite[], cables: DrawnCable[]): View {
  const target = cx.host.scenarioTarget(),
    parents = [...cx.host.stations(), ...sites.map((s) => s.id)],
    problems = layoutProblems(sites, cables, cx.host.hexSize() * 1.2);

  const add = (): void => {
    const last = sites.at(-1),
      at = last ? { x: last.x + cx.host.hexSize() * 1.7, z: last.z } : { x: 0, z: cx.host.hexSize() * 2 },
      taken = new Set(sites.map((s) => s.id));

    let n = sites.length + 1;

    while (taken.has(`T${n}`)) n++;
    cx.edit(
      target,
      [
        {
          op: 'add',
          path: '/farm/custom/sites/-',
          value: { id: `T${n}`, x: Math.round(at.x), z: Math.round(at.z), jacket: false },
        },
        {
          op: 'add',
          path: '/farm/custom/cables/-',
          value: { child: `T${n}`, parent: last?.id ?? parents[0] ?? 'oss' },
        },
      ],
      `add the turbine T${n}`,
    );
  };

  return html`<div class="ed-cols">
      <div class="ed-col">${cx.chart()}</div>
      <div class="ed-col ed-scroll">
        <b>Turbines (${sites.length})</b>
        ${sites.map((s, i) => {
          const parent = cables.find((c) => c.child === s.id)?.parent ?? '';

          return html`<div class="ed-line">
            <a
              href="#"
              @click=${(e: Event) => {
                e.preventDefault();
                cx.select(target, `/farm/custom/sites/${i}`, `Turbine ${s.id}`);
                cx.host.focus(s);
              }}
              >${s.id}</a
            >
            <label
              ><input
                type="checkbox"
                .checked=${s.jacket}
                @change=${() =>
                  cx.edit(
                    target,
                    [{ op: 'replace', path: `/farm/custom/sites/${i}/jacket`, value: !s.jacket }],
                    `${s.id} on a ${s.jacket ? 'monopile' : 'jacket'}`,
                  )}
              />jacket</label
            >
            <select
              title="Its array cable goes to"
              @change=${(e: Event) => {
                if (!(e.target instanceof HTMLSelectElement)) return;

                const v = e.target.value,
                  k = cables.findIndex((c) => c.child === s.id);

                // (no cable: its cable taken away, not one to nowhere)
                if (!v) {
                  if (k >= 0)
                    cx.edit(target, [{ op: 'remove', path: `/farm/custom/cables/${k}` }], `${s.id}'s cable taken away`);

                  return;
                }

                cx.edit(
                  target,
                  k < 0
                    ? [{ op: 'add', path: '/farm/custom/cables/-', value: { child: s.id, parent: v } }]
                    : [{ op: 'replace', path: `/farm/custom/cables/${k}/parent`, value: v }],
                  `${s.id}'s cable to ${v}`,
                );
              }}
            >
              <option value="" ?selected=${!parent}>(no cable)</option>
              ${parents.flatMap((p) => (p === s.id ? [] : [html`<option .value=${p} ?selected=${p === parent}>→ ${p}</option>`]))}
            </select>
            ${button({ label: '×', title: 'Take it away', click: () => cx.edit(target, removeOps(sites, cables, i), `take the turbine ${s.id} away`) })}
          </div>`;
        })}
        ${button({ label: '+ Turbine', click: add })}
        ${problems.length ? html`<div class="ed-problems">${problems.map((p) => html`<div class="warn">! ${p}</div>`)}</div>` : nothing}
        ${button({
          label: 'Back to the hex rings',
          title: 'The scenario builds its rings again (the drawn farm is kept)',
          click: () =>
            cx.edit(
              target,
              [{ op: 'replace', path: '/farm/layout', value: 'hexRings' }],
              'the farm back to its hex rings',
            ),
        })}
      </div>
    </div>
    <small class="ed-help"
      >Drag a turbine on the chart or in the world (Snap: hex centres to keep to the grid) · Delete takes the selected
      one away · the next game builds this farm (New game with it)</small
    >`;
}

export const layoutTab: EditorTab = {
  id: 'layout',
  label: 'Layout',
  handles,
  centre(cx) {
    const f = farmOf(cx);

    if (f.custom) return drawn(cx, f.sites, f.cables);

    const now = cx.host.farm(),
      target = cx.host.scenarioTarget();

    return html`<p>
        This scenario's farm is built as hex rings round the substation. Draw it by hand to move, add and take away
        turbines and choose their cables: the farm as it stands is copied as drawn (${now.sites.length} turbines).
      </p>
      ${
        f.kept
          ? button({
              label: `Back to the drawn farm (${f.sites.length} turbines)`,
              title: 'The farm drawn before, as it was left',
              click: () =>
                cx.edit(
                  target,
                  [{ op: 'replace', path: '/farm/layout', value: 'custom' }],
                  'the farm back to its drawing',
                ),
            })
          : nothing
      }
      ${button({
        label: f.kept ? 'Draw it afresh from the farm as built' : 'Draw this farm by hand',
        title: f.kept ? 'The drawn farm is replaced by a copy of the farm as built (Undo brings it back)' : '',
        click: () =>
          cx.edit(
            target,
            [
              { op: 'replace', path: '/farm/layout', value: 'custom' },
              {
                op: 'add',
                path: '/farm/custom',
                value: { sites: now.sites.map((s) => ({ ...s })), cables: now.cables.map((c) => ({ ...c })) },
              },
            ],
            'draw the farm by hand',
          ),
      })}`;
  },
};
