// The copilot's decisions on the project's business: the surveys, the grid,
// the consent and each raised concern (measured on the ledger after the answer), the CfD strike (sampled), the
// packages, the jack-up's summer, FID (sampled over copies), and the month when nothing is ready.
import {
  CONCERN_IDS,
  PACKAGE_IDS,
  SUMMER,
  calendarOf,
  cptTargets,
  mappedCluster,
  monthLabel,
  proposeEnvelope,
  running,
  surveyBlockers,
  type DevCommand,
  type DevGame,
  type Ledger,
} from '../../develop';
import { inCard, nav } from './controls';
import { cfdOdds, fidOutcome, irrAt } from './sims';
import type { Candidate, Decision, PlanContext, Step } from './types';

const surveys: Step = nav('surveys', 'Surveys, on the top bar');

const survey = (kind: 'geo' | 'cpt' | 'lidar' | 'birds', months: number): DevCommand => ({
  type: 'survey',
  kind,
  months,
  cluster: -1,
});

/** Put it off (the planner asks again next month). */
const later: Candidate = {
  id: 'later',
  label: 'Not yet',
  cmds: [],
  cons: ['its clock starts later'],
  steps: [],
  learn: 'Surveys (top bar) has every campaign, any time.',
};

/** A survey worth ordering now, put as a decision (null: not open). */
export function surveyDecision(
  G: DevGame,
  L: Ledger,
  kind: 'lidar' | 'birds' | 'geo' | 'cpt' | 'rov',
): Decision | null {
  const s = G.s,
    open = (k: 'geo' | 'cpt' | 'lidar' | 'birds') => !running(G, k) && !surveyBlockers(G, k, -1).length;

  if (kind === 'lidar' && open('lidar') && s.known.lidar < 12)
    return {
      id: 'lidar',
      who: 'chief-engineer',
      title: 'The wind: moor the lidar buoy?',
      text: 'Nothing shortens its clock: twelve months narrow the yield band, twenty-four a little more. The bank lends on the P90.',
      uses: ['budget'],
      given: true,
      candidates: [
        {
          id: '24',
          label: '24 months',
          cmds: [survey('lidar', 24)],
          cost: 300000 + 330000 * 24,
          pros: ['the narrowest band: P90/P50 about 0.94', 'more debt at FID'],
          steps: [surveys, inCard('Moor the buoy (24 months)', 'Moor the buoy (24 months)')],
          learn: 'Surveys → Moor the buoy.',
        },
        {
          id: '12',
          label: '12 months',
          cmds: [survey('lidar', 12)],
          cost: 300000 + 330000 * 12,
          pros: ['half the price', 'a second year can follow'],
          cons: ['a wider band: P90/P50 about 0.93'],
          steps: [surveys, inCard('12 months', '12 months')],
          learn: 'Surveys → 12 months.',
        },
        later,
      ],
    };

  if (kind === 'birds' && open('birds'))
    return {
      id: 'birds',
      who: 'marine-biologist',
      title: 'Start the bird and mammal flights?',
      text: 'Two years of monthly flights. The consent can’t be asked for before they finish, so their clock sets ours.',
      uses: ['budget'],
      given: true,
      candidates: [
        {
          id: 'start',
          label: 'Start the flights',
          cmds: [survey('birds', 24)],
          cost: 125000 * 24,
          pros: ['the consent’s clock starts now'],
          steps: [surveys, inCard('Start the flights', 'Start the flights')],
          learn: 'Surveys → Start the flights.',
        },
        later,
      ],
    };

  if (kind === 'geo' && open('geo')) {
    const summer = SUMMER.includes(calendarOf(G.D, s.month).month);

    return {
      id: 'geo',
      who: 'chief-engineer',
      title: 'Map the seabed: send Sounder?',
      text: `The geophysics shows boulders, rock, sand waves and the contacts.${summer ? '' : ' Ordered now, she sails when the summer opens.'}`,
      uses: ['budget'],
      given: true,
      candidates: [
        {
          id: 'send',
          label: 'Send Sounder',
          cmds: [survey('geo', 2)],
          cost: 2200000,
          pros: ['the ground under every turbine', 'the contacts to investigate'],
          steps: [surveys, inCard('Send Sounder', 'Send Sounder')],
          learn: 'Surveys → Send Sounder (a summer survey).',
        },
        later,
      ],
    };
  }

  const cpts = cptTargets(G).length;

  if (kind === 'cpt' && cpts && open('cpt') && s.known.geo.every((g) => g === 1))
    return {
      id: 'cpt',
      who: 'chief-engineer',
      title: `Push ${cpts} cone tests?`,
      text: 'A CPT at each turbine of the draft: its ground within 30 m. Move a turbine and its test is lost, so the layout should be settled.',
      uses: ['budget'],
      given: true,
      candidates: [
        {
          id: 'push',
          label: `Push ${cpts} CPT${cpts === 1 ? '' : 's'}`,
          cmds: [survey('cpt', 2)],
          cost: cpts * 70000 + 300000,
          pros: ['the foundations’ cost band closes'],
          steps: [surveys, inCard(`Push ${cpts} CPT`, `Push ${cpts} CPTs`)],
          learn: 'Surveys → Push the CPTs.',
        },
        later,
      ],
    };

  // (every mapped cluster not yet looked at, as the Surveys card lists them: the ROV takes them in one go)
  const near = G.zone.contacts.filter(
    (c) => mappedCluster(G, c.i) && !s.known.investigated.includes(c.i) && !surveyBlockers(G, 'rov', c.i).length,
  );

  if (kind === 'rov' && L.env.contacts && near.length)
    return {
      id: 'rov',
      who: 'chief-engineer',
      title: 'Contacts near the draft: send the ROV?',
      text: `${L.env.contacts} clusters touch the draft and are not investigated: they may be munitions, and the consent asks.`,
      uses: ['budget'],
      given: true,
      candidates: [
        {
          id: 'rov',
          label: `Investigate the ${near.length === 1 ? 'cluster' : `${near.length} clusters`} mapped`,
          cmds: near.map((c): DevCommand => ({ type: 'survey', kind: 'rov', months: 1, cluster: c.i })),
          cost: near.length * 450000,
          pros: ['the risk is known before the consent', 'a munition found is cleared, not hit'],
          steps: [surveys, ...near.map((c) => inCard(`#${c.i + 1}`, `Cluster #${c.i + 1}`))],
          learn: 'Surveys → Contact investigation: each cluster’s button.',
        },
        later,
      ],
    };

  return null;
}

