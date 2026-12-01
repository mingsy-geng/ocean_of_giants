# Structure

The shape of Ocean of Giants: the farm's life from seabed to power, how the main menu enters it, how one phase hands
the farm to the next, and how long each part takes. What each phase plays like in detail is in
[develop.md](develop.md), [construct.md](construct.md) and [operate.md](operate.md).

## The road: from seabed to power

A game follows one offshore wind farm, the East Front, 540 MW off north Cornwall, through its life. The tour's
opening card draws it as a road of seven stops, the first five in the Chart Room and the last two in the 3D sea:

```
 THE CHART ROOM (months)                                   │ THE SEA IN 3D (hours)
 Bid ─► Survey ─► Design ─► Procure ─► FID ───────────────►│ Construct ─► First Power ─► Operate
 lease   lidar,    Drawing   CfD round,  the bank's   build │ the campaign:            a year: faults,
 round   birds,    Board,    contracts,  term sheet   pack  │ vessels, windows,        the morning plan,
         ground    consent   jack-up     Go / Walk          │ piling, cables           winter, summer
```

The main menu groups them into three phases, each startable on its own:

| Phase             | Where                               | Clock                                                    | The player's job                                                                          | The score                                                                                               |
| ----------------- | ----------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **I. Develop**    | The Chart Room, a chart of the zone | A month at a time                                        | Win the zone, narrow the unknowns, draw the farm, win consent and a price, take it to FID | The dossier at FID: the equity return against the board's hurdle, the strike, the months taken, Harmony |
| **II. Construct** | The 3D sea                          | Hours, in real time with pause                           | Build the farm from bare seabed to the last turbine exporting                             | Total cost: least wins                                                                                  |
| **III. Operate**  | The 3D sea, with the Control Room   | Hours to days, stopping at the mornings that need a plan | Keep the turbines turning through a year, a winter or a summer                            | Money: revenue less the cost of running the farm                                                        |

The order matters because each phase's decisions travel with the farm into the next (see "The hand-overs" below).
The game ends where the farm's first year of operations ends; there is no later phase.

## The main menu

The title, _Ocean of Giants_, over the key art, and three cards joined by arrows: I Develop, II Construct, III Operate
(src/game/owf/menu/menu.ts).

| Card                                                | Choice                                              | Where it goes                                                                                                |
| --------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **I. Develop**: "From the seabed to FID"            | **Continue** _(month and stage, e.g. "Jul Year 3")_ | The Chart Room game in progress (shown when a game is in progress and its zone has not been lost)            |
|                                                     | **Stakeholders:** Relaxed, Standard, Demanding      | How much the sea's other users ask of a new development's layout                                             |
|                                                     | **Copilot** checkbox                                | Whether an advisor proposes each decision and shows how it is done ([copilot.md](copilot.md))                |
|                                                     | **New development**                                 | A fresh game in the Chart Room, at the lease round                                                           |
|                                                     | **New, with the tutorial**                          | The same, with the narrated tour starting at once ([onboarding.md](onboarding.md))                           |
| **II. Construct**: "Build a farm that was designed" | **Choose a farm…**                                  | A list of farms taken to FID: the player's own (once built), three pre-designed farms and the reference farm |
| **III. Operate**: "Run a farm that is built"        | **Take over the farm**                              | The reference farm's year of operations                                                                      |

