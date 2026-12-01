# Stakeholders and Harmony

The sea is shared. In the Chart Room the sea's other users have faces: they say, on the chart, what the draft does to
them and what would content them; they raise their concerns at the Consent Table; and what the player promises them
becomes the consent's conditions, which bind the construction campaign and the operating year. **Harmony** is the one
number that sums how well the design shares the sea. This note covers the measures and the rules; how the phase plays
is in [../develop.md](../develop.md).

## The cast

The advisors and the stakeholders are the same set of portraits throughout the Chart Room
(public/data/core/develop.json, `faces`):

| Face                   | Speaks for                   | Where they speak                                          |
| ---------------------- | ---------------------------- | --------------------------------------------------------- |
| The CFO                | the money                    | the Bid Room, the board, procurement, the budget, FID     |
| The Chief Engineer     | the design                   | surveys, Auto, the ground and crossing bubbles, FID       |
| The Head of Consents   | the consent and the people   | the Consent Table, deadlines, the decision, variations    |
| The Head of Operations | the farm's life after FID    | the FID board (what the strings mean at sea)              |
| The minister           | the CfD round                | the round's card and its result                           |
| Petrova's CEO          | a rival                      | the Daily Gust, a summer of the jack-up taken             |
| The fisher captain     | the fishers                  | the fishing concern and its bubble                        |
| The mayor of St Ives   | the town                     | the view concern and its bubble                           |
| The marine biologist   | the birds and the sea's life | the kittiwake and porpoise concerns, the bird counts      |
| The harbour master     | the lanes                    | the shipping concern and its bubble                       |
| The grid operator      | the connection               | the grid offer; also carries the air base's radar concern |

## The six concerns

Each concern rises in whole levels, 0 to 3, from a measure the ledger works out for the draft
(src/game/owf/develop/ledger.ts; public/data/core/develop.json, `consent.concerns`, `zone`):

| Concern                     | Raised by                | What it measures                                                                                                                                                                   |
| --------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fishing grounds             | the fishers' association | the share of the zone's fishing grounds the farm takes: every trawl ground inside the farm's outline (and 600 m round it), and a fifth of the pot grounds (pots still work inside) |
| The view from St Ives       | the town council         | the turbines St Ives harbour sees strongly: inside 20 km, a ring that reaches further for a taller tip (by the square root of the tip over 268 m)                                  |
| Kittiwakes and gannets      | the bird trust           | the collision index, kittiwakes a year at rotor height: the birds at each turbine times its rotor, bigger rotors more, a higher air gap far fewer                                  |
| Harbour porpoises and seals | the marine trust         | any farm piles: a set level, one more when munitions are cleared high order                                                                                                        |
| The shipping lane           | the harbour master       | the turbines in the lane's buffer (a kilometre either side of it)                                                                                                                  |
| The radar                   | the air base             | the turbines in the air base radar's view (a strip down the zone's west edge)                                                                                                      |

The kittiwakes are the desk's guess until the bird counts come in; over the 24 months of flights the estimate moves to
the hotspots' true strength, which can be well above or below the guess. The Birds lens shows it.

## How much they ask: the stakeholder setting

A new development chooses its **stakeholders**: relaxed, standard or demanding (src/game/owf/develop/ledger-types.ts,
`CONCERN_STEPS`). The setting moves the steps at which each concern rises; below the first step there is no concern.
The main menu has **relaxed** selected for a player who has not chosen (it suits a first game) and remembers the last
choice; a game keeps its setting (a new zone after a lost round keeps it too), and the top bar names it when it is not
standard.

| Concern (its measure)             | Relaxed         | Standard        | Demanding      |
| --------------------------------- | --------------- | --------------- | -------------- |
| Fishing (grounds taken)           | 30% · 50% · 75% | 12% · 25% · 42% | 8% · 18% · 32% |
| View (seen strongly)              | 7 · 15 · 25     | 1 · 7 · 17      | 1 · 5 · 11     |
| Kittiwakes (collisions a year)    | 100 · 140 · 190 | 70 · 100 · 135  | 55 · 80 · 110  |
| Shipping (turbines in the buffer) | 3 · 7 · 13      | 1 · 3 · 7       | 1 · 2 · 5      |
| Radar (turbines in view)          | 5 · 11 · 19     | 1 · 5 · 11      | 1 · 3 · 8      |
| Porpoises (any farm)              | level 1         | level 2         | level 2        |

On standard every layout trades with someone: the Chief Engineer's cheapest draft takes about a fifth of the fishers'
grounds and the kindest more, so few sensible farms content the fishers by their layout alone. On relaxed the Chief
Engineer's sensible drafts pass most advisors; demanding asks more of every one.

## Harmony

Harmony is 0 to 100 (src/game/owf/develop/ledger.ts):

- it starts at **72**;
- each concern costs its level times its weight: kittiwakes 7, fishing 6, the view 6, porpoises 4, shipping 4, the
  radar 3;
- each mitigation promised adds its own points (2 to 5);
- a fishing corridor given back inside the lease adds 4, a bird corridor 3.

The ledger shows Harmony with its delta on every stroke, "Why?" lists its causes, and it is one of the compass's four
axes. It counts at the consent's decision: a case with ten or more concern points still standing and Harmony under 20
is refused. The copilot's default target is Harmony 40 ([../copilot.md](../copilot.md)). The dossier records it at FID.

Porpoises mind any piling, so on standard a farm with nothing answered sits at 64 at best; a farm that offends everyone
falls to zero.

