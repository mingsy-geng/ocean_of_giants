# The sea and the weather

The sea is the game's antagonist and its clock. Almost every decision in Construct and Operate is a reading of it:
will the wind at the hook stay under 10 m/s for the twelve hours three blades take, will the waves let a crew boat put
technicians on a turbine and fetch them back, is this front big enough to send the fleet in? The design rule is
**telegraph, don't ambush**: the weather is never random at the moment it bites. It was forecast, with an honest
uncertainty, and the player could have read it.

Underneath, each game draws an hourly **truth** for the wind and the waves from its seed. The player never sees the
truth ahead of time, only forecasts of it, whose error shrinks as the hour approaches. The present and the past are
observed exactly. The same seed always gives the same sea, so a saved game holds none of it.

Two climates are used, one per phase:

|                  | Construct                                                                  | Operate                                                                                         |
| ---------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Climate          | a summer at sea, from the statistics of the central and southern North Sea | a calendar year fitted to 20 years of ERA5 reanalysis at the farm's position off north Cornwall |
| Length drawn     | 220 days ahead                                                             | the scenario's year, or its winter or summer                                                    |
| Calendar and sun | no calendar: one summer day's sun, every day                               | real dates from 1 October, the sun of each day at 50.9° N                                       |
| Wind direction   | fixed by the scenario (from 240°)                                          | turns hour by hour, by season                                                                   |
| Source           | public/data/core/ballpark.json, `climate_summer_north_sea`                 | public/data/core/operations.json, `climate`                                                     |

Develop's yield and wind rose come from the Operate climate ([../develop.md](../develop.md)).

## Wind and waves

**Construct's summer** (src/libs/maritime/env/weather.ts). The 10 m wind averages 7.0 m/s. It wanders slowly
(a spread of 2.2 m/s over spells of about a day and a half), swings ±0.6 m/s through the day, and is punctuated by
**fronts**: on average one every 5.5 days, each adding 4 to 9 m/s, rising over about 10 hours and easing over 20. The
first 36 hours are calm, and a strong front always comes around Day 3 or 4, so every campaign has a storm to read
early.

The waves follow the wind with a lag. The wind sea grows toward 0.020 × U10² metres (a fetch-limited North Sea sea:
2.0 m in a steady 10 m/s, 2.9 m in 12 m/s, 4.5 m in 15 m/s), building over about 8 hours and dying away over 16. A
swell of 0.5 ± 0.2 m runs underneath, and Hs (the significant wave height) combines the two. So a front's seas arrive
after its winds and linger after they ease, and a calm day after a gale can still be too rough for a crew boat.

The **wind at hook or hub height** (150 m) is 1.31 times the 10 m wind (a power-law shear, α ≈ 0.1). This is the wind
the crane limits read. The summer's mean 10 m wind of 7 m/s is 9.2 m/s at the hook, close to the blade lift's limit of
10: blades are the tightest constraint of the build.

**Operate's year** (src/libs/maritime/env/climate.ts). Wind and sea come from one shared process, so they go together
as they do at sea: fast weather systems passing over about 17 hours, slow spells of calm or westerlies lasting days to
weeks, the wind sea lagging the wind by about 8 hours, an independent swell, all scaled month by month. The seasons
are strong:

| Month                                      | Jan  | Feb  | Mar  | Apr | May | Jun | Jul | Aug | Sep | Oct  | Nov  | Dec  |
| ------------------------------------------ | ---- | ---- | ---- | --- | --- | --- | --- | --- | --- | ---- | ---- | ---- |
| Median Hs (m)                              | 2.4  | 2.4  | 2.0  | 1.3 | 1.2 | 1.1 | 1.1 | 1.3 | 1.3 | 1.8  | 2.2  | 2.5  |
| 100 m wind, Weibull scale (m/s)            | 12.9 | 12.6 | 11.5 | 9.6 | 9.5 | 8.9 | 9.0 | 9.6 | 9.9 | 11.3 | 12.5 | 13.4 |
| Days with a 10 h daylight window at Hs 1.5 | 12%  | 10%  | 22%  | 45% | 53% | 60% | 61% | 52% | 45% | 25%  | 17%  | 14%  |
| … at Hs 3.0                                | 54%  | 58%  | 72%  | 90% | 92% | 95% | 97% | 94% | 89% | 80%  | 62%  | 54%  |

