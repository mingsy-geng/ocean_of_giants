# Architecture

How Ocean of Giants is built, for a design reader: the parts, what each is for, and what that lets players, modders
and tools do. It holds for any engine. Developers read the full design in
[../../docs/architecture.md](../../docs/architecture.md); mods are [../../docs/MODDING.md](../../docs/MODDING.md) and
the recipes [../../docs/EXTENDING.md](../../docs/EXTENDING.md); the reference of every registry, command,
query and event, written from the running engine, is in `docs/reference/`. 1.0 runs in a browser or as a desktop app (TypeScript, three.js, Web Audio).

## Principles

1. **A deterministic, headless core.** The simulation knows nothing of the screen, the sound or the clock on the wall.
   Randomness comes from seeded streams whose state is part of the game. The same scenario and seed give the same game,
   which makes every "Why?" explainable, saves exact and replays possible.
2. **All state is plain data in one store.** Entities are ids; their components and the singletons (resources) are
   records of numbers, strings, lists and ids. A save is the store.
3. **Behaviour is registered by key; content is data that names it.** A crew's plan names step types, a step names its
   weather limit, a vessel names her role.
4. **Commands go in; events and queries come out.** The player, the editors and agents change the game only by
   commands, each checked and logged; everything shown is read through named queries.
5. **Presentation is an adapter.** Rendering, the interface and the sound sit on the core behind narrow seams.
6. **Whatever registers can unregister.** Every registration has an owner; unloading an owner removes all it added and
   restores what it overrode. Hot reload is unload, then load.
7. **Every contract has a schema:** content, commands, events, queries, saves, pack manifests. Validation, the editors'
   forms, the agents' tools and the reference all read the same schemas.
8. **One session, one page.** A session holds a project from the lease to operations: one store, one command log, one
   save. The address is a deep link into it, never a reason to reload.
9. **The engine is not the game.** The kernel, the platform and the maritime libraries know nothing of offshore wind's
   phases; the game is one set of plugins and packs on them.
10. **Panels say what; the skin says how** ([art/skins.md](../art/skins.md)).

## Layers

| Layer                      | What it holds                                                                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Experiences**            | compositions: the game, the sandbox, a guided demo, a study                                                                                        |
| **Editor · Agent · Shell** | the in-game editors; the agent protocol and its servers; the shell: activities, router, mod manager, persistence                                   |
| **Present**                | render (the diorama), the interface kit and panels, the theme (the worn skin), audio, the director                                                 |
| **Game** (`owf`)           | the offshore wind game: the phases develop, construct and operate, their roles, books, commands, queries, panels and the Chart Room                |
| **Libraries** (`maritime`) | the sea, weather and climate, bathymetry, wakes, fleet and navigation, the job engine, marine life, the sun, the power market: headless, no phases |
| **Platform**               | content packs, schemas, patches and revisions, the plugin host, the command, query and event registries, time, persistence                         |
| **Kernel**                 | the store, the schedule of systems, the buses, registries with owners, seeded random streams, the codec, schemas                                   |
| **API**                    | the Mod API: the one surface mods, experiences and agents use, versioned                                                                           |

Imports point down only, and the build enforces it. The core may not touch the page, three.js, the wall clock or
unseeded randomness. Mods see only the API, so the internals can change while mods keep working.

## The simulation

- **The tick.** Game time advances in substeps of at most 0.1 game hours (src/game/owf/session/game.ts); each runs the
  systems in a fixed order: the clock, the environment (yaw, wakes), the fleet (anchors, motion, berthing), the phase's
  systems, marine life. Develop's systems run once a **turn** (the month) instead.
- **The store** holds the sites, cables, vessels and their crews, the jacket barge's tow and the marine groups as
  entities; the clock, the weather, the wake solution, the books, the consent, the faults, the notices, survey coverage
  and the development's state as resources. Iteration is always in spawn order.
- **Jobs as data.** A crew's plan is a list of steps, each plain data: its type, what it waits on, where it goes, its
  weather limit, its effects. One job engine runs any plan: it starts a step inside its limit, asks the player for a GO
  on critical steps (contractors decide at their threshold), aborts or pauses past a limit, works at the efficiency
  night and weather allow, and plans again. Roles are planners that write plans; a role's plan can also be pure data,
  edited without code.
