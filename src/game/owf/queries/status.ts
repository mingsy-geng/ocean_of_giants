// A site's state in words (tooltips, the chart), and the export system's steps for the ribbon.
import type { SimContext } from '../../../libs/maritime/context';
import { type Site } from '../../../libs/maritime/components';
import { cable, exportCables, jacketOf, oss, rcs } from '../construct/helpers';
import { GRID, SHORE } from '../components';
import { found } from '../../../kernel';

export function siteStatus(ctx: SimContext, s: Site): string {
  if (!s.build)
    return s.fault
      ? 'stopped: a fault'
      : s.stopped
        ? 'stopped for a lift next door'
        : s.run
          ? `${found(s.p, `${s.id}'s power`).toFixed(1)} MW · inflow ${found(s.u, `${s.id}'s inflow`).toFixed(1)} m/s`
          : 'idle';

  if (s.live) return `exporting ${found(s.p, `${s.id}'s power`).toFixed(1)} MW (new)`;
  const c = cable(ctx, s.cable);
  const cab = c ? ` · cable ${c.state === 'none' ? 'not laid' : c.state}` : '';

  if ((s.stage ?? 0) >= 6) return `turbine installed · waits for commissioning${cab}`;

  if ((s.stage ?? 0) > 0) return `turbine going up (${s.stage} of 6)`;

  if (s.jacket)
    return jacketOf(s).grouted
      ? `jacket piled and grouted${cab}`
      : jacketOf(s).set
        ? `jacket set · pin piles ${jacketOf(s).legs} of 4`
        : 'later phase: a jacket site (deep water)';

  if (s.found >= 2) return `transition piece on · scour ${Math.round(s.scour * 100)}%${cab}`;

  if (s.found >= 1)
    return `monopile in · scour ${Math.round(s.scour * 100)}%${s.hole > 0.05 ? ` · scour hole ${Math.round(s.hole * 100)}%` : ''}`;

  return 'later phase: buoys only';
}

/** A site's stage, as the chart and the HUD colour it. */
export function siteStage(s: Site): 'live' | 'installed' | 'building' | 'tp' | 'monopile' | 'future' {
  const stage = s.stage ?? 0;

  return s.live
    ? 'live'
    : stage >= 6
      ? 'installed'
      : stage > 0
        ? 'building'
        : s.found >= 2
          ? 'tp'
          : s.found >= 1 || s.jkt?.set
            ? 'monopile'
            : 'future';
}

/** The export system's steps, in the order they come: the landfall, the substations, the cable, the hook-ups. */
export function exportSteps(ctx: SimContext): { label: string; done: boolean }[] {
  const [e1, e2] = exportCables(ctx),
    sh = ctx.store.resource(SHORE),
    O = oss(ctx),
    R = rcs(ctx);

  return [
    { label: 'HDD ducts drilled', done: sh.hdd >= 1 },
    { label: 'OSS jacket and topside', done: !!O.topside },
    { label: 'cable ashore', done: !!e1?.ends?.a },
    { label: 'joint bay jointed', done: sh.jointed },
    { label: 'cable to the RCS', done: !!e1?.ends?.b },
    { label: 'RCS jacket and topside', done: !!R.topside },
    { label: 'cable to the OSS', done: !!e2?.ends?.b },
    { label: 'OSS hooked up', done: !!O.hooked },
    { label: 'RCS hooked up', done: !!R.hooked },
  ];
}

export const exportLive = (ctx: SimContext): boolean => ctx.store.resource(GRID).exportLive;
