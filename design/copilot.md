# The copilot

The copilot is an optional advisor at the Chart Room's side. Whenever the game moves on, it puts **the next
decision** to the player in the voice of the advisor whose business it is, offers two to four ways through it with what
each gains and costs, recommends one, and, if asked, **carries it out on the real controls** so the player sees how it
is done. It is the multiple-choice game a beginner needs while the full Chart Room is still too much, and it never acts
unasked. It works in Develop ([develop.md](develop.md)); Construct and Operate have their own help
([onboarding.md](onboarding.md)).

## Turning it on

- The main menu's Develop card has a **Copilot** checkbox beside the stakeholder setting. A player who has never chosen
  finds it ticked.
- The Chart Room's top bar has a **Copilot** button that turns it on or off at any time.
- The choice is kept in the player's settings (this browser's), so it carries from game to game
  (src/shell/player-options.ts). It waits while the narrated tour speaks.

## The panel

The panel sits at the chart's lower left. Its bar has **Targets** (what the recommendations must meet), **Fold** (down
to a single line with the decision's title) and a close button that turns the copilot off.

A proposal shows:

- the advisor's face, the decision's title and a line or two in their voice (the CFO on bids and money, the Chief
  Engineer on the layout and the surveys, the Head of Consents on the application, the marine biologist on the bird
  flights, the grid operator on the queue, and on each concern the face who raised it: the fisher captain, the mayor,
  the marine biologist, the harbour master);
- **why it is the decision now** ("FID waits on every package held");
- **the options**, the recommended one first and marked. Each lists its targets as lines, met or missed, with the value
  and the target ("Harmony 38 (your target 40)"), then its gains (+) and costs (−) in words, then a **Show me** button
  (or **Choose this**, for an option with nothing to click, such as "Not yet");
- a note when **no option meets every target**: the best compromise is recommended anyway, and the lines say which
  target it misses and by how much;
