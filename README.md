# Ocean of Giants

Build an offshore wind farm from the seabed to its first years of power. Win the lease, survey the site, draw the farm
and take it through consent in the Chart Room; build it in 3D against the weather, the sea and the consent's rules;
then run it through a year of storms, faults and markets.

- **Develop**, in the Chart Room: the lease round, surveys, the Drawing Board, the ledger, consent, a CfD or a PPA,
  procurement and the final investment decision, with an optional copilot that proposes each decision against your
  targets and shows you how it is done.
- **Construct**, in the 3D world: the vessels, the weather windows, piling and the marine mammals, cables, storms; four
  ways to play (classic, command desk, fleet, the Watch).
- **Operate**: a year, a summer campaign or a first winter of the finished farm: the morning plan, the Control Room,
  the Ops Desk, faults, wear, crises and the report card.
- Six interface skins, a stakeholder setting, pre-designed farms, saves; mods that load into a running game, in-game
  editors, and an agent protocol with an MCP server.

The design is in [`design/`](design/README.md); the developer docs are in [`docs/`](docs/architecture.md).

|                                                                                                       |                                                                                                          |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| ![The main menu](docs/screenshots/menu.jpg)<br>**The main menu**: the three phases                    | ![The Chart Room](docs/screenshots/develop.jpg)<br>**Develop**: the Consent Table, the copilot's options |
| ![Construct](docs/screenshots/construct.jpg)<br>**Construct**: Sea Giant's call, the board of windows | ![Operate](docs/screenshots/operate.jpg)<br>**Operate**: the Ops desk and the Control Room               |

_In the Instrument skin._

## Play

Desktop builds for Windows, macOS and Linux are on the [releases](https://github.com/mingsy-geng/ocean_of_giants/releases) page (see
[`desktop/README.md`](desktop/README.md), and the [code signing policy](#code-signing-policy)). To play from the source:

```bash
npm install
npm run dev          # then http://127.0.0.1:8808/
```

The main menu is the page with no address. Some addresses open a part of the game directly:

| Address                                       | Opens                                                                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------- |
| `?mode=develop`                               | the Chart Room (your saved game, or a new one)                                        |
| `?mode=classic&pack=build&farm=harmony`       | Construct, on one of the pre-designed farms (`harmony`, `tight`, `windward`)          |
| `?mode=classic`, `command`, `fleet`, `watch`  | Construct on the reference farm, in that way to play                                  |
| `?mode=operate`, `&season=summer` or `winter` | Operate: a year, the summer campaign or the first winter                              |
| `?experience=turbine-demo`                    | the guided demo of a turbine going in                                                 |
| `?experience=sandbox`                         | the world and the editors, no goals                                                   |
| `&skin=night-watch`                           | a skin (`paper`, `instrument`, `night-watch`, `bridge-glass`, `blueprint`, `logbook`) |
| `&mods=example`                               | the game with mods loaded (`public/mods/`)                                            |
| `&seed=7&play&paused`                         | a given seed, the start card skipped, the clock held                                  |

## Develop

```bash
npm run verify       # type check, lint (ESLint, Oxlint), format check, the fast tests with coverage
npm run test:slow    # the long runs: whole campaigns, a year of operations, the recorded develop runs
npm run build        # dist/ (npm run preview serves it)
bash desktop/build.sh  # the desktop builds (desktop/README.md)
```

The git hooks (installed by `npm install`) lint, format and type-check staged files before a commit and run the fast
tests before a push.

```
src/
  kernel/          store, schedule, buses, registries, rng, codec
  platform/        content packs (manifests, patches, load order)
  libs/maritime/   sea, weather and climate, bathymetry, wakes, fleet and navigation, the job engine, marine life
  game/owf/        the offshore wind game: content, session, construct, operate, develop, queries; its panels (ui/),
                   the Chart Room (chartroom/) and the main menu (menu/)
  present/         render (the diorama), ui (the HUD's framework), theme, audio, director (the tour)
  shell/           the apps, input, time, persistence, the ways to play (modes/), capture, the bundled mods
  editor/          the in-game editors
  agent/           the agent protocol's calls
  api/             the Mod API: what mods import, as `@oog/api`
public/            the content packs (data/), skins, models, audio, music, voices, art
mods/              the example mods' code (their packs: public/mods/)
tools/             oog (the command line and the MCP server), mod builds, the generated reference, studies, checks
tests/             unit, integration and slow tests, and the recorded runs they compare against
desktop/           the desktop builds
```

Imports point down the list; ESLint's zones enforce it (`eslint.config.js`).

| Developer docs                                 |                                                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| [`docs/architecture.md`](docs/architecture.md) | How the engine and the game fit together                                                          |
| [`docs/MODDING.md`](docs/MODDING.md)           | Mods: packs, code, loading them into a running game                                               |
| [`docs/EXTENDING.md`](docs/EXTENDING.md)       | Recipes: a module from a template, checked, loaded                                                |
| [`docs/reference/`](docs/reference/README.md)  | Every registry, content key, command, query, call and event (generated: `node tools/oog.ts docs`) |
| [`AGENTS.md`](AGENTS.md)                       | For AI agents: the protocol, the MCP server, its levels                                           |

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org). (Applied for: until the project is accepted, the Windows build is
unsigned and the release notes say how to run it.)

- **What is signed:** only the desktop builds that this repository's release workflow
  ([`desktop-release.yml`](.github/workflows/desktop-release.yml)) makes from its own source at a version tag. Every
  download is also attested to the run that built it: `gh attestation verify FILE --repo mingsy-geng/ocean_of_giants`.
- **Committers and reviewers:** the members of [mingsy-geng](https://github.com/orgs/mingsy-geng/people). A change
  from outside the team is reviewed by one of them before it is merged.
- **Approvers:** the organisation's owners, who approve each signing request.
- **Privacy:** this program will not transfer any information to other networked systems unless specifically
  requested by the user or the person installing or operating it. (The game reads only its own files; mods load
  only when the player asks for them.)

## Licence

MIT: see [`LICENSE`](LICENSE). Third-party components and fonts keep their own licences:
[`THIRD_PARTY.md`](THIRD_PARTY.md).
