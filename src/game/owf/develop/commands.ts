// Every action in the Chart Room is a command: plain data, checked, applied to the state. The UI never writes
// the state itself; it dispatches these and reads the ledger and the state back.
import { buyDesk, cfdRound, leaseRound, signPpa } from './auctions';
import { applyConsent, applyGrid, concernDef, setEnvelope } from './consent';
import { fidGo, fidWalk, openFid, renegotiate, isReady } from './fid';
import { bookSlot, fixPackage, releasePackage, reservePackage, setTrigger } from './market';
import { advance, bringPartner, nextMonth } from './month';
import { orderSurvey } from './surveys';
import { say, type DevCommand, type DevGame, type Stage } from './state';

export interface DevResult {
  ok: boolean;
  why?: string;
}

const yes: DevResult = { ok: true };

const no = (why: string): DevResult => ({ ok: false, why });

/** A command of one type. */
type Of<K extends DevCommand['type']> = Extract<DevCommand, { type: K }>;

/** In development or at the lease round: the business of the project is still open. */
const isLive = (G: DevGame): boolean => G.s.stage === 'develop' || G.s.stage === 'lease';

/** Why the design can't change now, or null. */
const frozen = (G: DevGame): string | null =>
  isLive(G)
    ? null
    : G.s.stage === 'fid'
      ? 'the design is frozen at the FID board (delay to change it)'
      : 'the zone is closed';

/** A concern not raised: the consent raises them once it is applied for. */
const NOT_RAISED = (k: string): string =>
  `the ${k} concern is not raised (the consent raises its concerns once applied for)`;

/** Why the project is not in development, by its stage. */
const NOT_DEVELOPING: Partial<Record<Stage, string>> = {
  lease: 'bid for the zone first',
  fid: 'at the FID board: go, delay, renegotiate or walk',
  built: 'FID said Go: session.handover takes the farm to construction',
  walked: 'we walked away',
  lost: 'the zone went to another bidder',
  lapsed: 'the option ran out: the seabed went back',
};

const notDeveloping = (G: DevGame): string => NOT_DEVELOPING[G.s.stage] ?? 'not in development';

/** Whether the consent's decision is made (its concerns can't change then). */
const decided = (G: DevGame): boolean => G.s.consent.stage === 'consented' || G.s.consent.stage === 'refused';

function design(G: DevGame, c: Of<'design'>): DevResult {
  const why = frozen(G);

  if (why) return no(why);

  // (a model of the range, its hub within that model's: the yield and the ledger are computed from them)
  const { model, hub } = c.design,
    m = G.D.turbines.find((t) => t.id === model);

  if (!m) return no(`no turbine model '${model}' (${G.D.turbines.map((t) => t.id).join(', ')})`);

  if (!(hub >= m.hub && hub <= m.hub_max)) return no(`the ${m.id}'s hub is ${m.hub} to ${m.hub_max} m`);
  G.s.design = c.design;

  return yes;
}

function blueprint(G: DevGame, c: Of<'blueprint'>): DevResult {
  const s = G.s;

  if (c.op === 'save') {
    s.blueprints.push({ name: c.name || `Blueprint ${s.blueprints.length + 1}`, design: s.design });

    if (s.blueprints.length > 6) s.blueprints.shift();

    return yes;
  }

  const n = s.blueprints.length;

  if (c.i === undefined) return no(`${c.op} which: \`i\`, its place in state's \`blueprints\` (0 the oldest)`);

  const b = s.blueprints[c.i];

  if (!b) return no(`no blueprint ${c.i} (${n ? `there are ${n}: 0 to ${n - 1}` : 'none is kept'})`);

  if (c.op === 'load') {
    const why = frozen(G);

    if (why) return no(why);
    s.design = b.design;
  } else s.blueprints.splice(c.i, 1);

  return yes;
}

function desk(G: DevGame): DevResult {
  if (G.s.stage !== 'lease' || G.s.known.desk) return no('only once, before the bid');
  buyDesk(G);

  return yes;
}

/** The most the board bids for the lease, as times the zone's worth a MW. */
const LEASE_MOST = 10;

