# Operate

Operate is the third phase: the farm is built, every turbine commissioned and exporting, and the player runs it for a
winter, a summer or a whole year. The construction fleet has gone home. What is left is a small O&M fleet, a pool of
technicians, a jack-up on call, a contract that pays by the megawatt-hour, and the Atlantic. The score is money: the
net operating income, revenue less the cost of running the farm.

The code is `src/game/owf/operate/`; its numbers are `public/data/core/operations.json`; the panels are in
`src/game/owf/ui/panels/` (`controlroom.ts`, `morning.ts`, `opsdesk.ts`, `season.ts`, `opsreport.ts`). The real
industry behind it is summarised in
[appendices/operations-and-maintenance.md](appendices/operations-and-maintenance.md).

## The one idea: the sea decides when, the wind decides what waiting costs

A turbine that is down loses its output at the contract's price, and nothing in an hour when the price is below zero,
because the contract pays nothing then. With the default contract at €105/MWh (`public/data/core/operations.json`,
`contract`), a 15 MW turbine stopped in a gale loses about €1,500 an hour; the same turbine stopped on a calm
afternoon loses almost nothing; stopped while the price is negative it loses nothing at all. The price follows a model
of the GB market (a base by month, a shape by hour and weekday, lower the more the country's wind blows, and noise:
`market`): it goes below zero for about two hundred hours a year, mostly from April to September and at weekends, and
the day-ahead auction publishes tomorrow's prices at 11:00. Under the default order the farm stops below zero, which
costs nothing (running on sells at the negative price), and those hours are the cheapest of the year for the service
and the minors.

The boats can go only when the sea lets them, and at this site that is least often when the money is greatest. A crew
boat (Hs 1.5 m) gets a full day's window on about one day in eight in January and three in five in July; the service
vessel's gangway (Hs 3 m) on about half the winter's days. The year's weather is fitted to twenty years of reanalysis
off north Cornwall (`climate`), so spells without a window last weeks in winter.

Every decision in the phase weighs the value of the hours against the windows: fix it now in a closing window, wait
for the next, send the dearer vessel that can go, or move stop-work into hours that cost nothing.

## The three scenarios

| Scenario                                   | Dates                            | What it is about                                                                                                                                                                                             |
| ------------------------------------------ | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **The full year** (`operate-year`)         | 1 October to 1 October, 365 days | Everything below. It always brings an export-circuit fault (some time between day 40 and day 160) and a serial blade defect (between day 20 and day 200); the array cables fail at their rate.               |
| **The first winter** (`operate-winter`)    | 1 October to 1 April, 182 days   | The backlog: rare windows, short days, high output, a new farm's faults, storms and lightning. Every crisis is left to chance.                                                                               |
| **The summer campaign** (`operate-summer`) | 1 April to 1 October, 183 days   | Every turbine's annual service, the blades, the contractors, the migration nights. It opens with the winter's leftovers (6 inside repairs, 4 outside, 2 small replacements) and blades a winter more eroded. |

The scenarios are in `public/data/core/scenarios/`. The main menu's Operate runs the reference farm (36 turbines of 15
MW, 540 MW, 60 km out); the help card that opens it offers the three. The finished construction campaign's report card
leads on to Operate with the same farm, and a farm drawn in Develop carries its own turbines, strings, contract (the
CfD won, the strike floor, or a corporate PPA) and its consent's migration nights into all three scenarios
(`src/game/owf/develop/handoff.ts`).

## What the player sees

- **The ribbon** shows the calendar date and the hour, sunrise and sunset, and five goals: output (MW, and the wake
  loss now), turbines running (and what those down are losing an hour), the price this hour, time-based availability,
  and revenue against O&M. Each goal opens its "Why?" ([systems/feedback.md](systems/feedback.md)).
- **The Control Room** sits along the bottom, in the place Construct gives its board. The _farm strip_ draws every
  turbine where it stands, coloured by its state: running (shaded by output), tripped, down, a team on it, waiting for
  the jack-up, stopped for the price, idling for birds, off with a cable. A dot marks a team, a small dot a running
  turbine with minors to do, an amber ring a warning (dashed: derated). Hovering a turbine says what is wrong, what it
  would make and what it is losing an hour. The _access strip_ shows 72 hours of forecast Hs with its P10-P90 band,
  night shaded, and each class's windows (solid where the forecast gives 70% or more). The _price strip_ shows 48
  hours of price, the day-ahead auction's where published, red below zero, the strike marked. _The books_ give this
  month and the period so far.