export function grid(G: DevGame): Decision | null {
  const g = G.s.grid;

  if (g.year || g.applied != null) return null;

  return {
    id: 'grid',
    who: 'grid-operator',
    title: 'Join the grid’s queue?',
    text: 'A connection date comes from the queue, and the queue is long. The consent application moves us up.',
    uses: [],
    given: true,
    candidates: [
      {
        id: 'apply',
        label: 'Apply for a connection',
        cmds: [{ type: 'grid' }],
        pros: ['our place in the queue starts now'],
        steps: [
          nav('procure', 'Procurement, on the top bar'),
          inCard('Apply for a connection', 'Apply for a connection'),
        ],
        learn: 'Procurement → The grid: Apply for a connection.',
      },
    ],
  };
}

export function applyConsent(G: DevGame): Decision {
  return {
    id: 'apply',
    who: 'community-officer',
    title: 'Apply for consent?',
    text: 'The counts are in and the zone is mapped. We apply for an envelope: the draft and a margin, so engineering has room later.',
    uses: ['budget'],
    given: true,
    candidates: [
      {
        id: 'apply',
        label: 'The draft and a margin, then apply',
        cmds: [{ type: 'envelope', envelope: proposeEnvelope(G) }, { type: 'apply' }],
        pros: ['about 16 months to a decision', 'the CfD round opens once accepted'],
        steps: [
          nav('consent', 'The Consent Table, on the top bar'),
          { do: 'click', at: { css: '#cr-card [data-env-propose]' }, say: 'The envelope: the draft and a margin' },
          inCard('Apply for consent', 'Apply for consent'),
        ],
        learn: 'Consent → Draft + margin → Apply for consent.',
      },
    ],
  };
}

