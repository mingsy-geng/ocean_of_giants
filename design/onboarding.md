# Onboarding

How a new player learns Ocean of Giants. The game teaches in layers: a spoken tour of the Chart Room, cards that list
each screen's keys, an optional copilot that proposes each decision and shows how it is done on the real controls,
start cards that brief each 3D game, and a "Why?" behind the numbers that matter. Nothing is compulsory; all of it can
be met again later.

## Principles

1. **Role before rules.** The CFO's first words set the stakes before any control is named: about four years to turn
   an empty patch of sea into a farm the bank will lend on, paying every month for things nobody can see yet.
2. **Advisors are the teachers.** Characters with opinions, not arrows: the CFO, the Chief Engineer and the Head of
   Consents narrate the tour; the advisors put each decision in the copilot; at the FID board the CFO, the Chief
   Engineer and the Head of Operations each give their verdict.
3. **Teach on the real screen.** The tour spotlights the actual Chart Room; the copilot's "Show me" clicks the actual
   buttons. There is no separate tutorial level to unlearn.
4. **The world explains itself.** The faces on the chart say what worries them and where; captains say why they
   wait; every headline number answers "Why?".
5. **Always skippable, always revisitable.** The tour can be skipped and replayed; the keys card is one click away;
   the copilot can be folded or turned off and on again at any time.
6. **One guide at a time.** The copilot waits while the tour speaks, and the tour holds the room's keys until it ends.

## The first session

| The player…                        | What happens                                                                                                                                                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Opens the game                     | The main menu: three phases, I Develop, II Construct, III Operate. For a player who has never chosen, the stakeholder setting is **Relaxed** and the **Copilot** box is ticked                                                        |
| Chooses **New, with the tutorial** | A new development starts and the tour begins at once                                                                                                                                                                                  |
| Or chooses **New development**     | On a first visit, a note at the foot of the chart offers the tour: _"First time in the Chart Room? The CFO and the Chief Engineer can show you round: three minutes, spoken."_ **Take the tour** or **No thanks**; it is offered once |
| Finishes or skips the tour         | The room opens where the game stands: the Bid Room in the lease round, later the board if it has business                                                                                                                             |
| Plays with the copilot on          | Each decision arrives with its options, trade-offs and a recommendation; **Show me** does it on the controls                                                                                                                          |
| Builds the farm in 3D              | The start card briefs the campaign, the ways to play and the keys; **H** brings it back                                                                                                                                               |

## The Chart Room tour

