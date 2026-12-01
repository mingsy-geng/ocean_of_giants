# Construct: building the farm against the sea

Construct is the 3D campaign. The player builds a whole offshore wind farm, from bare seabed to every turbine
exporting, with a fleet of named vessels, each on a day rate, working in weather windows the forecast can only
promise with some confidence. The goal is **every turbine exporting at the least total cost**. There is no deadline:
time costs money through the day rates, and that is enough.

What makes it a game: every critical step is a bet on the forecast; the work is a chain in which one late vessel
holds up four others; the consent forbids some shortcuts; and the sea keeps changing the odds. The sea and its
forecasts are in [systems/sea-and-weather.md](systems/sea-and-weather.md), the vessels and the supply chain in
[systems/fleet.md](systems/fleet.md), and the real-world sequence behind it in
[appendices/construction-sequence.md](appendices/construction-sequence.md).

## Starting a campaign

The main menu's Construct card offers:

- **Your own farm**, once the Chart Room has taken one to FID ([develop.md](develop.md)).
- **Three pre-designed farms** (public/data/farms): The Tight Grid (36 × 15 MW packed by the landfall, multi-contract),
  The Windward Spread (36 × 15 MW out to the zone's edges, under an EPCI wrap) and The Good Neighbour (29 × 18 MW far
  from the town, multi-contract).
- **The reference farm**: 36 × 15 MW monopiles in three hexagonal rings round the offshore substation (OSS), the two
  deepest sites on jackets, no consent conditions (public/data/core/scenarios/whole-farm.json). Only this farm can
  also be played smaller, at 6 or 18 turbines.

The start card offers the way to play (below), the farm size, the keys and Continue; a save keeps its way to play.

**What a farm from FID brings** (src/game/owf/develop/handoff.ts; public/data/core/develop.json, `construct`): the
player's layout, set on the map with its substation on the map's OSS and drawn at the map's scale; its strings as the
array cables; its turbine model; its export route and length; and the terms it was signed on:

| Term                           | In the campaign                                                                                                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The ground under each turbine  | The hammer's hours: ×1 in sand, ×1.2 soft clay, ×1.4 boulders, ×1.5 dense sand, ×2.2 rock. On ground other than sand that no CPT looked at, a pile may **refuse**: 16 h to drill out the plug |
| The installation summer        | The campaign opens on 1 May. Sea Giant's charter is booked for 153 days; past the end of September her day rate runs on at +50%                                                               |
| EPCI wrap                      | No interfaces to manage; every day rate carries +6%                                                                                                                                           |
| Multi-contract                 | Cheaper, but each finished foundation waits 18 h for the interface handover before the cable and turbine crews may start                                                                      |
| Consent: the curtain condition | Every pile must have a double bubble curtain and a soft start; a lesser package is refused                                                                                                    |
| Consent: the fishers' season   | No cable laid (array or export) on days 93 to 184, August to October                                                                                                                          |

A piling season (no piling January to April) is kept by opening the campaign in May. The other conditions of a farm's
consent (funds, radar, migration nights) belong to its running costs and to Operate ([operate.md](operate.md),
[systems/economy.md](systems/economy.md)).

## Day 1, 06:00

Nothing is installed and nothing is ready. Every site is a buoy on the sea; the quay is empty; only the harbour, its
channel and the route under the beach have been surveyed, and the farm and the export route are known only from the
chart. The monopiles come by feeder barge, the turbine sets by the maker's ships ([systems/fleet.md](systems/fleet.md)).
The start card promises three to five months of game time for the whole farm; the game's own auto-pilot (GO at 60%)
builds the reference farm's 36 turbines in 143 to 150 days for €137–140M, 18 in 81 days and 6 in 24 to 47, by the
weather seed (tests/integration/campaigns.slow.test.ts).

The clock runs at 1 minute, ⅛, ¼, 1 or 4 game hours a second (keys 1–5; a new game starts at ¼). **Adaptive tempo**
slows it to at most ½ h a second while one of the player's vessels lifts. **Turns** (T) run a day per press and stop
at a call.

## The export system

No turbine exports until the farm is energised from shore, so the export system is the campaign's first critical path
(src/game/owf/construct/roles/export.ts; public/data/core/east-front.json, `export`, `landfall`, `stations`):

1. **The landfall crew** drills the HDD ducts under the beach (72 h), then builds the transition joint bay (48 h).
2. **Atlas** sets the OSS and then the RCS (the reactive compensation station halfway along the route): each a jacket
   on four pin piles, grouted, then its topside lifted from the barge (8 h) and secured (6 h).
