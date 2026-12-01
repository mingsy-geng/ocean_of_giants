// The copilot's decisions on the Drawing Board: the layout (the Chief
// Engineer's three drafts, the best tuned to the player's targets, a block by hand with Fill), tuning a layout that
// misses the targets, the strings (radial, rings, one by hand), the export (with the Export tool, or by Auto) and the
// turbines that can't stay (in a corridor, too close). Each candidate is a design (tried on a copy, measured on the
// ledger) and the steps that draw it.
import type { ChartPoint } from '../../content';
import {
  AUTO_GOALS,
  autoDraft,
  autoExport,
  autoStrings,
  fillArea,
  modelOf,
  removeTurbines,
  segDistance,
  type AutoGoal,
  type Design,
  type DevGame,
  type Ledger,
} from '../../develop';
import { closeCard, closeCardIfOpen, fit, tool, toolCard } from './controls';
import { ledgerMeasures } from './measure';
import { score } from './score';
import { tune, type Move } from './search';
import type { Candidate, Decision, PlanContext, Step, TargetId } from './types';

const USES: TargetId[] = ['floor', 'harmony', 'concern', 'budget'];

/** A layout's score on the targets (no candidate: just its measures). */
const layoutScore = (L: Ledger, ctx: PlanContext) =>
  score(
    { cand: { id: '', label: '', cmds: [], steps: [], learn: '' }, measures: ledgerMeasures(L) },
    USES,
    ctx.targets,
  );

/** Erase taps on these turbines (where they stand in `d`). */
function erase(d: Design, ids: readonly string[], why: string): Step[] {
  const T = new Map(d.turbines.map((t) => [t.id, t]));

  return ids.flatMap((id): Step[] => {
    const t = T.get(id);

    return t ? [{ do: 'tap', on: t, say: `${id} ${why}: a click takes it out` }] : [];
  });
}

/** The steps that make the moves, from the design they start on (taking a turbine out moves no other: each
 *  stands where it stood in `start`). */
function movesSteps(start: Design, moves: readonly Move[]): Step[] {
  const out: Step[] = [];
  let toolOn = '';

  const use = (id: string, name: string) => {
    if (toolOn !== id) out.push(tool(id, name));
    toolOn = id;
  };

  for (const m of moves) {
    if (m.kind === 'erase') {
      use('erase', 'Erase');
      out.push(...erase(start, m.ids, m.why));
    } else if (m.kind === 'lane') {
      use('giveback', 'Give back');
      out.push(
        { do: 'click', at: { css: '#cr-tools [data-give="fishing"]' }, say: 'A fishing corridor' },
        { do: 'drag', from: m.a, to: m.b, say: 'Drag the lane across the bank' },
      );

      if (m.clear.length) {
        use('erase', 'Erase');
        out.push(...erase(start, m.clear, 'stands in the lane'));
      }
    } else if (m.kind === 'hub') {
      toolOn = '';
      out.push(
        toolCard('model', 'The turbine card, from the Drawing Board'),
        {
          do: 'type',
          at: { css: '#cr-card [data-hub]' },
          value: String(m.hub),
          say: `The hub up to ${m.hub} m: the birds fly below it`,
        },
        closeCard,
      );
    } else {
      use('turbine', 'Turbine');
      out.push({ do: 'tap', on: m.at, say: 'A turbine back on a free spot' });
    }
  }

  return out;
}

/** What a move set does, in a line. */
const movesWords = (moves: readonly Move[]): string => {
  const out = moves.reduce(
      (a, m) => a + (m.kind === 'erase' ? m.ids.length : m.kind === 'lane' ? m.clear.length : 0),
      0,
    ),
    lane = moves.some((m) => m.kind === 'lane'),
    hub = moves.findLast((m) => m.kind === 'hub'),
    add = moves.filter((m) => m.kind === 'add').length;

  return [
    out ? `${out} turbine${out === 1 ? '' : 's'} out` : '',
    lane ? 'a fishing lane given back' : '',
    hub?.kind === 'hub' ? `the hub to ${hub.hub} m` : '',
    add ? `${add} turbine${add === 1 ? '' : 's'} added` : '',
  ]
    .filter(Boolean)
    .join(', ');
};

