# Feedback

How the game tells the player how they are doing, and why. The pillar is _deep, but legible_: every number the player
is judged on can be opened to show its causes, every consequence arrives with a face, and the account at the end of
each phase sets what the player planned against what the sea did. This note covers the scores, the running gauges, the
voices and the reports in each phase. The layout of the panels is [art/interface.md](../art/interface.md); the sounds
are [art/audio.md](../art/audio.md); what triggers the messages is [events.md](events.md).

## One score a phase

Each phase is judged the way that stage of a real project is judged.

| Phase     | The score                                                                  | Where the player sees it                                                         |
| --------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Develop   | the equity's return against the board's hurdle at FID, with the strike won | the ledger's strike floor while drawing; the FID board's term sheet; the dossier |
| Construct | **total cost**: build the whole farm for the least money                   | "Cost so far" on the ribbon; the report card                                     |
| Operate   | **net operating income**: revenue less the cost of running the farm        | "Revenue · O&M" on the ribbon; the Control Room's books; the report card         |

Everything else (Harmony, wildlife, availability, safety) is reported beside the score, each with its own cause chain,
so a player can trade a little money for a calmer consent or a safer crew and see what it bought.

## Develop: the ledger and its bands

The Chart Room's right-hand column is the ledger (`src/game/owf/chartroom/panels.ts`, computed in
`src/game/owf/develop/ledger.ts`). It prices every stroke on the chart as the player draws.

- **The numbers**: the strike floor (the lowest CfD price the design can take at the hurdle), the energy P50, the
  bank's P90, wake loss, capex and its contingency, the LCOE, Harmony, the collision index, the fishing grounds lost,
  the turbines seen from St Ives, the reef lost. Each shows its delta: the last stroke's, or, while the pencil is
  down, "If you let go:" with what letting go would do. The main ones carry a "?" that opens their **Why?**, a cause
  chain of signed contributions (the P50 from the gross energy less each loss; the capex line by line; Harmony from
  each concern, the promises made and the corridors given back).