/** The first raised concern without an answer: each mitigation (measured on the ledger after it), or a contest. */
export function concern(G: DevGame, L: Ledger): Decision | null {
  const c = G.s.consent;

  if (c.stage === 'consented' || c.stage === 'refused') return null;

  for (const k of CONCERN_IDS) {
    const card = c.concerns[k],
      def = G.D.consent.concerns.find((x) => x.id === k);

    if (!card.raised || card.answered.length || card.contested || !def) continue;

    const sev = L.concerns[k],
      win = Math.max(0, 0.65 - 0.15 * sev),
      box = { css: '#cr-card .concern', text: def.title },
      table = nav('consent', 'The Consent Table, on the top bar');

    return {
      id: `concern-${k}`,
      who: def.face,
      title: `${def.title}: answer it?`,
      text: def.text,
      why: 'The examiner decides on what is answered; FID waits on the consent.',
      uses: ['floor', 'harmony', 'concern', 'budget'],
      candidates: [
        ...def.mitigations.map((m): Candidate => ({
          id: m.id,
          label: m.label,
          cmds: [{ type: 'mitigate', concern: k, mitigation: m.id, on: true }],
          pros: m.condition ? [m.condition] : [],
          steps: [table, { do: 'click', at: { css: 'button', text: m.label, in: box }, say: m.label }],
          learn: `Consent → ${def.title} → ${m.label}.`,
        })),
        {
          id: 'contest',
          label: 'Contest it',
          cmds: [{ type: 'contest', concern: k, on: true }],
          pros: [`about ${Math.round(win * 100)}% that the examiner sides with us: nothing to pay`],
          cons: ['if not, the strongest mitigation is imposed as a condition'],
          steps: [table, { do: 'click', at: { css: 'button', text: 'Contest it', in: box }, say: 'Contest it' }],
          learn: `Consent → ${def.title} → Contest it.`,
        },
      ],
    };
  }

  return null;
}

/** The CfD round open: strikes from just over the floor, each with its sampled chance to clear, the price it would be
 *  paid, and the equity return at that price; or sit the round out. */
export function cfd(G: DevGame, L: Ledger): Decision | null {
  if (G.s.cfd.open == null) return null;

  const ceiling = G.D.cfd.ceiling_eur,
    floors = G.D.cfd.others.map((o) => o.floor),
    strikes = [...new Set([1, 3, 5, 8, 12].map((d) => Math.min(ceiling, Math.ceil(L.floor + d))))];

  return {
    id: 'cfd',
    who: 'cfo',
    title: 'The CfD round is open: our strike?',
    text: `Pay-as-clear: every winner gets the last price accepted. Our floor is €${L.floor.toFixed(1)}/MWh; under it we miss the hurdle. The others’ floors run €${Math.min(...floors)}–${Math.max(...floors)}.`,
    uses: ['cfd', 'irr'],
    confidence:
      'The chances are sampled from the rival farms’ floors and the minister’s rule for the budget; their bids are sealed.',
    candidates: [
      ...strikes.map((strike): Candidate => {
        const o = cfdOdds(G, L, strike);

        return {
          id: `strike-${strike}`,
          label: `€${strike}/MWh`,
          cmds: [{ type: 'cfdBid', strike }],
          measures: { cfd: o.chance, irr: irrAt(G, L, o.price) },
          pros: [`paid about €${o.price.toFixed(1)} if it clears (pay-as-clear)`],
          steps: [
            nav('cfd', 'The CfD round, on the top bar'),
            {
              do: 'type',
              at: { css: '#cr-card [data-strike]' },
              value: String(strike),
              say: `Our strike: €${strike}`,
            },
            { do: 'click', at: { css: '#cr-card [data-seal-cfd]' }, say: 'Seal it' },
          ],
          learn: 'The CfD round: type the strike, Seal it.',
        };
      }),
      {
        id: 'out',
        label: 'Sit this round out',
        cmds: [{ type: 'cfdBid', strike: null }],
        measures: { cfd: 0 },
        pros: ['next April, with a firmer floor'],
        cons: ['a year later to the revenue'],
        steps: [nav('cfd', 'The CfD round, on the top bar'), inCard('Sit this round out', 'Sit this round out')],
        learn: 'The CfD round → Sit this round out.',
      },
    ],
  };
}

