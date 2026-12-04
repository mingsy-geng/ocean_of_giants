// Piling under the consent: the hammer's noise, the observers' watch, the bubble curtain's
// air, one hammer at a time, the noise cap at 750 m and no permanent hearing injury to a marine mammal; a breach stops
// piling for 48 h. Anvil drives monopiles (the piling `job`), Atlas pin piles through a jacket's sleeves (the `pin`).
import type { ConditionFn, EffectFn, NoiseNow, SimContext, StepType } from '../../../libs/maritime/context';
import type { Crew, P2, Package, Pose, Site } from '../../../libs/maritime/components';
import type { StepSpec } from '../../../libs/maritime/jobs/spec';
import { MITIGATION, MMO_ZONE, PILE } from '../../../libs/maritime/env/noise';
import { daylight, rainIntensity, visibilityKm } from '../../../libs/maritime/env/conditions';
import { crewByRole, vesselOf, wx } from '../../../libs/maritime/jobs/engine';
import { dropNotice, hourOf, note, notice, when } from '../../../libs/maritime/journal';
import { restructure } from '../../../libs/maritime/fleet/structures';
import { books, charge, hoseAt, piling, pileDone, siteReq } from './helpers';
import type { PileJob } from './state';
import { num, oneOf, stepArgs, stepSite, str } from '../../../libs/maritime/jobs/spec';
import { found } from '../../../kernel';

/** Piling, per pile: hours (ballpark.json). */
export const PILING_H = {
  position: 2,
  upend: 3,
  watch: 0.5,
  soft: 0.5,
  drive: 2.5,
  finish: 0.5,
  ringLay: 2.5,
  ringRecover: 1.5,
};

/** Anvil's pile gripper stands 37.5 m to starboard, amidships. */
const GRIP = 37.5;

const taskPkg = (crew: Crew): Package | undefined => crew.task?.pkg;

/** Anvil's stand: bow into the wind, the gripper over the pile. */
export function anvilStand(ctx: SimContext, s: P2): Pose {
  const f = ctx.windNow().flow,
    h = Math.atan2(f.z, -f.x);

  return { x: s.x - GRIP * Math.sin(h), z: s.z - GRIP * Math.cos(h), heading: h };
}

/** A pin pile's sleeve: the jacket's four legs, 14 m out on the diagonals, in the order the jacket models number
 *  their piles (Pile0 to Pile3: north-west... south-west round; z is south). */
export function legPos(s: P2, leg: number): P2 {
  const d = [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1],
  ][leg - 1];

  return { x: s.x + d[0] * 14, z: s.z + d[1] * 14 };
}

/** The curtain rings a pile's package asks for at its site. */
export function requestCurtain(s: Site, pkg: Package): void {
  s.curtain = MITIGATION[pkg.curtain].rings.slice();
}

/** The observers' watch: visual needs daylight, 1 km of visibility and Beaufort 4 or less; else PAM (if packed). */
export function visualWatchOk(ctx: SimContext, w = wx(ctx)): boolean {
  const L = ctx.content.rules.limits.watch_visual;
  const vis = visibilityKm(rainIntensity(w.u10, w.hs));

  return (
    daylight(hourOf(ctx), ctx.sun()) > 0.5 &&
    vis >= found(L.vis_km, "the visual watch's visibility") &&
    w.u10 <= found(L.wind10, "the visual watch's wind")
  );
}

/** The hammer has started on the pile in hand (its package is set): driving, finishing, grouting, or a jacket's
 * pin piles under way. */
export function hammerStarted(ctx: SimContext, crew: Crew): boolean {
  const st = crew.plan[crew.i];

  if (crew.state === 'working' && ['soft', 'drive', 'finish', 'grout', 'reposition'].includes(st?.id ?? ''))
    return true;
  const s = crew.task?.site ? siteReq(ctx, crew.task.site) : undefined;

  return crew.role === 'sscv' && (s?.jkt?.legs ?? 0) > 0;
}

export function usingPam(ctx: SimContext, crew: Crew): boolean {
  return !visualWatchOk(ctx) && !!taskPkg(crew)?.pam;
}

/**
 * What the animals hear this instant: Anvil's hammer, or Atlas's on a pin pile (one hammer at a time: the one striking,
 * else the one watching), and the deterrent while the observers watch. which: 'job' (Anvil's) or 'pin' (Atlas's).
 */
