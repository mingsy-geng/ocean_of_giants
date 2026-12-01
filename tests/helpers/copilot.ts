// The copilot as a headless player: it takes the recommendation every time,
// by its commands (what the pointer's steps do on the controls), from the lease to FID. The benchmark and the
// planner's tests play it.
import { devCommand, fidSheet, ledgerOf, newDevelop, type DevGame, type Stakes } from '../../src/game/owf/develop';
import { propose } from '../../src/game/owf/chartroom/copilot/plan';
import { defaultTargets } from '../../src/game/owf/chartroom/copilot/targets';
import type { PlanContext, Targets } from '../../src/game/owf/chartroom/copilot/types';
import { coreContent } from './content';

export interface CopilotRun {
  G: DevGame;
  /** Each decision taken: its kind and the option recommended. */
  taken: { id: string; option: string; month: number }[];
  /** Candidates the game refused to try (none expected). */
  refused: string[];
  /** The equity's return when the board went GO. */
  irr?: number;
}

export const planContext = (
  G: DevGame,
  targets?: Targets,
  declined = new Map<string, string | null>(),
): PlanContext => ({
  ledgerOf: (d) => ledgerOf(G, d),
  spacingD: 7,
  targets: targets ?? defaultTargets(G),
  declined,
  pause: () => Promise.resolve(),
});

/** Play a new game on the copilot's recommendations until FID's GO (or the zone is lost, or `most` decisions). */
export async function playCopilot(seed: number, stakes?: Stakes, most = 120, targets?: Targets): Promise<CopilotRun> {
  const G = newDevelop(coreContent(), seed, stakes),
    declined = new Map<string, string | null>(),
    taken: CopilotRun['taken'] = [],
    refused: string[] = [];

  let irr: number | undefined;

  for (let i = 0; i < most && G.s.stage !== 'built' && G.s.stage !== 'lost' && G.s.stage !== 'walked'; i++) {
    if (G.s.month !== (taken.at(-1)?.month ?? 0))
      for (const [id, until] of declined) if (until === null) declined.delete(id);

    const p = await propose(G, ledgerOf(G), planContext(G, targets, declined), (id, why) =>
        refused.push(`${id}: ${why}`),
      ),
      o = p?.options.find((x) => x.recommended);

    if (!p || !o) break;
    taken.push({ id: p.id, option: o.id, month: G.s.month });

    // (an option with nothing to do is "not now": put off as the panel does)
    if (!o.cmds.length) {
      declined.set(p.id, p.until ?? null);
      continue;
    }

    if (p.id === 'fid-board' && o.id === 'go') irr = fidSheet(G).irr;

    for (const c of o.cmds) devCommand(G, c);
  }

  return { G, taken, refused, irr };
}