The tour (public/data/tutorial/tutorial.json, played by src/present/director/tour/tour.ts) dims the Chart Room except
for one part, the spotlight, and sets a card beside it. Each card shows the speaker's portrait and name, the step's
title, a picture where one helps, the words, a row of dots for progress, and the buttons **Skip the tour**, **Voice**
(on or off, remembered), **Back** and **Next** (the last card's **Start playing**). The advisor speaks each card; the
music ducks under the voice.

**Keys while it runs:** → , Enter or Space for the next card; ← for the one before; Esc ends the tour. The room's own
keys and clicks wait.

**What it may do:** it opens a Chart Room card only if the top bar offers it, and only cards that show rather than
change anything. The one exception is the draft: if the chart is empty at the step on drafts, the Chief Engineer lays
the "kindest" draft as a single stroke. If it is still untouched when the tour ends, a note says Undo (Ctrl+Z) clears
it.

| #   | Speaker          | Spotlight           | What it teaches                                                                                                                                                                                        |
| --- | ---------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | CFO              | None (a wide card)  | Welcome: four years, money spent on what can't yet be seen, "pay to narrow the doubt, then commit". The road: Bid, Survey, Design, Procure, FID in the Chart Room; Construct and Operate in the 3D sea |
| 2   | CFO              | The top bar         | The month, the stage, the option fee, the budget; the calendar strip with the summer survey season and the running clocks                                                                              |
| 3   | CFO              | The Bid Room        | The sealed round: the highest option fee wins and is paid every year until FID; the desk study narrows the estimate; bid what the zone is worth, not what it takes to win _(lease round only)_         |
| 4   | CFO              | Next month          | The clock runs until the board has something to hear (N)                                                                                                                                               |
| 5   | CFO              | The board           | Calls wait there: yes, no, or let them ride; ignoring one usually costs time, and time costs the fee                                                                                                   |
| 6   | Chief Engineer   | Surveys             | The lidar and the bird counts take one or two years whatever is paid; Sounder maps the ground in summer; cone tests check it under each turbine                                                        |
| 7   | Chief Engineer   | The chart           | The zone, the fog (grey hatching), panning and zooming; the faces that pop up are people saying what worries them, and where                                                                           |
| 8   | Chief Engineer   | The lenses          | Keys 1 to 9: wind and wakes, ground and depth, birds and fish, shipping lanes, the view from St Ives                                                                                                   |
| 9   | Chief Engineer   | The Drawing Board   | Row and Fill place turbines at the set spacing; String connects them to the substation; Export runs the cable ashore; Ctrl+Z undoes                                                                    |
| 10  | Chief Engineer   | The draft card      | Ask for a draft (the cheapest, the most energy, the kindest to the neighbours), then make it yours: "There's no right answer, only trades"                                                             |
| 11  | CFO              | The ledger          | Every stroke priced: green helps, red hurts, "?" says why; the strike floor                                                                                                                            |
| 12  | CFO              | The compass         | Yield, value, resilience and Harmony; no design reaches all four                                                                                                                                       |
| 13  | Head of Consents | Consent             | Once the birds are counted, apply; answer concerns with mitigations, contest the one you must, watch the examiner's deadlines                                                                          |
| 14  | CFO              | Procurement         | The CfD auction each April; the supply contracts before steel prices run; a jack-up summer before a rival books it                                                                                     |
| 15  | CFO              | FID                 | The checklist, the bank's offer: go, delay, renegotiate or walk away; say go and the farm is built as designed, then run                                                                               |
| 16  | CFO              | The Tutorial button | The tour can be replayed; the "?" lists the keys; "let's go and win some seabed" (or, after the lease round, "back to work")                                                                           |

In the lease round the tour has sixteen cards; replayed later it has fifteen (the Bid Room's card drops out and the
last card's words change). It runs only on a live project: once the zone is lost, walked away from or built, the
Tutorial button says to start a new game from the main menu instead.

## The keys card and the hint line

The Chart Room's top bar ends with **Tutorial** (the tour, any time), **?** (the keys card) and **Menu** (the game is
saved). The keys card (src/game/owf/chartroom/room.ts, `HELP`) sums up the whole phase in one line, "you pay to narrow
the bands, and the bank lends on them", then lists:

- the Drawing Board's tools and their keys: Select Q, Turbine T, Row R, Fill F, Erase E, String S, Ring G, Substation
  O, Export X, Give back B; Delete removes; Ctrl+Z and Ctrl+Y undo and redo; Esc drops a half-laid string or export;
- the lenses (1 to 9) and the fog;
- the ledger's colours, the "?", the strike floor and the compass;
- N for the months, panning and zooming, M and J for sound;
- the copilot, and a button to take the narrated tour.

Under the chart a **hint line** follows the tool in hand: what it does, and as the player works, the string's load
against its limit ("15 of 75 MW"), the bends of an export route ("Enter to lay it"), the selected string and how to
remove it.

## The copilot as teacher

The copilot ([copilot.md](copilot.md)) is the game's teacher for a first development. It is on by default for a new
player, from the menu's checkbox or the top bar's **Copilot** button.

- **It proposes.** Whenever the game moves on, the advisor whose business it is puts the next decision: its title, why
  it matters, up to four options with their gains and costs, each line marked met or missed against the player's
  targets, and one marked _recommended_. When no option meets every target, it says so and puts the best compromise
  first.
- **It shows.** **Show me** plays the chosen option on the real controls: a ghost pointer glides to each button and
  clicks it, types into fields, draws on the chart or presses a key, with a caption for every move. The player can
  play it **Faster**, **Finish it now** without the show, or **Stop** (Undo takes back a drawing). The player's own
  clicks are held off while it plays.
- **It hands over.** When it is done, a line says **"Next time, yourself:"** and how: which card, which button, which
  key. Options without steps say **Choose this** instead.
- **It waits.** **Not now** puts the decision off until the month turns. **Targets** sets what the recommendations
  must meet: a strike floor, a Harmony, the highest concern, the chance to win the lease and the CfD round, an equity
  return, staying within budget, each with a default from the game's data.

It never acts unasked, and it covers the whole road from the lease bid to calling the FID board, so a player who
follows it once has seen every control the phase needs.

## The 3D game's start card and help

The 3D game opens on a start card (src/game/owf/ui/panels/help.ts); **H** reopens it as help in the middle of a game,
when its button reads **Back to the sea** and a paused game stays paused.

**Construct's card** is a briefing:

- the goal: build from bare seabed to power at the least cost, every day rate running working or waiting;
- the order of work: the export system first, then each site's chain (curtain, pile, scour rock and transition piece,
  cable laid and buried, turbine, commissioned);