export function pileNoise(ctx: SimContext, which: 'job' | 'pin' | null = null): NoiseNow | null {
  const P = piling(ctx),
    pin = P.pin,
    job = P.job;

  const live = (x: PileJob | null): x is PileJob => !!x && ['watch', 'soft', 'drive'].includes(x.phase),
    hits = (x: PileJob | null) => live(x) && x.rate > 0 && Number.isFinite(x.energyDb);

  const j = which === 'pin' ? pin : which === 'job' ? job : hits(pin) ? pin : hits(job) ? job : live(job) ? job : pin;

  if (!live(j)) return null;

  const crew = found(j === pin ? crewByRole(ctx, 'sscv') : crewByRole(ctx, 'fiv'), j === pin ? 'the SSCV' : 'the FIV'),
    h = hoseAt(ctx, j.site),
    pkg = taskPkg(crew);

  const rings = MITIGATION[pkg?.curtain ?? 'none'].rings.length,
    full = h && rings && h.rings.length >= rings && h.rings.every((r) => r.laid >= 1);

  const mit = full && pkg ? MITIGATION[pkg.curtain].dB * h.air : 0,
    base = j === pin ? ctx.content.rules.jackets.sel750 : PILE.sel750;

  const at = j === pin && j.legPos ? j.legPos : siteReq(ctx, j.site);

  return {
    x: at.x,
    z: at.z,
    pile: P.pileNo,
    pin: j === pin,
    striking: crew.state === 'working' && j.rate > 0 && Number.isFinite(j.energyDb),
    sel750: base + (Number.isFinite(j.energyDb) ? j.energyDb : 0),
    mit,
    rate: j.rate,
    add: !!pkg?.add && j.phase !== 'drive',
    watch: j.phase === 'watch',
  };
}

/** A breach of the consent: piling stops for 48 h. */
export function breach(ctx: SimContext, crew: Crew | null, s: Site | null, why: string): void {
  if (crew?.task) crew.task.breach = true;

  const C = ctx.content.rules.consent,
    B = books(ctx);

  B.consent.breaches.push({ t: ctx.t, site: s?.id ?? null, why });
  B.consent.stopUntil = ctx.t + C.breach_stop_h;
  note(
    ctx,
    `consent breached at ${s?.name ?? 'the site'}: ${why}. Piling stops for ${C.breach_stop_h} h`,
    'bad',
    crew?.id ?? null,
  );
  notice(ctx, {
    key: `breach:${B.consent.breaches.length}`,
    kind: 'breach',
    advisor: 'biologist',
    text: `Consent breached: ${why}. The regulator stops piling until ${when(ctx, B.consent.stopUntil)}.`,
  });
  ctx.events.emit('breach', { why });
}

/** The noise cap at 750 m: a strike over it breaches the consent. */
function noiseCheck(ctx: SimContext, crew: Crew, s: Site): void {
  const src = pileNoise(ctx, crew.role === 'sscv' ? 'pin' : 'job'),
    C = ctx.content.rules.consent; // her own hammer's strikes

  if (!src || !src.striking || crew.task?.breach) return;

  if (src.sel750 - src.mit > C.noise_cap_db + 0.05)
    breach(ctx, crew, s, `${(src.sel750 - src.mit).toFixed(0)} dB at 750 m, over the cap of ${C.noise_cap_db}`);
}

/** The mitigation package's cost, charged when the pile is done. */
export function chargePackage(ctx: SimContext, crew: Crew): void {
  const t = found(crew.task, "the pile's task"),
    C = ctx.content.rules.costs,
    pkg = found(t.pkg, 'its mitigation package');

  const c = (C.curtain[pkg.curtain] ?? 0) + (pkg.add ? C.add : 0) + ((t.pam ?? 0) / 24) * C.pam_day;
  charge(ctx, 'mitigation', c, crew);
  t.cost = (t.cost ?? 0) + c;
}