3. **Lodestar** arrives with both export lengths aboard. On a tide at least 0.3 m above mean sea level she pulls the
   shore end through the duct (12 h), lays and ploughs out to the RCS at 0.35 km/h, pulls in there once its topside
   is on (5.5 h), and does the same on to the OSS.
4. **The landfall crew** joints the cable to the onshore cables (48 h).
5. **Beacon's teams** hook up and commission the OSS (48 h) and the RCS (36 h).

When both stations are hooked up, every end is pulled in and the joint is made, the export system is live.

## The chain at each site

Each turbine site goes through the same chain, and each link is a different vessel:

| Step                            | Who       | Needs                                                                              |
| ------------------------------- | --------- | ---------------------------------------------------------------------------------- |
| Pre-installation survey         | Sounder   | Her lines over the site's box (85% covered) or the cable's corridor (300 m wide)   |
| Bubble curtain laid             | Bulldog   | A hammer due at the site                                                           |
| Monopile driven                 | Anvil     | The survey; the curtain down and its air on; the consent                           |
| Scour rock                      | Rockfall  | The pile in; no jack-up within 400 m                                               |
| Transition piece set and bolted | Heron     | The pile in                                                                        |
| Array cable laid to its parent  | Spindle   | A TP at both ends (at the OSS, its topside), handed over, no jack-up working there |
| Cable buried                    | Mole      | Laid; scour rock in at both ends; no jack-up within 300 m                          |
| Tower, nacelle, three blades    | Sea Giant | TP on, scour in, any design check cleared, handed over                             |
| Commissioned                    | Beacon    | The turbine up, its whole string buried back to the OSS, the export system live    |

At jacket sites Atlas sets the jacket, drives its four pin piles inside the curtain and grouts them; the jacket
carries its own TP and needs no rock. Atlas's order is the OSS, the RCS, then the turbine jackets. The first turbine
commissioned is **First Power**; the last completes the farm.

## Vessels and their calls

Every vessel belongs to one of three groups, shown on her card: **yours** (◆: Sea Giant and Anvil), **contractors**
(the rest at sea and ashore) and the **Ops desk** (the crew boats Swift and Tern).

**Mobilising.** Sea Giant and Anvil wait alongside, off hire, until the player mobilises them from their card. A notice
suggests when: Anvil once two monopiles are on the quay, Sea Giant once a turbine set is on the quay and a foundation
has its TP. "Not yet" quiets it until the work has grown. Each day too early costs a day rate (€300k and €250k); each
day too late holds up the chain behind. Contractors are called up when their work is near and come on hire after
their lead time; a few join at set hours. Each vessel goes off hire when her work is done.

**GO and Wait.** A critical step (a lift, jacking, positioning, a pile, a cable start) needs a GO. For the player's
vessels it comes as a **call** on her card: what she commits to (the whole task by default; "Per lift" makes it one
step at a time), its hours stretched by night and weather, a **confidence dial** (the chance the forecast holds for the
task, which is its weakest step's; a step that only pauses past its limit is judged on its first six hours), the
limits against the weather at that moment, the weakest step and when it falls, and whether a lift will stop a turning
neighbour. A step starts only inside its limits at that moment, so GO is never reckless about the present, only about the
future. Once committed she still holds until the weather allows and her own look at the forecast gives the step at
least 50%. **Wait** lets the clock run on; the call comes back when it changes (a new step, an abort, a pause).
Contractors go by themselves when their confidence reaches their threshold, 70% by default. Any contractor can be
taken over from her card, and any of the player's handed back to the rule; a contractor's threshold can be set from 50%
to 90%.

**Orders by site.** Right-click a site for its **job menu**: every job there in order, who does it, and whether it
is done, under way or on her list. **Next** puts the site at the head of that vessel's list (if she hasn't started
her current job, she turns for it at once) and **Queue** adds it at the end; shift-right-click queues the site for the
selected vessel. She takes the first site on her list that is workable, otherwise the nearest. Anvil drives only
monopiles and Atlas only jackets; Bulldog, Carrier, Lodestar and the crew boats take no sites, their work comes to
them.

**Standing orders on the card**: standby when idle (alongside, at anchor or on DP), the night rule for the player's
vessels (work on through the night, slower, or wait for dawn), the threshold for contractors, and the piling vessels'
default mitigation package. Fuel, stores and the crew's days aboard show at the foot of the card
([systems/fleet.md](systems/fleet.md)).

