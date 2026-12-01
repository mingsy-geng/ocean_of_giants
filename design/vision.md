# Vision

What Ocean of Giants is, who it is for and what it should feel like, as the 1.0 game embodies it. The shape of the game
(the menu, the phases, the hand-overs, the saves) is in [structure.md](structure.md).

## High concept

**Ocean of Giants is a management game about the whole life of one offshore wind farm.** Win a patch of seabed off
north Cornwall in a sealed round, pay to learn what lies under the water and over it, draw your farm, win its consent
and a price for its power, and push the button at the final investment decision. Then build it in a living 3D sea,
vessel by vessel, between the storms. Then run it for a year: the faults, the crew boats, the winter, the summer
campaign and a market that sometimes pays below zero.

**In one line:** RollerCoaster Tycoon's legibility, Civilization's interesting decisions and SimCity's living systems,
at sea, with the industry's real trade-offs underneath.

### The game in one paragraph

The main menu sets out the farm's life as a road of three parts. **Develop** is played in the Chart Room, a chart of
the zone, a month at a time: the lease round against four rival developers, the surveys that lift the fog off the
seabed, the Drawing Board where the player lays turbines, strings and the export cable, the consent with its
stakeholders' concerns, the CfD round, the supply contracts and the bank. **Construct** is played in the 3D sea, an
hour at a time: Sea Giant, Anvil, Atlas, Spindle and a dozen other vessels and crews take the farm from bare seabed to
First Power, each limited by the waves and the wind, every day rate running. **Operate** is the finished farm's year:
the morning plan, the Ops desk's standing orders, worn parts, storms, cable faults and the report card. Each part can
be started on its own from the menu, and each leads on to the next with the same farm.

### Format

|           |                                                                                                                 |
| --------- | --------------------------------------------------------------------------------------------------------------- |
| Genre     | Management simulation, with an auction and a consent process as its strategic layer                             |
| Views     | The Chart Room (a top-down chart of the zone, by the month) and the 3D sea (a diorama of the farm, by the hour) |
| Players   | Single player, offline                                                                                          |
| Platforms | A web browser; desktop builds for Windows, macOS and Linux                                                      |
| Sessions  | Each part fills an evening or so; see [structure.md](structure.md), "How long things take"                      |
| Tone      | Optimistic, witty and warm on top; the industry's real numbers underneath                                       |

### What sets it apart

1. **The whole life of a farm.** Lease, survey, design, consent, revenue, procurement, FID, construction and
   operations in one game, each played differently: a sealed auction, a fog of war, a drawing tool, a boardroom, a
   real-time race against weather windows, a morning briefing.
2. **The sea is the drama.** Wave heights and wind limits decide when any vessel can work; the forecast is a fan, not
   a promise; in January off Cornwall a crew boat gets a full day's window on about one day in eight.
3. **Decisions cast long shadows.** The ground you did not test, the consent condition you accepted, the strike you
   won and the jack-up summer you booked all follow the farm into its campaign and its operations.
4. **Deep, but every number explains itself.** The ledger prices each stroke on the Drawing Board and answers "Why?";
   the Command desk prices every call both ways; the report cards break the year down by cause.
5. **True to the industry.** The year's weather off Cornwall is fitted to twenty years of reanalysis data for the
   site; the costs, the auction rules and the failure rates come from published sources (see the appendices).

### What it is not

- Not an engineering calculator. Authentic, not exhaustive: the game keeps the decisions and leaves out the paperwork.
- Not a clicker. Time matters because the weather does.
- Not a lecture. The energy transition is the setting and the stakes, never a sermon.
- Not combat. Rivals compete for the seabed, the CfD budget and the jack-up's summers, nothing else.

## Design pillars

Five pillars. They are tiebreakers: when two good ideas conflict, the one that serves more pillars wins.

### 1. Read the sea

The ocean is both canvas and antagonist. Wind, waves, seabed, seasons and storms are the main source of drama.

- **In the game:** every marine step has a wave and wind limit; GO and Wait calls show the forecast and its
  confidence; the survey season is the summer; piling and cable laying can be barred by season under the consent;
  a storm call comes once per storm; in Operate the sea sets the access windows and the wind sets what waiting costs.
- **Does not mean:** a punishing weather dice. The sea is readable and gives warning: the forecast fan, the calm
  windows ahead, condition monitoring's months of notice before a part fails.
- **Test:** does this make the sea matter more?

### 2. Every megawatt is a decision

Real trade-offs with no single right answer, whose consequences arrive later.

