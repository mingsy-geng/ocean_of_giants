# Interface

How the game's screens are laid out, what each panel shows, how windows behave, and the rules that keep text
readable in every skin. What the panels _mean_ for play is in [develop.md](../develop.md),
[construct.md](../construct.md) and [operate.md](../operate.md); how they look in each skin is [skins.md](skins.md).

## Principles

1. **The world is the interface where it can be.** Tags over the vessels, rings and zones on the sea, bubbles over the
   chart, before panels.
2. **One decision in focus.** A card opens for a decision and closes after it; one pop-up is open at a time.
3. **Every number has a "Why?".** The ledger's lines, the ribbon's goals and the report's figures open their cause
   chain.
4. **Nautical instruments, not spreadsheets.** Charts, a board, a radio line, a logbook, a wheelhouse window.
5. **One place for each fact.** A number shown twice is a panel too many; a label is named once, where it is read (the
   board names a storm once, and puts each limit beside the value it limits).
6. **Only what is in play.** A vessel not yet hired, away or done stays off the board, the tags and the charts; she
   appears as a flag when she will matter.
7. **Cards dock; the sea stays clear.** A card never floats over the sea or covers the vessel it is about; _Look_ frames
   her in the free part of the view.
8. **Panels say what; the skin says how.** A panel is built from the kit's primitives and names roles (a gauge against
   a limit, the action to take); every colour, line, font and icon comes from the skin.

## The screens

The game is one page with three screens (activities) that swap in place: the main menu, the Chart Room and the 3D
world. A loading card covers each swap: a compass rose turning on a paper card over deep teal, a progress bar through
the steps of building the world, and a tip about the game.

### The main menu

The title and a compass rose over the key art, and the farm's life as a road of three cards, I to III, joined by
arrows, each with its own picture (src/game/owf/menu/menu.ts):

| Card                                               | Its buttons                                                                                                                                                                   |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **I · Develop**, from the seabed to FID            | _Continue_ (when a development is saved, with where it stands); **Stakeholders**: Relaxed, Standard, Demanding; a _Copilot_ tick; _New development_; _New, with the tutorial_ |
| **II · Construct**, build a farm that was designed | _Choose a farm…_ opens a window of the pre-designed farms (and the player's own after FID)                                                                                    |
| **III · Operate**, run a farm that is built        | _Take over the farm_                                                                                                                                                          |

The foot carries **Sound** and **Skin: \<name\>**, each opening a small chooser.

### The Chart Room

The chart is home for the whole Develop phase; everything else arrives over it (src/game/owf/chartroom/room.ts).

| Where          | What                                                                                                                                                                                                                                                                                                                                    |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top bar        | the month, the stage, the option fee and the budget; the calendar strip (the months, the summers shaded, the survey clocks, the auctions); the cards: _The Bid Room_ or _The board (n)_, _Surveys_, _Consent_, _Procurement_, _The CfD round_, _FID_, _The dossier_; then _Copilot_, _Save_, sound, _Skin_, _Tutorial_, help and _Menu_ |
| Left           | the Drawing Board's toolbox: Select, Turbine, Row, Fill, Erase, String, Ring, Substation, Export, Give back; the turbine model and hub height, _Auto…_ (the Chief Engineer's drafts), _Blueprints_, fit, clear, the 3D check                                                                                                            |
| Centre         | the chart, with the lens bar and its key over it, and the advisors' thought bubbles                                                                                                                                                                                                                                                     |
| Right          | the ledger (every line with its change as the pencil moves, green helping, red hurting, and a "?" for why) and the Farm Rating Compass with its bands and the fee meter                                                                                                                                                                 |
| Over the chart | the card in hand (the Bid Room, the board meeting, a survey, the Consent Table, the Procurement Desk, the CfD round, the FID board, the dossier); the copilot's panel; a "Why?"; toasts                                                                                                                                                 |

**Bubbles** name the turbines they mean, ring them on the chart and draw a line to them; a bubble drags out of the way
and keeps that offset as the chart pans and zooms; a click selects the turbine it means. The **copilot** panel
proposes a decision with its options and reasons; _Show me_ plays it on the real controls with a ghost pointer that
really clicks ([copilot.md](../copilot.md)). The **tour** dims the room but one part, the spotlight, with the speaking
advisor's card beside it.