## Weather windows and limits

Every activity has researched start limits (public/data/core/east-front.json, `limits`; wind at hook height unless
noted). A step starts only inside them; if the weather passes them mid-step, the step **aborts** (its hours are lost)
or **pauses** (it holds, loses a little, and resumes) by its kind:

| Work                                                         | Who                                          | Starts only in                 | Past the limit                                                 |
| ------------------------------------------------------------ | -------------------------------------------- | ------------------------------ | -------------------------------------------------------------- |
| Transit                                                      | most vessels; jack-ups and Anvil; crew boats | Hs 3.0; 3.5; 2.5               | slows in waves; a run for shelter ignores the limit            |
| Jacking up or down                                           | Sea Giant, Heron                             | Hs 2.0                         | aborts                                                         |
| Lifts: TP or tower; nacelle; blade                           | Heron, Sea Giant                             | 15; 12; 10 m/s                 | aborts; a blade can be damaged                                 |
| Positioning and upending a monopile                          | Anvil                                        | Hs 2.0, 12 m/s                 | aborts                                                         |
| The hammer (soft start, drive)                               | Anvil, Atlas                                 | Hs 2.5, 15 m/s                 | pauses, nothing lost; a break of over 10 min repeats the watch |
| Jacket lift; topside lift                                    | Atlas                                        | Hs 2.5, 15 m/s; Hs 2.0, 15 m/s | aborts                                                         |
| Curtain hose laid or recovered; its air                      | Bulldog                                      | Hs 2.0, 15 m/s; Hs 3.0         | pauses; the air off holds the hammer                           |
| Barge tow                                                    | Atlas's tug                                  | Hs 2.5                         | waits                                                          |
| Scour rock                                                   | Rockfall                                     | Hs 2.5                         | pauses above Hs 3.0                                            |
| Array or export cable lay, pull-in                           | Spindle, Lodestar                            | Hs 2.0, 16 m/s                 | pauses, 2 h lost                                               |
| Shore pull-in                                                | Lodestar                                     | Hs 1.5, 15 m/s, tide +0.3 m    | pauses                                                         |
| Trencher launch; trenching                                   | Mole                                         | Hs 2.0, 15 m/s; Hs 2.5         | pauses, 2 h lost                                               |
| Survey lines                                                 | Sounder                                      | Hs 2.5, 15 m/s                 | the line is spoiled and run again                              |
| Walk-to-work: hook-up, commissioning, repair                 | Beacon                                       | Hs 3.0                         | pauses, 1–2 h lost                                             |
| Technicians onto a turbine; a crew change alongside a vessel | Swift, Tern                                  | Hs 1.5 by day, 1.2 at night    | the transfer aborts; the crew change pauses                    |

Work slows before it stops: night, a sea near the limit and heavy rain stretch every step's hours
([systems/sea-and-weather.md](systems/sea-and-weather.md)). A blade lift aborted in a gust risks the blade: up to a
35% chance, rising with how far the gust passed the limit, of €1.2M and a 24 h repair (public/data/core/ballpark.json,
`risk`).

## Piling and the consent

Every pile is piled under the consent's rules (public/data/core/east-front.json, `consent`;
src/game/owf/construct/piling.ts):

- **The watch.** The hammer starts only after marine mammal observers have watched the 500 m zone for 30 minutes. A
  visual watch needs daylight, visibility of at least 1 km and a 10 m wind of Beaufort 4 or less (7.9 m/s); otherwise
  it needs passive acoustic monitoring (PAM). A mammal in the zone at the end of the watch holds the hammer ten
  minutes at a time, and the biologist's notice says who it is.
- **The noise cap**: 168 dB SEL at 750 m. An unmitigated monopile strike is 178 dB there and a jacket's pin pile 171,
  so every pile needs a curtain: a single one takes 11 dB off, a double one 15, once its air is fully on.
- **No permanent hearing injury (PTS) to a marine mammal.**
- **One hammer at a time**: Anvil and Atlas never strike together.
- **A breach** of any of them stops all piling for 48 hours, on day rates.

**The mitigation package** is set per pile on the piling vessel's card, until the hammer starts, and can be made her
default. Both start with the full package.