- **The Ops desk** on the left has three pages: Desk (the standing orders, the work orders by what is at stake, the
  boats and the crises in hand), Health (the monitoring and its warnings) and Stores (the jack-up and the spares).
- **The season board** (S) and **the report card** (R) open over the sea.
- **The sea view** stays the world: the boats sail out and push on to the turbines, Beacon's gangway slews onto a
  platform, the jack-up comes in and jacks up, the cable spread comes for a joint, and the turbines turn with the
  wind.

Time runs at ¼, 1, 4, 12 or 24 game hours a second (keys 1-5), or by turns of a day. Only a morning that needs the
player holds the clock; storms, faults and crises arrive as notices while it runs.

## The day: the morning plan

At 06:00 the desk holds the boats and proposes the day: each boat's turbines, the most at stake first. Most mornings
need nothing, and the desk signs them itself with a toast that says why ("every turbine is running and nothing is
due", "no boat can go (Hs 3.4 m)", "the desk's plan takes all the work, and the forecast is clear"). A morning stops
the clock when it has something to decide (`src/game/owf/operate/day.ts`):

- turbines that went down since the last plan, that the boats can't all take today;
- a marginal run (the sea holds for it under 80%) with a stopped turbine on it;
- the first crew-boat window in two days or more;
- a new warning; a large replacement for the jack-up, not booked;
- the price below zero today with minors waiting (stopping for them then is free);
- a campaign starting, the service falling further behind, a migration night tonight, a warm dry day with blade
  repairs waiting;
- a crisis since the last plan: a cable down, the export short, a storm, a blade's failure or the OEM's bulletin,
  fresh lightning strikes, an incident.

The morning card opens over the sea with yesterday's handover (each boat's turbines ticked where she put a team on,
the work done, the energy and money lost, what was spent, the backlog carried forward), the reasons for this morning,
each boat's list, and the turbines waiting. Each boat shows where she is, the chance the sea lets her start and holds
for her run, her technicians against her seats and her **floor**: how close to her limit the sea may come before she
calls her teams back (80, 90, 95 or 100%). Each waiting turbine shows what it loses an hour and what waiting for the
next window will cost. The player can take a turbine off a boat, put a waiting one on another, keep one for tomorrow
(the desk will not send a team today), hold a boat in port, or change her floor; _Desk plans it_ restores the
proposal, and Enter signs. A "stop every morning" box shows every morning instead. A year stops on some dozens of
mornings; the rest run on.

## The Ops desk and its standing orders

The desk plans every run the player does not. It takes the turbines losing most first; every open order on a turbine
goes in one visit; a run fits the boat's seats, five drops and her shift (out, the drops, back for each team, home). A
crew boat leaves no earlier than 06:00 and an hour before sunrise, and her run ends by dusk; Beacon works round the
clock. A run goes when the forecast gives the whole of it 70%; otherwise the boat is stood down after an hour and
tried again. Out there the desk calls the teams back as the sea reaches the boat's floor, or the forecast gives it
under 60% as far ahead as fetching them all will take. A team a crew boat cannot fetch goes to Beacon; if neither can
reach it, it waits on the turbine, and the report counts the team-hours.

Each standing order is a click that cycles its choices, and each shows what it did this period
(`src/game/owf/ui/panels/opsdesk.ts`; defaults in `public/data/core/operations.json`, `desk.orders`):

| Order            | Default                               | Other choices                                                          |
| ---------------- | ------------------------------------- | ---------------------------------------------------------------------- |
| Trips            | reset from shore twice, then a team   | three times; once                                                      |
| Repeat trips     | the third in a day: send a team       | reset it blind (it may do damage)                                      |
| Minors           | bundle: three on a turbine, or a week | five, or two weeks; a team for each at once                            |
| Below zero       | stop the farm                         | run on, and pay to export                                              |
| Lightning        | a struck turbine waits for a look     | restart it blind                                                       |
| Storms           | Beacon rides them out to 6 m          | Beacon goes in at 4.5 m                                                |
| Cable faults     | our own repair spread: ten days, dear | the insurer's: a month, and the deductible                             |
| Transfers        | to the boat's limit                   | to 90% of it: a margin                                                 |
| Ladders          | teams go straight to work             | clean a fouled one first (~90 min)                                     |
| Storyteller      | steady: the real rates                | gentle; hard                                                           |
| Jack-up (Stores) | book her at once for each job         | when two wait, or the first three weeks; when three wait, or six weeks |

