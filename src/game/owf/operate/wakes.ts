// The wakes at a year's pace. Construction solves the farm again whenever the wind moves a quarter of a metre a
// second (world/systems.ts solveWakes), at the exact wind of that moment, which a year of substeps can't afford. Here
// the farm is solved with every live turbine running, at the quarter metre a second the wind rounds to, and each
// solution is kept: the same wind always gives the same solution, so a loaded game goes on exactly. A stopped
// turbine (a fault, a negative price) makes nothing and sheds no wake, but its neighbours keep the inflow they had
// behind it: downwind of it they lose the few tenths of a per cent they would have gained, which the books count as
// wake loss. The wind's direction comes from the year's weather (to the 10° the solutions are kept at). Construction's solve is untouched (its campaigns stay exact to the euro).
import type { SimContext } from '../../../libs/maritime/context';
import { FARM, SITE, WIND, type Site } from '../../../libs/maritime/components';
import { IEA15, outputsOf, solve, type FarmSolution, type WakeTurbine } from '../../../libs/maritime/env/wakes';
import { exportLost } from './crises';
import { airOf } from './air';

interface Solved {
  sites: { u: number; ct: number; p: number; ti: number; tiEff: number; rpm: number }[];
  sol: FarmSolution;
}

const memos = new WeakMap<SimContext, Map<string, Solved>>();

const quarter = (u: number) => Math.round(u * 4) / 4;

/** The farm's solution with every live turbine running, nacelles into the wind, at a wind (kept by its key). */
function solved(ctx: SimContext, sites: readonly Site[], hub: number) {
  const o = ctx.wakeOpts,
    dial = ctx.store.resource(WIND),
    key = `${Math.round(dial.from)}:${hub.toFixed(2)}:${dial.stability}:${o.model}:${o.dirSigma}`;

  let memo = memos.get(ctx);

  if (!memo) memos.set(ctx, (memo = new Map<string, Solved>()));
  let s = memo.get(key);

  if (!s) {
    const ts: WakeTurbine[] = sites.map((x) => ({ x: x.x, z: x.z, live: !!x.live, yawOffset: 0 }));
    const sol = solve(ts, { from: Math.round(dial.from), u: hub }, { ...o, stability: dial.stability });

    s = {
      sites: ts.map(outputsOf),
      sol: { total: sol.total, free: sol.free, loss: sol.loss, ti: sol.ti },
    };

    memo.set(key, s);
  }

  return { key, s };
}

const turbinesOf = (ctx: SimContext) => ctx.store.all(SITE).filter((s) => !s.station);

/** The wakes now, in operations: each turbine's inflow and power, and the farm's. */
export function solveWakesKept(ctx: SimContext): void {
  // the wind's direction from the year's weather: the farm turns with it
  ctx.store.resource(WIND).from = airOf(ctx).dirAt(ctx.t);

  const sites = turbinesOf(ctx),
    { key, s } = solved(ctx, sites, quarter(ctx.windNow().hub));

  let on = '';

  for (const x of sites) {
    x.run = !!x.live && !x.fault && !x.stopped;
    x.yawOffset = 0;
    on += x.run ? '1' : '0';
  }

  const F = ctx.store.resource(FARM),
    k = `${key}:${on}`;

  if (k !== F.wakeKey) {
    F.wakeKey = k;
    sites.forEach((x, i) => {
      const r = s.sites[i];

      Object.assign(x, x.run ? r : { ...r, ct: 0, p: 0, rpm: 0 });
      x.pRaw = x.p;
    });
    Object.assign(F, s.sol);
    F.old = 0;
  }

  // each substep, what the blades' erosion takes and the caps leave (derated for a warned part or under the OEM's
  // bulletin, slowed in heavy rain); the wakes stay as solved, a fair approximation for caps at 60-80%
  const T = ctx.wakeOpts.turbine ?? IEA15,
    OP = ctx.content.operations;

  let total = 0;

  for (const x of sites) {
    const raw = x.run ? (x.pRaw ?? 0) : 0,
      eroded = raw * (x.erosion ?? 0),
      cap =
        Math.min(
          x.derate ? OP.wear.derate : 1,
          x.safe ? OP.campaigns.blades.safe_cap : 1,
          x.bulletin ? OP.crises.serial.derate : 1,
        ) * T.rated;

    x.p = Math.min(raw - eroded, cap);
    x.lossE = eroded;
    x.lossD = raw - eroded - x.p;
    x.lossG = 0;
    total += x.p;
  }

  // the export system short (a circuit or a transformer out): every turbine turned down alike
  const lost = exportLost(ctx),
    room = (1 - lost) * sites.filter((x) => x.live).length * T.rated;

  if (lost > 0 && total > room) {
    const scale = room / total;

    for (const x of sites) {
      x.lossG = (x.p ?? 0) * (1 - scale);
      x.p = (x.p ?? 0) * scale;
    }

    total = room;
  }

  F.new = F.total = total;
}

/** Each turbine's output now had every live one been running (the availabilities' potential). */
export function allRunning(ctx: SimContext): readonly number[] {
  return solved(ctx, turbinesOf(ctx), quarter(ctx.windNow().hub)).s.sites.map((x) => x.p);
}