- a **confidence** line where the measures rest on what is still unknown ("Still unknown: the seabed (40% mapped: the
  foundations' cost can move); the birds (9 of 24 months counted)");
- **Not now**, which puts the decision off until the month turns. A put-off layout tuning stays put off while the
  layout is unchanged.

"Working it out…" shows while the copilot thinks; the chart stays live.

## Show me

**Show me** plays the chosen option on the Chart Room's own controls (src/game/owf/chartroom/copilot/driver.ts). A
ghost pointer glides to each button and clicks it, types the bid into the Bid Room, picks a tool, clicks the chart or
drags across it, presses Enter. A caption names each move ("The Fill tool, on the Drawing Board (left)", "Drag a box:
turbines fill it at the spacing set below the tools"), and the panel counts the steps. **Faster**, **Finish it now**
(the rest at once, without the show) and **Stop** are always there; the player's own clicks are held off while it plays,
and Undo takes back a drawing.

When it is done the panel says **how to do it yourself next time**, in a line: "The String tool (S): click turbines in
order from the substation, then Enter." After each show the game is compared with what the option's commands would
have made, so a step that does something else is caught.

## The targets

The **Targets** card sets what the recommendations must meet. Each target has a default from the game's data, so a
beginner needn't touch them; each is clamped to a sensible range (src/game/owf/chartroom/copilot/targets.ts).

| Target                                 | What it reads                              | Default                                      |
| -------------------------------------- | ------------------------------------------ | -------------------------------------------- |
| Strike floor at most                   | the ledger's strike floor (€/MWh)          | the cheapest rival farm's floor less €2: €95 |
| Harmony at least                       | the ledger's Harmony                       | 40                                           |
| No concern above                       | the highest concern after answers (0 to 3) | 2                                            |
| Chance to win the lease at least       | the CFO's odds for a bid                   | 67%                                          |
| Chance to clear the CfD round at least | the odds for a strike                      | 60%                                          |
| Equity return at least                 | the term sheet's return                    | the board's hurdle, 9%                       |
| Within the development budget          | money left after the option                | on                                           |

A decision is read only on the targets it touches: a layout or an answer to a concern on the floor, Harmony, the
concerns and the budget; the packages on the floor and the budget; the bid on the lease odds; the strike on the CfD
odds and the return; the FID board on the return.

## How it chooses

The copilot plays by the game's own rules and reads only what the player knows. It never reads the sea's hidden truth.

### It plans the next decision by the clock

FID's readiness list is the goal (src/game/owf/chartroom/copilot/tasks.ts). Each task toward it knows when it is done,
whether it can be done today, and how long a clock it starts; of the tasks ready today, the one with the longest clock
comes first, because the bird counts' 24 months set the consent's date, which sets the CfD round's, which sets FID's.
The board's own questions come before everything. The order:

1. the board's question, if it is asking one;
2. the bird flights and the lidar (24 months each);
3. the CfD strike, when a round is open;
4. the consent application, then each raised concern;
5. the grid queue;
6. the layout, its tuning, turbines that can't stay, the strings and the export;
7. Sounder, the cone tests, the contact investigations;
8. the packages and the jack-up's summer, once consented;
9. calling the FID board.

In the lease round it offers the desk study, then the bid; with the zone lost, another zone or the same one; at the
FID board, the board's choices. With nothing ready, it proposes **Next month** and names what FID is waiting on and
when it comes ("the bird counts (9 of 24 months; done Oct Year 3)").

### It scores options against your targets

Each target's measure becomes a margin over the target, scaled so they compare: €5 of strike floor, 10 points of
Harmony, a concern level, 10 points of chance, a point of equity return and €5M of budget count alike
(src/game/owf/chartroom/copilot/score.ts). An option's score is its **smallest margin**, plus a hundredth of their sum
to break ties, so it honours every target rather than trading one away for another.

- Options that meet every target come first, then the rest by score.
- Options within a tenth of a unit of the best count as tied, and the advisor's own order breaks the tie.
- Up to four are shown: every one that meets the targets, and of the others only those no shown option beats on every
  target. A "by hand" option that shows how a tool works is always kept.
- On the board's own questions and the yes-or-not-yet decisions (a survey, the grid, the application, the jack-up),
  the advisor's order stands, the first being theirs, with the budget as the line.

### It tries each option on a copy of the game

An option is a set of the game's own commands. To measure it, the copilot copies the game, applies the commands to the
copy and reads the copy's ledger and budget (src/game/owf/chartroom/copilot/measure.ts). An option the game would
refuse is not offered. Because the copy is read on what is known, the measures are the player's own: a layout's floor
before the CPTs carries the ground's band, as the ledger does.

### It tries layouts on copies

For the first layout it measures the Chief Engineer's three drafts; when the best of them misses the targets, it adds
that draft **tuned to your targets** by a short search; and it always offers a plain block **by hand** with the Fill
tool, to show the tool (src/game/owf/chartroom/copilot/search.ts, drawing.ts). Later, until the consent is applied
for, it offers to retune a layout that misses the targets. The search climbs from the layout, about forty ledgers' worth, taking only
moves a player could make on the Drawing Board:

- take out the set of turbines that brings a concern down a level at once (the ones the advisors' bubbles ring), or a
  single turbine that adds most to a missed target (a corner on the fishers' grounds, one the harbour sees, the
  kittiwakes' worst, one in the lane or the radar's view, the dearest foundation);
- give back a fishing lane through the Mackerel Bank and clear the turbines in it;
- raise the hub ten metres;
- put a turbine back on a free spot when the floor is missed and the lease has room.

A move is taken only for a real gain. Show me then plays the moves themselves: Erase taps, a Give back drag, the hub on
the model card.

### It samples the futures nobody knows

Three decisions hang on what no one can know yet, so the copilot samples them from what the player knows
(src/game/owf/chartroom/copilot/sims.ts):

- **The lease bid**: five bids from 0.9 to 1.4 times the CFO's estimate. For each, 2,000 draws of the zone's worth from
  the CFO's estimate and its spread, each rival bidding on it by its habit; the chance to win is the share of draws the
  bid beats. Each option also says the fee a year until FID.
- **The CfD strike**: strikes €1, 3, 5, 8 and 12 over the floor (up to the ceiling), and sitting the round out. For
  each, 2,000 rounds with the rival farms bidding round their floors and the minister's budget drawn by his rule: the
  chance it clears, the price it would be paid (pay-as-clear), and the equity return at that price.
- **FID**: GO is read straight off the term sheet. Delaying a month and renegotiating each package are run on copies
  of the game with their random streams re-seeded, six each, so the indices and the supplier's answer vary; the option
  shows the mean return and the range sampled. Months are run on copies only here, where the surveys are done and
  nothing hidden is left for a month to reveal.

The draws are seeded by the game and the month, so the same game gets the same advice.

## The decisions it offers

| Decision                    | Options                                                                                 |
| --------------------------- | --------------------------------------------------------------------------------------- |
| The desk study              | buy it · bid without it                                                                 |
| The lease bid               | five bids, each with its chance and its fee                                             |
| The board's questions       | the advisor's choices · just note it                                                    |
| The bird flights, the lidar | start (24 or 12 months for the lidar) · not yet                                         |
| The layout                  | the three drafts · the best tuned to your targets · a block by hand with Fill           |
| Tuning a layout             | the moves found · keep it as it is                                                      |
| Turbines that can't stay    | take out those in a corridor or closer than three rotors                                |
| The strings                 | radial · in rings · one by hand with the String tool, then the rest                     |
| The export                  | with the Export tool, bend by bend · routed by Auto                                     |
| Sounder, the CPTs, the ROV  | order it · not yet                                                                      |
| The grid                    | apply for a connection                                                                  |
| The consent                 | the draft and a margin as the envelope, then apply                                      |
| Each raised concern         | each mitigation, measured on the ledger after it · contest it, with the examiner's odds |
| The CfD round               | five strikes · sit it out                                                               |
| The packages                | fix every unfixed one · reserve the open ones                                           |
| The jack-up                 | book the earliest free summer                                                           |
| FID                         | call the board · at the board: GO, delay a month, renegotiate a package                 |
| Nothing due                 | Next month                                                                              |

The game is balanced so that taking every recommendation on the default targets reaches FID about as soon as a
careful developer would and clears the board's hurdle at GO, on every stakeholder setting. The copilot is a way into
the game, not a way round it: the bids can still lose, and the player who learns the controls can do better.
