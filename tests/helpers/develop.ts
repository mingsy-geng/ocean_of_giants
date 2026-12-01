// A careful developer, headless: an illustrative run, as a bot that
// plays the Chart Room's commands. The tests use it to check the loop end to end and to tune the numbers.
import { coreContent } from './content';
import {
  CONCERN_IDS,
  PACKAGE_IDS,
  autoDraft,
  calendarOf,
  devCommand,
  isReady,
  ledgerOf,
  mappedCluster,
  newDevelop,
  proposeEnvelope,
  type AutoGoal,
  type DevCommand,
  type DevGame,
  type DevResult,
  devSession,
} from '../../src/game/owf/develop';
import type { SessionLog } from '../../src/kernel';

export interface CarefulRun {
  G: DevGame;
  meetings: number;
  won: boolean;
}

/** Play from the lease to FID as a careful developer; `markup` over the CFO's estimate for the lease bid. */
export function careful(
  seed: number,
  goal: AutoGoal = 'kindest',
  markup = 1.3,
  maxMeetings = 80,
  onMeeting?: (G: DevGame) => void,
  log?: SessionLog,
): CarefulRun {
  const G = newDevelop(coreContent(), seed);
  // through the Chart Room's command bus and its log, when a log is given
  const session = log ? devSession(G, log) : null;
  const run = (g: DevGame, c: DevCommand): DevResult => (session ? session.bus.dispatch(c.type, c) : devCommand(g, c));
  run(G, { type: 'desk' });
  run(G, { type: 'leaseBid', fee: G.s.lease.estimate * markup });

  if (G.s.stage !== 'develop') return { G, meetings: 0, won: false };
  run(G, { type: 'survey', kind: 'lidar', months: 24, cluster: -1, both: true });
  run(G, { type: 'grid' });
  run(G, { type: 'design', design: autoDraft(G.D, G.zone, goal) });
  let meetings = 0;

  while (G.s.stage === 'develop' && meetings < maxMeetings) {
    const s = G.s,
      cal = calendarOf(G.D, s.month);

    // the summer's surveys: geophysics first, then the CPTs and the clusters near the draft
    if (!s.known.geo.every((g) => g === 1)) run(G, { type: 'survey', kind: 'geo', months: 2, cluster: -1 });
    else {
      run(G, { type: 'survey', kind: 'cpt', months: 2, cluster: -1 });
      const L = ledgerOf(G);

      if (L.env.contacts)
        for (const c of G.zone.contacts)
          if (mappedCluster(G, c.i) && !s.known.investigated.includes(c.i))
            run(G, { type: 'survey', kind: 'rov', months: 1, cluster: c.i });
    }

    if (s.consent.stage === 'none' && s.known.birds >= 24) {
      run(G, { type: 'envelope', envelope: proposeEnvelope(G) });
      run(G, { type: 'apply' });
    }

    for (const k of CONCERN_IDS) {
      const card = s.consent.concerns[k],
        def = G.D.consent.concerns.find((x) => x.id === k);

      if (card.raised && !card.answered.length && !card.contested && def?.mitigations[0])
        run(G, { type: 'mitigate', concern: k, mitigation: def.mitigations[0].id, on: true });
    }

    if (s.cfd.open != null) run(G, { type: 'cfdBid', strike: Math.min(G.D.cfd.ceiling_eur, ledgerOf(G).floor + 1) });

    if (s.consent.stage === 'consented') {
      for (const id of PACKAGE_IDS) run(G, { type: 'package', id, action: 'fix' });

      if (!s.slots.some((x) => x.holder === 'you')) {
        const free = s.slots.find((x) => !x.holder && x.year > cal.year);

        if (free) run(G, { type: 'slot', year: free.year, on: true });
      }
    }

    for (const a of s.agenda)
      for (const ch of a.choices)
        if (ch.cmd.type === 'slot' && !s.slots.some((x) => x.holder === 'you')) run(G, ch.cmd);

    if (isReady(G)) {
      run(G, { type: 'fid', choice: 'open', pkg: null });
      break;
    }

    run(G, { type: 'next' });
    meetings++;
    onMeeting?.(G);
  }

  return { G, meetings, won: true };
}
