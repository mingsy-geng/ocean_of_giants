// The construction phase's command handlers: every player (and AI) action on the campaign, validated.
import { packageRefused } from './pack';
import type { CommandBus } from '../../../kernel';
import type { SimContext } from '../../../libs/maritime/context';
import type { SimCommandResults, SimCommands } from '../session/commands';
import { CREW, WIND, childOf } from '../../../libs/maritime/components';
import { JOBS, go } from '../../../libs/maritime/jobs/engine';
import { dropNotice, note, NOTICES } from '../../../libs/maritime/journal';
import { books, cable, siteReq, turbineSites } from './helpers';
import { mobiliseYours } from './systems/mobilise';
import { answerStorm } from './systems/storm';
import { orderSurvey } from './survey';
import { order, unqueue } from './orders';
import { hammerStarted, requestCurtain } from './piling';
import { MITIGATION } from '../../../libs/maritime/env/noise';
import { setHelm } from './helm';
import { found } from '../../../kernel';
import { STABILITY } from '../../../libs/maritime/env/wakes/models';

/** Answer a notice: mobilise (or not yet), a guard vessel over an exposed cable, a standing order for them. */
export function answerNotice(ctx: SimContext, key: string, action: string): void {
  const notices = ctx.store.resource(NOTICES),
    n = notices.find((x) => x.key === key),
    B = books(ctx);

  if (!n) return;

  if (n.kind === 'mobilise') {
    const crew = n.crew ? ctx.store.get(n.crew, CREW) : undefined;

    if (action === 'mobilise') mobiliseYours(ctx, found(n.crew, "the notice's crew"));
    else if (crew)
      crew.mobAsk = {
        t: ctx.t,
        stock: B.stock,
        sets: B.sets,
        ready: turbineSites(ctx).filter((s) => s.found === 2 && s.stage === 0).length,
      };
  }

  if (n.kind === 'exposed' && (action === 'always' || action === 'never')) {
    // a standing choice: no more asking
    B.guardPolicy = action;

    for (const o of notices.filter((x) => x.kind === 'exposed' && x.key !== key)) {
      const c = cable(ctx, o.cable);

      if (c && action === 'always') c.guard = true;
      dropNotice(ctx, o.key);
    }
  }

  if (n.kind === 'exposed') {
    const c = cable(ctx, n.cable);

    if (c && (action === 'guard' || action === 'always')) {
      c.guard = true;
      note(ctx, `guard vessel on station over the cable to ${siteReq(ctx, childOf(c)).name}`, 'info');
    }
  }

  dropNotice(ctx, key);
}

const crewOf = (ctx: SimContext, id: string) => ctx.store.get(id, CREW);

/** A crew a command names, once `noCrew` has passed it. */
const crewReq = (ctx: SimContext, id: string) => ctx.store.req(id, CREW);

const noCrew = (ctx: SimContext, p: { crew: string }) => (crewOf(ctx, p.crew) ? null : `no crew '${p.crew}'`);