## What the advisors ask on the chart

The advisors' bubbles turn the measures into requests at a place (src/game/owf/chartroom/bubbles.ts). Each says the
measure, the step under which they would be content, and what would get there, ringing the turbines meant, all at once:

- **The fisher captain**, over the Mackerel Bank: the share of the fishers' grounds the farm takes, and the corners of
  the farm's outline to pull in (the fewest that bring it under the first step, the corner that frees most first). If
  that would take more than eight turbines, the captain asks for a lane through the bank, or an answer at the Consent
  Table. A lane given back that contents the fishers earns a thank-you.
- **The mayor**, near St Ives: how many turbines can be counted from the harbour, and the ones nearest the 20 km ring
  to move out past it.
- **The marine biologist**, over the kittiwake hotspot: the collisions a year, and the turbines that kill most to move
  off it; or raise the hub, or keep the hotspot clear with a corridor.
- **The harbour master**, by the lane: how many stand in its buffer, and how many to move, or a shipping corridor.
- **The air base**, by the radar's view: how many it sees, and how many to move, or the radar fix at the Consent Table.

The porpoises have no bubble: no layout answers them, only the Consent Table.

## Giving back

The Give back tool drags a corridor 1.2 km wide across the chart, cut to the lease (src/game/owf/chartroom/chart.ts).
A turbine left standing in any corridor is a design issue FID will not take, so a corridor costs the turbines it
displaces. What each kind does:

| Corridor | Effect                                                                           |
| -------- | -------------------------------------------------------------------------------- |
| Fishing  | the grounds inside it count as kept, trawl and pots; +4 Harmony                  |
| Birds    | its strip, drawn over a kittiwake hotspot, is kept clear of turbines; +3 Harmony |
| Shipping | a buffer kept clear beside the lane, for the harbour master                      |

The Chief Engineer's kindest draft lays a fishing corridor through the heart of the Mackerel Bank, along the rows.

## The Consent Table

When the player applies, every concern the draft raises comes to the table as a card, and the porpoises' always
(src/game/owf/develop/consent.ts). **The envelope's worst case** can raise more: a tip limit 15 m over the draft's adds
a level to the view, a turbine limit four over the draft's adds one to the kittiwakes (eight over, one to fishing), and
"any model" adds one to the view.

Each card shows its face, its level as three dots, its quote and its answers. **Mitigations** each answer one or more
levels, at a price, and each becomes a condition if consented (public/data/core/develop.json, `consent.concerns`):

| Concern    | Mitigation                              | Price                   | Answers | Harmony | Becomes                                                        |
| ---------- | --------------------------------------- | ----------------------- | ------- | ------- | -------------------------------------------------------------- |
| Fishing    | a fishing fund                          | €4M                     | 1       | +4      | a fund for the fleets for the farm's first ten years           |
| Fishing    | cable works outside the mackerel season | €3M                     | 1       | +3      | no cable laying from August to October                         |
| View       | a community fund                        | €0.4M a year            | 1       | +5      | €400k a year to the town for the farm's life                   |
| View       | aviation lights that dim                | €2.5M                   | 1       | +3      | radar-activated aviation lighting                              |
| Kittiwakes | curtailment on migration nights         | 0.4% of yield           | 1       | +3      | idle on the forecast migration nights                          |
| Kittiwakes | a nesting tower                         | €6M and €0.15M a year   | 2       | +4      | a tower monitored for the farm's life; colonies take 2-5 years |
| Porpoises  | no piling January to April              | nothing                 | 1       | +3      | a piling season                                                |
| Porpoises  | a bubble curtain and a soft start       | €12M                    | 2       | +4      | a double curtain and a soft start on every pile                |
| Shipping   | lit and marked corners, AIS             | €1.5M                   | 1       | +2      | marked corners and AIS on the farm's edge                      |
| Radar      | pay for the radar's mitigation          | €450k a turbine in view | 3       | +2      | the scheme, paid per turbine in view                           |

- **Contest it** instead, and the examiner decides at the decision: the chance they side with the player is 65% less
  15 points per level still standing. Won, the concern is dismissed and costs nothing; lost, its strongest mitigation
  is imposed. Answering a contested concern withdraws the contest, and contesting clears its answers.
- **Left open**, a concern at level 2 or more has its strongest mitigation imposed; a lesser one is dismissed.
- The examiner's written-answer deadlines (months 2, 4 and 6 of the examination) name the concerns still open.
- Answers can change until the decision; after it the conditions are fixed. A refused case is applied for again with
  fresh cards.

## Where the conditions bite

The conditions travel in the build pack ([../develop.md](../develop.md), the hand-over; src/game/owf/develop/handoff.ts,
src/game/owf/construct/pack.ts):

| Condition                                       | Where it bites                                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| A piling season                                 | Construct: the campaign opens on 1 May, so no pile is driven January to April                          |
| A double curtain and a soft start               | Construct: no lesser noise package is allowed on any pile                                              |
| No cable laying August to October               | Construct: cable work holds through the fishers' season                                                |
| Migration nights                                | Operate: the farm idles on the forecast migration nights (a farm from FID without the promise runs on) |
| Funds, lights, AIS, the radar scheme, the tower | paid in the ledger's capex and opex; listed on the build pack and the dossier                          |

Construct adds the consent's standing rules on noise and marine mammals ([../construct.md](../construct.md)), and the
dossier lists every condition among the farm's long shadows.
