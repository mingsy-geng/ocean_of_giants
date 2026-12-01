// The generic step types and effects every phase can use: sailing, working, holding a station on DP, jacking up or
// down, a trip off the map; effects that write the log or change a crew's cargo. Phases add their own (construct/).
import type { EffectFn, StepType } from '../context';
import { SITE as SITE_KEY, type P2 } from '../components';
import { restructure } from '../fleet/structures';
import { note, when } from '../journal';
import { vesselOf } from './engine';
import { num, oneOf, optPlace, str } from './spec';

export const coreStepTypes = {
  /** Sail to `to` (resolved as it starts if it has a resolver); the engine does the rest. */
  sail: {},
  /** Work in place: progress at the step's efficiency; behaviour comes from its effects. */
  work: {},
  /** Ease onto a station (x, z, heading) on DP: the step every station job starts with. */
  position: {
    start(ctx, crew, st) {
      const a = vesselOf(ctx, crew);
      a.path = null;
      a.hold = 1e9;

      const station = st.resolve
        ? ctx.reg.resolvers.require(st.resolve.fn)(ctx, crew, st, st.resolve)
        : (optPlace(st.p, 'station') ?? null);

      (st.rt ??= {}).station = station && { ...station };
    },
    tick(ctx, crew, st, _f, h) {
      const a = vesselOf(ctx, crew);

      const s: P2 & { heading?: number } = optPlace(st.rt, 'station') ?? a.pos,
        heading = s.heading ?? a.heading,
        k = Math.min(1, h / 0.12);

      a.v = 0;
      a.heading += Math.atan2(Math.sin(heading - a.heading), Math.cos(heading - a.heading)) * k;
      a.pos.x += (s.x - a.pos.x) * k;
      a.pos.z += (s.z - a.pos.z) * k;
    },
  },
  /** Jacking up or down: the legs to the seabed, the hull out of the water, or back. */
  jack: {
    start(ctx, crew, st) {
      const a = vesselOf(ctx, crew);
      a.path = null;
      a.hold = 1e9;
      a.v = 0;

      if (st.p?.dir === 'up') {
        a.stationary = true;
        restructure(ctx);
      }
    },
    tick(ctx, crew, st, f) {
      vesselOf(ctx, crew).jack = st.p?.dir === 'up' ? f : 1 - f;
    },
    done(ctx, crew, st) {
      const a = vesselOf(ctx, crew),
        up = st.p?.dir === 'up';

      a.jack = up ? 1 : 0;
      a.stationary = up;

      if (!up) {
        a.hold = 0;
        const s = st.site ? ctx.store.get(st.site, SITE_KEY) : undefined;
        a.ignore = s ? { x: s.x, z: s.z } : null;
      }

      restructure(ctx);
    },
  },
  /** Off the map for a while (the quarry, the yard, the fabricator): hidden, and back where she left. */
  away: {
    start(ctx, crew, st) {
      const a = vesselOf(ctx, crew);
      a.hidden = true;
      a.path = null;
      a.hold = 1e9;
      crew.away = true;
      note(ctx, `${st.label.toLowerCase()}: off the map, back ${when(ctx, ctx.t + st.hours)}`, 'info', crew.id);
      ctx.events.emit('away', { crew: crew.id });
    },
    done(ctx, crew) {
      const a = vesselOf(ctx, crew);
      a.hidden = false;
      crew.away = false;
      a.hold = 0;
    },
  },
} satisfies Record<string, StepType>;

const NOTE_KINDS = ['info', 'good', 'warn', 'bad', 'auto'] as const;

export const coreEffects = {
  /** Write the log: { text, kind }. */
  note(ctx, crew, _st, a) {
    note(ctx, str(a, 'text'), a.kind == null ? 'info' : oneOf(a, 'kind', NOTE_KINDS), a.game ? null : crew.id);
  },
  /** Change her cargo: { add } or { set }. */
  cargo(_ctx, crew, _st, a) {
    if (a.set != null) crew.cargo = num(a, 'set');
    else crew.cargo += num(a, 'add');
  },
  /** Back on the map after a trip away. */
  back(ctx, crew) {
    note(ctx, 'back on the map', 'info', crew.id);
    ctx.events.emit('back', { crew: crew.id });
  },
} satisfies Record<string, EffectFn>;