This is upkeep as policy with a visible consequence: "41 of 44 reset from shore (93%); 3 needed a team".

## Faults

Each turbine fails at five classes' rates (`public/data/core/operations.json`, `faults.classes`), half as often again
in Year 1 for all but the large replacements:

| Class             | Per turbine-year | Work                                            | Wind limit          | Notes                                                              |
| ----------------- | ---------------- | ----------------------------------------------- | ------------------- | ------------------------------------------------------------------ |
| Trip              | 25               | reset from shore in 12-36 min; 4 in 5 run again | –                   | after the order's resets, or the third in a day, a team (2, 3-7 h) |
| Repair inside     | 5                | 2 technicians, 3-7 h                            | 20 m/s              | half let the turbine run until a team comes                        |
| Repair outside    | 1                | 3 technicians, 3-8 h, by day                    | 12 m/s              | most let it run                                                    |
| Small replacement | 0.7, plus wear   | 3 technicians, 10-24 h, a kit                   | 10 m/s              | the turbine's own crane                                            |
| Large replacement | 0.07, plus wear  | 9 technicians, 100-130 h, the jack-up           | 12 m/s (a blade 10) | blade, hub, nacelle transformer, main bearing, generator           |

Each fault has a face: the pitch accumulator on blade B, a converter IGBT module, a yaw drive. A minor left running
stops its turbine after all on 2% of the days it waits: the price of bundling. A blind reset of a repeat trip turns
into a small replacement 15% of the time.

**The storyteller** decides when, not how many (`story`). _Steady_ keeps the replacements at least two days apart and
holds back a new stopping fault while six turbines are already down waiting; _gentle_ runs at 0.8 of the rates, a week
apart, with a breather at three down; _hard_ runs at 1.25 with no spacing. What it holds back comes later, so a year's
counts stand. On a quiet week with a calm day ahead and minors waiting, the Head of Operations says so.

## Wear and warning

Four drivetrain parts on every turbine carry a hidden health that falls as the turbine runs: faster above the farm's
mean load, 10% faster for each tenth of the wind its wake takes, at 0.4 the rate when derated
(`public/data/core/operations.json`, `wear`). At zero the part fails; run to failure without an inspection having
confirmed it, a third of the large and a fifth of the small failures have done secondary damage, and the job takes
half as long again. Wear follows the wind, so worn parts fail mostly in winter.

| Part                   | Fails as          | Condition monitoring sees it | SCADA sees it |
| ---------------------- | ----------------- | ---------------------------- | ------------- |
| Main bearing           | large replacement | 12-24 months ahead           | 7-30 days     |
| Generator              | large replacement | 4-9 months                   | 3-14 days     |
| Converter power module | small replacement | 2 weeks to 2 months          | 1-7 days      |
| Pitch motor            | small replacement | 1-3 months                   | 2-10 days     |

Condition monitoring is fitted by default at €6,000 a turbine-year. _Calibrated_ (the default) sees 60% of failures
with few false alarms; _sensitive_ sees 95% with five times as many. SCADA catches half of what is left. A warning is
a forecast with a band, like the weather ("failure likely in ~5 months (3-9)"), and counts down. On the Health page
the player can **inspect** (a team, 3 h: a real fault's band narrows, a false one closes), **plan the exchange** (the
jack-up's queue or a boat's; the turbine runs until then), **derate** (70% power, wear slowed) or **watch**. The
annual service also finds failing parts no reading saw. The report counts warnings right, false and missed.

**Spares** (`spares`): one of each large part sits on the shelf at the start, and six small kits. Without one a large
part takes 70-150 days and the jack-up cannot start before it comes; a kit takes a week. The desk reorders to the
targets the player sets on the Stores page, and every part held costs its keep (a main bearing €45,000 a year). The
substation's spare transformer is not on the shelf at the start: at €350,000 a year it is the classic insurance
decision.

## Boats, technicians and the fleet

