# Develop: the Chart Room, from the lease to FID

Develop is the first of the three phases on the main menu. The player wins a patch of seabed, pays to learn what is
under it and over it, draws their own farm, takes it through consent, wins a price for its power, holds its suppliers
and pushes the button at the final investment decision (FID). It is played in the Chart Room, a top-down chart of the
zone, one month at a time.

The idea behind every number: **before FID nothing is known exactly; you pay to narrow the bands, and the bank lends
on them.** Against that, **time costs money**: the option fee for the seabed runs every month until FID.

The main menu's Develop card offers Continue, New development and New with the tutorial
([onboarding.md](onboarding.md)), the stakeholder setting ([systems/stakeholders.md](systems/stakeholders.md)) and
the copilot ([copilot.md](copilot.md)). The money behind the ledger is in [systems/economy.md](systems/economy.md).

## The zone

The East Front, off north Cornwall: a 540 MW lease, 16 by 12 km, charted in 500 m cells
(public/data/core/develop.json, `zone`). Its fixed features:

- **St Ives** 16.5 to 31 km from the zone's edges, and the island town to the east: the view is a trade inside the zone.
- **The Mackerel Bank** (trawl grounds) across the west of the zone, more trawl in the south-east, pots in the
  south-west.
- **The Bristol Channel lane** across the north-east corner, and the **air base's radar view** down the west edge.
- **The Carracks reef** and the wreck of the **SS Cornubia** between the zone and the landfall at **Gwithian beach**.
- Water about 38 m deep, with two banks; past 50 m a monopile won't do. The port is 60 km by sea.

The rest is drawn from the game's seed and hidden: the ground under every cell, the sand waves, seven clusters of
magnetic contacts (a few of them munitions), the kittiwakes' true numbers, the wind's true mean and what the zone is
truly worth. The same seed gives the same sea, so a save holds only what the player has learned of it.

## The month and the screen

The turn is a month. **Next month** (or N) runs the clock until the board has something to hear, up to a year and a
half of quiet. Each month the team is paid (€450k), a twelfth of the year's fee is paid, the surveys sail or wait for
the summer (April to September), the market indices move, the consent and grid clocks run, the CfD round opens each
April for a project that may enter, and the Daily Gust prints what the rivals are up to
(src/game/owf/develop/month.ts). The board meets when a survey reports, the draft's P50 or P90 moves more than 2%, an
examination deadline falls, an auction opens, a rival takes the jack-up's summer, a price trigger fires, the budget is
passed or a decision is due.

The screen:

- **The top bar**: the zone, the month, the stage, the stakeholder setting (when not standard), the fee a year and
  what it has cost, and the development budget spent against its size; then the cards (the board, Surveys, Consent,
  Procurement, the CfD round, FID, the dossier), Next month, Copilot, Save, sound, Skin, Tutorial, help and Menu.
- **The calendar strip**: 36 months with the summers shaded, each April marked CfD, and the clocks as bars (the lidar,
  the bird counts, the consent, a variation).
- **The Drawing Board** down the left, the **lenses** across the top of the chart, the **ledger** on the right; cards
  open over the chart, the advisors' bubbles float on it, and a hint line under it explains the tool in hand.

## The lease round

The Bid Room comes first. The Crown's round is sealed and the **highest option fee wins**, in euros a MW a year, paid
until FID (src/game/owf/develop/auctions.ts; public/data/core/develop.json, `lease`, `rivals`).

- The CFO gives an estimate of what the zone can bear (a zone is typically worth about €42k a MW a year, more where
  the wind is better) and a range around it: ±25% at first. A **desk study** (€0.5M) narrows it to ±10%.
- Four rivals bid on the same zone, each with its own error and habit:

| Rival       | Style         | Lease bid, on the zone's worth | Its farm in the CfD round |
| ----------- | ------------- | ------------------------------ | ------------------------- |
| Brightwater | disciplined   | 10% under, ±10%                | bids its floor            |
| Petrova     | aggressive    | 18% over, ±14%                 | 6% under its floor        |
| Kaze        | new tech      | at its estimate, ±20%          | (no farm in the round)    |
| Coastline   | Harmony first | 15% under, ±10%                | 3% over its floor         |

- The least bid is €10k; the board won't bid more than ten times the zone's typical worth (€420k).
- The envelopes open in rank order. Whoever wins a common-value round is whoever guessed highest, so the winner's curse
  arises by itself: the CFO says so. A win sets the fee (€42k a MW is €22.7M a year for 540 MW); a loss offers another
  zone (the next seed) or the same one again.
- The first meeting after a win asks to **start the clocks**: the lidar for 24 months and the bird counts, or only the
  counts.

