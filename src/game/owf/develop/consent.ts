// The consent and the grid. You apply for a design
// envelope once the birds are counted and the seabed mapped; the concerns the draft (and the envelope's worst case)
// raises come to the Consent Table as cards with faces; you answer them (each mitigation has its price) or contest
// them; the clock runs to acceptance, six months of examination with its deadlines, the recommendation and the
// decision, which can slip. The decision turns answers into conditions, imposes what was left open, and sides with
// you on some of what you contested. The grid's Gate 2 offer comes once the application shows you are ready.
import type { ConcernDef } from '../content';
import { CONCERN_IDS, type ConcernId } from './ledger';
import { modelOf } from './design';
import { nextCfdMonth } from './auctions';
import {
  addItem,
  calendarOf,
  draw,
  envelopeExtra,
  faceName,
  ledgerOf,
  monthLabel,
  say,
  type DevGame,
  type Envelope,
} from './state';

export function concernDef(G: DevGame, id: ConcernId): ConcernDef | undefined {
  return G.D.consent.concerns.find((c) => c.id === id);
}

/** What stands between the project and its application. */
export function applyBlockers(G: DevGame): string[] {
  const s = G.s,
    out: string[] = [];

  if (s.stage !== 'develop') out.push('the project is not in development');

  if (s.consent.stage !== 'none' && s.consent.stage !== 'refused') out.push('already applied');

  if (s.known.birds < 24) out.push(`the bird counts: ${s.known.birds} of 24 months`);
  const mappedShare = s.known.geo.reduce((a, b) => a + b, 0) / s.known.geo.length;

  if (mappedShare < 0.9) out.push("the geophysics has not mapped the zone (survey { kind: 'geo' }, a summer campaign)");

  if (!s.consent.envelope) out.push('no design envelope set');

  if (s.design.turbines.length === 0) out.push('no draft layout');

  return out;
}

/** The envelope from the draft, with a margin (what the Head of Consents proposes). */
export function proposeEnvelope(G: DevGame): Envelope {
  const d = G.s.design,
    m = modelOf(G.D, d);

  return { maxTurbines: d.turbines.length + 2, maxTip: Math.ceil((d.hub + m.D / 2 + 10) / 5) * 5, models: [m.id] };
}

/** Does the draft fit the envelope? (Before consent, it is a promise; after, a fence.) */
export function outsideEnvelope(G: DevGame): string[] {
  const e = G.s.consent.envelope,
    d = G.s.design,
    m = modelOf(G.D, d);

  if (!e) return [];
  const out: string[] = [];

  if (d.turbines.length > e.maxTurbines)
    out.push(`${d.turbines.length} turbines, over the envelope's ${e.maxTurbines}`);

  if (d.hub + m.D / 2 > e.maxTip + 1e-6)
    out.push(`tip ${Math.round(d.hub + m.D / 2)} m, over the envelope's ${e.maxTip} m`);

  if (!e.models.includes(m.id)) out.push(`the ${m.name} is not in the envelope`);

  return out;
}

export function setEnvelope(G: DevGame, e: Envelope): boolean {
  const c = G.s.consent;

  if (c.stage !== 'none' && c.stage !== 'refused') return false;
  c.envelope = {
    maxTurbines: Math.max(1, Math.round(e.maxTurbines)),
    maxTip: Math.round(e.maxTip),
    models: [...e.models],
  };

  return true;
}

/** After consent, a design outside the envelope asks for a variation: it takes its months, then the envelope is
 *  widened to the design (FID waits on it: the readiness's "design frozen"). A design back inside drops it. */
