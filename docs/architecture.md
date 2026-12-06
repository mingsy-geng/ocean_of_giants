# Architecture

Ocean of Giants is an offshore wind farm game built on an engine that is not the game. The engine is a deterministic,
headless core, content packs, maritime libraries, a presentation layer and a shell that runs them in one page; the
game is plugins and packs on it. Mods load into the running game, editors work inside it, and agents drive and extend
it through one protocol. This document says how the parts fit. The generated [reference](reference/README.md) lists
every registry, content key, command, query, event and call; [MODDING.md](MODDING.md), [EXTENDING.md](EXTENDING.md)
and [AGENTS.md](../AGENTS.md) are the guides; the game's design is in [../design/](../design/README.md).

## 1. The engine and the game

The page is the **shell** (`src/shell/shell.ts`). By its address it mounts one of three **activities**, and swaps them
in place as the address changes: the main menu (no `?mode=`), the **Chart Room** (`?mode=develop`: the development
phase, from the lease to the final investment decision, FID, in monthly turns) and the **3D world** (`?mode=classic`,
`command`, `fleet`, `watch`, `operate`: construction and operations, an hourly simulation of the sea, the weather and
the fleet). One **session** carries a project through them: the farm drawn in the Chart Room is the farm built and
then run in the 3D world, in one store, with one log and one save.

**How data flows.** Everything that changes the game is a command; everything that shows it reads plain data:

```
 player (keys, clicks, panels) · editor · director · agent · policy
            │ commands: { type, payload }, checked against their schemas, logged
            ▼
 session ─ store (entities, components, resources) ◄─ schedule: systems, each substep (≤ 0.1 h) or turn (a month)
            │ events (plain payloads)      │ named queries and the read model (plain data)
            ▼                              ▼
 present: render (the 3D diorama) · ui (the kit and the panels) · audio · theme (the skin)
```

Content (the packs' data: the rules, the fleet, the maps, the scenarios…) is read-only to the sim. It changes only by
revisions: a pack loaded, or a logged `content.patch` or `edit.apply` command. A session's log (its commands, its
integration steps, the code loaded into it) replays it exactly.

## 2. Principles

1. **A deterministic, headless core.** The kernel, the platform, the maritime libraries and the game's sim use no
   DOM, no three.js, no wall-clock time and no `Math.random` (lint enforces it); randomness is seeded streams.
2. **All state is plain data in one store**, so a save is a snapshot and a replay is the log.
3. **Behaviour is registered by key, and content is data that names it** (a vessel's `role`, a step's `type`).
4. **Commands go in; events and queries come out.**
5. **Presentation is an adapter.** The sim never imports it.
6. **Whatever registers can unregister.** Every registration has an owner (the plugin that made it). Unloading an
   owner removes all it added and restores what it overrode; hot reload is unloading, then loading again. In the
   presentation, a listener or a frame callback belongs to the activity that made it (its `AbortSignal`), and goes
   when it unmounts.
7. **Every contract has a schema:** content, commands, events, queries, saves, pack manifests and the protocol's
   calls. A schema is data (TypeBox, which is JSON Schema). Validation, the editors' forms, the agents' tools and the
   reference all read it, and the TypeScript types derive from it (`Static<typeof S>`).
8. **One session, one page.** A session holds a project from the lease to operations: one store, one log, one save.
   The address is a link into it, never a reason to reload.
9. **The engine is not the game.** The kernel, the platform and the maritime libraries know nothing of offshore
   wind's phases: `libs/` names no game (a game declares its types by augmenting `GameTypes`). The game is plugins
   and packs on them, and an experience is one composition of them.
10. **Panels say what; the skin says how.** A panel composes the kit's primitives and names roles (a gauge against a
    limit, a warning pill). Every colour, line, font and icon comes from the skin, and the look of the whole interface
    is one pack (section 12).

## 3. Layers

```
 mods/            mods: packs and their code, against the Mod API alone
 ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 api/             the Mod API, `@oog/api`: types, and the object handed to a mod (a facade over the layers below)
 shell/           the page: activities, addresses, mods, saves, experiences, the page's engine host
 editor/          the editors inside the game (beside the shell: they reach the game through its host)
 agent/           the protocol: the engine host, its calls, the world they drive (a page or a Node process)
 ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 game/owf/        ui · chartroom · menu: the game's panels, the Chart Room, the main menu
 present/         render (the diorama) · ui (the kit, the HUD) · audio · director (the tour), over theme (the skin)
 ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 game/owf/        session · develop · construct · operate · queries · content: the game's sim and its read model
 libs/maritime/   sea, weather and climate, bathymetry, wakes, fleet and navigation, the job engine, marine life
 platform/        content packs: manifests, patches, load order, revisions, versions, pack folders, experiences
 kernel/          store, schedule, buses, registries, owners, plugin host, queries, log, schema, rng, codec
```

Imports point down. ESLint's zones (`eslint.config.js`) enforce it:

- `kernel/` imports nothing above it; `platform/` no maritime model and no game; `libs/` no game and no presentation.
- The game's sim never imports its panels, the presentation, the shell, the editors or the Mod API. The presentation
  reads the game through its read model (`game/owf/queries`) and its content.
- Inside `present/`, the adapters `render/`, `ui/` and `audio/` don't import each other; they share `theme/`, which
  imports none of them. The game's panels are UI adapters too: no `render/`, `audio/`, shell or editor.
- The editors reach the game through their host (`shell/editor-host.ts`), never the shell or the game's panels. The
  shell doesn't import mods: it loads their built code.
- **Mods import `@oog/api` only** (a lint rule on `mods/**`), and only its types: the runtime API is handed to a mod's
  factory, so a built mod has nothing to resolve and loads from any address. `@oog/api` is an alias of
  `src/api/index.ts` (`tsconfig.json`, `vite.config.ts`, `vitest.config.ts`), external to a mod's build. The API is
  versioned (`MOD_API_VERSION`, `platform/content/semver.ts`); a pack declares the range it needs (`api`), and one the
  game's version doesn't satisfy is refused as it loads.

## 4. The kernel