export function procure(G: DevGame): Decision | null {
  const s = G.s;

  if (s.consent.stage !== 'consented') return null;

  const state = (id: (typeof PACKAGE_IDS)[number]) => s.packages.find((p) => p.id === id)?.state,
    open = PACKAGE_IDS.filter((id) => state(id) === 'open'),
    unfixed = PACKAGE_IDS.filter((id) => state(id) !== 'fixed');

  if (!open.length) return null;
  const desk = nav('procure', 'Procurement, on the top bar');

  return {
    id: 'packages',
    who: 'cfo',
    title: 'Hold the packages?',
    text: `${open.length} package${open.length === 1 ? ' still follows' : 's still follow'} its index, and FID wants every one reserved or fixed. Fixing locks the price at a premium and closes its cost band.`,
    why: 'FID waits on every package held.',
    uses: ['floor', 'budget'],
    candidates: [
      {
        id: 'fix',
        label: `Fix all ${unfixed.length}`,
        cmds: unfixed.map((id): DevCommand => ({ type: 'package', id, action: 'fix' })),
        pros: ['the cost bands close: less contingency at FID'],
        steps: [desk, ...unfixed.map((): Step => inCard('Fix', 'Fix: lock its price'))],
        learn: 'Procurement → Fix, package by package.',
      },
      {
        id: 'reserve',
        label: `Reserve the ${open.length} open`,
        cmds: open.map((id): DevCommand => ({ type: 'package', id, action: 'reserve' })),
        pros: ['a deposit holds each, its price still free to fall'],
        cons: ['the bands stay open', 'deposits lost if we walk'],
        steps: [desk, ...open.map((): Step => inCard('Reserve', 'Reserve'))],
        learn: 'Procurement → Reserve.',
      },
    ],
  };
}

/** The jack-up's summer, once consented: the earliest free one (FID wants one booked). */
export function slot(G: DevGame): Decision | null {
  const s = G.s,
    year = calendarOf(G.D, s.month).year;

  if (s.consent.stage !== 'consented' || s.slots.some((x) => x.holder === 'you' && x.year > year)) return null;
  const free = s.slots.find((x) => !x.holder && x.year > year);

  if (!free) return null;

  return {
    id: 'slot',
    who: 'cfo',
    title: 'Book the jack-up’s summer?',
    text: 'The installation vessel works one farm a summer, and our rivals book them too. FID wants ours booked.',
    why: 'FID waits on the jack-up’s summer.',
    uses: [],
    given: true,
    candidates: [
      {
        id: 'book',
        label: `Book Year ${free.year}`,
        cmds: [{ type: 'slot', year: free.year, on: true }],
        pros: ['the earliest summer free: the sooner built, the sooner it earns'],
        cons: ['a €9M deposit, lost if we walk'],
        steps: [nav('procure', 'Procurement, on the top bar'), inCard('book €9M', `Book Year ${free.year}`)],
        learn: 'Procurement → The jack-up’s summers: book.',
      },
    ],
  };
}