- **Phases hand over.** The development game lives in the same store. At FID its build pack becomes the construction's
  farm in the same session; when the last turbine exports, operations take the farm over, the build's record kept. A
  session can also start at any phase (a shipped farm, the menu's Operate). Each hand-over is marked in the log, so a
  whole run replays ([structure.md](../structure.md)).

## Content packs and mods

**Content is data in packs.** The core pack names its files by content key: the rules, the fleet, the species, the
captains, the sound sets, the music, the vessels' specs, the map, the scenarios, operations and development
(public/data/core/pack.json). Other packs live beside it: the pre-designed farms, the six skins, the experiences, the
tour's script. Models, sounds, voices, music, fonts and icons are the packs' **assets**, loaded by key on first use.

**A later pack patches an earlier one:** objects merge by key, arrays and values replace, `$replace` and `$delete`
markers, and an array of items with ids merges by id (`$by: "id"`), so a mod adds one vessel without copying the
roster. Every key has a schema; a pack is checked as it loads, and an error names the file and the path.

**Content has revisions.** A pack loaded, a patch applied or an edit made gives a new revision with the paths it
changed, and the game rebuilds what it derived (the fleet's classes, the map's geometry, the seabed, the lanes). A
change to the map runs a repair: a vessel or a site the new coast leaves on land moves to the nearest water, and the
crews plan again.

**A mod is a pack**, of one of three kinds (`kind`):

| Kind   | What it brings                                                                                                                                                             | Trust                                                     |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `data` | content patches and assets                                                                                                                                                 | safe to share                                             |
| `code` | data plus a module built against the Mod API: roles, step types, systems, commands, queries, panels, views, lenses, keys, ways to play, Chart Room lenses, tools and cards | runs with the game's privileges; the mod manager marks it |
| `skin` | the interface's look                                                                                                                                                       | safe to share                                             |

**Mods load into the running game.** `?mods=a,b` loads them at the start; the **mod manager** (Shift+M) loads a pack
by its folder's address, reloads it (its code swapped, the game's state kept: a vessel stays where she is) or unloads
it (everything it registered goes, the content as it was). Each load, reload and unload is in the session's log with
the pack whole, so the run replays with it, and a save names its mods by their hash and says if one has changed.

| What changes                              | How it applies                                                                           | What survives                      |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------- |
| Content numbers (a limit, a rate, a line) | a new revision; the next tick reads it                                                   | all state                          |
| The map                                   | the world rebuilt, then repaired                                                         | entities; plans are made again     |
| Sim code (a role, a step type, a system)  | the plugin unloaded, the new one registered; a step in flight runs on under the new code | all state                          |
| A panel or a view                         | the owner's panels unmount and mount again                                               | all state, and the windows' places |
| A skin                                    | tokens, stylesheet, fonts and icons swapped; the canvases redraw                         | everything                         |

## Presentation

- **Render** builds the diorama from content and updates it each frame from queries; views hold entity ids, never the
  simulation's objects, so a load swaps the state under them. What a vessel's work looks like is a presenter registered
  by role, her gear by class, so a mod's new vessel can be drawn without touching the renderer
  ([art/art-direction.md](../art/art-direction.md)).
- **The interface** is a registry of panels behind one narrow context: the game to read through queries, commands to
  send, and handles on the clock, the camera, the view and the sound. Panels are built from the kit's primitives; one
  renderer escapes every value, so a pack's text can never become markup ([art/interface.md](../art/interface.md)).
- **The theme service** holds the worn skin; CSS follows its tokens, and the canvases and the 3D chart read its palette
  and redraw on a change.
- **Audio** is a mixer of channels, the soundscape placed by the view, and the music and captains driven by the game's
  events ([art/audio.md](../art/audio.md)).