The footer has **Sound** (music, voices and effects levels; M mutes, J toggles the music) and **Skin** (the
interface's look, kept for every page after). Escape closes the farm list.

A new development from the menu always opens the same zone. A different sea comes from the Chart Room's own buttons:
a lost lease round offers "Another zone" or "The same zone again", and the dossier after FID offers "A new zone". Each
zone's hidden truth (the ground, the sand waves, the munitions, the birds' true numbers, the wind's true mean) is drawn
from its seed.

## The phases at a glance

### Develop (the Chart Room)

The game opens in March of Year 1 with a €90M development budget and a team costing €450k a month
(public/data/core/develop.json, `start`).

1. **The lease round.** A sealed bid of an option fee against four rivals; the highest wins, and the fee runs every
   year until FID. Lose, and the game is over for that zone.
2. **The clocks.** The floating lidar (12 to 24 months) and the bird and mammal counts (24 months) can't be hurried;
   the consent can't be asked for until the birds are counted. In the summers, Sounder maps the seabed and Corer tests
   the ground under each turbine.
3. **The Drawing Board.** Turbines, rows, fill, strings, rings, the substation, the export cable and give-back
   corridors, priced stroke by stroke in the ledger.
4. **The consent.** An envelope, the stakeholders' concerns, mitigations, contests; about sixteen months from
   application to decision, which can slip. The grid connection is applied for separately; its offer, and the
   connection's year, come once the consent application is in.
5. **The revenue.** The CfD round each April once the application is accepted, or a corporate PPA instead.
6. **Procurement.** Five supply packages to reserve or fix as the price indices drift; the jack-up's summers, which
   rivals book too.
7. **FID.** A checklist, the bank's term sheet, and Go, Delay a month, Renegotiate a package or Walk away.

The game ends in one of three ways: the zone lost at the lease round, the project walked away from at FID, or built
(Go). Go writes the dossier and the build pack. Details: [develop.md](develop.md).

**The 3D check.** At any point the Drawing Board's **3D check** opens the current draft in the 3D sea, built and
turning, seen from the coast, with the clock paused: the wakes and the view from St Ives as they will be. It runs on
the design's strike floor until a contract is won. The Chart Room is saved first.

### Construct (the 3D sea)

Every vessel's day rate runs from the day she is on hire until she is done, working or waiting. The export system
goes first (the landfall drilled, the substations set, the export cable laid), then each site's chain: bubble curtain,
pile, scour rock and transition piece, cable laid and buried, turbine, commissioned. The consent's rules hold
throughout (the marine mammal watch, a noise cap at 750 m, one hammer at a time). The reference farm can be built at
6, 18 or 36 turbines; a farm from FID is built as drawn. The campaign ends with the report card: total cost, waiting on
weather, aborts, damage, wildlife. Details: [construct.md](construct.md).

### Operate (the 3D sea and the Control Room)

The farm is built and exporting from 06:00. The Ops desk sends the crew boats by the player's standing orders; the
clock stops at a morning worth planning. Faults in five classes, parts that wear, the summer service and blade
campaign, contractors, migration nights, cable and export crises, storms, lightning and near misses fill the year. The
contract pays its strike for every MWh, and nothing in an hour the price is below zero. The report card counts
availability three ways, the energy lost by cause and the money month by month. Details: [operate.md](operate.md).

## The hand-overs

The farm moves on as data: FID writes a **build pack**, which the 3D game turns into its scenario
(src/game/owf/develop/handoff.ts).

| From → to           | What travels                                                                                  | How it shows                                                                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Develop → Construct | The layout, scaled to the diorama, its substation on the map's OSS, each string as its cables | The farm drawn is the farm built; the wakes match the Drawing Board's                                                                             |
|                     | The turbine model and hub height                                                              | Sizes, lifts and output in the 3D sea                                                                                                             |
|                     | The ground under each turbine                                                                 | Each pile's drive; harder ground no cone test has seen can refuse a pile, which is drilled out                                                    |
|                     | The consent's conditions                                                                      | E.g. no piling January to April; no cable laying August to October; a bubble curtain and soft start on every pile                                 |
|                     | The contract style                                                                            | Multi-contract: each foundation is handed over to the next package before turbine and cable work; EPCI: no interfaces, a margin on every day rate |
|                     | The jack-up's booked summer                                                                   | The campaign opens on 1 May of that year; past September her charter runs on at a premium                                                         |
|                     | The export route                                                                              | The cable follows the player's route and length                                                                                                   |
| Construct → Operate | The same farm (layout, turbine, contract)                                                     | The report card's **Operate this farm** starts its year of operations                                                                             |
| Develop → Operate   | The strike won (CfD or PPA) and the consent's migration-night condition                       | The contract's price per MWh; nights the farm idles for migrating birds                                                                           |

What does not travel: the construction campaign's own record (its cost, its damage) stays on its report card; the
year of operations starts from a freshly built farm, with each array cable's build history drawn for that year.

The pre-designed farms are build packs taken to FID by a careful developer, so a player starting at Construct gets
the same hand-over. The reference farm has no Develop history: a tidy layout, the standard contract, no conditions.

## Scenarios and farms

**Farms for Construct** (public/data/farms/index.json):

| Farm                    | Layout                                                                                     | Turbines                                | Contract                                                             | Conditions   |
| ----------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------- | -------------------------------------------------------------------- | ------------ |
| **The Tight Grid**      | Packed close to the landfall for the strongest bid: short cables, cheap steel, more wake   | 36 × 15 MW (Gale 15-240), 8 strings     | CfD €102, multi-contract                                             | 5            |
| **The Windward Spread** | Out to the zone's edges for the fewest wakes: most energy, longest strings                 | 36 × 15 MW (Gale 15-240), 8 strings     | CfD €99, EPCI                                                        | 5            |
| **The Good Neighbour**  | Fewer, taller turbines far from St Ives, a lane for the fishers                            | 29 × 18 MW (Tempest 18-260), 8 strings  | CfD €102, multi-contract                                             | 3            |
| **Your own farm**       | The farm the player took to FID in the Chart Room                                          | As drawn                                | As won                                                               | As consented |
| **The reference farm**  | The map's own East Front: tidy rows round the substation, the two deepest sites on jackets | 36 × 15 MW (6 or 18 for a shorter game) | CfD €105, AR7's price (public/data/core/operations.json, `contract`) | None         |

**Scenarios** (public/data/core/scenarios/):

| Scenario            | Phase     | Starts                   | Length                                                                               |
| ------------------- | --------- | ------------------------ | ------------------------------------------------------------------------------------ |
| The whole farm      | Construct | Day 1, 06:00             | Until the last turbine exports (220 days of forecast)                                |
| The full year       | Operate   | 06:00, 1 October, Year 1 | 365 days; brings an export cable fault and an OEM's serial defect                    |
| The first winter    | Operate   | 06:00, 1 October         | 182 days: rare windows, short days, a new farm's early faults                        |
| The summer campaign | Operate   | 06:00, 1 April           | 183 days: every turbine's annual service, the blades, with the winter's backlog open |

A farm from FID (or a pre-designed one) is built and operated through the same scenarios, with its own layout in
place of the reference farm's. Operate's start card switches between the three seasons.

## The ways to play

The 3D game offers five ways to play, chosen on its start card (src/present/ui/context.ts, `PLAY_MODES`). The farm and
the sea are the same; what changes is what the player commands and what holds the clock.

| Way              | The player…                                                                                                                   | A call holds the clock?                       |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| **Classic**      | Commands Sea Giant and Anvil, answering GO or Wait on the forecast; contractors go by themselves at 70% confidence            | Yes                                           |
| **Command desk** | Commands by exception: each call priced both ways, standing orders, calm windows to arm a GO for, a logbook after every storm | Yes                                           |
| **Fleet**        | Controls every vessel in real time: box-select, control groups, right-click orders                                            | No: calls queue as alerts while day rates run |
| **The Watch**    | Plans each crew's next 12 hours against the forecast fan, signs the plan, reads the handover report                           | Only a storm call                             |
| **Operate**      | Runs the finished farm by the morning plan and the Ops desk's standing orders                                                 | No: the mornings that need a plan stop it     |

The first four build the farm; Operate runs it. Mods can register further ways ([../docs/MODDING.md](../docs/MODDING.md)).
Details: [construct.md](construct.md), [systems/fleet.md](systems/fleet.md).

## The stakeholder setting

Chosen on the menu for each new development and kept with that game (src/game/owf/develop/ledger-types.ts,
`CONCERN_STEPS`):

| Setting                          | Meaning                                                                      | For example                                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Relaxed** (the menu's default) | The fishers, the town and the birds ask less of the layout: for a first game | A first concern from St Ives at 7 turbines strongly seen; the porpoises' piling concern starts at one |
| **Standard**                     | Every layout trades with someone                                             | A first concern at 1 turbine strongly seen                                                            |
| **Demanding**                    | The sea's other users ask more: a challenge                                  | Each concern rises faster towards its maximum of three                                                |

It moves only the thresholds at which concerns rise; costs, weather and auctions are unchanged. See
[systems/stakeholders.md](systems/stakeholders.md).

## Skins

The interface comes in six skins: **Paper** (the default), **Logbook**, **Instrument**, **Night Watch**, **Bridge
Glass** and **Blueprint**. The choice is made on the menu, in the Chart Room's top bar or in the 3D game's settings,
and is kept for every page. A skin changes colours, type and icons, never what is shown. See
[art/skins.md](art/skins.md).

## Saving and loading

| Where               | What is kept                                                                            | When                                                                                                                                           |
| ------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **The Chart Room**  | One development game                                                                    | Every month, at the lease bid and FID, on leaving the page, and on **Save**; the menu's **Continue** resumes it. A new development replaces it |
| **The 3D game**     | An autosave, a quick save and three slots                                               | Autosave every game day and on leaving (it can be switched off); quick save with Ctrl+S; the start card's **Continue** loads the autosave      |
| **Files**           | Any 3D game                                                                             | **Export to a file** and **Import a file…** in the save menu, to keep or share                                                                 |
| **Player settings** | Skin, stakeholder setting, copilot and its targets, volumes, tour seen, voice on or off | Whenever changed                                                                                                                               |

Saves live in the browser (or the desktop app's storage). Loading puts the game back exactly as it was saved: the
same seed gives the same hidden sea, so a save holds only what the player has learned of it.

## Experiences

Besides the game itself, the same engine serves other experiences (public/data/experiences/), opened with an address
(`?experience=<id>`) rather than from the menu:

| Experience                                  | What it is                                                                                                                                                                                                              |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The game**                                | The main menu and everything above                                                                                                                                                                                      |
| **Sandbox**                                 | The whole reference farm on a fixed seed, paused, with the in-game editors open: no goals, the clock the player's                                                                                                       |
| **A turbine goes in**                       | A three-minute narrated demo for a kiosk: the seabed surveyed, a pile driven inside its bubble curtain, Sea Giant lifting tower, nacelle and blades. Ten beats; it loops, pauses at a touch and restarts when left idle |
| **An O&M strategy over a thousand winters** | A study run without a screen: the first winter of a six-turbine farm under one set of standing orders, over a thousand seeds, each report card to a table                                                               |

See [technical/architecture.md](technical/architecture.md) and [../docs/architecture.md](../docs/architecture.md).

## How long things take

| Part          | Game time                                                                      | The clock                                                                                     | Real time                                                                                                                    |
| ------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Develop**   | From March of Year 1 to FID, typically 40 to 55 months                         | **Next month** (N) runs the months until the board has something to hear                      | A dozen to twenty board meetings in a careful game; an evening                                                               |
| **Construct** | The whole farm: a season, three to five months; a farm from FID opens on 1 May | Five speeds: 1 min, 7.5 min, 15 min, 1 h and 4 h of game time a second; or turns of a day (T) | At top speed a month passes in about three minutes, but every call in Classic holds the clock: an evening for the whole farm |
| **Operate**   | A year (365 days), the first winter (182) or the summer (183)                  | Five speeds: ¼, 1, 4, 12 and 24 h a second                                                    | At top speed a month passes in thirty seconds; the mornings worth a plan set the pace                                        |
| **The demo**  | One turbine, compressed                                                        | Played by the director                                                                        | About three minutes                                                                                                          |

Sources: develop.json (`start`), the start cards (src/game/owf/ui/panels/help.ts), the clock (src/shell/time.ts), the
dossier's "careful run" and the game's recorded careful developer (tests/fixtures/). Real times are estimates: they
depend on how often the player stops to decide.