### The 3D world's HUD

The HUD is laid out at 1600 × 900 and zoomed to the window, between 0.62× and 1.6× (src/present/ui/hud.ts).

| Where           | Panel                                                       | What it shows                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top             | **Ribbon**                                                  | the brand and the clock (the day of the build or of the year, sunrise or sunset); the goals (Construct: power as a glyph per turbine by stage, the export system until it is live and then the farm's output, the quay's stock, wildlife, the consent, the cost so far; Operate: output, turbines, the price, availability, the money), each with a "Why?"; the time controls; save, settings, sound, help |
| Top left        | **Radio line** and **notices**                              | the last captain's line and the last log entries (click for the log); under it the notices that don't hold the clock (a mammal in the zone, an exposed cable, a breach, scour), each with its advisor's face and its answers                                                                                                                                                                               |
| Top right       | **Unit card**                                               | the selected vessel, 350 px, docked, one at a time                                                                                                                                                                                                                                                                                                                                                         |
| Bottom          | **The board** (Construct) or **the Control Room** (Operate) | weather and fleet on one time axis; or the farm strip, the access and price strips and the books                                                                                                                                                                                                                                                                                                           |
| Bottom right    | **Chart panel**                                             | the minimap, the lens bar, the camera jumps (Farm, Quay, Vessel, Chart)                                                                                                                                                                                                                                                                                                                                    |
| Above the board | **Lens legend**                                             | what the lens's colours and rings mean, and the chart's colours on the chart                                                                                                                                                                                                                                                                                                                               |
| On the sea      | **Tags**                                                    | each vessel in play: what she is doing                                                                                                                                                                                                                                                                                                                                                                     |
| Pop-ups         |                                                             | the storm call, the start card and help, the report card, the log, settings, save and load, the sound menu, the goals' "Why?", a site's job menu                                                                                                                                                                                                                                                           |

**Settings** holds the art style (A, B, C), the skin, _Decide per lift_, _A call holds the clock_, _Adaptive tempo_ and
the tags on the sea; **Save and load** holds the autosave, a quick save, three slots, and export to or import from a
file, a load or a delete asking for a second click.

**The time controls:** play and pause, five speeds (1 game minute, ⅛, ¼, 1 and 4 hours a second in Construct; ¼, 1,
4, 12 and 24 in Operate; src/shell/time.ts) and the real-time and turn-based switch. While a call holds the clock the
chosen speed shows hatched and the tempo note says who holds it and what speed follows.

**The board** answers three questions on one axis: what is everyone doing, what will they do, and will the weather let
them (src/game/owf/ui/board.ts).

- **Weather rows** on top: wind at hook height and wave height, the value in the gutter beside the selected vessel's
  limit with a tick or a cross, the forecast's P10-P90 band and median to the right, her limit as a dashed red line
  across the row, night shaded, rain on the wave row. A storm is named once, on the wind row.
- **A row per vessel in play**, grouped by a vertical label into _Yours_, _Contractors_ and _Ops_: a state chip (CALL
  sun-yellow, WORK green, WAIT plain, STBY dashed), her name, what she is doing in words, a progress bar, the step left
  in hours. To the right her plan as bars coloured by her own limits: green workable, sun-hatched marginal, red
  cross-hatched no-go; transit a line, anchor or berth dotted, a trip off the map a dashed box. A bar shows its label
  only when it fits.
- **The Joining lane** at the foot: flags for vessels not yet in play or away, and the legend in its empty gutter.
- **Time:** at 7 days the next 24 hours take 46% of the width (focus plus context); _Now_ and _48 h_ are linear. The
  now line runs through every row; a call waiting is a sun dot on her row and her row is tinted.
- _Fold (B)_ folds it to a strip of the weather, the fleet's counts and the next call; it folds itself underwater.
  _? How to read it_ explains each part with its own swatch.

**The unit card** (src/game/owf/ui/card.ts): the captain's portrait in the wheelhouse window, the vessel's name,
yours or a contractor's, class, captain and where she is, and the captain's last line. Its body follows her state: a
call (what she commits to, a confidence dial, the limits now, the weakest step, side effects; **GO**, _Wait_, _Per
lift_, _Look_); working (the step, progress, hours left, the efficiency and why, what comes next); waiting (why). The
piling vessels add the pile's mitigation package and its noise against the cap. Its foot carries the day rate, cargo,
weather waiting, fuel, stores, crew days and her standing orders. It slides in as it opens.