## Surveys: paying to know

Each campaign is ordered from the Surveys card, with its price now and what it narrows by FID
(public/data/core/develop.json, `surveys`; src/game/owf/develop/surveys.ts, know.ts):

| Campaign              | Crew                     | Time                        | Price                      | What it reveals and narrows                                                            |
| --------------------- | ------------------------ | --------------------------- | -------------------------- | -------------------------------------------------------------------------------------- |
| Desk study            | the Boathouse's analysts | at once, before the bid     | €0.5M                      | the CFO's estimate of the zone's worth                                                 |
| Floating lidar        | a buoy at its mooring    | 12 or 24 months, any season | €0.3M, then €0.33M a month | the site's own wind; the yield band P90/P50 0.88 → 0.93 (12 months) → 0.94 (24)        |
| Birds and mammals     | the survey plane         | 24 monthly flights          | €0.125M a month            | the kittiwakes' true numbers; the consent can't be asked for until they finish         |
| Geophysics            | Sounder                  | 2 summer months             | €2.2M                      | the seabed row by row from the north: boulders, rock, sand waves, the contact clusters |
| Contact investigation | an ROV spread            | a summer month a cluster    | €0.45M                     | which of a cluster's contacts are munitions                                            |
| Geotechnics (CPTs)    | Corer                    | 2 summer months             | €70k a turbine plus €0.3M  | the ground under each draft turbine, within 30 m                                       |

- **Two clocks no money shortens**: the lidar and the counts. The counts set the earliest consent, which sets the
  earliest CfD round and FID. A 12-month lidar ends with the offer of a second year (€4M).
- **The seabed's surveys sail only in summer**; ordered in winter, they wait for April.
- **The ground has three levels of knowing.** Unsurveyed, every spot carries the zone's odds (sand 55%, soft clay 17%,
  dense sand 13%, boulders 10%, rock 5%). Mapped by geophysics, boulders and rock are certain and the rest is a choice
  of sand, clay or dense sand. A CPT makes it certain. A CPT belongs to the place it was pushed: move the turbine and it
  is lost.
- **Contacts** within 150 m of a turbine or a cable are a risk until investigated. A confirmed munition is cleared, low
  order (quiet) or high order (40% cheaper, and the porpoises hear it), or steered round.

## The Drawing Board

The player draws their own farm on the chart. Nothing is forbidden but the zone's edge (and, after consent, the
envelope); everything has a price the ledger shows before the pointer is let go
(src/game/owf/chartroom/model.ts, chart.ts; src/game/owf/develop/design.ts).

