// The runtime Mod API: the object the shell hands a mod's code. A mod imports only
// types from `@oog/api` (which re-exports these), so its build has no import to resolve and loads from any address
// into a running game; what it may call comes in as the `api` argument of its factory.
import { Experience, MOD_API_VERSION } from '../platform/content';
import { component as _component, resource as _resource, conforms, defineQuery } from '../kernel';
import { within as _within, wx as _wx } from '../game/owf/queries';
import { mount as _mount } from '../game/owf/ui';
import {
  button,
  card,
  draw,
  gauge,
  html,
  icon,
  nothing,
  pill,
  segmented,
  svg,
  table,
  tabs,
  win,
} from '../present/ui/kit';
import { Type } from '@sinclair/typebox';
import * as THREE from 'three';
import { SkinFile } from '../present/theme/skin';
import type { ModPlugin as _ModPlugin } from './mod-plugin';

import { spawnVessel } from '../game/owf/session/build';
import { CREW, VESSEL } from '../libs/maritime/components';
import { makeCrew } from '../game/owf/construct/plugin';
import { pending, sailStep, sequenceConfidence, vesselOf, workStep } from '../libs/maritime/jobs/engine';
import { ICON_NAMES } from '../present/theme/icons';

export const oogApi = {
  version: MOD_API_VERSION,
  resource: _resource,
  component: _component,
  within: _within,
  wx: _wx,
  mount: _mount,
  html,
  svg,
  nothing,
  draw,
  button,
  segmented,
  pill,
  tabs,
  table,
  gauge,
  card,
  win,
  icon,
  Type,
  // (a mod's vessel and its work)
  spawnVessel,
  makeCrew,
  conforms,
  /** A named query (its arguments' schema, its doc), for `reg.queries.add`. */
  defineQuery,
  VESSEL,
  CREW,
  vesselOf,
  sailStep,
  workStep,
  /** The crews waiting for the player's call, and the chance a call's sequence fits the weather (a policy's
   *  inputs: the player's place in a study). */
  pending,
  sequenceConfidence,
  /** three.js, for a view or a lens (render.views, render.lenses): the game's own copy. */
  three: THREE,
  /** The schemas of what a data module may hold, for its tests: an experience, a skin's file. */
  schemas: { Experience, SkinFile },
  /** Say something to the mod's own log (`module.logs`): the manager gives each mod its own. */
  log: (...what: (string | number | boolean | null)[]): void => console.info('[mod]', ...what),
};

export type OogApi = typeof oogApi;

/** A mod's code: given the API, it says what it adds (its sim plugins, its app hook). */
export type ModFactory = (api: OogApi) => _ModPlugin;

/** What each member of the API is, for the reference (`oog docs`: docs/reference/api.md): its call and
 *  what it does. Typed by the API's keys, so a member added without its line fails the type check. */