**Tags** (src/game/owf/ui/tags.ts): a small paper tag over each vessel in play, yours marked ◆, her verb and target and
a progress bar; sun-yellow with a call; the selected vessel ringed. Near, the full tag; mid, the name and verb; far, a
dot by state. Site labels appear where they matter: the next pile, a turbine stopped for a lift.

**The ways to play** add their own panels ([construct.md](../construct.md), [operate.md](../operate.md)):

| Way          | Its panels                                                                                                                                                 |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Classic      | none beyond the HUD                                                                                                                                        |
| Command desk | the desk (your vessels by exception, standing orders, calm windows to arm a GO, the storm watch) and a storm's logbook after each storm                    |
| Fleet        | rings round the selection and the box being dragged, the command card at the foot with its keys, alerts down the left                                      |
| The Watch    | the planning table in the board's place, a strip of the watch's hours left, the handover report                                                            |
| Operate      | the Control Room in the board's place, the Ops desk on the left (Desk, Health, Stores), the morning plan's card, the season board (S), the report card (R) |

## Windows

- **Every pop-up window moves.** Each has a grip at its top edge; drag it anywhere, double-click the grip to put it
  back. At least 48 px of it stays on screen, and it keeps its place across a close and a reopen
  (src/present/ui/drag.ts). This covers the 3D HUD's cards and pop-ups, the morning plan, the log, the Chart Room's
  card and its "Why?", the sound panel and the menu's farm list. A pack can keep a layout of where the windows open
  (the editor's Look tab writes one).
- **One pop-up at a time;** Esc closes the one open, or the card.
- A **tooltip** follows the pointer over anything with more to say; a **toast** reports what just happened at the
  foot of the screen and fades.
- In some skins a window rises into place as it opens.
- Dragging the camera never selects text or drags an image, and the right button belongs to the game.

## The kit

Every panel is built from a dozen primitives the skin styles: the window (frame, title bar, grip, close), button,
segmented control and tabs, pill, key cap, table, gauge (a value against its limit), card, icon and scrollbar. A
primitive has named states (hover, pressed, on, disabled, warn). Panels hold layout only: no colours, borders, fonts
or ornaments of their own. A mod's panel built from the kit takes every skin without knowing them.

## Icons

Each control's icon is a **slot** named by its role, the same wherever it is drawn: 46 slots
(src/present/theme/icons.ts):

| Group             | Slots                                                                                                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clock and files   | play, pause, saves                                                                                                                                               |
| Ribbon and menus  | settings, sound, help, why, skin, tutorial, copilot, main-menu                                                                                                   |
| Windows and lists | close, remove, fold, unfold, unfold-up, log, back, next, undo, redo                                                                                              |
| Lenses            | lens-sea, lens-under, lens-wake, lens-noise, lens-survey                                                                                                         |
| The tour's voices | voice, voice-off                                                                                                                                                 |
| States            | warn, ok, no                                                                                                                                                     |
| The Drawing Board | tool-select, tool-turbine, tool-row, tool-fill, tool-erase, tool-string, tool-ring, tool-oss, tool-export, tool-giveback, auto, blueprints, fit, clear, check-3d |

Paper draws each as a glyph in the control's own font (⚙, ♪, ✕, ▾) or a small line drawing in the text's colour;
every other skin brings a full set of its own ([skins.md](skins.md)). A mod's tool may name a slot.

## Type

Three font roles, set by the skin: **display** (titles), **body** (text) and **number** (figures). Paper sets titles
and figures in Fraunces, a soft serif, and text in Atkinson Hyperlegible, a face made for legibility. Each skin's faces
are fitted to paper's x-height and line box, so a skin never reflows a panel. The canvases (the Chart Room's chart,
the minimap) draw their labels in the same roles.

## Readability and contrast

Colours are named by role, never by hue, and every skin sets all of them (public/data/skins/paper/skin.json):