| Option                                 | What it does                                                                   | Cost           |
| -------------------------------------- | ------------------------------------------------------------------------------ | -------------- |
| No curtain                             | Porpoises flee out to ~18 km from a monopile; breaks the cap                   | nothing        |
| Single curtain (one ring at 80 m)      | −11 dB; porpoises to ~9.6 km                                                   | €60k a pile    |
| Double curtain (rings at 75 and 130 m) | −15 dB; porpoises to ~7.1 km                                                   | €110k a pile   |
| Deterrent                              | Clears porpoises from 3 km, seals 1.5 km, baleen whales 1 km before the hammer | €5k            |
| Soft start                             | 30 minutes ramping up from a tenth of the energy                               | 30 min         |
| PAM                                    | The watch at night, in rain and above Beaufort 4                               | €3k a day used |

Bulldog lays each ring (2.5 h at a crawl round the site), runs the compressors while the hammer works and recovers the
hose after (1.5 h a ring), serving whichever hammer is due first. The card shows the package's noise at 750 m against
the cap, the porpoises' disturbance radius and the animals near the pile. Twelve kinds of sea life (whales, dolphins,
porpoises, seals, sharks, fish, jellyfish) roam the map; the noise lens shows who hears the hammer and who flees, and
the report counts temporary and permanent hearing injuries by species and the animal-hours displaced.

## Cables, scour and the two clocks

Two clocks run on unfinished work (public/data/core/east-front.json, `clocks`):

- **The scour clock.** A bare pile scours: its hole deepens over ten days, three times faster when Hs passes 3 m.
  Rock placed past half-depth takes 50% more and 2 h longer; at full depth the pile needs an inspection and a 72 h
  design check (€150k) before its turbine. Rockfall's load (six piles' worth) and her 20 h quarry trip make the
  order of the sites matter.
- **The exposure clock.** A laid cable that isn't buried can be snagged: 1.2% a day, five times that when Hs passes
  3 m. A notice from the fisher offers a **guard vessel** (€4k a day, cutting the risk tenfold), accepting the risk,
  or a standing choice (always guard, never ask). A damaged cable costs €3M and is laid again once spares reach the
  quay, 72 h later.

## Storms and the storm call

When the forecast first crosses Hs 3.0 within 48 hours, the game makes **one call for the fleet**: the storm's window
and peak, and for every vessel in play, **in to port** or **ride it out** (src/game/owf/construct/systems/storm.ts).
The defaults follow each vessel's survival limit: Hs 2.0 for crew boats, 2.5 for the feeder barge, 3.0 for Sounder,
4.5 for the rest; a jacked-up jack-up rides it out on her legs; a vessel alongside stays in.

- **Sent in**, she breaks off and keeps what is done: a jack-up sets the load on her hook and jacks down; Anvil
  finishes the pile in her gripper; Spindle cuts and buoys a cable mid-lay and later picks it up where she left it;
  Sea Giant goes back first to a part-built turbine (its nacelle and blades are on her deck); Heron comes back to
  bolt a TP she set. She shelters at her berth, at one of five storm moorings inside the breakwaters if she has none,
  or at the anchorage off the harbour if they are taken, until three hours after the storm.
- **Riding it out at anchor** in Hs over 4 m, a vessel can drag (2% an hour); a dragged anchor near an unburied cable
  cuts it. Atlas's barge goes home if the storm passes its 2.5 m.

The call holds the clock (except in Fleet, below). In every way to play but Classic it shows the forecast's band on
the peak and each vessel's chance of a sea past her limit.

## Turbines already turning