| Tool (key)     | What it does                                                                                                                                         |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Select (Q)     | click a turbine to see it, drag it to move it; drag the substation; click a cable to pick its string                                                 |
| Turbine (T)    | place one; a ring shows its spacing to its neighbours in rotor diameters                                                                             |
| Row (R)        | drag a line: turbines at the spacing set (4 to 10 D on the slider)                                                                                   |
| Fill (F)       | drag a box: filled staggered at that spacing                                                                                                         |
| Erase (E)      | click a turbine, a cable or a corridor, or drag a box                                                                                                |
| String (S)     | click turbines out from the substation (or from a string's far end, to carry it on); Enter lays the cable; a meter fills to the 66 kV cable's rating |
| Ring (G)       | click two strings' far ends: a ring (dearer; a fault loses little)                                                                                   |
| Substation (O) | move the offshore substation; the strings and the export follow                                                                                      |
| Export (X)     | click the export cable's bends toward the landfall; Enter lays it                                                                                    |
| Give back (B)  | drag a corridor kept clear, 1.2 km wide: fishing, shipping or birds                                                                                  |

Beside the tools: the **model card**, **Auto…**, **Blueprints** (up to six designs kept and compared side by side,
any of them made the draft), Undo and Redo (Ctrl+Z, Ctrl+Y), Fit the chart, Clear the draft and the **3D check**.

The model card offers three turbines (public/data/core/develop.json, `turbines`), and a hub height within each one's
range (a higher hub costs €110k a metre a turbine, catches a little more wind and kills fewer birds):

| Model          | Rating | Rotor | Hub       | Price  | A string | Proven                              |
| -------------- | ------ | ----- | --------- | ------ | -------- | ----------------------------------- |
| Gale 12-216    | 12 MW  | 216 m | 138-158 m | €19M   | 6        | yes                                 |
| Gale 15-240    | 15 MW  | 240 m | 150-170 m | €23.5M | 5        | yes                                 |
| Tempest 18-260 | 18 MW  | 260 m | 162-180 m | €27.8M | 4        | no: wider bands, lower availability |

**Auto…** is the Chief Engineer's: three drafts to start from and edit, each leaning one way
(src/game/owf/develop/auto.ts). _Cheapest_ packs the proven 15 MW tight by the landfall; _energy_ spreads it to the
zone's edges for the fewest wakes; _kindest_ takes fewer, taller Tempests far from St Ives, off the lane and the radar,
with a fishing corridor through the Mackerel Bank and rings. Rows run north-west to south-east, across the prevailing
south-westerly. Auto also strings the turbines placed (radial, or with rings) and routes the export round the reef.

A design can be drawn badly, and the ledger lists what is wrong in red: over the lease's 540 MW, a string over its
cable's rating, turbines on no string, cables that cross, turbines closer than three rotors, turbines in a corridor
given back. FID will not take a design with any of them.

**The lenses** (keys 1 to 9): wind and wakes, ground, depth, birds, sea life, fishing, shipping and radar, the view
(rings at 15, 20 and 30 km from the towns) and cable risk. Grey hatching is fog: no survey has looked there.

## The ledger

The ledger prices the draft and answers every stroke (src/game/owf/chartroom/panels.ts; src/game/owf/develop/ledger.ts).

- **Five bands** at its head, each with what narrows it: wind (P90/P50), ground (% known), consent (concern points),
  cost (± contingency) and grid (the connection date).
- **The numbers**: the strike floor, energy P50 and P90, wake loss, capex and its contingency, the LCOE, Harmony, the
  collision index, fishing grounds lost, turbines seen strongly from St Ives and reef lost. Each stroke shows its delta
  for a few seconds, green where it helps and red where it hurts; a drag shows "If you let go:" before it lands.
- **Why?** opens the cause chain behind eight of them (P50, P90, capex, the floor, LCOE, Harmony, collisions,
  fishing): which turbines, which cables, which promise.
- **The compass**: yield, value, resilience and Harmony, 0 to 100 each. No design reaches all four.

**The strike floor** is the number the whole phase turns on: the lowest CfD price at which this design, as known
today, meets the board's 9% return. It is what to bid in the CfD round ([systems/economy.md](systems/economy.md)).

## The advisors' bubbles

Up to five advisors speak over the chart about the draft, each at the place they mean: the fisher captain over the
Mackerel Bank, the mayor near St Ives, the marine biologist over the kittiwake hotspot, the Chief Engineer over
turbines on rock or crossing cables, the harbour master over the lane, the air base about its radar
(src/game/owf/chartroom/bubbles.ts). Each says what would content them ("under 12% and we'd be content") and rings
the turbines that would get there, all at once, up to eight; past eight, the honest answer is another one (a lane, the
hub, the Consent Table). A bubble drags out of the way, and a click on it selects the turbine it means. An advisor
satisfied says thanks, which fades. What they measure is in [systems/stakeholders.md](systems/stakeholders.md).

## Consent

The Consent Table (src/game/owf/develop/consent.ts; public/data/core/develop.json, `consent`):

- **The envelope**: the most turbines, the tallest tip and the models allowed. The Head of Consents proposes the draft
  plus two turbines and ten metres. A wider envelope keeps room for later but is judged at its worst case, which adds
  to the concerns; "any model" is judged at the tallest.
- **Apply** once the bird counts are done, the zone is mapped (90%), the envelope is set and a draft is drawn; it costs
  €3M. The concerns the draft raises come to the table as cards with faces; before applying they show as "will be
  raised", and only the Drawing Board can answer them.
- **The clock**: 4 months to acceptance, 6 of examination (written answers due at months 2, 4 and 6), 3 to the
  recommendation and 3 to the decision: 16 months, and a 35% chance the decision slips 2 to 6 months more.
- **Each concern** is answered with mitigations (each with its price and a condition it becomes) or contested. The
  decision turns answers into conditions, imposes the strongest mitigation on a contest lost or a serious concern left
  open, and can refuse a case with too much left open and too little Harmony. A refused case can be changed and
  applied for again.
- **After consent the envelope is a fence.** A design that leaves it asks for a variation: six months, and FID waits;
  moving the design again restarts it; bringing it back inside withdraws it.

## The grid

Apply for a connection on the Procurement card at any time. The Gate 2 offer comes eight months after applying, once
the consent application is in, with a connection four years on; each January the date may slip a year (15%)
(public/data/core/develop.json, `grid`). The farm's first power is the year after its installation summer, and never
before the grid's year.

## The revenue: a CfD or a PPA

- **The CfD round** opens each April once the application is accepted for examination
  (public/data/core/develop.json, `cfd`). The player seals a strike at or under the €130 ceiling for the farm as drawn,
  against four other farms (Morwenna 1,200 MW, Lundy Deep 900, Ceredig Bank 700, Northfleet 1,500). Bids are taken
  cheapest first up to a budget of 2.6 to 4.2 GW, which the minister may raise after seeing a cheap round; every winner
  is paid the last price accepted. A round left unbid is sat out until next April.
- **A won CfD** pays its strike for 20 years from its delivery year; each year first power comes late takes a year off.
- **A corporate PPA** can be signed instead at any time: €82, and the bank lends less against it.

## Procurement

The Procurement Desk (src/game/owf/develop/market.ts; public/data/core/develop.json, `packages`, `indices`):

- **Five packages**: turbines, foundations, cables, the substation, installation vessels. Each is **open** (its price
  follows its index), **reserved** (a 5% deposit holds it; the price still floats) or **fixed** (locked at a premium of
  6-10%; its cost band closes). Releasing a reservation loses the deposit.
- **Four indices** walk every month: steel, turbines, vessels and the interest rate, with seasons of trouble the Daily
  Gust warns of two months ahead. A 5% trigger calls the board when one moves.
- **The jack-up's summers** are a shared calendar eight years ahead: €9M to book one, rivals book them too, and a
  summer of ours that passes unused loses its deposit.
- **Contract style**: multi-contract (cheaper; the interfaces are ours) or an EPCI wrap (6% on the installation's day
  rates; the bank lends a little more).

## The board, the budget and the partner

The board meeting card lists the month's business, each item with its advisor and its choices, each choice with its
price now and its worth at FID, and a Noted to let it ride. The development budget is €90M
(public/data/core/develop.json, `start`). It pays the team, the surveys, the consent and deposits lost; the lease fee
and the live deposits are not its. Past it the CFO says so; a quarter over, the board asks for a partner; half over, it
brings one in itself. A partner adds €45M to spend for a price of €12M, sunk before FID.

## FID

**The road to FID** is a readiness list (src/game/owf/develop/fid.ts): the consent granted, a grid date, the revenue
(CfD or PPA), the design frozen (no issues, inside the envelope, no variation running), every package reserved or
fixed, a jack-up summer booked; and, as a warning only, a CPT at every turbine. When it is green, **Call the FID
board**. The design freezes while the board sits, and the bank's term sheet is on the table: capex, contingency, debt
and gearing, the rate, the equity and its return against the 9% hurdle. The CFO, the Chief Engineer and the Head of
Operations each say a line. The choices:

- **GO**: the farm is built.
- **Delay a month**: back to development; the fee and the team run on.
- **Renegotiate** a package, once each: a month, and a 55% chance of 2-4% off.
- **Walk away**: what was spent is written off.

GO or walking writes **the dossier**: the equity return against the hurdle, the strike, the months from lease to FID
(a careful run takes about 54), P50 and P90 against the sea's truth in hindsight, Harmony, the spend line by line,
what the lidar and the CPTs were worth, and the long shadows the design casts on Construct and Operate. A farm can go
under the hurdle; the board remembers.

## The 3D check and the hand-over

**The 3D check** is on the Drawing Board from the first draft: the farm as drawn, finished and turning in the 3D sea,
the camera on the island, the game paused. Before a CfD is won it is paid its strike floor.

After GO the dossier offers **Build it** (the construction campaign) and **See it in the 3D sea**, and the main menu's
Construct card lists it as "Your own farm" (src/game/owf/develop/handoff.ts). The build pack carries the model and hub,
every turbine with its foundation, ground and whether a CPT saw it, the substation, the strings, the export route, the
consent's conditions, the strike, the contract style and the installation summer. In Construct
([construct.md](construct.md); public/data/core/develop.json, `construct`):

- the layout keeps its shape at the 3D map's scale, its wakes solved at real spacing;
- the campaign opens on 1 May of the booked summer (so the piling season is kept), and the jack-up's charter past
  September costs 50% more;
- multi-contract waits an 18-hour handover between packages at each foundation; an EPCI wrap puts 6% on every day rate;
- each turbine's ground sets its piling time, and hard ground no CPT saw may refuse a pile (16 hours drilling out);
- the consent's conditions bind: the bubble curtain on every pile, no cable laying from August to October;
- the strings are laid radial: a ring closes in the ledger (its availability, its band) but not at sea, which the Head
  of Operations says at the FID board.

In Operate ([operate.md](operate.md)) the farm earns its strike, keeps its migration-night promise, and a cable fault
takes its whole string off. The three pre-designed farms on the Construct card are build packs from this same phase.