- **The director** plays beats as data (a camera, the clock's speed or a cut, lenses, a caption, narration, a wait):
  the Chart Room's tour and the guided demo are both scripts for it.

## The shell and activities

The shell is the page. It loads the content once per set of mods and mounts the **activity** the address names: the
main menu, the Chart Room or the 3D world. A link inside the game swaps the activity in place, with no reload, and the
browser's back and forward work. The addresses are deep links: `?mode=develop` (the Chart Room, `&tutorial` for the
tour), `?mode=classic&pack=build&farm=<id>` (a farm's construction), `?mode=operate&season=winter`. An activity
unmounts cleanly: its listeners, frame callbacks, sound and WebGL context go with it. The shell owns the one frame
loop, the input routing and the **time model**: real time with pause and speeds, a call that holds the clock, adaptive
tempo, or turn-based play a day per press ([systems/feedback.md](../systems/feedback.md)).

## Saves

- **The 3D game:** an autosave (every game day and on leaving), a quick save (Ctrl+S) and three slots in this browser,
  plus export to a file and import from one. Loading puts the game back exactly as saved, with its view, lens and
  selection, paused.
- **The Chart Room** saves every month and on leaving; _Continue_ on the menu reopens it.
- **A save holds** the store's snapshot with each key's version, the packs in use by id, version and hash, the command
  log since the snapshot (content edits included), and the activities' state. Older formats load through migrations.
- Player settings (the skin, the sound levels, the stakes and copilot last chosen) are kept apart from saves.

## The in-game editors

Shift+E opens the editor over the running game: an outliner on the left, the chart editor or a form in the middle,
the inspector on the right, the history and the problems below (src/editor/).

| Tab       | Edits                                                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Map       | the coast, the harbour's berths and moorings, banks, the island, the landfall, zones; gizmos in the world, snapping to 50, 100, 250 or 1,000 m, the hex centres or 5 m depth contours |
| Scenario  | its map, phases and start hour, the farm, the substations and export, the wind, the calendar and climate                                                                              |
| Tables    | any content table, as a form from its schema                                                                                                                                          |
| Fleet     | vessel classes, roles, the roster and the captains; copy one to make another; _Show_ finds her in the world                                                                           |
| Layout    | the farm drawn by hand in 3D: each turbine a handle, its foundation and its cable's parent                                                                                            |
| Plans     | a role's plan composed from step types, as data                                                                                                                                       |
| Look      | the skin's tokens live, and where the windows open                                                                                                                                    |
| Narrative | the captains' lines, a demo's beats, the tour's steps; _Play_ runs them                                                                                                               |

**Edits are commands** on content: a JSON Patch on a target, checked against its schema and validators, logged at its
tick, its inverse kept. That one shape gives undo and redo, live application (the world follows), exact replay, and
saving: every edit lands in the **workspace pack**, which _Export as mod_ writes out and _New game with it_ plays.
_Play from here_ keeps a snapshot to go back to.

## Agents: the protocol and the MCP server

A coding agent or a tool can drive or extend the whole game through one protocol: JSON in and out, every call with its
schema, about sixty calls in namespaces (`inspect`, `query`, `store`, `events`, `view`, `command`, `time`, `session`,
`ui`, `director`, `state`, `content`, `editor`, `systems`, `assets`, `experience`, `mods`, `module`, `script`).

| Level   | Allows                                                                     | Granted                                                |
| ------- | -------------------------------------------------------------------------- | ------------------------------------------------------ |
| observe | read everything, screenshots                                               | always                                                 |
| play    | what a player can do: commands, the clock, sessions, the camera and panels | always in development; the most a player's build gives |
| direct  | what an editor can do: write state, content and the map, switch systems    | asked of the designer                                  |
| author  | load and run code: modules, mods, scripts                                  | development builds only, asked of the designer         |

- **Two ways in.** _Control:_ play, test, edit or study with the calls (a careful developer's run from the lease to FID,
  the build and a winter, all from queries and commands). _Author:_ write a module that hot-loads, through a loop of
  scaffold, write, check, load, observe and promote. The check runs the build, the types against the Mod API, the lint,
  the pack's schemas, the module's tests, a clean unload and determinism, and returns diagnostics by file and line.
- **The MCP server** (`node tools/oog.ts mcp`) speaks the Model Context Protocol, with tools (one per call family, or
  one per command), live resources (the manifest, the clock, the log, the events, a store resource, the view) and task
  templates (play to FID, build the farm, run a winter, edit the map, add a vessel, write a role, add a panel, make a
  skin, make a demo, run a study). Its targets: **headless** (the engine in Node), **browser** (the game in headless
  Chrome, screenshots included) and **attach** (the designer's running game, opened with `?bridge=1`, which shows a
  token to pair with).
- **The designer sees it.** While an agent is attached a badge says so, with its level and a _Revoke_ button; its edits
  appear in the editor's history under its name and undo like the designer's own.
- **Determinism holds:** every write is a logged command, so `session.replay` says whether a run replays the same.
- **Finding the way:** `AGENTS.md` and the reference in `docs/reference/`, written from the live registries.

## Experiences

An experience is a manifest that composes the game for a purpose: its activity, its packs, its skin, its time model
and its entry (public/data/experiences/), opened with `?experience=<id>`.

| Experience     | What it is                                                                                                                                                                                   |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `game`         | the game: the main menu, the lease to operations                                                                                                                                             |
| `sandbox`      | the whole farm on one seed, paused, the editor open, no goals                                                                                                                                |
| `turbine-demo` | a three-minute guided demo of a turbine going in, beats as data, narrated and captioned; in **kiosk** mode no game interface, a touch pauses it, an attract loop restarts it when left alone |
| `om-study`     | a headless study: the first winter of a six-turbine farm over a thousand seeds under one O&M strategy, each run's report card to a CSV (`oog study`, worker threads)                         |

## The desktop build

The same game ships as a desktop app for Windows, macOS and Linux with nothing to install: a small native shell around
the system's own web view, the built game embedded, native APIs switched off, in a 1600 × 900 window (no smaller than
1280 × 720; desktop/neutralino.config.json). Saves and settings live in its web view's storage as in a browser.

## Engine-neutral contracts

The schemas, the pack format, the command, query and event protocol and the save format are plain JSON. Another
engine could implement the kernel and the adapters against the same contracts and be checked by the same recorded
runs; the core is the larger part and the one to keep exact.

Related: [structure.md](../structure.md) · [art/skins.md](../art/skins.md) · [art/interface.md](../art/interface.md) ·
[beyond-1.0.md](../beyond-1.0.md)