const DRAFT_BLURB: Record<AutoGoal, string> = {
  cheapest: 'Tight, near the landfall',
  energy: 'Spread to the edges, fewest wakes',
  kindest: 'Fewer and taller, a lane for the fishers',
};

const draftSteps = (g: AutoGoal): Step[] => [
  toolCard('auto', 'The Chief Engineer’s drafts: Auto…, on the Drawing Board'),
  { do: 'click', at: { css: `#cr-card [data-auto="${g}"]` }, say: `Draft it: the ${g} draft` },
  closeCard,
];

const design = (d: Design) => ({ type: 'design' as const, design: d });

/** A layout from nothing: the three drafts, the best tuned to the targets, and a block by hand with Fill. */
export async function layout(G: DevGame, ctx: PlanContext): Promise<Decision> {
  const drafts = AUTO_GOALS.map((g) => {
    const d = autoDraft(G.D, G.zone, g);

    return { g, d, s: layoutScore(ctx.ledgerOf(d), ctx) };
  });

  const best = [...drafts].sort(
      (a, b) => Number(b.s.meets) - Number(a.s.meets) || b.s.achievement - a.s.achievement,
    )[0],
    tuned = best && !best.s.meets ? await tune(G, best.d, ctx) : null;

  // (by hand: a staggered Fill over the cheapest draft's footprint, at the toolbox's spacing)
  const cheap = drafts.find((x) => x.g === 'cheapest')?.d,
    xs = cheap?.turbines.map((t) => t.x) ?? [0],
    zs = cheap?.turbines.map((t) => t.z) ?? [0],
    a = { x: Math.min(...xs), z: Math.min(...zs) },
    b = { x: Math.max(...xs), z: Math.max(...zs) },
    sp = ctx.spacingD * modelOf(G.D, G.s.design).D;

  const candidates: Candidate[] = drafts.map(({ g, d }) => {
    const m = modelOf(G.D, d);

    return {
      id: g,
      label: `${DRAFT_BLURB[g]} (the ${g} draft)`,
      cmds: [design(d)],
      pros: [`${d.turbines.length} × ${m.name} (${m.rated} MW)`],
      steps: draftSteps(g),
      learn: 'Drawing Board → Auto… → Draft it. Then edit: drag turbines with Select, erase with Erase.',
    };
  });

  if (best && tuned?.moves.length)
    candidates.push({
      id: 'tuned',
      label: `The ${best.g} draft, tuned to your targets`,
      cmds: [design(tuned.design)],
      pros: [movesWords(tuned.moves)],
      steps: [...draftSteps(best.g), fit, ...movesSteps(best.d, tuned.moves)],
      learn: 'Draft it, then edit on the Drawing Board: Erase a turbine, Give back a lane, the hub on the Model card.',
    });

  candidates.push({
    id: 'hand',
    label: 'Show me by hand: a block with the Fill tool',
    cmds: [design(fillArea(G.zone, G.s.design, a, b, sp, sp, true))],
    pros: ['you see how Fill lays a staggered block'],
    cons: ['a plain block: not tuned for the wind or anyone', 'strings and the export still to lay'],
    teach: true,
    steps: [
      closeCardIfOpen,
      fit,
      tool('fill', 'Fill'),
      { do: 'drag', from: a, to: b, say: 'Drag a box: turbines fill it at the spacing set below the tools' },
    ],
    learn: 'Drawing Board → Fill (F): drag a box. The Spacing slider sets the gap in rotor diameters.',
  });

  return {
    id: 'layout',
    who: 'chief-engineer',
    title: 'The layout: where do the turbines go?',
    text: 'Every layout trades the price of power against the yield and against the sea’s other users. I can draft one for a goal, and tune it to your targets; you edit it after.',
    why: 'The consent and the cone tests both need a layout to work on.',
    uses: USES,
    confidence: confidenceOf(G),
    candidates,
  };
}