- what the player commands in the chosen way to play, and whether a call holds the clock;
- what slows or stops work (night, weather, gusts mid-lift), the consent's rules and the two clocks (a bare pile
  scours; an unburied cable can be snagged);
- for a farm from FID, what the design brings: the turbine, the ground and any piles that may refuse, the installation
  summer, the contract style, the export route, the consent's conditions;
- the choices: the way to play (with each way's description), the farm's size for the reference farm, a link to the
  Chart Room, **Continue** from the autosave, **Main menu** and **Start the campaign**;
- the keys for the chosen way.

**Operate's card** briefs the year in ten points: the contract and what an hour of downtime costs, the sea's windows
(a crew boat gets a full day's window on one day in eight in January and three in five in July), the five fault
classes and the Ops desk's standing orders, the morning plan, wear and condition monitoring, the summer campaign,
the crises, the fleet and its charters, safety, and the Control Room. As a start card it offers the three seasons (the
full year, the first winter, the summer campaign) and the other ways to play.

**Teaching through play.** In Classic and the Command desk a call holds the clock, so a new player is never rushed;
in Operate the desk signs the quiet mornings and stops only at a morning worth a plan (a box shows them all). The
captains' radio lines say why they wait ("Swell's too big for the gripper. We wait."). The report card at the end of a
campaign or a year is the debrief.

## Tooltips and "Why?" chains

**Tooltips.** Buttons carry a title saying what they do and, where it matters, what they cost: a package's **Reserve** names its
deposit and that it is lost on walking away; **Renegotiate** says "once a package: a month, and maybe 2–4% off"; the
copilot's buttons name their own effect; bars on the Watch's table give their job, time and confidence; a turbine on
the Control Room's farm strip says what it is doing and losing.

**Why? in the Chart Room.** The ledger's headline numbers each open a "Why?" card listing their causes with values:
the P50 (energy), the P90's spread, the capex, the strike floor, the LCOE, Harmony, the collision index and the
fishing grounds lost (src/game/owf/chartroom/panels.ts, `why`). Each change also leaves a delta line saying what moved
the ledger: a survey, a mitigation, the months passed.

**Why? in the 3D sea.** The goals on the ribbon are clickable. Building: power, the export system, the quay, wildlife,
the consent and the cost so far, each opening its breakdown (the cost by ledger line, where everything comes from, the
animals displaced). Operating: output, turbines, the price, availability, and revenue against the cost of O&M. The
report card's energy waterfall gives each loss its cause (a migration night, an export outage, a fault).

**The long view.** The dossier at FID ends the Chart Room's lesson: what each survey was worth, the sea's true P50 in
hindsight against the estimate the bank lent on, and "the long shadows" the design will cast: the wake loss in every
year of operations, how many turbines a cable fault takes off, the piles on ground no cone test has seen. See
[systems/feedback.md](systems/feedback.md).

## What a new player should come away with

- Before FID nothing is known exactly; surveys narrow the bands, and time costs the fee.
- No layout reaches every point of the compass; the trades are the game.
- The sea decides when any vessel can work; the forecast is a fan, and waiting has a price.
- A turbine down in a gale costs far more than one down on a calm night, and nothing when the price is below zero.
- Every number can say why.