export function variationMonth(G: DevGame): void {
  const s = G.s,
    c = s.consent,
    out = outsideEnvelope(G);

  if (c.stage !== 'consented' || !c.envelope) return;

  if (!out.length) {
    if (c.variation != null) {
      c.variation = null;
      say(G, 'community-officer', 'The design is back inside the envelope: the variation is withdrawn.');
    }

    return;
  }

  const asked = out.join('; ');

  // (a design that moves again while the variation is examined asks for a new one: the clock starts again)
  if (c.variation != null && c.variationFor !== asked && s.month < c.variation) {
    c.variation = s.month + G.D.consent.variation_months;
    c.variationFrom = s.month;
    c.variationFor = asked;
    say(
      G,
      'community-officer',
      `The design moved again (${asked}): the variation starts over, to ${monthLabel(G.D, c.variation)}.`,
    );

    return;
  }

  if (c.variation == null) {
    c.variation = s.month + G.D.consent.variation_months;
    c.variationFrom = s.month;
    c.variationFor = asked;
    addItem(G, {
      kind: 'news',
      who: 'community-officer',
      title: 'A variation to the consent',
      text: `The design has left the envelope (${out.join('; ')}). We've asked for a variation: about ${G.D.consent.variation_months} months, to ${monthLabel(G.D, c.variation)}. FID waits on it.`,
      choices: [],
    });

    return;
  }

  if (s.month >= c.variation) {
    const d = s.design,
      m = modelOf(G.D, d),
      e = c.envelope;

    c.envelope = {
      maxTurbines: Math.max(e.maxTurbines, d.turbines.length),
      maxTip: Math.max(e.maxTip, Math.ceil(d.hub + m.D / 2)),
      // (a new model replaces the one consented; an envelope that allowed any model keeps them all)
      models: e.models.includes(m.id) ? [...e.models] : e.models.length > 1 ? [...e.models, m.id] : [m.id],
    };
    c.variation = null;
    addItem(G, {
      kind: 'news',
      who: 'community-officer',
      title: 'The variation is granted',
      text: 'The envelope now holds the design as drawn.',
      choices: [],
    });
  }
}

/** Apply: the clock starts, and the concerns the case raises come to the table. */
export function applyConsent(G: DevGame): string[] {
  const why = applyBlockers(G);

  if (why.length) return why;

  const s = G.s,
    C = G.D.consent,
    c = s.consent;

  // (a new application after a refusal starts a new case: the old answers, contests and conditions go with the old)
  if (c.stage === 'refused') {
    for (const id of CONCERN_IDS) c.concerns[id] = { id, raised: false, answered: [], contested: false, outcome: null };
    c.conditions = [];
  }

  c.stage = 'applied';
  c.applied = s.month;
  c.accept = s.month + C.accept_months;
  c.examEnd = c.accept + C.exam_months;
  c.rec = c.examEnd + C.rec_months;
  c.decision = c.rec + C.decision_months;
  s.spent.consent += C.apply_eur;

  const L = ledgerOf(G),
    extra = envelopeExtra(G);

  for (const id of CONCERN_IDS) {
    const raised = L.concerns[id] + extra[id] > 0 || id === 'porpoise';
    c.concerns[id].raised = raised;
  }

  const n = CONCERN_IDS.filter((k) => c.concerns[k].raised).length;
  say(
    G,
    'community-officer',
    `We've applied. ${n} concerns are on the table; acceptance by ${monthLabel(G.D, c.accept)}.`,
  );

  return [];
}

/** The months of the consent's clock: acceptance, the examination's deadlines, the recommendation, the decision. */
export function consentMonth(G: DevGame): void {
  const s = G.s,
    C = G.D.consent,
    c = s.consent,
    m = s.month;

  variationMonth(G);

  if (c.stage === 'applied' && m >= c.accept) {
    c.stage = 'examining';
    addItem(G, {
      kind: 'deadline',
      who: 'community-officer',
      title: 'Accepted for examination',
      text: `Six months of examination start now, with written answers due ${C.deadlines.map((d) => monthLabel(G.D, c.accept + d)).join(', ')}. Answer each concern at the Consent Table, or contest it. From now we may bid in the CfD round: the next opens in ${monthLabel(G.D, nextCfdMonth(G))}.`,
      choices: [],
    });
  }

  if (c.stage === 'examining') {
    const due = C.deadlines.find((d) => c.accept + d === m && c.accept + d <= c.examEnd); // (the last falls on the close)

    if (due != null) {
      const open = CONCERN_IDS.filter(
        (k) => c.concerns[k].raised && !c.concerns[k].answered.length && !c.concerns[k].contested,
      );

      addItem(G, {
        kind: 'deadline',
        who: 'community-officer',
        title: 'Written answers due',
        text: open.length
          ? `The examiner wants our answers. Still open: ${open.map((k) => concernDef(G, k)?.title ?? k).join(', ')}.`
          : 'Every concern has an answer or a contest. The examiner reads on.',
        choices: [],
      });
    }

    if (m >= c.examEnd) c.stage = 'recommending';
  }

  if (c.stage === 'recommending' && m >= c.rec) {
    c.stage = 'deciding';

    if (draw(G) < C.slip_chance) {
      const k = C.slip_months[0] + Math.floor(draw(G) * (C.slip_months[1] - C.slip_months[0] + 1));
      c.decision += k;
      c.slipped += k;
      addItem(G, {
        kind: 'news',
        who: 'community-officer',
        title: 'The decision is delayed',
        text: `The Secretary of State has reset the decision date by ${k} months, to ${monthLabel(G.D, c.decision)}. The fee runs on.`,
        choices: [],
      });
    }
  }

  if (c.stage === 'deciding' && m >= c.decision) decide(G);
}