| Role           | Tokens                                                                  |
| -------------- | ----------------------------------------------------------------------- |
| Surfaces       | `surface`, `surface-2`, `surface-board`, `surface-hi`, `surface-bright` |
| Inks and lines | `ink`, `ink-2`, `ink-muted`, `sepia`, `line`                            |
| Accents        | `accent`, `accent-2`; `highlight`, `highlight-2` (the action to take)   |
| States         | `good`, `good-2`, `warn`, `bad`, `bad-2`                                |
| Over pictures  | `backdrop`, `on-art`, `on-art-2`                                        |
| Over fills     | `on-fill`                                                               |

- **`--ink` on `--surface`** is the body text everywhere.
- **`--on-fill`** is text on a bright fill (the board's bars and chips, the control that is on, a GO). Every skin keeps
  its fills bright, so `on-fill` is dark in every skin, light or dark.
- **`--on-art`** is text drawn straight on the key art (the menu's title) or over the 3D world, light in every skin;
  over the world it sits on a `backdrop` halo.
- **Contrast** is measured, not guessed: a probe wears every skin on every screen and reads each label against the
  pixels actually behind it, to WCAG AA (4.5:1 for text).
- **Never colour alone.** The board's states are words (CALL, WORK, WAIT, STBY); marginal and no-go are hatched as
  well as coloured; standby is dotted; the lenses and the chart have legends; the advisors' bubbles name what they mean.
- **One meaning per colour.** Sunflower is the action and the call; green, amber and red are good, marginal and bad;
  the chart palette's site and cable colours mean their stage and phase in every view.

## Keys and controls

The pointer: drag to pan, right-drag to orbit, the wheel to zoom; double-click a vessel to follow her; right-click a
site for its job menu (Shift: queue it for the selected vessel). In the fleet, the arrows and the window's edge pan,
since the letters are the command card's. The key map is data, so keys can be remapped (src/shell/input.ts, `KEYMAP`;
src/game/owf/ui/modes.ts, `WAY_KEYS`).

| Key           | 3D world (Construct)                                       | Notes                                                     |
| ------------- | ---------------------------------------------------------- | --------------------------------------------------------- |
| Space         | play or pause                                              | in turn-based play, +1 day                                |
| 1-5, + / −    | speeds                                                     |                                                           |
| T             | real time or turns                                         |                                                           |
| G, W, L       | GO, Wait, Look on the call in focus                        |                                                           |
| V, Shift+V, F | next and previous vessel, follow                           |                                                           |
| U, K, N, Y    | the lenses                                                 |                                                           |
| B             | fold the board (or the Control Room, or the Watch's table) |                                                           |
| I             | tags on the sea                                            |                                                           |
| C             | fold the command desk                                      | Command desk                                              |
| R             | the report card                                            | the campaign's, or the year's                             |
| S             | the season board                                           | Operate                                                   |
| Tab           | the chart                                                  | or zoom far out                                           |
| Home, End     | the farm, the quay                                         |                                                           |
| H             | help                                                       |                                                           |
| M, J          | mute, music                                                | on every screen                                           |
| Ctrl+S        | quick save                                                 |                                                           |
| Esc           | close                                                      |                                                           |
| Shift+E       | the editor                                                 | [technical/architecture.md](../technical/architecture.md) |
| Shift+M       | the mod manager                                            |                                                           |

The fleet adds its own: click, Shift-click, Ctrl+drag a box, Ctrl-click her class; Ctrl+1-9 to set a group, 1-9 to
recall it (twice: look); G, W, S hold, R port, E release, A auto; I and O for the storm call; comma for the newest
alert, full stop for the next call. The Watch plans with the mouse and signs with Enter; the morning plan signs with
Enter.

**The Chart Room** (its help card lists them): Select Q, Turbine T, Row R, Fill F, Erase E, String S, Ring G,
Substation O, Export X, Give back B; Enter lays a string or the export; Delete or Backspace removes the selected
turbine or string; Ctrl+Z undo, Ctrl+Y redo; 1-9 the lenses; N the next month; Esc drops a half-laid string or closes
the card; M and J. The tour: → or Enter next, ← back, Esc ends it.

Related: [art-direction.md](art-direction.md) · [skins.md](skins.md) · [audio.md](audio.md) ·
[onboarding.md](../onboarding.md) · [systems/feedback.md](../systems/feedback.md)