function leaseBid(G: DevGame, c: Of<'leaseBid'>): DevResult {
  if (G.s.stage !== 'lease') return no('the round is over');

  if (!(c.fee >= G.D.lease.min_bid)) return no(`the least bid is €${G.D.lease.min_bid / 1000}k`);

  // a bid past ten times the zone's worth is a slip of the keyboard (and past it, Infinity)
  if (!(c.fee <= LEASE_MOST * G.D.lease.value_eur_mw))
    return no(`the board won't bid over €${(LEASE_MOST * G.D.lease.value_eur_mw) / 1000}k a MW`);
  leaseRound(G, c.fee);

  return yes;
}

function survey(G: DevGame, c: Of<'survey'>): DevResult {
  const s = G.s,
    why = orderSurvey(G, c.kind, c.months, c.cluster);

  // the first meeting's "both": the bird counts go with the lidar (only when asked: the Surveys card's buoy is the
  // buoy alone)
  if (
    !why.length &&
    c.both &&
    c.kind === 'lidar' &&
    s.known.birds === 0 &&
    !s.campaigns.some((x) => x.kind === 'birds')
  )
    orderSurvey(G, 'birds', 24, -1);

  return why.length ? no(why.join('; ')) : yes;
}

function apply(G: DevGame): DevResult {
  const why = applyConsent(G);

  return why.length ? no(why.join('; ')) : yes;
}

function mitigate(G: DevGame, c: Of<'mitigate'>): DevResult {
  const card = G.s.consent.concerns[c.concern],
    offered = concernDef(G, c.concern)?.mitigations.map((m) => m.id) ?? [];

  if (!card.raised) return no(NOT_RAISED(c.concern));

  if (decided(G)) return no('the decision is made');

  // (the concern's own mitigations: the content's develop /consent/concerns)
  if (!offered.includes(c.mitigation))
    return no(`the ${c.concern} concern has no mitigation '${c.mitigation}' (${offered.join(', ')})`);
  card.answered = c.on
    ? [...new Set([...card.answered, c.mitigation])]
    : card.answered.filter((m) => m !== c.mitigation);

  if (c.on) card.contested = false;

  return yes;
}

function contest(G: DevGame, c: Of<'contest'>): DevResult {
  const card = G.s.consent.concerns[c.concern];

  if (!card.raised) return no(NOT_RAISED(c.concern));

  if (decided(G)) return no('the decision is made');
  card.contested = c.on;

  if (c.on) card.answered = [];

  return yes;
}

/** What settled the revenue, for a refusal: a PPA or a CfD, at its price. */
const settledBy = (G: DevGame): string => {
  const w = G.s.cfd.won;

  return !w ? '' : G.s.cfd.ppa ? `a corporate PPA at €${w.strike}` : `a CfD at €${w.strike}`;
};

function cfdBid(G: DevGame, c: Of<'cfdBid'>): DevResult {
  // (settled first: a PPA shuts the round's door too, and "no round is open" hid why)
  if (G.s.cfd.won) return no(`the revenue is settled: ${settledBy(G)}`);

  if (G.s.cfd.open == null) return no('no round is open');

  // a strike is a price: above nothing, and a number (none: the round sat out)
  if (c.strike !== null && !(Number.isFinite(c.strike) && c.strike > 0)) return no('a strike is a price over €0');

  // (a sealed strike over the ceiling is no bid: refused, not cut to the ceiling)
  if (c.strike !== null && c.strike > G.D.cfd.ceiling_eur)
    return no(`the round's ceiling is €${G.D.cfd.ceiling_eur}: a strike at or under it`);
  cfdRound(G, c.strike);

  return yes;
}

function ppa(G: DevGame): DevResult {
  if (G.s.cfd.won) return no(`the revenue is settled: ${settledBy(G)}`);
  signPpa(G);

  return yes;
}

function pkg(G: DevGame, c: Of<'package'>): DevResult {
  const s = G.s,
    st = s.packages.find((p) => p.id === c.id);

  // (at the FID board a package can be fixed, not let go: delay to change the packages)
  if (s.stage === 'fid' && c.action !== 'fix') return no('the FID board: delay to change the packages');

  if (s.stage !== 'develop' && s.stage !== 'fid') return no(notDeveloping(G));

  if (!st) return no(`no package '${c.id}'`);

  if (c.action === 'reserve')
    return reservePackage(G, c.id) ? yes : no(`only an open package (this one is ${st.state})`);

  if (c.action === 'fix') return fixPackage(G, c.id) ? yes : no('already fixed');

  return releasePackage(G, c.id) ? yes : no(`only a reserved package (this one is ${st.state})`);
}