- **The five bands** above them show what the player does not yet know, each with what narrows it: _Wind_ (the P90/P50
  ratio; the lidar's 12 or 24 months), _Ground_ (the share known; geophysics and a CPT at each turbine), _Consent_
  (the concern points still open; the bird counts, the mitigations promised, the contests), _Cost_ (the capex band;
  fixing a package's price), _Grid_ (the connection year, or the queue).
- **The issues** list what is wrong with the design (more MW than the lease, a string carrying more than its 66 kV
  cable, turbines on no string), the first four shown and the rest folded.
- **The Farm Rating Compass** draws the design on four axes that pull against each other: Yield, Value, Harmony and
  Resilience. No design maxes them all; its shape is the design's character.
- **The top bar** carries the lease fee (paid every year until FID) and the development budget, which turns red past
  the board's money.
- **The lenses** colour the chart as data maps: wind and wakes, ground, depth, birds, sea life, fishing, shipping and
  radar. Grey means no survey has looked.

### The advisors' bubbles

Over the chart, the people who mind the design say so where it matters (`src/game/owf/chartroom/bubbles.ts`): the
chief engineer on turbines over rock or boulders and on strings that cross; the fisher on how much of his grounds the
farm takes; the mayor on how many turbines the harbour sees; the marine biologist on the kittiwakes each turbine
kills; and those who mind the shipping lane's buffer and the radar's view. Each bubble names the turbines it means,
rings them on the chart, draws a line to its place, and says what would content it. At most five speak at once. A
bubble can be dragged out of the way; clicking it selects the turbine it means. When the player answers a concern, the
advisor's thanks shows briefly and fades. The stakeholder setting (relaxed, standard, demanding) sets how early each
starts to mind.

### The month's meeting and the dossier

When the board meets, the advisors speak in turn, and each choice is priced twice: its cost now and its worth at FID
("€0.3M now, then €0.46M a month" against "P90/P50 0.88 → 0.94"). The copilot, when on, adds targets and proposals
with a "Show me" ([copilot.md](../copilot.md)).

At FID the game writes **the dossier** (`src/game/owf/develop/fid.ts`): the verdict, the equity return against the
hurdle, the strike, the months from lease to FID (against a careful run's ~54), the P50 and P90 at FID against the
sea's truth in hindsight, Harmony, everything spent before FID, what each survey was worth (the debt the lidar raised,
the contingency the CPTs closed), and **the long shadows**: what the design hands to the later phases (the wake loss
every year of Operate, how many turbines a cable fault will take off, the turbines on ground no CPT has seen, the
consent's conditions).

## Construct: the ribbon, the board and the card

- **The ribbon's goals** (`src/game/owf/ui/panels/ribbon.ts`): _Power_ (turbines exporting of those planned, with a
  glyph per turbine for its stage), _Export system_ (its steps done) and then _Farm_ (MW, wake loss, availability),
  _Quay_ (piles and turbine sets ashore, the next ship), _Wildlife_ (animals hurt, groups fleeing), _Consent_ (kept,
  or the breaches), _Cost so far_ (and its rate a day). Clicking a goal opens its Why? (`why.ts`): the cost's ledger
  and who is on hire at what rate; the export system's steps; where everything comes from; the wildlife census with
  temporary and permanent hearing injuries; the consent's four rules and any breach; the whole farm's chain from
  curtain to commissioning.
- **The board** along the bottom (`src/game/owf/ui/board.ts`) puts the weather and the fleet on one time axis: wind at
  hook height and Hs with the forecast's P10-P90 band, the selected vessel's limit as a dashed red line, night and
  rain, the storm named; then a row per vessel with a state chip (CALL, WORK, WAIT, STBY), what she is doing, her
  progress, and her plan as bars coloured by her own limits against the forecast. The next 24 hours take nearly half
  its width.
- **The unit card** shows a call's confidence dial, the limits now and the weakest step; at work, her efficiency and
  why; for a piling vessel, the noise at 750 m against the consent's cap and the animals near the pile.
- **Lenses** in the 3D sea: underwater, wakes, noise (the curtain's rings, the observers' zone, the porpoises
  disturbed, groups fleeing) and survey.
- **The ways to play add their own accounts.** The Command desk shows what each standing order did and, after each
  storm, its **logbook**: the storm as called, how the watch revised it, the sea as it came, who sheltered and what it
  cost, who rode it out with what to spare. The Watch ends each 12-hour watch with a **handover report**: each crew's
  plan against what she did, the hours lost to weather and waiting, and the forecast at signing against the sea that
  came.

**The report card** (`src/game/owf/ui/panels/help.ts`, R) gives the total cost as the score, by ledger line and by
vessel (with each one's hours waiting on weather; a mark on those the player commanded), and beside it the days, the
day the export went live and First Power, waiting on weather, idle in good weather, aborts, hours lost to night and to
weather, the player's GO calls and their mean confidence, damage, storm calls, consent breaches, faults, the energy
exported during the build, availability and the wildlife. Once the farm is complete it leads on to Operate with the
farm just built.

## Operate: the Control Room and the report card

- **The ribbon's goals**: output, turbines running, the price, time-based availability, revenue against O&M. Their
  Why? panels explain the power curve and wakes, the five classes of fault and how the desk sends boats, the contract
  and the market, the three availabilities, and the O&M cost lines.
- **The Control Room** (`controlroom.ts`) is the live gauge: the farm strip coloured by each turbine's state and
  output, with a hover for what is wrong and what it is losing an hour; the access and price strips; and the books,
  this month against the period so far (revenue, O&M, net, availability, lost to faults, hours below zero, capacity
  factor). Its title line totals the turbines down and their loss an hour, any export shortfall, and whether the farm
  is stopped below zero.
- **The morning handover** sets yesterday's plan against what happened: each boat's turbines ticked or crossed, work
  orders done, energy and money lost, money spent, the backlog carried forward ([operate.md](../operate.md)).
- **The Ops desk** writes under each standing order what it did this period ("41 of 44 reset from shore (93%); 3
  needed a team", "12 done on another's visit; 2 stopped their turbine waiting"). Policy with a visible consequence is
  how the player learns which orders pay.
- **The season board** shows the pace of the summer's work and says plainly when it will not finish: "at this pace
  done 12 October · 9 turbines would miss 30 September".

**The report card** (`opsreport.ts`, R; it opens by itself at the period's end) is the year in one page:

- **Availability three ways**: _time-based_ (did the turbines work?), _energy-based_ (did they work when the wind
  blew?) and _market-based_ (did they work when the hours were worth something? a stop below zero costs nothing). The
  gaps between them are the score of good timing.
- **Net operating income**, with the O&M per MW a year and per MWh.
- **The energy waterfall**, from the wind's potential to what was sold: wakes, faults, stopped for work, derated,
  blade erosion, migration nights, the export short, negative prices, electrical losses. Each bar shows its GWh and
  its euros, and hovering it says what it is.
- **What the faults cost**, by class and by where the work stood: tripped and being reset, waiting for a boat or the
  weather, a team on its way, a team at work, waiting for the jack-up, a cable's repair chain. The waiting bar is
  often the largest, and tells the player where the year went.
- **The money** by cost line; **the fleet** (each vessel's days at work, under way, waiting and idle); **the Ops
  desk** (trips and resets, work orders, runs and transfers, teams called back, fetched by Beacon or left out, the
  mornings planned by the player and by the desk); **wear and warning** (warnings right, false and missed); **the
  summer** (services done and missed, blades inspected and repaired, contractors, migration nights); **the crises**;
  **safety and the charters** (near misses by kind, incidents); **the warranty card** (the OEM's count, the damages,
  and the end of the warranty priced three ways); and **month by month**.

## The voices

Feedback has faces. The advisors and stakeholders speak with portraits: the CFO, the chief engineer, the community
officer, the marine biologist, the fisher captain, the mayor, the grid operator, the minister, a rival's chief
executive; in operations the Head of Operations, with the crew chief's words quoted when a transfer was too close. In
the 3D sea the captains speak on the radio, one voice at a time and not too often, and their last line heads the radio
line.

- **Notices** (top left, under the radio line) carry a portrait, a sentence and, where there is a choice, its buttons.
  They do not stop the clock, and they stay until answered, dismissed or resolved.
- **The radio line and the log**: every event is written to the log with its time and who said it; the radio line
  shows the last two entries, and a click opens the log.
- **Toasts** confirm what just happened ("The day is planned: the boats go by it"; "a quiet morning... The desk
  planned it").
- **Sound** marks the big moments: a fanfare for the export energised, First Power and a phase complete, and a cue
  when a decision is waiting.

## The rule behind it: every number has a "Why?"

A number the player cannot explain teaches nothing. So the ledger's numbers open into their causes, the ribbon's goals
open into theirs, each waterfall bar says what it is, each fault on the farm strip says what part failed and how many
times it has tripped, each standing order says what it did, and each phase ends with an account that sets the plan
against the outcome. The test is that a player can say, in two clicks, why the farm lost what it lost this month.

## Related

[events.md](events.md) · [economy.md](economy.md) · [stakeholders.md](stakeholders.md) ·
[../develop.md](../develop.md) · [../construct.md](../construct.md) · [../operate.md](../operate.md) ·
[../art/interface.md](../art/interface.md)
