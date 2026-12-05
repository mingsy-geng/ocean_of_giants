# Working on Ocean of Giants as an agent

This is the engine of Ocean of Giants: an offshore wind farm game from the lease to operations, built so an agent can
drive it, change it and extend it without reading its code. Read this, then
[docs/reference/](docs/reference/README.md) (generated from the running engine by `node tools/oog.ts docs`). How the
parts fit is [docs/architecture.md](docs/architecture.md); section 10 is the protocol.

## Two ways in

| You want to…                                                                      | Use                                                                                                      |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| play, test, study, edit content or the map, take screenshots                      | **control**: the protocol's calls (`session.new`, `command.dispatch`, `time.advance`, `editor.apply`…)   |
| add behaviour the game doesn't have: a vessel's role, a system, a panel, a policy | **author**: a module in TypeScript (`module.scaffold` → `module.write` → `module.check` → `module.load`) |

Both are one MCP server, `node tools/oog.ts mcp`, with a target:

| Target                         | What runs                                                                      | Use it for                       |
| ------------------------------ | ------------------------------------------------------------------------------ | -------------------------------- |
| `--headless` (the default)     | the engine in the server's own Node process; no view                           | checks, studies, fast play       |
| `--browser [--url U]`          | the game in headless Chrome (a dev server of its own is started if no `--url`) | everything, screenshots included |
| `--attach --token T [--url U]` | the designer's running game (open with `?bridge=1`: it shows the token)        | working with the designer, live  |

Add `--level observe|play|direct|author` (what you may do; below: `direct` if not given, `play` when attached) and
`--expose commands` for a tool per command (`cmd_<type>`, with its exact schema). `--browser` takes `--size 1600x900`
and finds Chrome as `google-chrome` (or `CHROME`); `--attach` takes `--client <name>`, the name the designer's badge
shows. For Claude Code, in `.mcp.json`:

```json
{ "mcpServers": { "oog": { "command": "node", "args": ["tools/oog.ts", "mcp", "--level", "author"] } } }
```

A call is an MCP tool with its dots as underscores (`time.advance` is `time_advance`). The server also serves
resources (`oog://manifest`, `oog://clock`, `oog://log`, `oog://events`, `oog://registries`, `oog://view/screenshot`,
`oog://schema/{key}`, `oog://store/resource/{name}`, `oog://store/entity/{id}`; the live ones can be subscribed to)
and prompts, task templates to start from: `play-to-fid`, `build-the-farm`, `run-a-winter`, `edit-the-map`,
`add-a-vessel`, `write-a-role`, `add-a-panel`, `make-a-skin`, `make-a-demo`, `run-a-study`. A long call
(`time.advance`) sends progress and can be cancelled (headless or attached).

The same calls work on the command line, one call a process: `node tools/oog.ts call inspect.manifest`, or into the
designer's game, `node tools/oog.ts call time.advance '{"hours": 24}' --attach --token T`.

## Levels

