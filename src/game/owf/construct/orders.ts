// Orders by intent (a site's job menu, or right-click with her selected): a list of sites (or cables) per vessel, done
// in order as each becomes workable. 'next' puts the site at the head of her list: if she hasn't started work on her
// current job (she is waiting, or only sailing to it), she turns for it now; otherwise it is her next job. 'queue'
// adds it at the end. The same order again takes it out.
import type { ResultOf } from '../../../kernel';
import type { SimCommandResults } from '../session/commands';
import type { SimContext } from '../../../libs/maritime/context';
import { CREW as CREW_KEY, parentOf, type Crew, type Site } from '../../../libs/maritime/components';
import { crewByRole, planNext, vesselOf } from '../../../libs/maritime/jobs/engine';
import { note } from '../../../libs/maritime/journal';
import { cable, site, siteReq } from './helpers';
import { unpickLoad } from './roles/supply';
import { surveyed } from './survey';

/** What she is ordered to at a site: the site, or its cable (for the cable crews). */
export function orderTarget(ctx: SimContext, crew: Crew, s: Site): string | null {
  return ctx.content.fleet.roles[crew.role]?.target === 'cable' ? (s.cable ?? null) : s.id;
}

/** She can turn for another site: on hire, not sheltering, not jacked up, and not yet at work on her job. */
export function canRedirect(ctx: SimContext, crew: Crew): boolean {
  const a = vesselOf(ctx, crew);

  if (!crew.onHire || crew.shelter || a.stationary || crew.away || crew.state === 'done') return false;
  const st = crew.plan[crew.i];

  if (!st) return true;

  if (st.id === 'bunker' || (st.berth && crew.fuel <= ctx.content.rules.endurance.fuel_reserve)) return false;

  if (crew.plan.slice(0, crew.i).some((x) => x.kind === 'work' && x.site)) return false; // already working there

  return crew.state !== 'working' || st.kind === 'sail';
}

function redirect(ctx: SimContext, crew: Crew): void {
  const a = vesselOf(ctx, crew),
    st = crew.plan[crew.i];

  unpickLoad(ctx, st);

  if (crew.state === 'working' && st?.kind === 'sail') {
    a.path = null;
    a.v = 0;
  }

  crew.plan = [];
  crew.i = 0;
  crew.state = 'idle';
  crew.committed = false;
  crew.decisionPending = false;
  planNext(ctx, crew);
  note(
    ctx,
    `ordered: ${crew.task?.site ? site(ctx, crew.task.site)?.name : (crew.task?.cable ?? 'her next job')} next`,
    'info',
    crew.id,
  );
}

export type OrderResult = ResultOf<SimCommandResults, 'order'>;

export function order(ctx: SimContext, id: string, siteId: string, mode: 'next' | 'queue' = 'next'): OrderResult {
  const crew = ctx.store.get(id, CREW_KEY),
    s = site(ctx, siteId);

  if (!crew) return { ok: false, why: `no crew '${id}'` };

  if (!s) return { ok: false, why: `no site '${siteId}' (the sites query lists the turbines; the OSS is 'oss')` };

  const meta = ctx.content.fleet.roles[crew.role],
    kind = meta?.orders;

  if (!kind)
    return {
      ok: false,
      why: `${vesselOf(ctx, crew).name} isn't given sites: ${meta?.noOrders ?? 'her work comes to her'}`,
    };

  // (a foundation is the crane's that fits it: Anvil drives monopiles, Atlas sets jackets)
  if (crew.role === 'fiv' && s.jacket)
    return { ok: false, why: `${vesselOf(ctx, crew).name} drives monopiles: ${s.name} stands on a jacket` };

  if (crew.role === 'sscv' && !s.jacket && !s.station)
    return { ok: false, why: `${vesselOf(ctx, crew).name} sets jackets: ${s.name} is a monopile` };
  const target = orderTarget(ctx, crew, s);

  if (!target) return { ok: false, why: 'no cable there' };

  const q = crew.queue,
    at = q.indexOf(target);

  if (at >= 0 && (mode === 'queue' || at === 0)) {
    q.splice(at, 1);

    return { ok: true, cancelled: true };
  }

  if (at >= 0) q.splice(at, 1);

  if (crew.task?.site === s.id || crew.task?.cable === target) return { ok: true, now: true, already: true };

  if (mode === 'queue') {
    q.push(target);

    return { ok: true, now: false, kind, pos: q.length };
  }

  q.unshift(target);

  if (canRedirect(ctx, crew)) {
    redirect(ctx, crew);

    return { ok: true, now: crew.task?.site === s.id || crew.task?.cable === target, kind, pos: 1 };
  }

  return { ok: true, now: false, kind, pos: 1 };
}

export function unqueue(ctx: SimContext, id: string, target: string): void {
  const crew = ctx.store.get(id, CREW_KEY);

  if (crew) crew.queue = crew.queue.filter((x) => x !== target);
}

/** A queued target's name (a site, or a cable by its far end). */
export function targetName(ctx: SimContext, target: string): string {
  return site(ctx, target)?.name ?? cable(ctx, target)?.child?.replace(/-/g, '−') ?? target;
}

export interface SiteJob {
  crew: string;
  name: string;
  label: string;
  done: boolean;
  active: boolean;
  /** Her list position (-1: not on it). */
  pos: number;
  onHire: boolean;
  why: string;
}

/** The jobs at a site, in the order they come: who does each, done or not, under way or on her list. */
export function siteJobs(ctx: SimContext, s: Site): SiteJob[] {
  const jobs: SiteJob[] = [];

  const add = (role: string, label: string, done: boolean, active: (c: Crew) => boolean) => {
    const v = crewByRole(ctx, role);

    if (!v) return;
    const tgt = orderTarget(ctx, v, s);
    jobs.push({
      crew: v.id,
      name: vesselOf(ctx, v).name,
      label,
      done,
      active: active(v),
      pos: tgt ? v.queue.indexOf(tgt) : -1,
      onHire: v.onHire,
      why: v.why,
    });
  };

  const atSite = (c: Crew) => c.task?.site === s.id;
  add('survey', 'Survey the site', surveyed(ctx, s), atSite);

  if (s.jacket) add('sscv', 'Jacket and its pin piles', !!s.jkt?.grouted, atSite);
  else {
    add('fiv', 'Drive the monopile', s.found >= 1, atSite);
    add('fpv', 'Scour rock round the pile', s.scour >= 1, atSite);
    add('tpj', 'Transition piece', s.found >= 2, atSite);
  }

  const c = cable(ctx, s.cable);

  if (c) {
    const to = c.parent === 'oss' ? 'the OSS' : siteReq(ctx, parentOf(c)).name;
    add('clv', `Lay the cable to ${to}`, c.state === 'laid' || c.state === 'buried', (v) => v.task?.cable === c.id);
    add('tsv', 'Bury the cable', c.state === 'buried', (v) => v.task?.cable === c.id);
  }

  add('wtiv', 'Tower, nacelle and blades', (s.stage ?? 0) >= 6, atSite);
  add('sov', 'Commission the turbine', !!s.live, atSite);

  return jobs;
}