/** The decision: answers become conditions, contests are won or lost, what was left open is imposed. */
function decide(G: DevGame): void {
  const s = G.s,
    c = s.consent,
    L = ledgerOf(G);

  const lines: string[] = [];
  let left = 0;

  // (the cards as the case left them: a refusal puts them back, with nothing imposed)
  const asApplied = new Map(
    CONCERN_IDS.map((id) => [id, { answered: [...c.concerns[id].answered], outcome: c.concerns[id].outcome }]),
  );

  for (const id of CONCERN_IDS) {
    const card = c.concerns[id],
      def = concernDef(G, id);

    if (!card.raised || !def) continue;
    const sev = L.concerns[id];

    if (card.contested) {
      if (draw(G) < 0.65 - 0.15 * sev) {
        card.outcome = 'dismissed';
        lines.push(`${def.title}: the examiner sided with us.`);
        continue;
      }

      // lost: the strongest mitigation becomes a condition
      const strongest = [...def.mitigations].sort((a, b) => b.answers - a.answers)[0];

      if (strongest && !card.answered.includes(strongest.id)) card.answered.push(strongest.id);
      card.outcome = 'condition';
      lines.push(`${def.title}: contested and lost. Imposed: ${strongest?.label ?? 'a condition'}.`);
    } else if (card.answered.length) {
      card.outcome = 'condition';
      lines.push(`${def.title}: answered.`);
    } else if (sev >= 2) {
      const strongest = [...def.mitigations].sort((a, b) => b.answers - a.answers)[0];

      if (strongest) card.answered.push(strongest.id);
      card.outcome = 'condition';
      lines.push(
        `${def.title}: left open, so the examiner imposed ${strongest?.label.toLowerCase() ?? 'a condition'}.`,
      );
    } else card.outcome = 'dismissed';

    left += Math.max(0, sev);
  }

  if (left >= 10 && L.harmony < 20) {
    c.stage = 'refused';

    for (const [id, was] of asApplied) Object.assign(c.concerns[id], was);
    addItem(G, {
      kind: 'decision',
      who: 'community-officer',
      title: 'Consent refused',
      text: 'The Secretary of State has refused the application. We can change the case and apply again: another year.',
      choices: [],
    });
    say(G, 'community-officer', 'Refused.');

    return;
  }

  c.stage = 'consented';
  c.conditions = [];

  for (const id of CONCERN_IDS) {
    const def = concernDef(G, id);

    for (const mid of c.concerns[id].answered) {
      const mm = def?.mitigations.find((x) => x.id === mid);

      if (mm) c.conditions.push(mm.condition);
    }
  }

  addItem(G, {
    kind: 'decision',
    who: 'community-officer',
    title: 'Consented',
    text: `The East Front is consented, inside its envelope.\n${lines.join('\n')}`,
    choices: [],
  });
  say(G, 'community-officer', `Consented with ${c.conditions.length} conditions.`);
}

// ---- the grid ----

export function applyGrid(G: DevGame): boolean {
  if (G.s.stage !== 'develop' || G.s.grid.applied != null) return false;
  G.s.grid.applied = G.s.month;
  say(
    G,
    'grid-operator',
    'Your connection application is in the queue. Readiness moves you up: the consent application above all.',
  );

  return true;
}

export function gridMonth(G: DevGame): void {
  const g = G.s.grid,
    R = G.D.grid,
    cal = calendarOf(G.D, G.s.month);

  if (
    g.applied != null &&
    g.offered == null &&
    G.s.month >= g.applied + R.offer_months &&
    G.s.consent.stage !== 'none'
  ) {
    g.offered = G.s.month;
    g.year = cal.year + R.years_after;
    addItem(G, {
      kind: 'news',
      who: 'grid-operator',
      title: 'A Gate 2 offer, signed',
      text: `${faceName(G.D, 'grid-operator')} offers a connection in Year ${g.year}, and we've signed it (there is no other queue to join). The CfD's delivery year must fit it.`,
      choices: [],
    });
  }

  if (g.year != null && cal.month === 1 && G.s.stage === 'develop' && draw(G) < R.slip_chance) {
    g.year++;
    g.slips++;
    addItem(G, {
      kind: 'news',
      who: 'grid-operator',
      title: 'The connection slips',
      text: `The network's works are late: the connection moves to Year ${g.year}.`,
      choices: [],
    });
  }
}