/** A layout that misses the targets: tuned, or left as it is. Null if it meets them, or tuning finds nothing. */
export async function retune(G: DevGame, L: Ledger, ctx: PlanContext): Promise<Decision | null> {
  const d = G.s.design,
    until = `${L.n}|${d.giveBack.length}|${d.hub}|${Math.round(L.floor)}`;

  // (put off while the layout is the same, or meeting the targets: no search)
  if (ctx.declined.get('retune') === until || layoutScore(L, ctx).meets) return null;
  const tuned = await tune(G, d, ctx);

  if (!tuned.moves.length) return null;

  return {
    id: 'retune',
    // (put off, it holds while the layout is the same)
    until,
    who: 'chief-engineer',
    title: 'The layout misses your targets: tune it?',
    text: 'I can move it toward your targets with a few strokes on the Drawing Board.',
    why: 'The consent is judged on the layout, and FID wants it frozen: better tuned now than after the cone tests.',
    uses: USES,
    confidence: confidenceOf(G),
    candidates: [
      {
        id: 'tune',
        label: `Tune it: ${movesWords(tuned.moves)}`,
        cmds: [design(tuned.design)],
        steps: [closeCardIfOpen, fit, ...movesSteps(d, tuned.moves)],
        learn: 'Erase a turbine (E), Give back a lane (B), the hub on the Model card.',
      },
      {
        id: 'keep',
        label: 'Keep it as it is',
        cmds: [],
        pros: ['every turbine stays'],
        steps: [],
        learn: 'The ledger (right) shows what each stroke does; the bubbles say who minds what.',
      },
    ],
  };
}

/** What is still unknown about a layout's measures. */
function confidenceOf(G: DevGame): string {
  const k = G.s.known,
    geo = Math.round((k.geo.reduce((a, b) => a + b, 0) / Math.max(1, k.geo.length)) * 100);

  return `Still unknown: ${geo < 100 ? `the seabed (${geo}% mapped: the foundations’ cost can move)` : 'little of the seabed'}; ${k.birds < 24 ? `the birds (${k.birds} of 24 months counted)` : 'nothing of the birds'}; ${k.lidar < 12 ? 'the wind (no year of lidar: the yield band is wide)' : 'the wind, to its band'}.`;
}

export function strings(G: DevGame): Decision {
  const d = G.s.design,
    loose = d.turbines.length - d.strings.reduce((a, s) => a + s.ids.length, 0),
    radial = autoStrings(G.D, d, false),
    ringed = autoStrings(G.D, d, true),
    first = radial.strings[0],
    T = new Map(d.turbines.map((t) => [t.id, t]));

  const auto = (rings: boolean): Step[] => [
    toolCard('auto', 'Auto…, on the Drawing Board'),
    {
      do: 'click',
      at: { css: `#cr-card [data-autostrings="${rings ? 1 : 0}"]` },
      say: rings ? '… with rings' : 'Strings for my turbines (radial)',
    },
    closeCard,
  ];

  const candidates: Candidate[] = [
    {
      id: 'radial',
      label: 'Radial strings',
      cmds: [design({ ...radial, exportVia: d.exportVia })],
      pros: ['the cheapest cable'],
      cons: ['a cable fault takes a whole string off for weeks'],
      steps: auto(false),
      learn: 'Drawing Board → Auto… → Strings, or the String tool (S): click turbines out from the substation, Enter.',
    },
    {
      id: 'rings',
      label: 'Strings joined in rings',
      cmds: [design({ ...ringed, exportVia: d.exportVia })],
      pros: ['a fault loses little: the bank counts the rings'],
      cons: ['dearer cable'],
      steps: auto(true),
      learn: 'Drawing Board → Auto… → with rings, or the Ring tool (G): click two strings’ far ends.',
    },
  ];

  if (first)
    candidates.push({
      id: 'hand',
      label: 'Show me one by hand, then the rest radial',
      cmds: [design({ ...radial, exportVia: d.exportVia })],
      pros: ['you see the String tool lay a cable'],
      teach: true,
      steps: [
        closeCardIfOpen,
        fit,
        tool('string', 'String'),
        ...first.ids.flatMap((id): Step[] => {
          const t = T.get(id);

          return t ? [{ do: 'tap', on: t, say: `${id}: the string runs from the substation, turbine to turbine` }] : [];
        }),
        { do: 'key', key: 'Enter', say: 'Enter lays the cable (a right-click too)' },
        ...auto(false),
      ],
      learn: 'The String tool (S): click turbines in order from the substation, then Enter.',
    });

  return {
    id: 'strings',
    who: 'chief-engineer',
    title: 'The array cables: how do we string the turbines?',
    text: `${loose ? `${loose} turbines have no cable to the substation.` : 'The strings cross or overload: they need laying again.'} Each string carries as many as its 66 kV cable’s rating allows.`,
    why: 'FID wants the design frozen: every turbine on a string, none crossing.',
    uses: USES,
    candidates,
  };
}

