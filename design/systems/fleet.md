# The fleet and the supply chain

The fleet is the player's hands at sea. Each vessel is named, has a captain with a face and a voice, works one link of
the chain, carries a day rate from the moment she is on hire until her work is done, and has her own weather limits.
The supply chain decides when there is anything for her to do. Both are real-world in shape and scaled for play: the
classes are modelled on real ships (public/data/core/vessels.json), and every rate, cargo and lead time is in the data
(public/data/core/east-front.json, `vessels`; public/data/core/fleet.json).

How the fleet is commanded (GO and Wait, orders by site, the four ways to play) is in
[../construct.md](../construct.md); the weather it works in, in [sea-and-weather.md](sea-and-weather.md); the
operating fleet's year, in [../operate.md](../operate.md).

## The construction fleet

| Vessel        | Class, after a real ship                                                                                            | Captain                                       | Her work                                                                  | Day rate                 | Carries                                    | On hire                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------- | ------------------------ | ------------------------------------------ | -------------------------------------- |
| Sea Giant ◆   | turbine installation jack-up (Voltaire: 180 m, 3,000 t crane, 130 m legs)                                           | Ingrid Vos                                    | tower, nacelle and three blades                                           | €300k                    | 4 turbine sets                             | when the player mobilises her          |
| Anvil ◆       | monopile installation vessel (Orion: 216 m, 5,000 t crane, upending frame, pile gripper, hammer)                    | Dmitri Kovač                                  | monopiles, each with its mitigation package                               | €250k                    | 4 monopiles                                | when the player mobilises her          |
| Heron         | transition piece jack-up (Seajacks Scylla: 139 m, 1,500 t crane, 105 m legs)                                        | Amara Okafor                                  | transition pieces                                                         | €150k                    | 4 TPs, from her own yard                   | 36 h after the first monopile is in    |
| Atlas         | semi-submersible crane vessel (Sleipnir: 220 × 102 m, two 10,000 t cranes) with a jacket barge behind the tug Shire | Hendrik Brandt; Shire's skipper Wade Fournier | the OSS and RCS, the turbine jackets, their pin piles, the topsides       | €600k + €30k for the tow | one piece a trip from the fabrication yard | at hour 30                             |
| Bulldog       | anchor-handling tug (Damen AHTS 180: 75 m, 400 t winch)                                                             | Marek Nowak                                   | the bubble curtains                                                       | €40k                     | the curtain hose                           | 6 h after a hammer comes on hire       |
| Rockfall      | fall-pipe rock placement vessel                                                                                     | Pieter Claes                                  | scour rock round the monopiles                                            | €180k                    | 24,000 t of rock (8,000 t as she joins)    | 12 h after the first monopile is in    |
| Spindle       | cable-lay vessel (Nexans Aurora: 150 m, 10,000 t carousel)                                                          | Tomás Ferreira                                | the array cables                                                          | €150k                    | 8 cable lengths                            | 12 h after a cable has both ends ready |
| Mole          | trenching support vessel with a 1,200 hp jet trencher                                                               | Siobhan MacLeod                               | burying the array cables                                                  | €120k                    |                                            | 24 h after the first cable is laid     |
| Lodestar      | export cable-lay vessel                                                                                             | Mei Lin Tan                                   | the export cable, ashore and out to both substations                      | €180k                    | both export lengths                        | at hour 60                             |
| Landfall crew | onshore team                                                                                                        | Foreman Gareth Pryce                          | the HDD ducts, the joint bay, the joint                                   | €15k                     |                                            | from the start                         |
| Sounder       | survey vessel (Fugro Equator: 66 m, multibeam sonar)                                                                | Astrid Haugen                                 | the pre-installation survey                                               | €35k                     |                                            | from the start, while she surveys      |
| Carrier       | monopile feeder barge under tow                                                                                     | Ramon Santos                                  | monopiles from the fabricator to the quay                                 | €30k                     | 3 monopiles                                | from the start, until every pile is in |
| Beacon        | service operation vessel (Windea Leibniz: 90 m, walk-to-work gangway)                                               | Rosa Delgado                                  | substation hook-up, commissioning, walk-to-work repairs                   | €40k                     | the hook-up and commissioning teams        | 12 h after the OSS topside is on       |
| Swift, Tern   | crew transfer vessels (27 m catamarans)                                                                             | Jory Tremayne; Kerensa Pascoe                 | crew changes and stores out to the fleet; technicians to faulted turbines | €4k each                 | technicians, stores                        | from the start (the Ops desk's)        |

◆ marks the player's own vessels; the rest are contractors that go by themselves at 70% confidence unless taken over,
and the crew boats belong to the Ops desk. A contractor "on hire after" an event is called up when it happens and
joins after her mobilisation time (src/game/owf/construct/systems/mobilise.ts). Every vessel comes on hire fully
fuelled and stored with a fresh crew, and goes off hire when her role has no more work: she sails off the map and
her day rate stops. Sounder goes off hire alongside when her programme is done and comes back on hire for any
survey the player orders.

A farm signed under an **EPCI wrap** carries 6% on every day rate; Sea Giant's charter costs 50% more past the end of
her booked summer (public/data/core/develop.json, `construct`).

## What each does, and how long it takes

| Vessel        | Her cycle (hours)                                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sea Giant     | load 9 a set at the quay; at a site, jack up 6 (with preload), tower 5, nacelle 5, three blades 4 each, jack down 4                                                                         |
| Heron         | load 8 a TP plus 12 at her yard; at a site, jack up 4, lift the TP 2, bolt it 4, jack down 3                                                                                                |
| Anvil         | load 3 a pile at the quay; at a site, position 2, upend and lower 3, the watch 0.5, soft start 0.5, drive 2.5 (longer in hard ground), finish 0.5                                           |
| Atlas         | the barge fetches each piece (20 there and back); jacket lift 12; for each of four pin piles the watch, soft start and a 2.5 drive, 2 to move the hammer; grout 8; topside lift 8, secure 6 |
| Bulldog       | lay a curtain ring 2.5 (one ring for a single curtain, two for a double), run the air while the hammer works, recover 1.5 a ring                                                            |
| Rockfall      | 4,000 t a pile at 1,500 t an hour, the fall pipe 0.4 down and up; 20 at the quarry to reload                                                                                                |
| Spindle       | load 12 for eight lengths; pull in 5.5 at each end, lay at 0.4 km/h                                                                                                                         |
| Mole          | launch and recover the trencher 0.6 each; trench at 250 m an hour                                                                                                                           |
| Lodestar      | shore pull-in 12 (on the tide); lay and plough at 0.35 km/h; pull in 5.5 at each substation                                                                                                 |
| Landfall crew | HDD ducts 72, joint bay 48, joint 48                                                                                                                                                        |
| Sounder       | survey lines at 4.5 knots, her swath ten times the water depth (at most 700 m), 15% overlap                                                                                                 |
| Beacon        | hook up the OSS 48 and the RCS 36; commission a turbine 12                                                                                                                                  |
| Swift, Tern   | put technicians on a turbine 0.25; a crew change alongside a vessel 1                                                                                                                       |
| Carrier       | load 14 at the fabricator, unload 10 at the quay                                                                                                                                            |

Their weather limits, and whether each step aborts or pauses when the weather passes them, are tabled in
[../construct.md](../construct.md). In short: the crew boats are the most weather-bound (transfers in Hs 1.5, 1.2 at
night; transit in 2.5); jacking, upending and cable work stop at Hs 2.0; piling, rock and trenching at 2.5; the gangway
and most transits at 3.0; the jack-ups and Anvil transit to 3.5. The blade lift's 10 m/s at the hook is the tightest
wind limit of all.

**Sounder's survey** follows real practice (public/data/core/east-front.json, `survey_programme`): the array is run
as one block of parallel lines along the depth contours with tie-lines across, and the export route as a corridor
300 m wide, in the order the work wants it: the half of the array on the OSS's side first, run outward from the OSS
(so Atlas can start), then the export route to the RCS, the other half, the tie-lines and the route on to the OSS. A
site opens for work once 85% of its box is covered. A line spoiled by the sea is run again. The player's own boxes
(Ctrl-drag with the Survey lens) and sites queued for her come first.

## At sea: speed, routes, standby

Service speeds run from 6 knots (the barges under tow) through 10 to 14 (the construction vessels) to 24 (the crew
boats) (public/data/core/fleet.json, `classes`). Sailing time uses real distance: the map is a diorama, so the quay
looks 16 km from the farm but is about 60 km away in sailing time (public/data/core/ballpark.json, `farm`).

Vessels find their own way (src/libs/maritime/fleet/). They route on the chart, not the survey, as real ships do,
keeping their draught plus a margin under the keel and their clearance from turbines, substations, jacked-up vessels
and the breakwaters. Under way they give way by the collision regulations, altering early to starboard or easing off;
vessels holding station are obstacles to the rest. The deep ones (8 m draught or more: Anvil, Atlas, Rockfall) are
taken in and out of the harbour by the pilot and tugs.

**Standby** is each vessel's standing order for idle time:

| Standby   | Fuel a day              | Response          | Risk                                                         |
| --------- | ----------------------- | ----------------- | ------------------------------------------------------------ |
| Alongside | €1k, plus €3k port dues | far from the work | none                                                         |
| At anchor | €2k                     | 0.3 h to weigh    | can drag in a storm; a dragged anchor cuts an unburied cable |
| On DP     | €20k                    | at once           | none                                                         |

A vessel anchors only outside the farm, in 60 m of water or less, 300 m from any cable and 450 m from any structure,
on four times the depth in chain. Fuel at work is €12k a day, in transit or on DP €20k, jacked up €3k, off the map at
a yard €15k; a crew boat burns €2.5k (public/data/core/east-front.json, `costs`).

## Endurance: fuel, stores and crews

Nothing at sea lasts for ever (public/data/core/east-front.json, `endurance`):

- **Fuel.** Each class carries days of it at work: Atlas 40, Sea Giant 35, Anvil, Heron, Spindle, Lodestar and Beacon
  30, Rockfall, Mole, Bulldog and Sounder 25, Carrier 12. Transit burns 1.6 times as fast, at anchor 0.3, jacked up
  0.35, alongside 0.15. At 30% she bunkers when her job ends: alongside her berth, or, without one, from a bunker
  tanker alongside at sea (8 h, in Hs 2.0 or less).
- **Stores** last 28 days.
- **Crews** work 14 days on. A port call of 3 hours restocks her and changes a crew that has been aboard a week or
  more; a trip to a yard, the quarry or the fabricator does the same.
- **At sea**, when a crew change or stores fall due within two days and she has no port call coming, the Ops desk
  sends Swift or Tern out to her.
- **Overdue**, a crew works at 85%, and her card says why.

The card shows fuel, days of stores and the crew's days aboard, amber when due and red when out or overdue.

## The port

The marshalling harbour has its quay inside two breakwaters, its basin dredged to 13 m, and nine berths (A to I): Sea
Giant, Anvil, Carrier, Spindle, Beacon, Bulldog, Sounder, Swift and Tern each have one
(public/data/core/maps/north-sea-east.json). The five without a berth (Atlas, Heron, Rockfall, Mole and Lodestar)
anchor at five storm moorings inside the breakwaters when sent in for a storm, each matched to her swing room, or at
the anchorages off the harbour if those are taken. Off the map lie the fabricator up the coast, the quarry, and the
yards to the east where Heron loads her TPs and Atlas's barge its jackets and topsides; the contractors from the east
sail in from there.

## The supply chain

The campaign opens with an empty quay. What arrives, and when, sets the pace of the build
(public/data/core/east-front.json, `supply`, `vessels`):

| What                                        | How it comes                              | Rate                                                               |
| ------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------ |
| Monopiles                                   | Carrier, from the fabricator up the coast | three a trip, until the quay has a pile for every monopile site    |
| Turbine sets (tower, nacelle, three blades) | the maker's ships                         | four at a time, the first at hour 150 (Day 7), then every 84 hours |
| Transition pieces                           | Heron, from her own yard                  | four a trip, straight to the piles                                 |
| Scour rock                                  | Rockfall, from her quarry                 | 24,000 t a load, six piles' worth                                  |
| Array cable                                 | Spindle, at the quay                      | eight lengths a load                                               |
| Jackets and topsides                        | Atlas's barge, from the fabrication yard  | one piece a trip                                                   |
| Export cable                                | Lodestar                                  | both lengths aboard as she arrives                                 |
| Cable spares after damage                   | to the quay                               | 72 hours                                                           |

The ribbon's Quay goal counts what is on the quay and what is due; its "Why?" lists where everything comes from. The
decision the chain sets is **when to mobilise**: Sea Giant brought on too early idles at €300k a day waiting for sets
and foundations; too late, and finished foundations stand idle while commissioning and First Power slip. A notice
suggests the moment ([../construct.md](../construct.md)).

## Captains and advisors

Every vessel's master speaks on the radio when she is selected, sent, refused by the weather, stopped mid-step and
back at work, and grows short with a player who keeps clicking her (public/data/core/captains.json). Their faces sit
in the unit card's wheelhouse window. The calls that aren't a vessel's come with an advisor's face: the marine
biologist (the zone, a breach), the head of operations (faults, mobilising) and the fisher (an exposed cable). Their
voices and the radio's sound are in [../art/audio.md](../art/audio.md).

## The operating fleet

Operate runs a smaller fleet for a year, planned by the Ops desk ([../operate.md](../operate.md);
public/data/core/operations.json, `charters`, `jackup`, `techs`, `crises`):

| Vessel      | Work                                                            | Limit                                         | Day rate                      | Terms                                                                          |
| ----------- | --------------------------------------------------------------- | --------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------ |
| Swift, Tern | the farm's own crew boats, 12 technicians each                  | Hs 1.5 (1.2 at night)                         | €4k                           | all year                                                                       |
| Beacon      | service operation vessel, a hotel for 40, walk-to-work          | Hs 3.0                                        | €40k                          | chartered by the season, a month's notice                                      |
| Petrel      | SWATH crew boat, steadier in a sea                              | Hs 2.0 (1.6 at night)                         | €7k                           | chartered by the season, two weeks' notice                                     |
| Kestrel     | summer crew boat with 12 contractors                            | Hs 1.5                                        | €4.5k                         | booked with the summer's contractors                                           |
| Osprey      | O&M jack-up of Heron's class, for large replacements            | jacks in Hs 2.0; lifts in 12 m/s (a blade 10) | €185k plus €600k mobilisation | 28 days' notice                                                                |
| Spindle     | the cable repair spread: a joint in a 5-day window, then burial | joint started in Hs 1.5, lost past 2.0        |                               | the farm's own (10 days, €800k) or the insurer's (35 days, a €2.5M deductible) |
| Sounder     | the cable routes' survey, rock over shallow cover               | Hs 2.5                                        | €35k                          | chartered for the survey                                                       |

The construction vessels' limits, efficiency and seamanship carry over unchanged; what changes is the question.
Construct asks when to bring each vessel on and how hard to push her; Operate asks which boats to keep chartered
through a winter whose windows are rare.

Related: [../construct.md](../construct.md) · [../operate.md](../operate.md) · [sea-and-weather.md](sea-and-weather.md)
· [economy.md](economy.md) · [../appendices/construction-sequence.md](../appendices/construction-sequence.md) ·
[../appendices/operations-and-maintenance.md](../appendices/operations-and-maintenance.md)