export function callFid(): Decision {
  return {
    id: 'fid',
    who: 'cfo',
    title: 'Ready for FID: call the board?',
    text: 'Every item on the readiness list is done. The board decides on the term sheet.',
    uses: [],
    given: true,
    candidates: [
      {
        id: 'call',
        label: 'Call the FID board',
        cmds: [{ type: 'fid', choice: 'open', pkg: null }],
        pros: ['the decision, at last'],
        cons: ['the design freezes while the board sits'],
        steps: [nav('fid', 'FID, on the top bar'), inCard('Call the FID board', 'Call the FID board')],
        learn: 'FID → Call the FID board.',
      },
    ],
  };
}

const range = (o: { lo: number; hi: number }): string =>
  o.lo === o.hi ? '' : `sampled between ${(o.lo * 100).toFixed(1)}% and ${(o.hi * 100).toFixed(1)}%`;

/** At the FID board: GO, delay a month, or renegotiate a package, each by the equity's sampled return. */
export async function fidBoard(G: DevGame, ctx: PlanContext): Promise<Decision> {
  const board = nav('fid', 'FID, on the top bar'),
    go = await fidOutcome(G, null, ctx.pause),
    delay = await fidOutcome(G, { type: 'fid', choice: 'delay', pkg: null }, ctx.pause);

  const candidates: Candidate[] = [
    {
      id: 'go',
      label: 'GO',
      cmds: [{ type: 'fid', choice: 'go', pkg: null }],
      measures: { irr: go.irr },
      pros: ['the farm is built: Construct takes it from here'],
      cons: ['the design is fixed'],
      steps: [board, inCard('GO', 'GO')],
      learn: 'FID → GO.',
    },
    {
      id: 'delay',
      label: 'Delay a month',
      cmds: [{ type: 'fid', choice: 'delay', pkg: null }],
      measures: { irr: delay.irr },
      pros: [range(delay) || 'a month for the indices to move'],
      cons: ['the fee and the team run on'],
      steps: [board, inCard('Delay a month', 'Delay a month')],
      learn: 'FID → Delay a month.',
    },
  ];

  for (const p of PACKAGE_IDS) {
    if (G.s.packages.find((x) => x.id === p)?.renegotiated) continue;
    const o = await fidOutcome(G, { type: 'fid', choice: 'renegotiate', pkg: p }, ctx.pause);

    candidates.push({
      id: `renegotiate-${p}`,
      label: `Renegotiate ${p}`,
      cmds: [{ type: 'fid', choice: 'renegotiate', pkg: p }],
      measures: { irr: o.irr },
      pros: ['maybe 2–4% off it', range(o)].filter(Boolean),
      cons: ['a month, and the supplier may not move'],
      steps: [board, inCard(`Renegotiate ${p}`, `Renegotiate ${p}`)],
      learn: `FID → Renegotiate ${p}.`,
    });
  }

  return {
    id: 'fid-board',
    who: 'cfo',
    title: 'The FID board: push the button?',
    text: 'The board has the term sheet and the readiness list. GO builds the farm as drawn.',
    uses: ['irr'],
    confidence: 'Delay and renegotiation are sampled over the month’s moves in the indices and the supplier’s answer.',
    candidates,
  };
}

/** Nothing ready: run the clock, saying what FID still waits on and when it comes. */
export function nextMonth(G: DevGame, waits: readonly string[]): Decision {
  return {
    id: 'next',
    who: 'cfo',
    title: 'Nothing to decide: run the clock?',
    text: `Next month runs the months until the board has something to hear.${waits.length ? ` FID waits on ${waits.join('; ')}.` : ''}`,
    why: `It is ${monthLabel(G.D, G.s.month)}: nothing FID needs can be done today.`,
    uses: [],
    given: true,
    candidates: [
      {
        id: 'next',
        label: 'Next month',
        cmds: [{ type: 'next' }],
        pros: ['the surveys and the clocks move on'],
        cons: ['the fee and the team cost every month'],
        steps: [{ do: 'click', at: { css: '#cr-nav [data-next]' }, say: 'Next month, on the top bar (or N)' }],
        learn: 'Next month (top bar), or the N key.',
      },
    ],
  };
}