| Level   | Allows                                                                | Granted                                                                                |
| ------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| observe | reading everything, screenshots                                       | always                                                                                 |
| play    | what a player does: commands, the clock, sessions, the camera, panels | always                                                                                 |
| direct  | what an editor does: write the store, content and the map; systems    | by `--level`; asked of the designer when attached                                      |
| author  | load and run code: modules, mods, scripts                             | by `--level author` (the author's calls run in the `oog` process); asked when attached |

Attached to the designer's game, a badge shows you ("Agent: `<client>` · direct") with Revoke, and your edits appear
in their editor's history under your name, undone like theirs. A level the designer refuses falls back to `play`. A
page in a production build (the desktop build too) grants no more than `play`, and has no bridge.

## The rules

1. **Determinism.** A session replays from its log (`session.replay` says whether it does). So: no `Math.random`, no
   clock time, no state outside the store. A module's state is a resource or a component (`api.resource`).
2. **Commands, not writes.** Change the game by its commands (`command.dispatch`), its edits (`editor.apply`) or, at
   the direct level, `state.patch`: each is logged and replays. Never reach past them.
3. **The Mod API only.** A module imports types from `@oog/api` and is handed the API (`api`) at load: no imports of
   the game's files. `module.check` enforces it.
4. **Clean unload.** Whatever a module registers, its unload takes back (`dispose('unload')` for what it spawned).
   `module.check` loads, runs, unloads twice and compares the registries.
5. **Read before you write.** `inspect.manifest`, `inspect.describe`, `content.get`, `query.run`: the reference says
   what each answers.

## Recipes

- **Play the lease to FID**: the `play-to-fid` prompt. `session.new { scenario: 'develop', seed }`, then the Chart
  Room's commands at each board meeting, `time.advance { turns: 1 }` (a turn runs the months until the board has
  something to hear; `months: 1` is one month); the queries `state`, `time`, `ledger`, `readiness`, `draft`,
  `envelope` and `contacts` say what to do. When `readiness` says ready, `fid { choice: 'open' }` (the board meets),
  then `fid { choice: 'go' }`. The option on the seabed runs ten years (`time`'s `optionEnds`): no FID by then, and the
  seabed goes back.
- **Build and run the farm**: `session.handover`, then
  `time.advance { until: { query: 'books', pointer: '/done', test: { eq: true } }, auto: 0.6 }`; `session.handover`
  again for operations.
- **Edit the map**: `editor.apply { target: 'maps/north-sea-east', ops, label }` (paths within the map). The berths,
  moorings and coast are in the port's frame; the world follows at once (`view.screenshot` with a page target).
- **A new vessel with a role of her own**: `module.scaffold { kind: 'role', id }`; change her numbers (`<id>.json`),
  her class (`fleet.json`), her plan (`src/index.ts`); `module.check`; `module.load { target: 'fork' }`;
  `module.fork { name: 'time.advance', args: { hours: 12 } }`; `module.logs`; then `module.load { target: 'live' }` and
  `mods.promote`.
- **Other kinds**: `vessel`, `step`, `system`, `command` (with its query), `query`, `panel`, `lens`, `view`, `skin`,
  `map`, `mapgen`, `scenario`, `policy`, `experience` ([templates.md](docs/reference/templates.md)).
- **A role's plan as data, no code**: `fleet.roles.<id>.plan` (sail and work steps; `editor.apply` on `fleet`), and a
  roster vessel with the role and her terms in the rules.
- **A one-off look**: `script.run { source }` runs TypeScript with `{ api, game, query, dispatch }` once (its source
  is logged).

## Good to know

- **The Mod API** is [docs/reference/api.md](docs/reference/api.md) (`inspect.api`): every member of `api`, and what a
  sim plugin, a panel and an app hook are given. The store's crew, vessel, site and cable are
  [components.md](docs/reference/components.md) (`inspect.describe { kind: 'component', key: 'crew' }`): a crew's
  `plan` is her steps, `i` the one in hand, `progress` the hours into it.
- **A panel reads the game by its queries**: `hud.ctx.query(name, args)`, as an agent does.
- **Coordinates**: world metres, x east and z south, the farm round the OSS at (0, 0). The port's own frame (berths,
  moorings, the coast) turns to face the farm: `ctx.map.portToWorld(lx, lz)`; the quay is `ctx.map.quay`.
- **State lives in one process.** Each `oog call` is a process of its own, with a session (or a page) of its own that
  goes when it ends; so does a fork (`module.load { target: 'fork' }`, `module.fork`). Drive a session through the MCP
  server (one process, many calls). The designer's game (`--attach`) lives on between calls.
- **Loading a loaded module reloads it**: its data and code swapped, the game keeping its state (her vessel stays where
  she is). `module.unload` first for a fresh start.
- **Screenshots** come back as `{ mime, data }` (PNG as base64) from `oog call`, as an image over MCP. The browser
  target takes the whole page; attached, it is the 3D canvas alone (`hud: false`) until the designer shares the view
  (the badge's Share view).
- `ui.camera { follow }` selects the vessel too (her card opens); `ui.pick { entity: null }` drops it.
- In the page, `window.oogHost` is the engine host the calls reach; `window.oog` is the session's own door (its
  queries, `dispatch`, its log, its mods), `window.oogGame` the 3D app, `window.oogChartRoom` the Chart Room and
  `window.oogShell` the shell.

## Checking your work

- `module.check { id }` returns the stages it ran (pack, build, types, lint, tests, unload, determinism; each `ok` or
  not) and its diagnostics, each with its stage, file, line and rule: fix the first errors and check again.
- `session.replay` after a run: `same: true`, or where the replay parts (`differs`).
- The game's own suites: `npm run verify` (types, lint, format, the fast tests) and `npm run test:slow` (whole
  campaigns, a year of operations, the recorded runs).

## Two tasks, end to end

- **Author.** "Add a harbour tug, Puffin, that patrols between two points off the harbour and stands by at each for two
  hours, with her own class (a small, slow boat with a tug's lines) and a panel saying what she is doing; her patrol
  points and her stand-by come from the mod's own data, so the designer can change them." In TypeScript, through the
  author's calls: `module.check` passes; it loads into the designer's running game (`--attach`, then
  `module.load { target: 'live' }`); its tests and the game's suites pass. `mods/example-tug/` is one way it comes out.
- **Control.** With no module: the careful developer's run from the lease to FID, the construction and a winter of
  operations, then a map edit and a screenshot (`--browser`); `session.replay` says it replays the same.