The last two rows are the year in one table: a crew boat (limit Hs 1.5) gets a working day about one day in eight in
midwinter and three in five in midsummer; a service vessel's gangway (Hs 3.0) works most days all year. The climate
is checked against ERA5's own counts, month by month, to within five points (tests/unit/sim/operate.test.ts).

The wind's **direction** in Operate moves between twelve 30° sectors hour by hour, with a winter and a summer chain,
leaning south-west and west in the windiest hours; the farm's nacelles turn with it. The **air** has a temperature
and rain, wet hours coming in runs and more often in strong winds; lightning comes in heavy rain. These feed Operate's
blade repairs, lightning strikes and migration nights ([../operate.md](../operate.md)).

## Forecasts and their uncertainty

A new forecast is issued every 6 hours and reaches 7 days ahead (public/data/core/ballpark.json, `forecast`). Its
error grows with lead time:

| Lead from the issue | 10 m wind, one standard deviation | Hs, one standard deviation (a factor) | A 2.0 m forecast's 10–90% band |
| ------------------- | --------------------------------- | ------------------------------------- | ------------------------------ |
| 0                   | 0.5 m/s                           | ×1.06                                 | 1.85–2.15 m                    |
| 1 day               | 0.95 m/s                          | ×1.12                                 | 1.7–2.3 m                      |
| 3 days              | 1.85 m/s                          | ×1.25                                 | 1.5–2.7 m                      |
| 7 days              | 3.65 m/s                          | ×1.56                                 | 1.1–3.5 m                      |

The forecast **converges**. Each new issue removes error and never adds any, so the forecast for Thursday noon narrows
toward the truth as Thursday approaches instead of jumping about. Wind and wave errors are 70% correlated, as they
are in a real forecast: a front forecast too weak is too weak in both.

**Confidence** is the number every call turns on. For one hour it is the chance that the forecast's distribution
stays inside a step's limit (normal in the wind, log-normal in Hs). For a window it is the weakest hour's chance, not
the product: forecast errors are strongly correlated from hour to hour, and a product would be far too gloomy. A task's
confidence is its weakest step's. A step that only pauses past its limit is judged on its first six hours, since a
lost start window, not the work, is what it risks.

What the player sees:

- **the board's weather rows** in Construct: wind at the hook and Hs, the value at that moment, the forecast's median
  and its 10–90% band out to 7 days, the selected vessel's own limit as a dashed red line, nights shaded, rain
  marked, the storm named;