/** The hammer at work: the phase the job (or pin) is in. */
function setJob(ctx: SimContext, which: 'job' | 'pin', site: string, phase: string, leg?: number): void {
  const P = piling(ctx);

  if (which === 'job')
    P.job = {
      ...P.job,
      site,
      phase,
      p: 0,
      energyDb: -Infinity,
      rate: 0,
      pen: phase === 'finish' ? 1 : (P.job?.pen ?? 0),
    };
  else {
    const pinLeg = found(leg, "the pin pile's leg");

    P.pin = {
      site,
      leg: pinLeg,
      phase,
      p: 0,
      energyDb: -Infinity,
      rate: 0,
      pen: 0,
      legPos: legPos(siteReq(ctx, site), pinLeg),
    };
  }
}

export const pilingEffects = {
  pilePhase(ctx, _crew, _st, a) {
    setJob(ctx, 'job', str(a, 'site'), str(a, 'phase'));
  },
  pinPhase(ctx, _crew, _st, a) {
    setJob(ctx, 'pin', str(a, 'site'), str(a, 'phase'), num(a, 'leg'));
  },
} satisfies Record<string, EffectFn>;

const consentStop = (ctx: SimContext): string | null =>
  ctx.t < books(ctx).consent.stopUntil
    ? `consent stop: no piling until ${when(ctx, books(ctx).consent.stopUntil)}`
    : null;

export const pilingConditions = {
  /** No piling during a consent stop. */
  consent: (ctx) => consentStop(ctx),
  /** The package's curtain rings all laid round the site. */
  curtainDown(ctx, crew, _st, a) {
    const need = MITIGATION[taskPkg(crew)?.curtain ?? 'none'].rings.length;

    if (!need) return null;
    const h = hoseAt(ctx, str(a, 'site'));

    return h && h.rings.length >= need && h.rings.every((r) => r.laid >= 1) ? null : 'waits for the curtain (Bulldog)';
  },
  /** The curtain's air on (Anvil: whatever hose there is). */
  curtainAir(ctx, _crew, _st, a) {
    const h = hoseAt(ctx, str(a, 'site'));

    return !h || h.air > 0.6 ? null : 'waits for the curtain air (Bulldog)';
  },
  /** The curtain's air on (Atlas: unless her package has no curtain). */
  pinAir(ctx, crew, _st, a) {
    const h = hoseAt(ctx, str(a, 'site'));

    return taskPkg(crew)?.curtain === 'none' || (h && h.air > 0.6) ? null : 'waits for the curtain air (Bulldog)';
  },
  /** The other hammer isn't striking (the consent allows one at a time). */
  hammerFree(ctx, crew) {
    const o = crew.role === 'fiv' ? crewByRole(ctx, 'sscv') : crewByRole(ctx, 'fiv'),
      st = o?.plan[o.i];

    return o && o.state === 'working' && ['soft', 'drive'].includes(st?.id ?? '')
      ? `waits: ${vesselOf(ctx, o).name}'s hammer is working (one at a time)`
      : null;
  },
  /** A visual watch by day in Beaufort 4 or less, else passive acoustic monitoring if packed. */
  watch(ctx, crew) {
    if (visualWatchOk(ctx)) return null;

    return taskPkg(crew)?.pam ? null : 'the watch needs daylight and Beaufort 4, or PAM';
  },
} satisfies Record<string, ConditionFn>;

/** A marine mammal in the 500 m zone at the end of the watch holds the hammer 10 min at a time. */
function watchTick(ctx: SimContext, crew: Crew, s: Site, h: number, hours: number): void {
  if (usingPam(ctx, crew)) {
    const t = found(crew.task, "the pile's task");
    t.pam = (t.pam ?? 0) + h;
  }

  if (crew.progress < hours - 1e-6) return;
  const busy = ctx.marine.mammalsWithin(s.x, s.z, MMO_ZONE / ctx.K);

  if (busy.length) {
    crew.progress -= 1 / 6;
    crew.held = busy[0].label.toLowerCase();

    const t = found(crew.task, "the pile's task");

    if (!t.zoneNoted) {
      t.zoneNoted = true;
      note(ctx, `hammer held at ${s.name}: ${crew.held} in the 500 m zone`, 'warn', crew.id);
      notice(ctx, {
        key: `zone:${s.id}`,
        kind: 'zone',
        advisor: 'biologist',
        text: `The zone isn't clear at ${s.name}: ${crew.held} within 500 m. The observers hold the hammer.`,
      });
    }
  } else {
    crew.held = null;
    dropNotice(ctx, `zone:${s.id}`);
  }
}