function slot(G: DevGame, c: Of<'slot'>): DevResult {
  if (!isLive(G)) return no(G.s.stage === 'fid' ? 'the FID board: delay to change the booking' : 'too late');

  return bookSlot(G, c.year, c.on) ? yes : no('that summer is not free');
}

function contract(G: DevGame, c: Of<'contract'>): DevResult {
  if (!isLive(G)) return no('too late');
  G.s.epci = c.epci;
  say(
    G,
    'cfo',
    c.epci ? 'An EPCI wrap: dearer, and the bank likes it.' : 'Multi-contract: cheaper, and the interfaces are ours.',
  );

  return yes;
}

function next(G: DevGame, c: Of<'next'>): DevResult {
  if (G.s.stage !== 'develop') return no(notDeveloping(G));
  advance(G, c.months);

  return yes;
}

/** The FID board's choices. */
function fid(G: DevGame, c: Of<'fid'>): DevResult {
  const s = G.s;

  switch (c.choice) {
    case 'open':
      if (!isReady(G)) return no('not ready: see the checklist');

      return openFid(G) ? yes : no('not in development');

    case 'go':
      // (the readiness again: a month at the board can let a summer pass)
      if (s.stage === 'fid' && !isReady(G)) return no('not ready: see the readiness list');

      return fidGo(G) ? yes : no('open the FID board first');

    case 'delay':
      if (s.stage !== 'fid') return no('open the FID board first');
      s.stage = 'develop';
      s.agenda = [];
      nextMonth(G);

      return yes;

    case 'renegotiate': {
      if (!c.pkg) return no('which package?');

      if (!renegotiate(G, c.pkg)) return no('once a package, at the FID board');
      // (a month at the FID board: the fee and the team run, the indices move; no new business for the board)
      const before = s.agenda.length;

      nextMonth(G);
      s.agenda.splice(before);

      return yes;
    }

    case 'walk':
      return fidWalk(G) ? yes : no('nothing to walk from');
  }
}

/** Apply a command; the result says why not, if not. */
export function devCommand(G: DevGame, c: DevCommand): DevResult {
  switch (c.type) {
    case 'design':
      return design(G, c);
    case 'blueprint':
      return blueprint(G, c);
    case 'desk':
      return desk(G);
    case 'leaseBid':
      return leaseBid(G, c);
    case 'survey':
      return survey(G, c);
    case 'envelope': {
      const e = c.envelope,
        ids = G.D.turbines.map((t) => t.id),
        unknown = e.models.filter((m) => !ids.includes(m));

      if (!e.models.length) return no(`the envelope names a turbine model at least (${ids.join(', ')})`);

      if (unknown.length) return no(`no turbine model ${unknown.map((m) => `'${m}'`).join(', ')} (${ids.join(', ')})`);

      if (!(e.maxTip > 0)) return no('maxTip: the highest tip (m), over 0');

      if (!(e.maxTurbines >= 1)) return no('maxTurbines: one at least');

      return setEnvelope(G, e) ? yes : no('the envelope is fixed once applied for');
    }

    case 'apply':
      return apply(G);
    case 'mitigate':
      return mitigate(G, c);
    case 'contest':
      return contest(G, c);
    case 'grid':
      if (G.s.stage !== 'develop') return no(notDeveloping(G));

      return applyGrid(G) ? yes : no('applied already');
    case 'cfdBid':
      return cfdBid(G, c);
    case 'partner':
      // (only when the board asks: before, a partner's money came cheap whenever wanted)
      if ((G.s.overBudget ?? 0) >= 3) return no('a partner is already in');

      if (G.s.overBudget !== 2)
        return no(
          "only when the board asks for one: a quarter over the development budget (state's `budget`, `overBudget`)",
        );

      return bringPartner(G) ? yes : no('a partner is already in');
    case 'ppa':
      return ppa(G);
    case 'package':
      return pkg(G, c);
    case 'slot':
      return slot(G, c);
    case 'contract':
      return contract(G, c);
    case 'trigger':
      setTrigger(G, c.index, c.pct);

      return yes;
    case 'uxo':
      G.s.uxoLoud = c.loud;

      return yes;
    case 'dismiss':
      G.s.agenda = G.s.agenda.filter((a) => a.id !== c.item);

      return yes;
    case 'next':
      return next(G, c);
    case 'fid':
      return fid(G, c);
  }
}