- **the confidence dial** on every call, with the weakest step and the forecast for its hour;
- in the Command desk, the **price of waiting** (when the next 70% window opens) and **calm windows**; in all but
  Classic, the **storm outlook** (the band on the peak, each vessel's chance of a sea past her limit);
- in the Watch, the **forecast fan** over the next watch and a day past it;
- in Operate, the Control Room's **access strip**: 72 hours of Hs and its band against the crew boats' 1.5 m and the
  service vessel's 3 m, each boat class's windows drawn solid where the forecast gives them 70% or more.

## Tides

A semidiurnal tide (12.42 h) under a spring–neap cycle of 14.77 days, the range swinging between 1.4 and 3.2 m, with
springs on Day 2 (src/libs/maritime/env/conditions.ts). Nothing offshore is tide-limited. The beach and the landfall
show it rising and falling, and the export cable's shore end is pulled through its duct only with the tide at least
0.3 m above mean sea level, so the export cable layer may wait for high water ([../construct.md](../construct.md)).

## Day and night, rain and visibility

Construct plays one North Sea summer day's sun, every day: up at 04:36, down at 21:42, 58° high at noon. Operate uses
the date's sun at the farm: 04:07 to 20:39 at midsummer, 08:23 to 16:18 at midwinter (UTC). Daylight blends through
twilight as the sun goes from 6° below the horizon to 8° above.

Rain comes with strong wind or a big sea in Construct, and from the air's own wet hours in Operate. Visibility falls
from 10 km in the dry to under 1 km in heavy rain.

**Work slows before it stops.** Every step runs at an efficiency η between 0 and 1 and takes its hours ÷ η, where
η = light × weather × visibility (public/data/core/east-front.json, `efficiency`). The weather factor is 1 while the
step's worst limited variable is under 60% of its limit, then falls smoothly to the activity's value at the limit:

| Activity                     | At night | At the limit | In heavy rain |
| ---------------------------- | -------- | ------------ | ------------- |
| Crane lifts and upending     | 0.85     | 0.6          | 0.8           |
| Jacking                      | 0.9      | 0.8          | 0.9           |
| The hammer                   | 0.95     | 0.85         | 1.0           |
| Laying the curtain hose      | 0.85     | 0.7          | 0.9           |
| Rock placement               | 0.95     | 0.75         | 1.0           |
| Cable lay                    | 0.9      | 0.7          | 0.95          |
| Trenching                    | 0.95     | 0.7          | 1.0           |
| Survey                       | 1.0      | 0.7          | 1.0           |
| Crew transfer                | 0.7      | 0.6          | 0.7           |
| Walk-to-work                 | 0.9      | 0.75         | 0.9           |
| Transit (crew boats; others) | 1.0      | 0.5; 0.8     | 0.9           |

Machine-paced work (the hammer, rock placement under sonar) barely notices the dark; precision rigging and boat
landings notice it most. Vessels under way slow in waves too: a crew boat to about half her speed near her limit, the
big vessels to about three-quarters. The unit card says why a step is slow ("night, Hs 1.7 of 2.0"), and the board's
bars are as long as the slowed steps.

Night also sets rules of its own: a crew boat's transfer limit drops from Hs 1.5 to 1.2; the observers' visual watch
needs daylight, so piling at night needs acoustic monitoring; a player's vessel can be told to wait for dawn before a
critical step. In Operate a crew boat leaves no earlier than 06:00 and an hour before sunrise, and her run ends by
dusk.

## How the weather gates the work

The limits form a ladder the player learns to read (public/data/core/east-front.json, `limits`; Hs in metres, wind at
hook height in m/s):

| Threshold                  | What it stops                                                                                                               |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Hs 1.2 / 1.5               | crew transfers by night / by day; the export cable's shore pull-in                                                          |
| Hs 2.0                     | jacking, upending a monopile, cable lay, launching the trencher, laying the curtain, a topside lift, ship-to-ship bunkering |
| Hs 2.5                     | the hammer, rock placement, trenching, a jacket lift, the barge tow, survey lines                                           |
| Hs 3.0                     | transit for most vessels, walk-to-work, the curtain's air; the storm call; a scour hole deepens three times faster          |
| Hs 3.5                     | transit for the jack-ups and the monopile vessel                                                                            |
| Wind 10 / 12 / 15 / 16     | blade lifts / nacelle lifts and upending / tower, TP, jacket and piling / cable lay                                         |
| 10 m wind 7.9 (Beaufort 4) | the observers' visual watch                                                                                                 |

A step starts only inside its limit at that moment. If the weather passes the limit mid-step, lifts, jacking and
transfers **abort** and lose their hours; cable work, trenching, rock, the hammer and the gangway **pause**, lose a
little and resume. The full table, vessel by vessel, is in [../construct.md](../construct.md).

## Storms

In Construct a storm is the forecast crossing **Hs 3.0** within 48 hours. It brings one storm call for the fleet:
each vessel in port or riding it out, against her survival limit (Hs 2.0 for a crew boat, 2.5 for a barge, 3.0 for
the survey vessel, 4.5 for the rest) (public/data/core/east-front.json, `storm`). A storm also deepens the scour holes
round bare piles three times faster, multiplies the snag risk on unburied cables by five, and above Hs 4.0 can drag a
vessel's anchor. The forecast can be wrong about a storm as about anything else; the Command desk's storm watch
revises it at each new issue and calls again if it grows past a rider's limit.

In Operate the service vessel goes in before a storm past Hs 4.5, or, told to ride storms out, stays on station to
6 m, and the turbines park themselves in winds past their 25 m/s cut-out ([../operate.md](../operate.md)).

## Seasons

Operate lives by them: the winter's short days and rare crew-boat windows build a backlog of faults; the summer opens
the windows for the annual service and blade repairs; spring and autumn bring the migration nights. Develop's
surveys sail only from April to September.

Construct's weather is a summer throughout. The calendar reaches it through the build's terms: a farm from FID opens
its campaign on 1 May, which keeps the consent's piling season (no piling January to April); the jack-up's booked
summer ends after September; and the fishers' season can forbid cable laying from August to October
([../construct.md](../construct.md)).

## Wakes

Every turbine leaves slower, more turbulent air behind it, and every turbine downwind pays for it. Wakes are the main
reason a farm makes less than the sum of its turbines, and spacing is the main lever on them.

**The model** (src/libs/maritime/env/wakes/). For one wind, upstream turbines first, each turbine's inflow is the
average over nine points on its rotor of the wind left by every wake upwind of it. A wake is Gaussian, widening fast
just behind the rotor and slowly far downwind (TurbOPark's expansion, with its constant fitted to the measured rows of
Horns Rev 1); wakes combine as the root sum of their squares; the turbulence each adds speeds the recovery of the
next. Thrust and power come from the IEA 15 MW reference turbine, scaled for the 12 and 18 MW models
(public/data/core/develop.json, `turbines`). The solution is averaged over a 4° wander of the wind. The model's
checks against Horns Rev 1 and Lillgrund are tests (tests/unit/sim/wakes.test.ts).

**Scale.** The 3D map is a diorama: turbines stand at true size but 420 m apart for 1,900 m in reality (ballpark.json,
`farm`). The physics runs at real scale, so losses and the narrow sectors in which one turbine shades another are
real, and the wake lens draws wakes at their true angle and width beside the oversized rotors.

**Spacing.** Real farms space turbines 7 to 10 rotor diameters apart; the reference farm stands at about 7.9 D. A
regular grid at 7 D loses between 5% and 20% of its energy to wakes over a year, and a tighter grid loses more
(tests/unit/sim/develop-board.test.ts). Direction matters as much as distance: a farm whose rows line up with the
prevailing wind loses far more than the same farm turned across it.

**Where the player meets them:**

- **Develop**: the Drawing Board's ledger solves the layout over the year's wind rose, at every sector and five
  speeds, and shows the wake loss and the mean spacing in diameters; below 7 D the P90 band widens as well, because
  tight farms are harder to predict. The Wind lens shows each turbine's share of the loss. The Tight Grid and The
  Windward Spread, two of the pre-designed farms, are the two ends of that trade ([../develop.md](../develop.md)).
- **Construct**: the wind holds at 240°, and the farm is solved again whenever the wind moves a quarter metre a
  second, a nacelle turns or a turbine starts or stops. Each commissioned turbine yaws into the wind at 0.5° a second
  and turns at the speed its own inflow gives; the Wake lens (K) draws the deficit field with streaks drifting at the
  local wind speed.
- **Operate**: the farm turns with the wind's direction, and each solution is kept by wind speed and direction. A
  stopped turbine makes nothing and sheds no wake. The report card's energy waterfall shows what the wakes took.

Related: [../construct.md](../construct.md) · [../operate.md](../operate.md) · [fleet.md](fleet.md) ·
[events.md](events.md) · [../appendices/offshore-wind.md](../appendices/offshore-wind.md) ·
[../art/art-direction.md](../art/art-direction.md)