| Module     | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `owners`   | Ownership. A game's registries, schedule, buses and hook lists share one `Owners`. While a plugin registers, its id is the current owner (`as(owner, fn)`), and everything added meanwhile, by whatever path, is stamped with it; `drop(owner)` drops it from every part. What the game adds outside a plugin is `core`'s.                                                                                                                                                  |
| `registry` | `Registry<T>(kind, owners)`: `add(key, value, doc)` (a key already there is an error); `override` stacks an entry over another, and the top wins; `dropOwner(owner)` removes its entries and pops its overrides, restoring what was under them. `get`, `require` (its error names the registry and its keys), `has`, `keys`; `describe()` lists key, owner, doc and the owners beneath. A key keeps its first place, so a plugin unloaded and loaded again lists as before. |
| `plugin`   | `Plugin<Api> { id, dependsOn?, register(api), dispose?(why) }` and the `PluginHost`: each plugin registered once, after what it depends on (a cycle is refused), as its own owner. `unload(id)` unloads its dependents first (the last loaded first), drops each, then calls `dispose('unload')`; `reloadSync(plugin, api)` unloads with `'reload'` and registers it and its dependents again in dependency order; `checkUnload` compares the registries before and after.  |
| `schedule` | Systems `{ id, order, cadence?, enabled?, run(ctx, dtH) }` in order (0 the clock, 10–60 the environment and the fleet, 100–299 the phase, 300 life; ties keep the order they were added in). A `substep` system runs each substep, a `turn` system each turn. Owned; a system can be switched off and on (`systems.set`).                                                                                                                                                   |
| `commands` | The command bus: a handler `{ validate?, apply }` returns `{ ok, why? }` and what it adds. Handlers are owned, and a replacement stacks over the one beneath. The schemas are tables by type (`SimCommands`, the Chart Room's `DevCommand`): a strict game (development, the tests) checks every payload, and a command from outside (`dispatchJson`) is always checked. Applied commands are logged.                                                                       |
| `events`   | A typed event bus (`SimEvents`): payloads are ids and plain data, never live objects; a strict game checks them. Listeners a plugin adds are its own.                                                                                                                                                                                                                                                                                                                       |
| `query`    | A named query `{ args, doc, result?, run }`: its arguments checked, its result copied to plain data (`defineQuery`). The tests, the batch runner, panels and agents call it by name.                                                                                                                                                                                                                                                                                        |
| `store`    | Entities (string ids), components and resources, ECS-style; references are ids, iteration is in spawn order. A key (`component(name, schema?, version)`, `resource(name, schema?, init?, opts)`) carries its schema and version; a resource may have a codec (a typed array as run-length text) or be transient. `snapshot()` and `restore()` are plain data; `check()` names what breaks the schemas; `versions()` is what a save records.                                 |
| `log`      | The session log: each command with its payload and whether it was carried out (`cmd`), the integration steps with their lengths (`step`, a run of equal steps one entry), and the code loaded mid-session (`code`: a mod loaded, reloaded or unloaded, a script run, each by its hash, the code kept beside the entries). A game replayed from its log is the game, state for state.                                                                                        |
| `schema`   | TypeBox's pieces: `doc` (a description on a schema), `TJson`, `TJsonObject`, `conforms`, `issues` (each with its path), `expectSchema`, `tableCheck`, `uncommented` (comment keys such as `_about` set aside before a check).                                                                                                                                                                                                                                               |
| others     | `rng` (seeded mulberry32 streams, a stream's state one number, saved with the game), `codec` (JSON that keeps Infinity and NaN; run-length coding), `hash` (a short FNV-1a hash for naming content), `json`, `lookup`, `math`, `text`.                                                                                                                                                                                                                                      |

Ownership is the one idea everything below depends on. A plugin never stamps its id itself: the host registers it as
its owner, so whatever it adds, through its API or through the game it is handed, is its own.

## 5. Plugins and the Mod API

| Host                               | Built-in plugins                                                                                                                                                                                                                         | A plugin is handed                              |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| sim (each `Game`)                  | `maritime.core` (the world's systems, the core step types, effects and arrivals, the queries `time`, `weather`, `crews`), `owf.construct` (the construction phase), `owf.operate` (operations), then the mods' sim plugins               | `{ game, reg, schedule, commands, events }`     |
| app (the 3D app, `app-plugins.ts`) | `present.render` (each role's work, each class's gear), `owf.ui` (the HUD's panels), `owf.modes` (the ways to play), `shell.keys` (the key map), `shell.editor` (Shift+E), `shell.mods` (Shift+M), then each mod's app hook under its id | `{ app, panels, render, keys, actions, modes }` |

The development phase is not a plugin: it is its own game, a `DevGame`, with its own command bus and month schedule
(section 7). The Chart Room has registries of its own (`chartroom/model.ts`), filled as it opens by the mods'
`chartroom` hooks.

**A mod's code** is a factory: it imports types from `@oog/api`, is handed the API (`OogApi`, `shell/mod-api.ts`) and
returns a `ModPlugin` (sim plugins, an app hook, a Chart Room hook):

```ts
const exampleTug: ModFactory = (api) => ({
  sim: [{ id: 'example-tug', dependsOn: ['owf.construct'],
    register({ game, reg }) {
      reg.roles.add('tug2', { id: 'tug2', plan: (ctx, crew) => patrol(api, ctx, crew) }, 'Puffin keeps a patrol');
      if (!game.store.exists('tug2')) spawnPuffin(api, game);
    },
    dispose: () => leave() }], // what the registries can't see: the vessel it spawned
  app: (app) => app.present.panels.add('tugCard', { id: 'tugCard', make: (hud) => tugCard(api, hud) }),
});
```

`OogApi` holds what a mod can't import: state in the store (`resource`, `component`), `defineQuery`, `Type`
(TypeBox), `conforms`, the sim's helpers (`within`, `wx`, `spawnVessel`, `makeCrew`, `vesselOf`, `sailStep`,
`workStep`, `pending`, `sequenceConfidence`, `VESSEL`, `CREW`), the kit (`html`, `svg`, `draw`, `mount` and the
primitives), `three`, `schemas`, `log` and `version` ([reference/api.md](reference/api.md)). A mod's sim plugins
register after the built-in ones, in dependency order; its app hook becomes an app plugin under its id. Unloading the
mod unloads them by owner; reloading it is `reloadSync` on each (`shell/hot.ts`), and the HUD swaps the panels it
owned for those it owns now. A clash (two plugins adding one key) is an error as the second registers.

**What can be registered:**

| Where                          | Registries                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| sim (`reg`, `schedule`)        | `phases`, `roles`, `stepTypes`, `conditions`, `resolvers`, `limitFns`, `effects`, `arrivals`, `queries` (with argument and result schemas), `commands` (a plugin's own, dispatched as `plugin.command { name, args }`); the job hooks as owned lists (`work`, `pause`, `abort`, `eta`, `planGuards`, `planChecks`, `interrupt`); systems; event listeners |
| present (`app.present.render`) | `work` (a role's work presenter), `gear` (a class's gear), `views` (something of the sim drawn in the 3D world), `lenses` (a view shown while its lens is on)                                                                                                                                                                                             |
| HUD and shell (`app.present`)  | `panels`; `keys` (a key or a chord to an action), `actions`; `modes` (the ways to play: their panels, what holds the clock, their set-up)                                                                                                                                                                                                                 |
| Chart Room (`chartroom(reg)`)  | `lenses` (a lens it paints), `tools` (a tool's click on the chart), `cards`                                                                                                                                                                                                                                                                               |

A mod reaches agents through what it registers: its queries (`query.run`) and its commands (`plugin.command`).
`inspect.registries` lists the sim's registries with each entry's owner and doc.

## 6. Content

**The content** is one TypeBox schema, `Content` (`game/owf/content/types.ts`): `rules`, `fleet`, `maps`,
`scenarios`, `operations`, `develop`, `captains`, `audio`, `music`, `species` and the rest
([reference/content.md](reference/content.md)), the TypeScript types derived from it. A schema's descriptions (`doc`)
are what the inspector shows and the reference prints.

**Packs.** A pack is a folder with a manifest (`pack.json`) naming its files by content key. Packs load in order (the
core, then the mods an address names), and each patches what came before (`platform/content/packs.ts`): objects merge
by key; arrays and plain values replace; `{ "$replace": true, … }` replaces an object whole; `"$delete"` as a value
removes the key; `{ "$by": "id", "items": [...] }` merges an array of objects by a key (an item's `"$delete": true`
removes it), so a mod adds a vessel to the roster without copying the roster. Each pack is checked as it loads, on the
tables it touched, and the whole content after; an error names the pack, the file, the key and the path
(`content pack example (rules.json): rules /limits/tow/hs: Expected number`). A key the game doesn't know lands in
`content.extra`, unchecked, for the mod's own code (`api.conforms` checks it); `extra.theme` and `extra.layout` are a
pack's theme over the skin and its windows' places.

```json
{ "id": "example-tug", "version": "1.0.0", "name": "Example: Puffin, a harbour tug on patrol", "kind": "code",
  "dependsOn": { "core": "*" }, "files": { "fleet": "fleet.json", "rules": "rules.json", "tug": "tug.json" },
  "assets": { "models": { "tug2": { "url": "../../models/vessel-ahts.glb", "source": "the core's anchor handler" } } },
  "code": "code/index.js" }
```

The manifest (`PackManifestFile`): `id` (lower case, digits, dots and dashes), `version`, `name` (its title in the mod
manager); `api`, the Mod API range it needs (absent: any); `dependsOn`, the packs that must load first (ids, or ids
with version ranges); `files` (maps and scenarios by id); `kind`, `data` (safe to share), `code` (runs code: the mod
manager says so) or `skin` (section 12), by default `code` if there is `code`; `assets` by kind and key, each
`{ url, meta?, parts?, source?, licence?, face? }`. Keys starting `_` are comments.

**Where packs live:** under `public/`, served as files by the dev server, the desktop build and any static host, so a
pack is fetched as it is, with no build step. Every address is made by one table (`PACK_DIRS`, `packFile`:
`platform/content/folders.ts`): the core pack in `data/core/`, the skins in `data/skins/<id>/`, mods in `mods/<id>/`
(their source is the project's own `mods/<id>/`, built into `public/mods/<id>/code/`), and plain data files: the
pre-designed farms (build packs) in `data/farms/`, experiences in `data/experiences/`, the capture director's scripts
in `data/capture/`, the Chart Room's tour in `data/tutorial/`. A pack's folders of media (`assets.folders`: portraits,
art, music, voices) are found through `inFolder`, so a pack can bring its own.

**Assets** merge by kind and key, a later pack's winning (`assetsOf`); `shell/assets.ts` resolves their addresses. The
3D app loads the models at boot; a model a mod brings is loaded on first use, and one whose address changes is loaded
again and the vessels using it rebuilt (`Presenter.syncVessels`).

**Revisions.** A game's content changes only through its `ContentRevisions` (`platform/content/revisions.ts`).
`patch(key, ops, by)` applies a JSON Patch (`add`, `remove`, `replace`, `test`) to a key, checks the key's schema and
returns the inverse; `set(key, value, by)` swaps a key whole (a pack loaded or unloaded). Each change commits a
revision `{ n, keys, paths, by }` and swaps the changed key's value, so unchanged keys are shared. Consumers **watch**
the keys they derive from: `revisions.watch('maps', rebuild, signal)` (or `'*'`).

**The workspace pack.** The editors' edits are kept in the browser as a pack (`editor/workspace.ts`: each edited
target whole, with `$replace`); `?mods=@workspace` loads it like any mod, and exported it is a mod (section 9).

## 7. The session and the shell

**A session is one project** (`OwfSession`, `game/owf/session/session.ts`): its content, seed and sim plugins, one
store, one log, and the game of its phase. Its resources are `session` (the phase, `develop`, `construct` or
`operate`; the seed; from FID the build pack, or the scenario it started at), `develop.state` (the development
game's state, the same object the Chart Room's commands change) and `construct.record` (the construction as it
ended, kept into operations).

**The development phase** is a `DevGame` (`game/owf/develop/`) over the session's store. Its state is the
`develop.state` resource; the zone's hidden truth (the seabed, the wind, the contacts) is drawn again from the content
and the seed, never saved. The month is a schedule of `turn` systems (`develop.month`, `surveys`, `market`,
`consent`, `grid`, `cfd`, `bands`, `budget`, `gust`). Each member of the `DevCommand` union is a command on a kernel
command bus (`devSession`), checked against its schema and logged in the session's log; the ledger is computed from
the state (`ledgerOf`).

**The phases hand over** in the same store and log. `toConstruction()`, once FID says Go, puts the build pack in
`session.pack`, makes it the scenarios `develop-build` and `develop-check`, and builds a construction game over the
store. `toOperations()`, once the farm is built, clears the store but for `develop.state`, writes `construct.record`
and builds the farm again as an operating one. Each hand-over is a `session.phase` entry in the log, so a session
replays across it. The protocol's call is `session.handover`; in the page, the address continues the carried session
(`&pack=build` after FID, `?mode=operate&pack=check` after the build). A session can also start at a phase: a 3D
scenario (`OwfSession.play`), a shipped farm (`&farm=<id>&pack=build`), a save.

**The game** (`Game`, `game/owf/session/game.ts`) is one 3D simulation: the store, the content and its revisions, the
derived services (weather, seabed, survey, navigation), the schedule, the buses, the plugin host and its registries.
`advance(h)` cuts the time it is given into substeps of at most 0.1 h, and logs them; live play gives it wall-clock
time scaled by the speed.

**The shell** (`shell/shell.ts`) owns the current activity (mounting the next with the content for its set of mods,
cached per set, and the session it carries on), the page's one frame loop (`FrameLoop`, `present/lifecycle.ts`),
navigation (`history.pushState`, the browser's Back, the `oog:go` event a link sends: nothing reloads the page), a
loading screen and a failure screen. The **activities** are `MenuApp`, `DevelopApp` (the Chart Room) and `App` (the
3D world), one at a time. Each owns an `AbortController` (`life`): every listener and frame callback it adds takes its
signal, and unmounting aborts it (`shell/unmount.ts` also disposes the renderer and the audio). The editor, the mod
manager and the reports are panels of the 3D app.

**Addresses** are query parameters (`shell/menu.ts`, `game/owf/ui/address.ts`): `mode` (none: the menu; `develop`;
a way to play); `pack` (`build`, to construct, or `check`) and `farm=<id>` (a shipped farm); `seed`, `rings`, `season`;
`mods` (in order; `@workspace`); `skin`; `load` (the save the menu staged); `experience`; `edit` (the editor open);
`bridge` and `agent` (section 10.2); and developer options (`play`, `paused`, `auto`…).

**Saves** (`game/owf/session/session-save.ts`, format 3) hold the store's snapshot with each key's version; the phase,
the seed, the scenario and the farm's size; the mods (those the address named, and each loaded mod by its hash:
`SavedMod { id, hash, atStart, url?, body? }`, one given inline carried whole); the 3D app's view (its way to play, art
style, camera, lens, selection, speed); and a summary and the farm for the slots' list. The earlier save formats load
through migrations (`readSessionSave`). A load checks the store against its schemas and refuses a damaged save. Saves
are slots in the browser's storage (an autosave, a quick save, three slots, and the Chart Room's own).

**The engine host** is the protocol's side in a process (section 10). `EngineHost` (`agent/protocol.ts`) holds the
calls, each with its level and its arguments' schema, and `call()` checks both. The calls (`agent/calls.ts`,
`direct-calls.ts`, `author-calls.ts`) are written once against a `World` (`agent/world.ts`): `HeadlessWorld` runs in
Node (`tools/agent-node.ts`), sessions without a view; the page's world (`shell/agent-page.ts`) drives the shell's
activity, with what only a page has (the view, the camera, the panels, the skin, the real-time clock).

**The page's handles:** `window.oogHost` (the engine host), `window.oog` (the session's door: its queries,
`dispatch`, its log, its mods), `window.oogGame` (the 3D app), `window.oogChartRoom` (the Chart Room) and
`window.oogShell` (the shell).

## 8. Hot reload

| What changes                              | How it applies                                                                                                                                                                                                                                                                                                       | What survives                              |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Content numbers (a limit, a rate, a line) | A new revision. The next substep reads the new value; watchers rebuild what they derive from it (the fleet's classes, a pack's theme).                                                                                                                                                                               | All state                                  |
| A map                                     | The game rebuilds the map's geometry, the bathymetry, the survey and the navigation grid; a vessel alongside a moved berth goes with it, and a **repair** pass moves one the new coast leaves on land to the nearest water (`session/repair.ts`); only the crews moved plan again. The views of the map are rebuilt. | Entities; the plans of the crews not moved |
| Sim code (a role, a step type, a system)  | The plugin unloads by owner and registers again, then its dependents (`reloadSync`). Steps name their type by key, so a step in flight runs on under the new code. The store is untouched.                                                                                                                           | All state                                  |
| Presentation code (a mod's panel, a view) | The mod's app hook reloads by owner; the HUD removes the panels it owned and adds those it owns now.                                                                                                                                                                                                                 | All state; windows a pack's layout places  |
| A skin                                    | The tokens, the skin's stylesheet, fonts and icons swap; the canvases (the Chart Room's chart, the 3D chart, the editor's map) redraw from its palette.                                                                                                                                                              | Everything                                 |
| A mod's model                             | A model whose address changed loads again, and the vessels using it are rebuilt.                                                                                                                                                                                                                                     | Everything                                 |

**Determinism.** An edit made during play is a command (`content.patch`, `edit.apply`), logged between the steps it
fell between, so a replay applies it at the same moment. A mod loaded, reloaded or unloaded, and a script run, are
`code` entries with the pack or the script whole beside the log; a replay (`replaySessionWithCode`) loads and runs the
same code at the same moment. A save names its mods by their hash: loading it loads again those loaded since the
start, and says if one has changed.

**Where reloads come from.** In development the mod manager polls each loaded mod's files every second and reloads one
that changed; `oog mod dev <id>` rebuilds a mod's code on every change, and the dev server builds a mod's stale code as
the game asks for it (`tools/oog-dev.ts`). The mod manager (Shift+M) loads a mod by its folder's address, reloads and
unloads it, importing its built code from a blob URL; a mod reloaded under others re-applies those after it. An agent's
`module.load` builds the module in the `oog` process and sends it whole to a headless fork or to the page
(section 10.3).

**Building mods.** Mods are TypeScript against `@oog/api`, built to one ES module (`oog mod build`, esbuild:
`mods/<id>/index.ts` to `public/mods/<id>/code/index.js`, `@oog/api` external, an inline source map) in Node, never in
the page. `npm run build` builds every mod before the game.

**Trust.** Data packs are safe. Code packs run with the game's privileges: the player loads them knowingly, and the
mod manager marks them ("runs code"). There is no sandbox.

## 9. Editing inside the game

**Edits are commands on content:**

```json
{ "type": "edit.apply", "payload": { "target": "maps/north-sea-east", "label": "move berth C",
  "ops": [{ "op": "replace", "path": "/berths/2/lx", "value": -1840 }] } }
```

The target is a content key, or one map or scenario (`maps/<id>`, `scenarios/<id>`); `ops` is a JSON Patch (RFC 6902:
`add`, `remove`, `replace`, `test`), whose inverse is computed as it applies; the result is `{ ok, inverse, revision }`.
Edits apply in the 3D world. That one shape gives:

- **undo and redo:** the history (`editor/history.ts`) is the edits and their inverses; an undo is the inverse applied
  as an edit of its own; each edit says who made it (the designer, an agent);
- **validation:** the target's schema refuses a wrong edit before it applies, and the validators (`editor/validate.ts`:
  a berth on land…) report what it left;
- **hot reload:** the edit makes a new content revision, and the world follows (section 8);
- **persistence:** it is kept in the workspace pack, with the history;
- **agents:** they edit with the same command (`editor.apply`), into the same history.

**The editor** (`editor/`) is one window over the running 3D game, opened by Shift+E (or `&edit`), with Ctrl+Z and
Ctrl+Y (or Ctrl+Shift+Z):

| Part           | What it does                                                                                                                                                                                                                                                                                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inspector      | A form for any content node, from its schema (`editor/inspector.ts`): numbers, strings, booleans, choices (a union of literals), objects, arrays (labelled by their items' `id` or `name`, with add and remove), tuples, records, and JSON text for the rest; each field's description as its tooltip. Every tab uses it.                                         |
| Gizmos         | The map's handles in the 3D world (`editor/gizmos.ts`, `map-handles.ts`): the harbour (sliding along the coast), berths, moorings, anchorages, the island, the OSS, the landfall, the coast's vertices, the banks, and the tabs' own (a farm's sites, a plan's sail points); snapping to a square grid (50 to 1000 m), the hex centres or the 5 m depth contours. |
| Map canvas     | The map from above (`editor/map-canvas.ts`): the same handles dragged; a double-click on the coast adds a vertex, Delete removes one; wheel to zoom, drag to pan.                                                                                                                                                                                                 |
| Outliner       | The map's items, every content table and the store's vessels as a tree; select one to inspect it and see it in the world.                                                                                                                                                                                                                                         |
| History        | The edits, with their labels and who made them; undo, redo, jump back.                                                                                                                                                                                                                                                                                            |
| Validation     | The schema's errors and the validators' warnings, live, each linked to its item.                                                                                                                                                                                                                                                                                  |
| Play in editor | Edit with the clock paused or running. "Play from here" marks the store, the log and the history; "Revert" returns to the mark.                                                                                                                                                                                                                                   |

**Its tabs** (`editor/editor.ts`, `editor/tabs/`):

| #   | Tab       | What it edits                                                                                                                                                                                     |
| --- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Map       | the coast, the harbour, its berths, moorings and anchorages, the banks, the island, the landfall, the OSS; the off-map places, the bathymetry and the chart's route through the inspector         |
| 2   | Scenario  | the scenario in play (its start, its farm, its roster, its season…), through the inspector                                                                                                        |
| 3   | Tables    | any content key, through the inspector                                                                                                                                                            |
| 4   | Fleet     | the vessel classes (copied to make a new one; a model picked from the assets), the roster (a class and a role picked from the tables; "Show" finds her in the world), the captains                |
| 5   | Layout    | the Drawing Board in 3D: the scenario's farm drawn by hand, each turbine a handle (snapped to the hex centres if chosen), its foundation and its array cable's parent; built by the next game     |
| 6   | Plans     | a role's plan composed from the step types, as data (`fleet.roles.<id>.plan`, run by `libs/maritime/jobs/data-plan.ts`); a sail step's point is a handle; a vessel takes an edit at her next step |
| 7   | Look      | the skin's tokens as the pack's theme (`extra.theme`), applied as they change; the lenses; the windows' places (`extra.layout`)                                                                   |
| 8   | Narrative | the captains' lines, a demo's beats (played here with the director) and the Chart Room's tour                                                                                                     |

**Export as mod** writes the workspace pack as a mod (`public/mods/workspace/` through the dev server, or a file to
download); **New game with it** starts a game with `?mods=@workspace`. What an editor saves is a pack, and a pack is a
mod: there is no separate level format.

## 10. Agents

A coding agent changes the game in one of two ways: **control** (drive the engine without writing code: sessions, the
clock, commands, queries, the store, content, the editors, the view) or **author** (write TypeScript modules that
hot-load into a running game, kept as mods). Both go through the engine host (section 7): each call is checked against
its schema and the connection's level, and every write is a command in the log, so it replays.

### 10.1 The protocol

JSON in and JSON out, every call with its arguments' schema; the same calls serve the MCP server, the command line
(`oog call`), the tests, the batch runner and the page (`window.oogHost`). A refusal carries a code: `unknown-call`,
`bad-args`, `not-granted`, `not-here` (a page's call on the headless target), `refused`, `cancelled`.

| Namespace    | Calls                                                                                                                                                                                                                      | Level   |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `inspect`    | `manifest` (every call, content key, command, query, event and registry), `registries`, `plugins`, `describe { kind, key }` (a command, query, event, content key, call or component), `schema { key }`, `entities`, `api` | observe |
| `query`      | `list`, `describe { name }`, `run { name, args }`                                                                                                                                                                          | observe |
| `store`      | `get { entity, component \| resource, path? }`, `find { component, pointer, test }`: the store as a save holds it                                                                                                          | observe |
| `events`     | `since { cursor, type? }` (the last 2000 kept)                                                                                                                                                                             | observe |
| `view`       | `screenshot { width?, height? }`, `state` (the activity, the panels, the camera, the lens, the skin)                                                                                                                       | observe |
| `perf`       | the store's size, the log's length, the clock                                                                                                                                                                              | observe |
| `command`    | `list`, `dispatch { type, payload }` (its result, or why not)                                                                                                                                                              | play    |
| `time`       | `step { substeps \| turns \| months }`, `advance { hours \| turns \| months \| until, budget, auto }`, `clock { pause, speed }` (the page's real-time clock)                                                               | play    |
| `session`    | `new { scenario, seed, rings?, mods? }`, `handover`, `snapshot`, `log { from? }`, `replay`                                                                                                                                 | play    |
| `ui`         | `activity { query }`, `camera { x, z, dist, yaw, pitch \| follow }`, `lens`, `panel { id, open }`, `skin`, `action` (a key-map action), `pick { entity }` (as a click)                                                     | play    |
| `director`   | `play { beats }`, `stop`                                                                                                                                                                                                   | play    |
| `content`    | `get { key, path? }` (observe); `patch { key, ops }`, `revisions`                                                                                                                                                          | direct  |
| `state`      | `patch { ops }`: a JSON Patch on `/entities/<id>/<component>/…` or `/resources/<name>/…` (adding or removing `/entities/<id>` spawns or despawns), checked against the schemas, logged as a `state.patch` command          | direct  |
| `editor`     | `apply { target, ops, label }`, `undo`, `redo`, `history`                                                                                                                                                                  | direct  |
| `systems`    | `list`, `set { id, on }` (logged)                                                                                                                                                                                          | direct  |
| `assets`     | `list`                                                                                                                                                                                                                     | direct  |
| `experience` | `launch { id \| manifest }`                                                                                                                                                                                                | direct  |
| `mods`       | `list`, `logs` (observe); `load { manifest, files, code } \| { url }`, `reload`, `unload`, `promote`                                                                                                                       | author  |
| `module`     | `scaffold`, `write`, `read`, `check`, `load`, `unload`, `logs`, `fork` (section 10.3)                                                                                                                                      | author  |
| `script`     | `run { source, target? }` (a TypeScript snippet built and run once, its source logged), `exec { code }` (a built one)                                                                                                      | author  |

`time.advance` runs the clock for some hours, or until a condition holds, within a wall-clock budget (120 s by
default). The condition is data: `{ event }`, `{ phase }`, or `{ query, pointer, test }` with a test of `eq`, `ne`,
`gt`, `gte`, `lt`, `lte` or `truthy`. `auto` lets the autopilot answer the crews' calls (GO at that chance or better).
It reports progress and can be cancelled. In the Chart Room (`src/agent/dev-time.ts`) a turn is a board meeting: the
`next` command runs the months until the board has something to hear (at most 18), as its Next month button does;
`months` runs month by month, and so does `until` (a `{ query, pointer, test }`: the Chart Room raises no events, and
its months never reach another phase). Each turn clears the board's agenda and sits out a CfD round left open, so a
run stops early when the board has something to answer (a choice, a deadline, the FID board, a CfD round open), and
its result has the months run, the agenda (each choice with its command) and the titles of what passed on the way.
Each clock takes its own units and refuses the other's: months and turns in the Chart Room, hours (and `auto`) in the
3D world, so a month asked of the 3D world is not an hour run.

A refusal says what is wrong, against what was meant: a command's payload is checked against its schema, and against
a union (a helm's `hold` or `port`, a campaign's setting by its key) the check names the member the payload was meant
for and what it lacks (`kernel/schema.ts`, `issues`), or what it may be. An id that names nothing is refused by name,
with the ids there are where they are few; a value past what the content allows (a strike over the CfD round's
ceiling, a lidar record of 13 months) is refused, not cut to fit.

There is no other way in: no call reaches past the registries and the store. `store.get` reads the plain data a save
holds, never live objects; `state.patch` writes it through the schemas a load checks (like the other direct writes, it
needs a 3D game); `script.run` is given the Mod API with the game, `query` and `dispatch`, at the author level only.

### 10.2 Levels, and the designer's say

| Level   | What it allows                                                                            |
| ------- | ----------------------------------------------------------------------------------------- |
| observe | read everything, take screenshots                                                         |
| play    | what a player can do: commands, the clock, sessions, the camera and panels, the director  |
| direct  | what an editor or a debugger can do: write the store, content and the map; switch systems |
| author  | load and run code: modules, mods, scripts                                                 |

Each level includes those before it. A connection gets one:

- on **the command line** (`oog mcp`, `oog call`) by `--level`; without it, `direct` (`play` with `--attach`, `author`
  for `oog new`). The author's calls run in the `oog` process and need `author`;
- in **a page** (`window.oogHost`) by `?agent=<level>`, which the browser target opens, `play` without it; a production
  build grants no more than `play`;
- through **the dev bridge** (development only): `?bridge=1` opens it at `observe` and shows a token, and each call
  says the level it asks for: up to `play` is granted, `direct` or `author` is asked of the designer (Allow or Deny;
  denied, the connection keeps `play`).

While an agent is attached, a badge says so ("Agent: `<client>` · direct") with Revoke (back to `observe`) and Share
view; no call can hide it. An agent's edits appear in the editor's history under its name, and undo like the
designer's own.

**Determinism holds.** Every write is a logged command (`state.patch`, `content.patch`, `edit.apply`, `systems.set`,
a mod's `plugin.command`), and code loaded is a `code` entry by its hash. `session.replay` replays the log on fresh
content and says whether the store comes out the same (`same`, or where it parts: `differs`). A save names each mod by
its id and hash, and a load says when one has changed since.

**Fork or live.** `module.load`, `module.unload`, `module.logs` and `script.run` take a target: `fork` (the default:
one headless session in the `oog` process, driven by `module.fork { name, args }`) or `live` (the target's game).
`module.check` always runs on fresh headless sessions. The other calls go to the target's own session: attached, the
designer's game.

### 10.3 Authoring a module

The loop an agent runs, each step a call (`tools/author.ts`):

1. **Learn:** `inspect.manifest`, the reference, `inspect.registries` for the game's own; `module.scaffold { kind, id }`
   writes `mods/.scratch/<id>/` from a template that already passes its checks: `pack.json` and its data,
   `src/index.ts` (the code kinds), `test/<id>.test.ts` and a README.
2. **Write:** `module.write { id, files }`, paths kept inside the module's folder (`module.read` reads them back). An
   agent with its own file tools on the same disk writes them directly; the result is the same.
3. **Check:** `module.check { id, stages? }` runs, in order: `pack` (its manifest and data against their schemas),
   `build` (esbuild, one ES module), `types` (the TypeScript compiler over the project's `tsconfig.json`), `lint`
   (ESLint with the layer zones, and oxlint's anti-slop rules), `tests` (its own, Vitest's `mods` project), `unload`
   (twice: load it, advance two hours, unload it, and compare the registries and plugins with before) and
   `determinism` (two eight-hour runs from one seed with it loaded, compared state for state); the last two wait until
   the others pass. It returns **structured diagnostics** for the agent to act on, not a log to read:
   `{ id, ok, stages: [{ stage, ok, skipped? }], diagnostics: [{ stage, severity, message, file?, line?, col?, rule? }] }`.
4. **Load:** `module.load { id, target }` builds it and sends it whole (`mods.load { manifest, files, code }`): a page
   imports the code from a blob URL, the headless host from a data URL. Loading a loaded module reloads it, the game
   keeping its state.
5. **Observe:** queries, events and screenshots, and `module.logs` (what its code said with `api.log`).
6. **Iterate or drop:** write and load again (the old version unloads by owner first); `module.unload` leaves the game
   as it was; `mods.promote` keeps it as a mod (its code in `mods/<id>/`, its pack, data and built code in
   `public/mods/<id>/`), so `?mods=<id>` loads it in a new game.

The game's own mods can be read, checked and loaded by id the same way (a view of them is built in `.oog/shipped/`,
and diagnostics point back to the real files). Code is built in the `oog` process (esbuild, the TypeScript compiler,
ESLint, oxlint, Vitest), never in the page. `script.run` builds its snippet into a module given
`{ api, game, query, dispatch }`, appends its source to `.oog/scripts.jsonl` and runs it with `script.exec`.

### 10.4 The MCP server

`node tools/oog.ts mcp` speaks MCP over stdio (JSON-RPC, a message a line), and sends its calls to one **target**
(`tools/targets.ts`):

| Target                         | What runs                                                                                                                                                  | For                                  |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `--headless` (the default)     | the engine host in the server's own process (`tools/agent-node.ts`, bundled by esbuild): sessions without a view, so `view.*` answers that it needs a page | authoring checks, studies, fast play |
| `--browser [--url U]`          | the game in headless Chrome (`google-chrome`, or `CHROME`), driven over the DevTools protocol; a dev server of its own unless `--url`; `--size WxH`        | everything, screenshots included     |
| `--attach --token T [--url U]` | the designer's game on the dev server (`http://127.0.0.1:8808/` by default), through the **dev bridge**; `--client <name>` is the name its badge shows     | working with the designer, live      |

**The dev bridge** rides the dev server (`tools/oog-dev.ts`, a Vite plugin): `POST /__oog/bridge { token, level,
client, name, args }` goes to the page over Vite's own socket; the game showing that token takes the call, asks the
designer for a level above `play`, and answers in a stream of JSON lines (the call's id, its progress, its result);
the others stay quiet. `POST /__oog/bridge/cancel { token, id }` stops a call. A production build, the desktop one
included, has no bridge.

**How the protocol maps onto MCP:**

- **Tools:** one per call, its dots as underscores (`time_advance`); each description ends with its level, and the
  observe calls are marked read-only. A picture comes back as an image, JSON as text with its structured content, a
  refusal as an error (`[code] message`). With `--expose commands`, each command of the session's phase is a tool of
  its own (`cmd_<type>`) with its exact schema, and the list follows the session (`notifications/tools/list_changed`
  after a new session or a mod loaded).
- **Resources:** `oog://manifest`, `oog://registries`, `oog://clock`, `oog://log`, `oog://events`,
  `oog://view/screenshot`, and the templates `oog://schema/{key}`, `oog://store/resource/{name}`,
  `oog://store/entity/{id}`. The live ones can be subscribed to: they are read again after each call, and a change is
  notified.
- **Prompts:** task templates to start from (`tools/prompts.ts`): `play-to-fid`, `build-the-farm`, `run-a-winter`,
  `edit-the-map`, `add-a-vessel`, `write-a-role`, `add-a-panel`, `make-a-skin`, `make-a-demo`, `run-a-study`.
- **Long calls:** `time.advance` sends progress notifications (to a request with a progress token) and stops on
  `notifications/cancelled`.

### 10.5 Two examples

**Author.** "Add a guard vessel that escorts the cable layer." The agent finds the cable layer's role (`clv`) in
`inspect.registries`, scaffolds a `role` module, and writes her plan (sail with the CLV, hold station off the trench),
a fleet patch (`$by: id`, one vessel) and her numbers. `module.check` fails once (the `types` stage names a step built
without its limit); fixed, the module loads into a fork, `module.fork` advances it to the first cable lay, and
`module.logs` shows her at work. Attached with the designer's grant, it loads the module live and promotes it.

**Control.** "Play the careful developer to FID, build the farm and tell me what it cost." `session.new { scenario:
'develop', seed: 7 }`; the Chart Room's commands meeting by meeting (`time.advance { turns: 1 }`), decided by the
queries `draft`, `envelope` and `readiness`; `fid { choice: 'open' }`, `fid { choice: 'go' }` and `session.handover`;
`time.advance { until: { query:
'books', pointer: '/done', test: { eq: true } }, auto: 0.6 }`; `query.run { name: 'summary' }` gives the cost, and
`session.replay` says the whole run replays the same.

### 10.6 What lets an agent find its way

- **The generated reference.** `oog docs` (`tools/docs.ts`) writes [docs/reference/](reference/README.md) from the
  live registries and schemas of a headless session (the Chart Room's, then a 3D game's), so it can't go stale: the
  calls, both games' commands, the queries, the Mod API, the main components, the events, the content's schemas, the
  registries and the templates; `manifest.json` is all of it as one file, what `inspect.manifest` answers.
- **Module templates.** `module.scaffold` (`oog new <kind> <id>`): `vessel`, `role`, `step`, `system`, `command` (with
  its query), `query`, `panel`, `lens`, `view`, `skin`, `map`, `mapgen`, `scenario`, `policy` (a player for studies)
  and `experience`, each written to pass `module.check`.
- **[AGENTS.md](../AGENTS.md):** the two ways in, the targets, the levels, the rules, recipes, and how to check work.

## 11. Libraries and experiences

**The libraries stand alone.** `libs/maritime/` runs without the game, which it never imports: the environment
(`env/`: a year of weather fitted to twenty years of ERA5 reanalysis in `climate.ts`, the sea and its conditions, the
bathymetry and its banks, the survey's coverage, the hex grid, wakes over any layout, underwater noise, marine life,
the calendar and the sun); the fleet (`fleet/`: vessels under way, routing on a navigation grid, anchoring and holding
station, arrivals); the job engine (`jobs/`: plans as steps, step types, limits, plans as data); the world's systems,
components and events. A game declares its own types to them by augmenting `GameTypes` (`context.ts`); a study or
another game uses them as the offshore wind game does.

**An experience** is what the same build runs besides the game: a manifest in `public/data/experiences/<id>.json`
(`platform/content/experience.ts`), opened by `?experience=<id>` (a mod's: `<mod>:<id>`, from
`public/mods/<mod>/experiences/`) or the `experience.launch` call.

| Field            | What                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`           | `game`, `sandbox`, `demo` or `study`                                                                                                                                                                                                                                                                                                                                   |
| `address`        | the activity it opens (`?mode=classic&seed=7`; its mods by `&mods=`)                                                                                                                                                                                                                                                                                                   |
| `skin`, `auto`   | a skin it fixes (else the player's); the autopilot answering the crews' calls                                                                                                                                                                                                                                                                                          |
| `beats` (a demo) | each a caption, a narration, a camera (a place, a vessel to follow, an orbit, a zoom), lenses, its length in seconds, the clock's rate, the HUD on or off, and a cut: fast-forward, unseen, until a crew is at a step, a query passes a test, an event comes or hours pass. The director (`Director`, `shell/experience.ts`) plays them; the Narrative tab edits them. |
| `kiosk` (a demo) | no game interface; a touch pauses it, it starts again when idle (`idle_s`), and at its end it loops after a pause (`pause_s`): the attract loop                                                                                                                                                                                                                        |
| `study`          | a scenario over seeds and variants (each a set of commands given at the start: a strategy), its mods (a policy in the player's place), when a run ends, and its measures (a query and a pointer each), to a CSV                                                                                                                                                        |

The shipped experiences are `game` (the game, from the main menu), `sandbox` (the world and the editors, no goals, the
clock yours), `turbine-demo` (a guided demo of a turbine going in, in kiosk mode) and `om-study` (the first winter of a
small farm over a thousand seeds under one strategy of the Ops desk's standing orders). A study runs headless:
`node tools/oog.ts study <id> [--seeds N] [--workers N] [--out file.csv]` (`tools/study.ts`) runs its seeds × variants
in worker threads on the headless host, writes a row per run (variant, seed, whether it reached its end, the
measures), and prints each measure's mean, 10th and 90th percentile by variant.

## 12. The interface: a kit, skins and panels

A skin changes the frames, colours, type, controls and icons, and keeps the layout, the words, the numbers, the
portraits and the world. The interface is built in three tiers so that it can:

| Tier       | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Written by                  |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Tokens     | CSS custom properties named by role, not colour (`present/theme/paper.css`): `surface`, `surface-2`, `surface-board`, `surface-hi`; `ink`, `ink-2`, `ink-muted`; `line`; `accent`, `accent-2`, `highlight`; `good`, `warn`, `bad`; `backdrop`, `on-art`, `on-fill`; `font-display`, `font-body`, `font-number`; `radius`, `border`; the scrollbar's; the chart's palette (`run-lo`, `run-hi`, `site-*`, `cable-*`). Paper's other colours are tokens too (`x-<hex>`), so a skin reaches every one. | the skin                    |
| Primitives | The kit (`present/ui/kit.ts`): `button`, `segmented`, `pill`, `key`, `tabs`, `table`, `gauge`, `card`, `win` (a window's title bar over its body) and `icon`, with `kit-*` classes styled from the tokens.                                                                                                                                                                                                                                                                                         | the kit; a skin styles them |
| Panels     | The game's: the ribbon, the board, the unit card, the Control Room, the Chart Room's cards. They compose primitives and say what they show, never how: no colours or fonts, only layout.                                                                                                                                                                                                                                                                                                           | the game, mods              |

A skin restyles a dozen primitives rather than every panel, and a mod's panel takes every skin without knowing them.
A panel is registered with a `make(hud)` that runs once; the HUD calls its `update(dt)` each frame and `close()` on
Esc:

```ts
app.present.panels.add('tugCard', { id: 'tugCard', make(hud) {
  const el = api.mount(hud.root, 'aside', 'tugCard', 'paper');
  const assign = () => hud.ctx.dispatch('plugin.command', { name: 'tug2.assign', args: {} });
  return { update: () => api.draw(el, api.win({ title: 'Second tug', body: api.html`
    ${api.gauge({ label: 'Bollard pull', value: hud.ctx.query('tug2').pull, max: 80, unit: 't' })}
    ${api.button({ label: 'Assign', click: assign })}` })) };
} });
```

- **One renderer:** lit-html (`html` and `svg` templates, drawn by `draw`). Every value is escaped, and only the parts
  whose values changed are touched. Primitives are functions returning templates over plain DOM, not web components
  with a shadow root, so a skin's stylesheet reaches them.
- **Lifecycle:** each activity owns an `AbortController` (`life`; a panel reaches it as `hud.ctx.app.life.signal`).
  Every listener takes its signal, and frame callbacks subscribe to the page's one loop (`frames`, `nextFrame`:
  `present/lifecycle.ts`). Unmounting the activity aborts the signal and removes everything it added.

**A skin is a pack** (`kind: skin`, data only, so safe to share; in `public/data/skins/<id>/`). Its manifest names its
skin file (`files.skin`) and its fonts (`assets.fonts`: a file and its face, with the family, weight, style, and the
`size-adjust` and metric overrides that fit it to paper's x-height and line box, so no panel reflows). The skin file
(`SkinFile`, `present/theme/skin.ts`) holds the rest:

```json
{ "extends": "paper", "styles": "night-watch.css",
  "tokens": { "surface": "#141c26", "ink": "#e8dcc0", "accent": "#e0a84a", "site-live": "#c8a050" },
  "icons": { "settings": "icons/settings.svg", "sound": { "url": "icons/sound.svg", "tint": false } } }
```

- `tokens` are set as CSS custom properties on the page's root; `extends` lets a skin set only what differs from
  another (tokens, styles, fonts and icons inherit, four deep).
- The fonts are added as `FontFace`s when the skin is worn and taken off with it; the font tokens name their families,
  and the canvases take them through `font(role, size)`.
- `styles` is a stylesheet scoped to `.skin-<id>` (the class the worn skin puts on the root): it styles the kit's
  classes, their parts and states.
- `icons` fills the interface's **icon slots** (`present/theme/icons.ts`): each control's icon by its role, the same
  name wherever it is drawn (`play`, `pause`, `saves`, `settings`, `close`, `undo`…, the five lenses, `warn`, `ok`,
  `no`, a slot per tool of the Chart Room's Drawing Board; [reference/api.md](reference/api.md) lists them; a mod's
  tool may name one). The kit's `icon(slot)` draws a slot. A skin brings an SVG for any slot, by path in its folder:
  tinted with the control's colour (following its states) or, with `"tint": false`, in its own colours. A slot that
  isn't one, or a file that isn't an SVG in the skin's folder, is refused as the skin loads. Wearing a skin swaps the
  pictures by one generated stylesheet: every icon on the page changes at once, and no panel redraws.

The shipped skins are **paper** (the stylesheet's own), **Instrument** (the default), **Night Watch**, **Bridge
Glass**, **Blueprint** and **Logbook**. Text drawn straight on the key art takes `on-art`, light in every skin; text on a bright fill (the board's
bars and chips, the control that is on) takes `on-fill`, dark in every skin; a label over the 3D world takes `on-art`
on a `backdrop` halo.

**The palette.** CSS follows the tokens by itself; a canvas and three.js can't read CSS, so the Chart Room's painter,
the 3D chart and the editor's map read colours through `present/theme/palette.ts` (`colour(token)`, `mix`, `font`) and
redraw when the skin changes (`watchPalette`). Switching a skin changes no state and no result. A pack may also lay a
theme over the worn skin (`extra.theme`, `applyTheme`; the Look tab edits it). **The world stays the world:** a skin
doesn't touch the diorama (the NPR pipeline, the three art styles, the sea, the turbines, the portraits); only the 3D
chart (the far zoom) takes the skin's palette.

**Choosing.** `?skin=<id>` first, then the player's setting, then Instrument (`DEFAULT_SKIN`, `shell/skins.ts`; a skin
that won't load falls back to paper); the menu and the Chart Room
have a skin chooser (`present/ui/skin-panel.ts`), and an experience may fix one. The skin's class sits on the page's
root, so one choice covers every activity. A mod's skin is `mod:<id>`.

**Guard rails** (source scans in the fast tests): no colour literals and no named font families in the panels, the
kit, the director, the shell or the editors, only in skins (`tests/unit/present/skins.test.ts`); no `innerHTML`,
`outerHTML`, `insertAdjacentHTML` or `document.write` anywhere (`renderer.test.ts`); no listener on the window or the
document without a signal, and no `requestAnimationFrame` outside the one loop (`lifecycle.test.ts`); every skin sets
every colour paper sets, scopes every selector of its sheet to `.skin-<id>`, has its fonts and covers every icon slot.
Against a running dev server, `tools/skin-probe.ts` gives every paper token a probe colour of its own and lists any
element whose colour came from a literal; `tools/contrast-probe.js`, run in a page, wears each skin and reads every
label's colour against the pixels behind it.

## 13. The game: offshore wind

The game (`src/game/owf/`) is three phases over the engine:

- **Develop** (`develop/`, played in the Chart Room, `chartroom/`): the lease round, the surveys, the zone's hidden
  seabed and wind, the Drawing Board and its designs, the ledger, consent and its concerns, the market, a CfD or a
  PPA, finance, procurement and FID, ending in a build pack (`buildPack`). A pure, seeded core: no DOM, no clock but
  the month.
- **Construct** (`construct/`, the `owf.construct` plugin): the whole farm from nothing: fourteen roles (`roles/`),
  their step types, conditions, resolvers, limit functions and effects, the systems in their tick order, the job hooks
  (piling, blade damage, endurance, storm shelter), the commands and the books.
- **Operate** (`operate/`, the `owf.operate` plugin): a year, a summer or a winter of the built farm: faults spaced by
  a storyteller, wear and the monitoring's warnings, spares, the morning plan, the Ops desk, the jack-up, the season's
  campaigns, crises, the fleet's charters, safety, the market and the report card.

Beside them: `content/` (the schema, the loader, the revisions' wiring), `session/` (the session, the `Game`, its
commands, saves, replay, the map's repair, the autopilot), `queries/` (the read model every panel, view and sound
reads), `ui/` (the 3D app's panels) and `menu/`. The ways to play the 3D world (`classic`, `command`, `fleet`, `watch`,
`operate`: `shell/modes/`) are entries in the `modes` registry, each with its panels, its keys, what holds the clock
and its set-up. The Chart Room's tour (`present/director/tour/`, its steps in `public/data/tutorial/`) walks a
first-time player round the room; the capture director (`?capture=<id>`, `shell/capture/`) plays a scripted campaign
one fixed frame at a time, for video.

**The copilot** is an optional advisor in the Chart Room (`chartroom/copilot/`). Its parts are kept apart so its
decisions can be tested without a page:

| Part                                    | What it does                                                                                                                                                 |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `plan.ts`, `tasks.ts`                   | the planner (`propose()`) and the task planner, which orders the work toward FID by its clocks                                                               |
| `lease.ts`, `drawing.ts`, `business.ts` | each decision's candidates: the game's own commands, plus the steps that play them on the room's controls (`controls.ts`)                                    |
| `measure.ts`, `sims.ts`                 | measure them on a copy of the game and its ledger, on what is known, or by sampled futures (the lease bid, the CfD strike, FID)                              |
| `targets.ts`, `score.ts`                | score them against the player's targets: a reference-point achievement (the smallest margin plus a hundredth of their sum), those meeting every target first |
| `search.ts`                             | a layout search that tunes a draft toward the targets                                                                                                        |
| `driver.ts`, `panel.ts`                 | play the chosen option with a ghost pointer that really clicks; show the proposal and its reasons, and check that the played steps did what the commands do  |

A put-off decision waits for the month (or what it turns on) to change. The toggle and the targets are the player's
settings (`copilot`, `copilot-targets`: `shell/player-options.ts`; `?copilot=1` turns it on), not the game's.
`tests/helpers/copilot.ts` plays it headless.

## 14. The desktop build

The desktop builds (`desktop/`, see `desktop/README.md`) embed the production build (`npm run build`: the type check,
every mod's code, `vite build` into `dist/`) in a Neutralino executable on the system's own web view, for Windows x64,
macOS (universal) and Linux x64. `build.sh` builds the game, fetches Neutralino's binaries on the first run, copies
`dist/` into the app's resources, stamps the Windows executable with its icon and version, and builds the executables
with their resources embedded; `package.sh linux|windows|macos` packs one for release (the Linux archive with its
launcher, `play-in-browser.sh` and a README; the macOS `.app`, signed ad hoc and zipped, on a Mac or, with
`rcodesign`, on Linux); `smoke.sh <binary>
[cloud|window]` starts a build and checks that it serves the game and the core pack. `neutralino.config.json` serves
the game from the embedded resources on a local port, with Neutralino's native APIs off. A desktop build is a
production build: it has no dev bridge, its page grants an agent no more than `play`, and it carries neither the `oog`
tools nor the mods' sources.

## 15. Checks and contracts

- `npm run verify`: the type check, ESLint (with the layer zones) and oxlint (its anti-slop rules in `tools/oxlint/`),
  Prettier's check, and the fast tests with coverage (75 % of lines in the kernel, the libraries and the game).
- `npm run test:slow`: the long runs: whole campaigns, a year of operations, many seeds, the agent's loops over MCP.
- **Recorded runs** (`tests/fixtures/`): construction campaigns and the careful developer's runs from the lease to FID
  (every meeting's state and the build pack); the tests compare the game against them, and `RECORD=1` rewrites them,
  only ever on purpose.
- **Integration tests** hold the architecture's promises: determinism and replay, a clean unload, the contracts'
  schemas, content hot-loaded, a mod in a live game, the MCP server, saves, the shell swapping activities.
- **Probes** against a page: `tools/snap.mjs` (headless Chrome: load an address, run steps, take screenshots), the
  skin and contrast probes (section 12), and `tools/unmount-probe.js` (each activity mounted and unmounted again and
  again, then the listeners, frame callbacks and elements left counted).
- **Headless tools:** `npx tsx tools/campaign.ts [seed] [rings] [days] [goAt]` runs a whole campaign with the
  autopilot, a line a day; `npx tsx tools/farms.ts` plays the careful developer to FID for each pre-designed farm and
  writes them to `public/data/farms/`.

The contracts (the schemas, the pack format, the commands, queries and events, the log and the save format) are
engine-neutral JSON. Another engine's port implements the kernel and the adapters against the same contracts, and is
checked by the same recorded runs.