Each commissioned turbine turns and exports, and can fault: 0.018 alarms a turbine-day, six kinds, 2 to 8 hours to
fix, the turbine stopped meanwhile (public/data/core/east-front.json, `faults`). The Ops desk sends the nearest able
vessel: a crew boat by day in Hs 1.5 or less, otherwise Beacon by walk-to-work in Hs 3.0, unless she has
commissioning waiting (in Fleet and the Watch Beacon is the player's, and the desk sends only the crew boats). A
lift stops its nearest turning neighbour while it lasts. The energy exported during the build, and what faults and
stops lost, are reported in MWh and availability, not priced.

## The screen

The HUD ([art/interface.md](art/interface.md)) puts the goals on the ribbon (Power, the export system, the quay's
stock, wildlife, the consent, the cost so far, each with a "Why?"); weather and fleet on one time axis on the
**board** (B), the forecast's band and the selected vessel's limits above a row per vessel whose plan bars are
coloured by her own limits and stretched by night and weather; the **unit card** with her captain, her call or her
work and its efficiency; tags over the vessels; the radio line and its notices with their advisors' faces; and the
chart panel with the lenses: Underwater (U), Wake (K), Noise (N) and Survey (Y; Ctrl-drag a box on the sea to send
Sounder there).

## The score and the report card

The score is the **total cost** (src/game/owf/construct/summary.ts), the sum of its ledger: day rates, fuel (by what
each vessel is doing), port dues, mitigation packages, scour rock (€35 a tonne), guard vessels, damage and repairs,
and design checks. The report card at the end shows it by line and by vessel,
beside the days, the days the export system went live and First Power came, hours waiting on weather, the player's
vessels idle in good weather, aborts and pauses, hours lost to night and to weather, the player's GO calls and their
mean confidence, damage, storm calls, breaches, faults, the energy exported and lost, availability, and wildlife
(hearing injuries by species, animal-hours displaced).

Wildlife, the consent and energy are reported, not priced: a breach costs time, which costs money. From the report
the player can look around, play again on new weather, or **operate this farm** for a year
([operate.md](operate.md)).

## Four ways to play

The same campaign, the same limits, vessels, costs and consent, and the same score, with different controls and a
different unit of decision (src/present/ui/context.ts, `PLAY_MODES`; src/shell/modes/):

|                      | Classic             | Command desk                                               | Fleet                                               | The Watch                                  |
| -------------------- | ------------------- | ---------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------ |
| Yours                | Sea Giant and Anvil | Sea Giant and Anvil                                        | every vessel but the crew boats                     | every vessel but the crew boats            |
| You decide           | one call at a time  | standing orders, and the calls they leave                  | any order, any vessel, any time                     | each crew's next 12 hours                  |
| What holds the clock | every call          | every call                                                 | nothing                                             | only a storm call                          |
| Adds                 |                     | the desk, priced calls, the storm watch, the storm logbook | selection, control groups, the command card, alerts | the planning table and the handover report |

**Classic** is the game as described above: one call at a time, the clock held until it is answered.

**Command desk** is command by exception. Each of the player's vessels gets a standing order: Ask me, Careful (GO at
85% or more, Wait below 60%), Balanced (70 / 45) or Bold (55 / 30); between the two numbers the call is still the
player's. The desk (left, C folds it) shows each vessel's cost an hour and when her next call should come, counts
what the orders did, and offers **calm windows**: for a vessel waiting on a call under 80%, the first start within
72 hours that reaches 80%, which one click arms a GO for. Every call is priced both ways: GO now, the hours an abort
would lose and the risk in euros; Wait, when the next 70% window opens and what waiting costs, her and the crews
waiting behind her. The **storm watch** rereads each new forecast after a storm call, moves the shelters' end with
it, and calls again any vessel riding it out whose limit the revised storm passes. After each storm its **logbook** opens: the
storm as called, as revised and as it came; who sheltered and what it cost; who rode it out and with what margin.

**Fleet** is real-time control in the manner of a strategy game, and attention is the resource: box-select, control
groups (Ctrl+1–9), and a command card (GO, Wait, Hold, Port, Release, Auto back to the contractor's 70%, and In or
Ride during a storm call). Right-click a site for its next job for each selected vessel, or open sea to hold there. A
call doesn't hold the clock: it waits as an alert while her day rate runs. A direct order breaks a vessel off her work
as the storm call does, but never mid-lift: a jack-up sets her load first. The storm call docks at the side and takes
its defaults three hours before the storm.

**The Watch** plays by the 12-hour shift of a marine coordinator. At each handover (06:00 and 18:00) the clock stops
and a planning table replaces the board: the forecast fan (Hs and hook wind with their bands) over the watch and a day
past it, and a row per crew with her orders and the bars they give her, each critical step with its confidence,
hatched where it falls under her floor. Each crew can **work** or **stand down**, with a GO floor (60% by default) and
a start hour; dragging her bars delays her, stands her down or reorders her jobs. Signing (Enter) turns the plan into
standing orders for the watch, and the sea plays it out; only a storm call stops it. The **handover report** sets each
crew's plan against what she did, work expected against done, hours lost to weather and to waiting on other crews, the
watch's cost, and the sea as forecast against the sea that came. The plan carries forward.

Related: [structure.md](structure.md) · [systems/economy.md](systems/economy.md) ·
[systems/events.md](systems/events.md) · [systems/feedback.md](systems/feedback.md) · [art/interface.md](art/interface.md)