| Vessel      | What                                                          | Transfer limit            | Day rate | Charter                                        |
| ----------- | ------------------------------------------------------------- | ------------------------- | -------- | ---------------------------------------------- |
| Swift, Tern | the farm's own crew boats, 12 technicians each                | Hs 1.5 m (1.2 m at night) | €4,000   | all year                                       |
| Beacon      | service operation vessel: hotel for 40, gangway, works nights | Hs 3.0 m                  | €40,000  | winter and summer by default; a month's notice |
| Petrel      | SWATH crew boat, steadier in a sea                            | Hs 2.0 m (1.6 m at night) | €7,000   | off by default; two weeks' notice              |
| Kestrel     | summer hire: a crew boat with 12 contractors                  | Hs 1.5 m                  | €4,500   | booked with the contractors                    |

Day rates are in `public/data/core/east-front.json` (`vessels`); the charters in `public/data/core/operations.json`
(`charters`). Beacon and Petrel are chartered by the season, winter (October to March) and summer, on the season
board. A change takes effect after the charter's notice; off charter, a boat finishes her run, brings her teams in and
leaves. Sixty kilometres out, a winter without Beacon leaves most faults waiting for the sea: when to charter her is
the year's big decision.

Every boat's teams come from one pool of 16 technicians on shift (`techs`): enough for a winter's corrective work, not
for a summer's service besides.

## The jack-up

Osprey does the large replacements (`public/data/core/operations.json`, `jackup`): €185,000 a day from her arrival,
€600,000 to mobilise, 28 days' notice. She takes the jobs whose parts are in, one after another: sail, position, jack
up (Hs 2 m or less), the exchange in the wind the lift allows, jack down. With nothing left she goes home; a job
booked as she leaves turns her back. The booking order trades the turbines' lost hours against mobilisations: booking
at once for each job is quick and dear, waiting for a batch is cheap and slow. Stores has a _Book her now_ button for
the jobs ready.

## The summer

The season board (S) runs weeks across and turbines down, from 1 April to 30 September, with each week's workable days
for the crew boats and Beacon, the campaigns' hours and the migration nights (`public/data/core/operations.json`,
`campaigns`; `src/game/owf/ui/panels/season.ts`).

- **The annual service** is the warranty's: every turbine, about 96 hours of a team of four's work, the turbine
  stopped while they work. It starts on 15 April by default (the player may pick from 1 April to mid-June); its order
  is row by row (the least sailing), the cheapest to stop first, or the warned first; it can be told to work only in
  cheap hours while on schedule. A serviced turbine trips and needs repairs 20% less for the rest of the year. Each
  turbine not serviced by 30 September costs €40,000 under the warranty. The board shows the pace: "at this pace done
  12 October · 9 turbines would miss 30 September".
- **The blades** erode with rain at tip speed, each turbine at its own rate, through six categories; eroded, they lose
  0.5% to 8% of their energy. SCADA hints at an edge running short; from 1 June drones inspect each turbine (an hour,
  by day, wind 10 m/s or less; the player may keep them grounded) and see the category. Edges at the repair category
  (3 by default; 3.5, 4, 4.5 or none) get a rope-access repair, 12 hours a category above 1, only on a calm, dry day
  of 15 °C or more: a summer's day. Erosion-safe mode slows the rotors in heavy rain (power capped at 60%, erosion at
  0.3).
- **The contractors**: +8, +16 or +24 technicians for April to September, May to August, June to August or July to
  September, at €380 a day booked two months ahead, €460 a month ahead, €600 later; booked within two weeks only half
  come. Kestrel and her twelve come as a package.
- **Migration nights**: in spring (20 March to 20 May) and autumn (15 September to 15 November) the marine biologist
  calls five calm nights each, two days ahead (`birds`). Under the consent the farm idles from 22:00 for six hours,
  unpaid; those hours are free for stop-work on Beacon's night shift.

## Storms, lightning and the serial defect

- **Storms** (`public/data/core/operations.json`, `crises.storm`): the forecast is read hourly, 24 hours ahead. Before
  a storm past her limit Beacon calls her teams back and goes in to port until it has passed. Told to ride storms out
  she stays on DP to 6 m instead of 4.5 m, back at work sooner, but her teams work at 85% the day after. The turbines
  park themselves past 25 m/s.
- **Lightning** (`crises.lightning`): about one strike a turbine-year, in heavy rain; a struck turbine stops. By the
  order it waits for a 2-hour look (by day, in a calm wind: in winter it may wait days, stopped), and damage found is
  a 30-hour repair it runs on until; or it restarts blind, and the one strike in twelve that damaged a blade shows
  3-30 days later, 40% of the time grown into a blade exchange for the jack-up.
