# Extending: recipes

Most of the game is extended from outside it: a module from a template, checked, loaded into the running game, kept
as a mod ([MODDING.md](MODDING.md)). Each recipe names its template (`node tools/oog.ts new <kind> <id>`) and where
the game's own code does the same, to read before writing.

| To add…                                  | Template        | The game's own, to read                                                              |
| ---------------------------------------- | --------------- | ------------------------------------------------------------------------------------ |
| A vessel (a class and one in the roster) | `vessel`        | `public/data/core/fleet.json`; her terms in the rules' `vessels` (`east-front.json`) |
| A role (what a vessel does)              | `role`          | `src/game/owf/construct/roles/`, `src/game/owf/operate/`                             |
| A role's plan as data, no code           | (the editor)    | the Plans tab; `fleet.roles.<id>.plan`, `src/libs/maritime/jobs/data-plan.ts`        |
| A step type                              | `step`          | `src/libs/maritime/jobs/types.ts` (`coreStepTypes`), `jobs/steps.ts`                 |
| A system                                 | `system`        | `src/libs/maritime/world.ts` (`worldSystems`), the phases' `plugin.ts`               |
| A command and its query                  | `command`       | `src/game/owf/session/commands.ts` (the game's own, by type)                         |
| A query                                  | `query`         | `src/game/owf/queries/`                                                              |
| A panel                                  | `panel`         | `src/game/owf/ui/panels/` (the kit: `src/present/ui/kit.ts`)                         |
| A lens or a view in the 3D world         | `lens`, `view`  | `src/present/render/views/`, `render.views` / `render.lenses`                        |
| A skin                                   | `skin`          | `public/data/skins/` (tokens; the Look tab edits them live)                          |
| A map, or a map from the seed            | `map`, `mapgen` | `public/data/core/maps/`; the Map tab, the gizmos                                    |
| A scenario                               | `scenario`      | `public/data/core/scenarios/`; the Scenario tab                                      |
| A player for studies                     | `policy`        | `src/game/owf/session/autopilot.ts`                                                  |
| A guided demo                            | `experience`    | `public/data/experiences/`; the Narrative tab plays its beats                        |
| A phase                                  | (code)          | `src/game/owf/construct/plugin.ts`, `operate/plugin.ts`: `reg.phases`                |
| Music, voices, sounds                    | (data)          | `public/data/core/`: `audio.json`, `music.json`, `captains.json`                     |
| A key                                    | (code)          | a plugin's `keys` and `actions` (`src/shell/app-plugins.ts`)                         |

Then: `module.check`, `module.load` (a fork, then the live game), `module.logs`, `mods.promote`. The recorded runs
(`npm run verify`, `npm run test:slow`) say the game still plays as it did.
