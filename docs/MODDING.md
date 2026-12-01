# Modding

A mod changes the game with **data** (a content pack), **code** (a module built against the Mod API) or both; a
**skin** mod changes its look. Mods load by their folder's address, into a new game (`?mods=a,b`) or into the running
one (the mod manager, Shift+M), and unload again leaving the game as it was. The design is
[architecture.md](architecture.md), sections 3, 5, 6 and 8; the reference (every registry, content key, command,
query and event) is generated into [reference/](reference/README.md) by `node tools/oog.ts docs`.

## A mod's folder

`public/mods/<id>/pack.json` and its files; its code's source, if it has some, in `mods/<id>/`. The example tug's
manifest, in short:

```json
{
  "id": "example-tug",
  "version": "1.0.0",
  "name": "Example: Puffin, a harbour tug on patrol",
  "kind": "code",
  "dependsOn": { "core": "*" },
  "files": { "fleet": "fleet.json", "rules": "rules.json", "tug": "tug.json" },
  "assets": { "models": { "tug2": { "url": "../../models/vessel-ahts.glb" } } },
  "code": "code/index.js"
}
```

- `id`: lower case, digits, dots and dashes; `version`: the pack's own (semver); `name`: its title in the mod manager.
- `api`: the Mod API range the mod needs (`^x.y`), checked against the game's (`api.version`) as the pack loads; a
  pack without one takes any. `dependsOn`: the packs that must load first, as ids with version ranges (or a list of
  ids).
- `kind`: `data`, `code` (it has `code`) or `skin` (its `files.skin` is a skin file: tokens over another skin, and
  pictures for any of the icon slots, `icons: { "settings": "icons/settings.svg" }`; the slots are in
  [reference/api.md](reference/api.md)).
- Each file **patches** the content key it is named for, after the core pack: objects merge by key, arrays and plain
  values replace, `{ "$replace": true, … }` replaces an object whole, `"$delete"` removes a key, and an array of items
  with ids merges by id with `{ "$by": "id", "items": [ … ] }` (an item `{ "id": …, "$delete": true }` removes one).
  Maps and scenarios are tables by id. A key the game doesn't know (`tug` above) lands in `content.extra`, for the
  mod's own code.
- `assets`: by kind (`models`, `textures`, `sounds`…) and key, each `url` from the mod's folder, with its `source`
  and `licence` if given; a mod's asset of a key the core has replaces the core's.
- `code`: the built module (`node tools/oog.ts mod build <id>`; `mod build` with no id builds every mod; the dev
  server builds a mod whose source changed as the game asks for it; `npm run build` builds them all).

## A mod's code

`mods/<id>/index.ts` imports **types only** from `@oog/api`; the game hands the API in as the factory's argument, so the
built module has nothing to resolve and loads from any address:

```ts
import type { ModFactory, SimPlugin } from '@oog/api';

const make: ModFactory = (api) => {
  const Count = api.resource('my-mod.count', api.Type.Object({ n: api.Type.Number() }), () => ({ n: 0 }));

  const sim: SimPlugin = {
    id: 'my-mod',
    register({ schedule, reg }) {
      schedule.add({ id: 'my-mod.count', order: 300, run: (ctx) => void (ctx.store.resource(Count).n += 1) });
      reg.queries.add('my-mod', api.defineQuery('my-mod', api.Type.Object({}), 'The count.', (ctx) => ctx.store.resource(Count)));
    },
  };

  return { sim: [sim], app: (app) => app.present.panels.add('myMod', { id: 'myMod', make: (hud) => /* … */ }) };
};

export default make;
```

The factory returns a `ModPlugin`: `sim` (sim plugins, registered after the game's own), `app(app)` (wired into the
3D app before it boots) and `chartroom(reg)` (called as the Chart Room opens). What a mod can add, by where it
registers:

| Registry                                                                     | What                                                                        |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `reg.roles`, `reg.stepTypes`, `reg.effects`, `reg.limitFns`…                 | what vessels do (or a role's plan as data: `fleet.roles.<id>.plan`)         |
| `schedule`                                                                   | a system, each substep (`cadence: 'turn'`: each of the Chart Room's months) |
| `reg.queries`                                                                | a named reading of the game (agents, panels and studies read them)          |
| `reg.commands`                                                               | a command of its own, `plugin.command { name, args }`: checked, logged      |
| `app.present.panels`, `.render.views`, `.render.lenses`, `.keys`, `.actions` | a HUD panel, a view or a lens in the 3D world (`api.three`), keys           |
| `app.present.modes`                                                          | a way to play (its panels, what holds the clock, its set-up)                |
| `chartroom(reg)` (`reg.lenses`, `.tools`, `.cards`)                          | the Chart Room's: a lens it paints, a tool's click, a card (a view)         |

A panel draws with the kit, never an HTML string: `api.html` templates (every value escaped) drawn by `api.draw`, and
its primitives, which the skin styles: `api.win`, `api.tabs`, `api.table`, `api.gauge`, `api.card`, `api.button`,
`api.segmented`, `api.pill`, `api.icon` ([reference/api.md](reference/api.md)).

The rules (ESLint and `module.check` enforce them): state in the store (a `resource` or a `component`), never in
module variables; no `Math.random` (`ctx.rng(name)`) and no wall-clock time; change the game by its commands; and
whatever the mod registers, its unload takes back (a sim plugin's `dispose('unload')` for what it spawned).

## Loading, saving, replaying

- `?mods=a,b` loads `core`, then `a`, then `b`; the mod manager (Shift+M) loads, reloads and unloads mods in the running
  game, marks those that run code, and in development reloads one whose built code changes (`oog mod dev <id>`).
- A mod loaded, reloaded or unloaded mid-game, and a script run, are in the session's log by their hash with the pack
  whole, so the game replays with them (`session.replay`).
- A save names its mods by their hash and carries one given inline whole; loading it loads again those loaded since the
  start, and says if one has changed.
- Skins: `?skin=mod:<id>`. Experiences: `?experience=<mod>:<id>` (`public/mods/<mod>/experiences/<id>.json`).

## Starting one, and checking it

`node tools/oog.ts new <kind> <id>` (or `module.scaffold` over MCP) writes a module that passes `module.check` as
written, in `mods/.scratch/<id>/` (`pack.json` and its data, `src/index.ts`, `test/<id>.test.ts`, a README): `vessel`,
`role`, `step`, `system`, `command`, `query`, `panel`, `lens`, `view`, `skin`, `map`, `mapgen`, `scenario`, `policy`,
`experience` ([reference/templates.md](reference/templates.md)). `module.check` checks its pack, builds it,
type-checks and lints it, runs its tests, loads and unloads it twice, and runs it twice for determinism;
`mods.promote` makes it a mod (its code in `mods/<id>/`, its pack and built code in `public/mods/<id>/`).
[AGENTS.md](../AGENTS.md) is the same for an agent; [EXTENDING.md](EXTENDING.md) has a recipe per kind.