const striking = (ctx: SimContext, crew: Crew, st: StepSpec, which: 'job' | 'pin', f: number, soft: boolean) => {
  const j = found(which === 'job' ? piling(ctx).job : piling(ctx).pin, `the hammer's ${which}`);

  if (soft) {
    j.energyDb = PILE.softStartDb * (1 - f);
    j.rate = (10 + 20 * f) / 60;
  } else {
    j.energyDb = 0;
    j.rate = PILE.strikesPerMin / 60;
    j.pen = f;
  }

  noiseCheck(ctx, crew, siteReq(ctx, stepSite(st)));
};

/** Which piling a step works on: the monopile job, or a jacket's pin pile. */
const WHICH = ['job', 'pin'] as const;

export const pilingTypes = {
  /** The observers' watch before the hammer (holds while a mammal is in the zone). */
  'pile.watch': {
    tick(ctx, crew, st, _f, h) {
      watchTick(ctx, crew, siteReq(ctx, stepSite(st)), h, num(st.p, 'hours'));
    },
  },
  /** The soft start: the hammer's energy ramping up (skipped if the package has none). */
  'pile.soft': {
    start(ctx, crew, st) {
      const which = oneOf(st.p, 'which', WHICH);
      setJob(ctx, which, stepSite(st), 'soft', st.leg);
      piling(ctx).pileNo++;

      if (!taskPkg(crew)?.soft) crew.progress = st.hours;
    },
    tick(ctx, crew, st, f) {
      striking(ctx, crew, st, oneOf(st.p, 'which', WHICH), f, true);
    },
  },
  /** Driving at full energy. */
  'pile.drive': {
    tick(ctx, crew, st, f) {
      striking(ctx, crew, st, oneOf(st.p, 'which', WHICH), f, false);
    },
    done(ctx, _crew, st) {
      if (stepArgs(st).which === 'pin') {
        found(siteReq(ctx, stepSite(st)).jkt, 'its jacket').legs = found(st.leg, "the pin's leg");
        piling(ctx).pin = null;
      }
    },
  },
  /** Hammer off: the monopile in. */
  'pile.finish': {
    done(ctx, crew, st) {
      const s = siteReq(ctx, stepSite(st)),
        a = vesselOf(ctx, crew);

      s.found = 1;
      s.future = false;
      crew.cargo -= 1;
      restructure(ctx);
      a.ignore = { x: s.x, z: s.z };
      const h = hoseAt(ctx, s.id);

      if (h) h.done = true;
      chargePackage(ctx, crew);
      piling(ctx).job = null;
      note(ctx, `monopile in at ${s.name}`, 'good', crew.id);
      ctx.events.emit('pile.done', { site: s.id });
    },
  },
} satisfies Record<string, StepType>;

/** The noise the marine sim hears; the piling's progress; a hammer's break repeats the watch. */
export function registerPilingHooks(ctx: SimContext): void {
  ctx.reg.hooks.work.push((c, crew, _st, f) => {
    const P = piling(c);

    if (P.job && crew.role === 'fiv') P.job.p = f;

    if (P.pin && crew.role === 'sscv') P.pin.p = f;
  });
  ctx.reg.hooks.pause.push((c, crew, st) => {
    if (st.id === 'drive' || st.id === 'soft') {
      // a break of more than 10 min repeats the watch
      const j = piling(c).job;

      if (j) {
        j.rate = 0;
        j.energyDb = -Infinity;
      }

      const watch = crew.plan
        .slice(0, crew.i)
        .reverse()
        .find((x) => x.id === 'watch');

      if (watch) crew.plan.splice(crew.i, 0, structuredClone(watch));
    }
  });
}

/** Hours until a piling crew's hammer is wanted (the steps before her watch). */
export function hoursToHammer(crew: Crew, est: (st: StepSpec) => number): number {
  let h = 0;

  for (let k = crew.i; k < crew.plan.length; k++) {
    const st = crew.plan[k],
      hrs = est(st);

    if (['watch', 'soft', 'drive'].includes(st.id)) return h;
    h += k === crew.i ? Math.max(0, hrs - crew.progress) : hrs;
  }

  return Infinity;
}

export { pileDone };