export const API_DOCS = {
  version: 'string: the API version this game hands out (a mod says the range it needs in its pack, `api`).',
  resource:
    'resource(name, schema, init?) → a key: state of the game, one per game (`ctx.store.resource(key)` reads and writes it). Saved, loaded and replayed.',
  component:
    'component(name, schema) → a key: state of an entity (`ctx.store.get(id, key)`, `ctx.store.set(id, key, value)`, `ctx.store.ids(key)`).',
  within: 'within(limit, weather) → boolean: whether the weather is within a limit (`ctx.content.rules.limits[key]`).',
  wx: 'wx(ctx, t = ctx.t) → the weather at a time: `{ hs, u10, hook, … }` (the sea in m, the wind in m/s).',
  mount:
    "mount(parent, tag, id, className?) → an element: a panel's root (`api.mount(hud.root, 'aside', 'myPanel', 'paper')`), drawn with `api.draw`.",
  html: 'html`…` → a View: a lit-html template, drawn with `api.draw(el, view)`.',
  svg: 'svg`…` → a View for SVG content.',
  nothing: 'nothing: an empty View (in a template: `${cond ? html`…` : api.nothing}`).',
  draw: "draw(element, view): draw a View into an element (a panel's `update` calls it).",
  button: "button({ label, on?, title?, click? }) → a View: the kit's button, in the skin's look.",
  segmented: 'segmented(choices: { id, label }[], current, pick) → a View: a row of choices, one on.',
  pill: "pill(text, tone: 'ok' | 'mid' | 'no') → a View: a small tag.",
  tabs: 'tabs(choices: { id, label }[], current, pick) → a View: a tab list, one open.',
  table: 'table({ head?, rows, cls? }) → a View: a table (a row is its cells: text, a number set right, or a View).',
  gauge:
    "gauge({ label, value, max = 1, unit?, tone?: 'ok' | 'mid' | 'no', digits? }) → a View: a value against its most, as a bar.",
  card: 'card({ title, sub?, body, actions? }) → a View: a titled part of a window.',
  win: "win({ title, sub?, close?, body }) → a View: a window's title bar (a close button with `close`) over its body, drawn into a `paper` mount.",
  icon: `icon(slot, title?) → a View: an icon slot, drawn as the worn skin draws it (a skin's file may bring a picture for any: its \`icons\`). The slots: ${ICON_NAMES.join(', ')}.`,
  Type: 'TypeBox: the schemas of resources, components, queries, commands and a mod’s own data (`api.Type.Object({ … })`).',
  spawnVessel:
    'spawnVessel(ctx, rosterEntry) → her Vessel: a vessel put in the world from a roster entry (`ctx.content.fleet.roster`); check `ctx.store.exists(id)` first.',
  makeCrew:
    'makeCrew(ctx, id) → a Crew for a spawned vessel (her terms from `rules.vessels[id]`): `ctx.store.set(id, api.CREW, crew)`.',
  conforms: 'conforms(schema, value) → boolean: whether a value is what a schema says (narrows its type).',
  defineQuery:
    'defineQuery(name, argsSchema, doc, read(ctx, args), resultSchema?) → a query, for `reg.queries.add(name, query, doc)`; agents, panels (`hud.ctx.query`) and studies read it by name.',
  VESSEL:
    'The vessel component: `{ id, name, kind, role, pos: { x, z }, heading, v, state, alongside, hidden, onshore, … }` (docs/reference/components.md).',
  CREW: 'The crew component: `{ id, role, state, plan: StepSpec[], i, progress, … }`: her plan and the step in hand (`plan[i]`).',
  vesselOf: 'vesselOf(ctx, crew | id) → her Vessel.',
  sailStep:
    "sailStep(ctx, crew, to: { x, z } | null, label, opts?) → a step: she sails there (the map's metres; the quay is `ctx.map.quay`).",
  workStep:
    "workStep(id, label, hours, act, limit | null, opts?) → a step: she works there `hours` (`act` sets her efficiency; `opts.type` a step type of a plugin's).",
  pending:
    "pending(ctx) → the crews waiting for the player's GO (a policy answers them: `ctx.commands.dispatch('go', …)`).",
  sequenceConfidence:
    'sequenceConfidence(ctx, crew) → `{ p, … }`: the chance her sequence fits the weather in the forecast.',
  three: "three.js (the game's copy): for a view or a lens (`render.views`, `render.lenses`).",
  schemas: 'The schemas of what a data module may hold, for its tests: `Experience`, `SkinFile`.',
  log: "log(...words): a line in the mod's own log (`module.logs`, `mods.logs`).",
} satisfies Record<keyof OogApi, string>;

/** What a mod's code is handed besides the API, for the reference: the contexts its hooks are called with. */
export const CONTEXT_DOCS = {
  'SimPlugin.register({ game, reg, schedule, commands, events })':
    "A sim plugin registers here: `reg.roles`, `reg.stepTypes`, `reg.effects`, `reg.limitFns`, `reg.queries`, `reg.commands` (its own, run by `plugin.command`); `schedule.add({ id, order, run(ctx, dtH) })` (a system each substep; `cadence: 'turn'` for a turn); `events.on(type, fn)`. `game` is the game as a SimContext. `dispose(why)` is called with `'unload'` or `'reload'`: what it registered here (the registries, the schedule, its event listeners) goes by itself; dispose takes back what it made otherwise (an entity it spawned, a timer).",
  SimContext:
    "What a system, a role's plan, a step type and a query are given: `store`, `content` (the packs' data, a mod's own under `content.extra[id]`), `scenario`, `map` (`quay`, `anchorage(kind)`, `worldToPort`, `portToWorld`), `t` (game hours), `rng(name)`, `cls(vessel)`, `windNow()`, `sun()`, `events`, `commands`, `reg`.",
  'ModPlugin.app(app)':
    'An app hook: `app.present.panels.add(id, { id, make: (hud) => panel })`, `app.present.render.views` / `.lenses`, `app.present.keys` / `.actions`, `app.present.modes` (a way to play).',
  'Hud and its ctx':
    "A panel's `make(hud)` gets the HUD: `hud.root` (mount into it), `hud.ctx.game()` (the game now), `hud.ctx.query(name, args?)`, `hud.ctx.dispatch(type, payload)`, `hud.ctx.app` (the app's view: `sel`, `lens`, `mode`), `hud.toast(text)`. A panel is `{ update?(dt), close?() }` (`update` each frame; `close` on Esc, true if it was open).",
  Coordinates:
    "World metres: x east, z south, the farm round the OSS at (0, 0). The port's own frame (berths, moorings, the coast) is turned to face the farm: `ctx.map.portToWorld(lx, lz)` and `worldToPort(x, z)`; the quay is `ctx.map.quay`.",
} as const;