- **The serial defect** (`crises.serial`): a blade's bond line fails. Two weeks later the OEM's bulletin has every
  turbine's blades inspected from inside (a team of three, 6 hours), each running at 80% until it is; 15% need
  strengthening (24 hours), 3% an exchange the OEM does in its own time. The parts are the OEM's; the boats, the
  windows and the lost output are the owner's.

## Cables and the export

Each array cable comes with a record from its build, drawn when the period opens: days it lay exposed, the sea at its
lay, a repair, and its depth of cover, which winter storms wear away (`public/data/core/operations.json`,
`crises.cables`). The farm's overall rate stays at the industry's 0.003 failures a km a year (about one every two
years here); the record decides which cable: days exposed, a rough lay, a repair and a thin cover weigh it up, rock
over it weighs it down to a fifth. A fault takes off its turbine and every one beyond it on the string. The repair is
a chain: locate the fault (two days, then 18 hours in Hs 2.5 m or less); the spread comes (our own in ten days for
€0.8M plus her rate, or the insurer's in 35 days with a €2.5M deductible); then the cable layer comes onto the map for
a five-day joint in Hs 1.5 m (lost past 2.0 m, and begun again) and the burial. On the season board a survey vessel
(€35,000 a day) can sail every route to measure the cover, and rock any cable found shallow for €400,000.

The export belongs to the OFTO. Each of its two circuits fails at 0.0015 a km a year; a fault halves the farm's export
for three weeks plus a joint in Hs 2 m or less (`crises.export`). Each substation transformer fails at about 1% a
year; its monitoring warns 3-8 months ahead, and the failure halves the export for 30 days with a spare on the shelf,
or about 300 without. The export short is a bar of its own on the waterfall.

## Safety

The captains never take a transfer past their limit, and the player cannot make them
(`public/data/core/operations.json`, `safety`). The pressure shows as near misses, each a chance on a risky moment: a
transfer within 10% of the limit; a team picked up in the window's last hour as the sea rose; a rough crossing (the
team arrives seasick and works at 85%); a ladder fouled with marine growth, which climbs through the warm months
(Beacon's gangway steps over it). Each goes in the safety log, and the crew chief speaks up: "That transfer at T14 in
1.4 m was closer than I'd like, boss." A run of them makes an **incident** likelier: a technician hurt, the boat stood
down for a day, €150,000 for the investigation, and the next morning stops for it. The _margin_ and _ladders_ orders
cost time and availability to buy fewer near misses.

## The warranty

Years 1-5 run under the OEM's service and availability agreement (`public/data/core/operations.json`, `warranty`): its
fee is the technicians' and parts' lines; it guarantees 97% time-based availability on its own faults, with damages
below that capped at 20% of the fee. A fault waiting while the sea is past Hs 2 m is a relief event (so a rough winter
costs the owner twice); the serial defect and lightning are excluded. The cables, the export, the price, the birds and
the service's stops are the owner's. The report's warranty card shows the OEM's count, the damages due, and what this
period would have cost after Year 5 three ways: the OEM renewed (fee ×1.1), an independent provider (×0.8, 95% of the
energy guaranteed), or in-house (three crews' wages, parts at 90%, no guarantee).

## The books and the report card

The costs are the vessels' day rates, fuel and dues; fixed lines per MW a year (transmission €16,000, insurance
€12,000, technicians €14,000, parts €10,000, control €9,300, the O&M base €4,600: `public/data/core/operations.json`,
`costs`); seabed rent at 2% of revenue; the jack-up; the monitoring and spares; the contractors; the warranty's
penalties; the cables' repairs and survey; the incidents; less the OEM's damages. At the period's end a fanfare plays,
the clock stops and the report card opens (R opens it any time; [systems/feedback.md](systems/feedback.md) describes
it). _Another year (new weather)_ starts again on a new seed.

## Related

[structure.md](structure.md) · [construct.md](construct.md) · [systems/events.md](systems/events.md) ·
[systems/fleet.md](systems/fleet.md) · [systems/sea-and-weather.md](systems/sea-and-weather.md) ·
[systems/economy.md](systems/economy.md) · [glossary.md](glossary.md)