export function exportRoute(G: DevGame): Decision {
  const d = G.s.design,
    via = autoExport(G.D, d);

  return {
    id: 'export',
    who: 'chief-engineer',
    title: 'The export cable: how does it reach the landfall?',
    text: 'Straight from the substation it would cross the reef. It should bend round the reef, the wreck and the munitions.',
    why: 'FID wants the design frozen, the export with it.',
    uses: USES,
    candidates: [
      {
        id: 'tool',
        label: 'Show me with the Export tool',
        cmds: [design({ ...d, exportVia: via })],
        pros: ['round the reef', 'you see how its bends are laid'],
        teach: true,
        steps: [
          closeCardIfOpen,
          fit,
          tool('export', 'Export'),
          ...via.map((p: ChartPoint, i): Step => ({
            do: 'tap',
            on: p,
            say: `Bend ${i + 1}: click where the cable turns`,
          })),
          { do: 'key', key: 'Enter', say: 'Enter lays it to the landfall' },
        ],
        learn: 'The Export tool (X): click its bends toward the landfall, then Enter.',
      },
      {
        id: 'auto',
        label: 'Route it for me',
        cmds: [design({ ...d, exportVia: via })],
        pros: ['round the reef, in one click'],
        steps: [
          toolCard('auto', 'Auto…, on the Drawing Board'),
          { do: 'click', at: { css: '#cr-card [data-autoexport]' }, say: 'Route the export round the reef' },
          closeCard,
        ],
        learn: 'Drawing Board → Auto… → Route the export.',
      },
    ],
  };
}

/** (FID wants the design frozen) Turbines standing in a corridor given back, or closer than 3 rotors to another. */
export function tidy(G: DevGame): Decision | null {
  const d = G.s.design,
    D = modelOf(G.D, d).D,
    inLane = d.turbines.filter((t) => d.giveBack.some((g) => segDistance(t, g.a, g.b) < g.half_w)).map((t) => t.id),
    gone = new Set(inLane),
    close: string[] = [];

  for (const [i, a] of d.turbines.entries())
    for (const b of d.turbines.slice(i + 1))
      if (!gone.has(a.id) && !gone.has(b.id) && Math.hypot(a.x - b.x, a.z - b.z) < 3 * D) {
        gone.add(b.id);
        close.push(b.id);
      }

  const ids = [...inLane, ...close];

  if (!ids.length) return null;

  return {
    id: 'tidy',
    who: 'chief-engineer',
    title: `${ids.length} turbine${ids.length === 1 ? '' : 's'} can’t stay where ${ids.length === 1 ? 'it stands' : 'they stand'}`,
    text: `${inLane.length ? `${inLane.length} in a corridor given back. ` : ''}${close.length ? `${close.length} closer than 3 rotors to a neighbour. ` : ''}The design can’t freeze for FID until they go (or move: drag them with Select).`,
    why: 'FID wants the design frozen, with no issues.',
    uses: USES,
    candidates: [
      {
        id: 'erase',
        label: `Take ${ids.length === 1 ? 'it' : `the ${ids.length}`} out`,
        cmds: [design(removeTurbines(d, ids))],
        pros: ['the design can freeze'],
        steps: [closeCardIfOpen, fit, tool('erase', 'Erase'), ...erase(d, ids, 'can’t stay')],
        learn: 'The Erase tool (E): click a turbine. Or move it with Select: drag it.',
      },
    ],
  };
}