- **In the game:** a lease bid that wins can be a bid that hurts (the fee runs until FID); a tight layout has short
  cables and long wakes; a fishing corridor costs yield and buys Harmony; a turbine without a cone test may refuse its
  pile in Construct; a bubble curtain or a piling season becomes a condition the build must keep; the dossier at FID
  lists "the long shadows".
- **Does not mean:** dozens of trivial choices. The board meeting gathers the month's calls; the copilot and the Ops
  desk carry the routine.
- **Test:** is there a credible reason to choose the other option?

### 3. Deep, but legible

A deep simulation that reads at a glance and answers when questioned.

- **In the game:** the ledger's green and red with a "?" on every headline number; the compass's four points;
  the stakeholders' faces on the chart where their worry is; clickable goals on the 3D ribbon; the energy waterfall
  and the cost ledger on the report cards; tooltips on every control. See [systems/feedback.md](systems/feedback.md).
- **Does not mean:** hiding depth, or showing every number all the time.
- **Test:** can a player trace an effect to its cause in two clicks?

### 4. Charm with substance

Warm, witty presentation on top of authentic engineering and economics.

- **In the game:** advisors with faces and voices; captains with names and opinions ("Too much wind at the hook. We
  wait."); the Daily Gust's headlines; vessels called Sea Giant, Anvil, Spindle and Mole; six interface skins; real
  vessel types, real limits, real auction rules.
- **Does not mean:** cynicism about the climate or the workers, or fake physics for convenience.
- **Test:** would an offshore engineer nod and a twelve-year-old smile?

### 5. The whole life of a farm

One farm, followed from an empty sea to a year of power, so that each phase's choices are felt in the next.

- **In the game:** FID writes a build pack that becomes the construction campaign; the finished campaign hands the
  same farm to its year of operations; the pre-designed farms let a player start at Construct or Operate and still
  feel what development decided.
- **Does not mean:** a portfolio of farms or a company growing across decades (see [beyond-1.0.md](beyond-1.0.md)).
- **Test:** does this decision show up again in a later phase?

### The pillars across the three parts

|           | Read the sea | Decisions | Legible | Charm | Whole life |
| --------- | :----------: | :-------: | :-----: | :---: | :--------: |
| Develop   |      ●       |     ●     |    ●    |   ◐   |     ●      |
| Construct |      ●       |     ●     |    ●    |   ●   |     ◐      |
| Operate   |      ●       |     ◐     |    ●    |   ●   |     ●      |

● strong, ◐ some. Every part serves all five.

### Anti-pillars (things the game does not do)

- Combat or sabotage between rivals.
- Always-online play: the game runs offline and saves in the browser or to a file.
- Fidelity for its own sake: nothing is in the game only because it is realistic.
- Busywork that adds clicks but not decisions: routine work goes to standing orders, the desk or the copilot.

## Player fantasy

> _"I read the sea better than anyone. I won the lease everyone wanted, and didn't go bust. I raised giants between the
> storms, and now the coast runs on my wind."_

### Who you are

You run **the Boathouse**, a small offshore wind developer with a €90 million development budget and one zone to win
(public/data/core/develop.json, `start`). You make every call. Your advisors give opinions, not orders:

| Advisor                | Their business                                         |
| ---------------------- | ------------------------------------------------------ |
| The CFO                | The money: the bids, the ledger, the bank              |
| The Chief Engineer     | The design: the surveys, the Drawing Board, the ground |
| The Head of Consents   | The consent and the people of the coast                |
| The Head of Operations | The farm's life after FID                              |

Around them: the bank, the minister who runs the CfD round, Petrova's chief executive and three other rivals, the
fisher captain, the mayor of St Ives, the marine biologist, the harbour master and the grid operator. In the 3D sea,
each vessel has a captain with a name, a face and a radio voice.

### What you should feel

| Moment            | Feeling               | What the game shows                                                                                |
| ----------------- | --------------------- | -------------------------------------------------------------------------------------------------- |
| The lease round   | Nerve                 | The sealed envelopes open: you win by a few per cent, or a rival who guessed higher takes it       |
| The surveys       | Discovery             | Grey fog lifts off the chart; boulders where you planned a row; munitions among the contacts       |
| The Drawing Board | Flow                  | Move a row, and the wakes, the strike floor and the faces on the chart all answer                  |
| The consent       | Diplomacy             | The fishers, the town and the bird trust raise concerns; you pay, promise or contest               |
| The CfD round     | Tension               | Your sealed strike against four other projects; the clearing price is your income for twenty years |
| FID               | Gravity               | The bank's term sheet; Go, Delay, Renegotiate or Walk away                                         |
| Construct         | Tension, then triumph | A blade lift waits for the wind to drop; the export system goes live; First Power                  |
| Operate           | Stewardship           | A winter of rare windows; a dawn with every turbine turning and the report card in the black       |

### Experience goals

Ranked, in the MDA vocabulary:

1. **Challenge:** solving problems under pressure from the weather, the money and the clock.
2. **Expression:** a layout and a strategy in the player's own style; three pre-designed farms show three styles.
3. **Discovery:** the hidden seabed, the true wind, what each lens shows.
4. **Narrative:** stories that emerge ("the winter the export cable failed").
5. **Submission, the pleasant kind:** the hum of a well-run farm at speed.

### Anti-fantasy

- Feeling like an accountant filling in a spreadsheet.
- Feeling punished by bad luck you could not have seen coming.
- Feeling that the greedy answer is always the right one.

## Audience and platforms

| Players                                                                        | Why they come                            | What the game gives them                                                                                |
| ------------------------------------------------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Management and tycoon fans (RollerCoaster Tycoon, Two Point, Cities: Skylines) | Build, optimise, watch it come alive     | A readable simulation, a creative Drawing Board, a living 3D farm                                       |
| Strategy fans (Civilization, Anno)                                             | Planning ahead under uncertainty         | Auctions, long clocks, decisions whose results arrive years later                                       |
| The energy-curious, students and the industry                                  | "What does it really take to build one?" | Real vocabulary, real limits and costs; beside the game, the [glossary](glossary.md) and the appendices |

Motivations served: strategy and planning, design and creativity, mastery. The content suits all ages: there is no
violence, and the only peril is the sea's.

**Platforms:** the game runs in a web browser (desktop, mouse and keyboard) and as a desktop app for Windows, macOS and
Linux with nothing to install. It is single-player and needs no connection once loaded.

**Accessibility as it stands:** the clock pauses at any time (and in Classic and the Command desk a call holds it until answered); every
spoken line is also written; the advisors' voices can be turned off; every screen lists its keys; the interface comes
in six skins, light and dark ([art/skins.md](art/skins.md)).

## Themes and tone

| Theme                           | What it means in play                                       | Where it shows                                                                                   |
| ------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Harness, don't conquer          | The sea is worked with, not defeated                        | Weather windows, seasons, storm calls ([systems/sea-and-weather.md](systems/sea-and-weather.md)) |
| The long view                   | Patience pays; shortcuts come back later                    | The clocks money can't shorten, the long shadows, the warranty's end                             |
| Ambition and the winner's curse | Bold bids win zones, then get tested                        | The lease round, the CfD round, FID                                                              |
| Sharing the sea                 | Fishers, birds, porpoises, ships and towns were there first | Concerns, Harmony, give-back corridors ([systems/stakeholders.md](systems/stakeholders.md))      |
| Craft and community             | The people who build and fix things at sea are the heroes   | Captains, crews, near misses taken seriously                                                     |
| Grounded optimism               | The energy transition is hopeful and hard                   | The tone of the whole game                                                                       |

**Tone in one sentence:** optimistic, witty and warm; an affectionate wink at bureaucracy and corporate hubris, never
cynical about the climate, the sea or the people who work on it.

### Sources of humour

- **The Daily Gust**, the coast's paper, whose headlines reach the Chart Room: a steel price under pressure, a rival's
  latest move.
- **The faces on the chart:** the mayor ("I can count them from the harbour wall. So can every visitor we have."), the
  fisher captain, the bird trust.
- **The captains:** "Bang, bang, bang. That's all I hear all day." (Anvil's master); "I am a boat, not a taxi rank."
  (Swift's skipper, clicked once too often).
- **Advisors who disagree:** at the FID board the CFO, the Chief Engineer and the Head of Operations each give their
  own verdict.

### Content boundaries

- **A real coast, a fictional industry.** The zone lies off north Cornwall, with St Ives, Gwithian beach and the
  Bristol Channel; the developers, vessels, captains and officials are fictional. Real figures (an auction's clearing
  price, a vessel class's limits) are used as ballparks.
- **Safety is never a punchline.** Near misses are reported, incidents are serious, and the desk's orders can buy a
  margin.
- **Wildlife is not a nuisance.** Porpoises, seals, kittiwakes and gannets are counted, protected by the consent and
  scored on the construction campaign's report card.
- **No real disasters** as jokes or scenario hooks.