export function registerCommands(bus: CommandBus<SimContext, SimCommands, SimCommandResults>): void {
  bus.register('go', { validate: noCrew, apply: (ctx, p) => go(ctx, p.crew, p.source ?? 'player') });
  bus.register('withdrawGo', {
    validate: noCrew,
    apply: (ctx, p) => {
      const c = crewReq(ctx, p.crew);
      c.committed = false;
      c.decisionPending = false;

      return { ok: true };
    },
  });
  bus.register('order', { validate: noCrew, apply: (ctx, p) => ({ ...order(ctx, p.crew, p.site, p.mode) }) });
  bus.register('unqueue', {
    validate: noCrew,
    apply: (ctx, p) => {
      unqueue(ctx, p.crew, p.target);

      return { ok: true };
    },
  });
  bus.register('mobilise', { validate: noCrew, apply: (ctx, p) => mobiliseYours(ctx, p.crew) });
  bus.register('answerNotice', {
    validate: (ctx, p) => {
      const keys = ctx.store.resource(NOTICES).map((n) => n.key);

      return keys.includes(p.key)
        ? null
        : `no notice '${p.key}' (${keys.length ? `open: ${keys.join(', ')}` : 'none is open'}; the store's notices resource holds them)`;
    },
    apply: (ctx, p) => {
      answerNotice(ctx, p.key, p.action);

      return { ok: true };
    },
  });
  bus.register('setStormChoice', {
    validate: (ctx, p) => {
      const call = books(ctx).stormCall,
        on = call ? Object.keys(call.choices) : [];

      return (
        noCrew(ctx, p) ??
        (!call
          ? 'no storm call (one comes with a storm: the `storm` event)'
          : on.includes(p.crew)
            ? null
            : `'${p.crew}' is not on the storm call (on it: ${on.join(', ') || 'no one'})`)
      );
    },
    apply: (ctx, p) => {
      found(books(ctx).stormCall, 'the storm call').choices[p.crew] = p.choice;

      return { ok: true };
    },
  });
  bus.register('answerStorm', {
    validate: (ctx) => (books(ctx).stormCall ? null : 'no storm call (one comes with a storm: the `storm` event)'),
    apply: (ctx) => {
      answerStorm(ctx);

      return { ok: true };
    },
  });
  bus.register('orderSurvey', { apply: (ctx, p) => ({ ...orderSurvey(ctx, p) }) });
  bus.register('setPackage', {
    validate: (ctx, p) =>
      noCrew(ctx, p) ??
      packageRefused(ctx, p.pkg) ??
      (!p.toDefault && crewReq(ctx, p.crew).task?.pkg && hammerStarted(ctx, crewReq(ctx, p.crew))
        ? 'The hammer has started: the package is set for this pile'
        : null),
    apply: (ctx, p) => {
      const crew = crewReq(ctx, p.crew),
        def = p.toDefault || !crew.task?.pkg;

      const pkg = def ? crew.pkgDefault : crew.task?.pkg;

      if (!pkg) return { ok: false, why: 'she has no mitigation package' };
      Object.assign(pkg, p.pkg);

      if (!def && crew.task?.site) requestCurtain(siteReq(ctx, crew.task.site), pkg);

      return { ok: true, curtain: MITIGATION[pkg.curtain].label };
    },
  });
  bus.register('packageAsDefault', {
    validate: noCrew,
    apply: (ctx, p) => {
      const crew = crewReq(ctx, p.crew);

      if (!crew.task?.pkg) return { ok: false, why: 'no pile in hand' };
      crew.pkgDefault = { ...crew.task.pkg };

      return { ok: true };
    },
  });
  bus.register('setThreshold', {
    validate: noCrew,
    apply: (ctx, p) => {
      crewReq(ctx, p.crew).threshold = Math.max(0, Math.min(1, p.threshold));

      return { ok: true };
    },
  });
  bus.register('setManual', {
    validate: noCrew,
    apply: (ctx, p) => {
      const c = crewReq(ctx, p.crew);
      c.manual = p.manual;
      c.decisionPending = false;

      return { ok: true };
    },
  });
  bus.register('setNightRule', {
    validate: noCrew,
    apply: (ctx, p) => {
      crewReq(ctx, p.crew).nightRule = p.rule;

      return { ok: true };
    },
  });
  bus.register('setStandby', {
    validate: noCrew,
    apply: (ctx, p) => {
      crewReq(ctx, p.crew).standby = p.standby;

      return { ok: true };
    },
  });
  bus.register('setGranularity', {
    apply: (ctx, p) => {
      ctx.store.resource(JOBS).granularity = p.granularity;

      return { ok: true };
    },
  });
  bus.register('setOrder', {
    validate: (ctx, p) => noCrew(ctx, p) ?? (crewReq(ctx, p.crew).manual ? null : 'a standing order is for yours'),
    apply: (ctx, p) => {
      crewReq(ctx, p.crew).order = p.order && {
        ...p.order,
        goAt: Math.max(0, Math.min(1, p.order.goAt)),
        waitBelow: Math.max(0, Math.min(1, p.order.waitBelow)),
      };

      return { ok: true };
    },
  });
  bus.register('setStormWatch', {
    apply: (ctx, p) => {
      books(ctx).stormWatch = p.on;

      return { ok: true };
    },
  });
  bus.register('helm', { validate: noCrew, apply: (ctx, p) => setHelm(ctx, crewReq(ctx, p.crew), p.helm) });
  bus.register('setWind', {
    validate: (_ctx, p) =>
      p.stability === undefined || p.stability in STABILITY
        ? null
        : `no stability '${p.stability}' (${Object.keys(STABILITY).join(', ')})`,
    apply: (ctx, p) => {
      const W = ctx.store.resource(WIND);

      if (p.from != null) W.from = p.from;

      if (p.fixed !== undefined) W.fixed = p.fixed;

      if (p.stability) W.stability = p.stability;

      return { ok: true };
    },
  });
}
