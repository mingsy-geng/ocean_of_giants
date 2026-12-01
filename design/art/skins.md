# Skins

A skin is the look of the whole interface: its frames, colours, type, controls, scrollbars, icons and the charts'
palette. The game ships six. A skin keeps the layout, the words, the numbers, the portraits and the 3D world exactly
as they are; the world's own look is the art style ([art-direction.md](art-direction.md)), a separate setting. What the
panels hold is [interface.md](interface.md).

**Why skins:** long sessions want a dark screen in the evening; some players want a board game, some a ship's bridge,
some an engineer's desk. A skin changes taste and comfort, never the game: switching one changes no state and no
result.

## The six

In the order the choosers show them (src/present/theme/skin.ts, `SKINS`); colours from each skin's
`public/data/skins/<id>/skin.json`.

| Skin                | The idea                             | Panels                  | Ink                       | The action (highlight)  | Titles and numbers / text                                        | Corners, border            |
| ------------------- | ------------------------------------ | ----------------------- | ------------------------- | ----------------------- | ---------------------------------------------------------------- | -------------------------- |
| **Paper** (default) | a board game's cream cards           | parchment `#f4e9d8`     | navy `#1c2b3a`            | sunflower `#f5c542`     | Fraunces / Atkinson Hyperlegible                                 | 12 px, 2 px                |
| **Night Watch**     | a chart table by night               | ink-blue `#141c26`      | lamplit cream `#e8dcc0`   | lamp amber `#e0a84a`    | Cormorant Garamond / Night Watch Sans                            | 3 px, 1 px                 |
| **Bridge Glass**    | a ship's bridge and ECDIS console    | frosted slate `#1d2e35` | pale display `#e5f2f3`    | signal orange `#ff9f43` | Oxanium / Exo 2                                                  | 6 px, 1 px                 |
| **Blueprint**       | the engineer's drafting table        | cyanotype `#1b4d8c`     | white line work `#f2f7ff` | `#ffd166`               | Saira / Archivo                                                  | 5 px, 1.5 px               |
| **Logbook**         | the developer's field notebook       | ruled page `#f5eedc`    | ink `#2a2a36`             | highlighter `#f3cb4d`   | Caveat (titles), Courier Prime (numbers) / Atkinson Hyperlegible | 3 px, 1.5 px               |
| **Instrument**      | the control desk of the farm, at sea | deep sea-ink `#16232a`  | cream `#f4ead6`           | sunflower `#f5c542`     | Fraunces, softened / Barlow                                      | 12 px (frames 14 px), 1 px |

**Paper.** Cream parchment panels with a soft radial light, thick navy outlines with rounded corners and a dark lip
along the foot, as if each panel were a card on the table. Teal for accents, sunflower pills for what to act on. Its
icons are glyphs in the control's own font or small line drawings. Every other skin starts from it (`extends: paper`).

**Night Watch.** A dark chart table: ink-blue and charcoal panels, a hairline brass frame with a bracket at each
corner, the control that is on lit by lamplight (an amber fill with a soft glow), amber and teal data on a night chart.
Scrollbars are a hairline brass rail in a sunk channel with a brass-edged slider and a grip of three lines. Titles and
figures in Cormorant Garamond with lining figures; text in a sans for small sizes. Its icons are a ship's instruments in
brass hairlines: a wheel for settings, a bell for sound, the ship's log for saves, an anchor for the underwater lens.

**Bridge Glass.** Frosted slate-glass panes over the view (the world shows blurred behind them), cut at the top-left
and bottom-right corners and lit along the top edge; the window that is open is lit all round. Flat, edged console
keys joined into segmented bars, the one that is on in signal orange; checkboxes are toggles whose track lights teal.
Oxanium, squared and chamfered with figures all one width, for titles and numbers; Exo 2 for text. The chart is an
ECDIS chart by night; the icons are bold, squared console glyphs.

**Blueprint.** Every panel a drawing sheet: a white rule with a fainter rule outside it, on a faint drafting grid
(16 px, with a heavier line every 80 px). Dividers are dimension lines with a tick across each end, and the open window
carries its dimension along its foot. Buttons are outlined rectangles that fill white when on; warnings in safety
orange; the scrollbar a scale rule with a tick every 8 px. Saira for titles and numbers, Archivo for text. The chart is
a blueprint; the icons are fine drafting strokes with their construction marks.

**Logbook.** Ruled pages with a red margin and a watercolour bloom in a corner, framed in ink; the tall pages punched
for the rings; the open window taped down at two corners, the Chart Room's card an index card with a paper clip; the
control that is on swiped with the highlighter; the scrollbar a pencil in a ruled groove, eraser at one end and the
sharpened point at the other. Caveat, a hand, for titles; Courier Prime, a typewriter, for numbers; paper's Atkinson
for text. The chart is an inked sea chart in a teal wash; the icons are inked doodles with a hand's wobble.

**Instrument.** Deep sea-ink panels with a faint sailcloth weave and a bolt in each corner, like a turbine's flanged
plates; a soft teal rim; cream ink. Their lightness sits near the sea at night, so the farm stays the brightest thing on
screen. It has rules of its own:

- **The sun is only for the action to take**, and that action is the one chunky key, raised on a dark edge, lifting
  under the pointer and sinking when pressed. What is _selected_ (a room, a tool, a lens, a speed, a scale) takes a teal
  underline instead, so "where I am" and "what to do next" never share a colour.
- **Three weights of control:** the action (raised, sunflower), the control (a small key on a dark edge), the utility
  (bare text until hovered).
- **Standing orders are rows** with a chevron, not buttons: they are settings.
- **Things move:** a window rises into place as it opens; gauges are lit tanks; keys named in text are keycaps.
- **Type:** paper's Fraunces softened for titles; Barlow, a signage face, for text and numbers, tabular with a plain zero.
- **Icons:** the ones that carry a meaning (the clock, saves, settings, sound, help, why, the lenses, warn, ok, no, the
  voices, the skin, the tour) painted in the skin's colours with a dark outline; the utilities (close, fold, undo, the
  Drawing Board's tools) a chunky stroke tinted with the control's colour. Yellow stays off the icons, so it still
  means "act".

Against Paper, Instrument lifts muted text from 4.47:1 to 6.66:1 against its panel, and the action from 1.35:1 to
9.9:1 (computed from the two skins' `ink-muted`, `highlight` and `surface`).

Body text (`ink` on `surface`) in every skin: Paper 12.0:1, Night Watch 12.6:1, Bridge Glass 12.3:1, Blueprint 7.9:1,
Logbook 12.2:1, Instrument 13.5:1.

## Choosing one

- **Where:** the main menu's foot (_Skin: \<name\>_), the Chart Room's top bar (_Skin_) and the 3D game's Settings
  (the _Skin_ row), each a row of six buttons with the worn one marked; or `?skin=<id>` on the address.
- **What follows:** every panel, the Chart Room's chart, the minimap and the 3D chart redraw at once; every icon on the
  page swaps together; the skin's fonts load and the canvases redraw again when they arrive.
- **Kept with the player, not the game:** the choice is remembered in the player's settings in this browser and
  covers every screen. Loading a save never changes it.
- **Fixed by an experience:** a kiosk or demo may name its skin.
- **Safe:** a skin that will not load leaves the player in Paper, and is forgotten.

## How a skin is made

A skin is a data pack (`kind: skin`), safe to share: no code. Its folder holds a manifest, a skin file, an optional
stylesheet, its fonts and its icons (src/present/theme/skin.ts, `SkinFile`).

| Part           | What it is                                                                                                                                                                         |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `extends`      | the skin whose values come first (all six extend Paper), so a skin sets only what differs                                                                                          |
| `tokens`       | the values by role, set on the page as CSS custom properties ([interface.md](interface.md) lists the roles)                                                                        |
| `styles`       | a stylesheet scoped to `.skin-<id>`: shapes, lines and ornaments the tokens can't say                                                                                              |
| `assets.fonts` | each font file with its face: the family, weight, style, and the size and metric overrides that fit it to Paper's x-height and line box, so no panel reflows                       |
| `icons`        | a picture for any of the 46 icon slots, an SVG in the skin's folder, tinted with the control's colour (following hover, on, disabled) or, with `"tint": false`, in its own colours |

**The tokens**, by family:

| Family                | What it sets                                                                                                                                                                                                                                                                                                                       |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Role colours          | surfaces, inks, line, accents, highlight, good, warn, bad, backdrop, `on-art`, `on-fill`                                                                                                                                                                                                                                           |
| Fonts                 | `font-display`, `font-body`, `font-number`                                                                                                                                                                                                                                                                                         |
| Shapes                | `radius`, `border`; the frame's background, border, radius and shadow (`frame-*`); the button's (`button-*`, with its pressed and on states); the scrollbar's (`scroll-*`)                                                                                                                                                         |
| The chart palette     | the sites by stage (`site-*`), the cables by phase (`cable-*`), a running turbine's green by output (`run-lo`, `run-hi`)                                                                                                                                                                                                           |
| Paper's other colours | about 120 more by value (`x-rrggbb`): the lens keys, the board's washes, the chart's sea and land. Each dark skin remaps them by one rule (Night Watch: light papers become the night's panels, dark inks its lamplit text, the colours between keep their hue a little brighter); Logbook keeps Paper's, a touch warmer and bluer |

**Ornaments** (Night Watch's brackets, Instrument's bolts, Blueprint's grid and dimension ticks, Logbook's tape, ring
holes and paper clip, Bridge Glass's chamfers) are layers of the frame's background, so a skin never takes a panel's
own drawing space.

**The rules a skin keeps** (tests/unit/present/skins.test.ts and the contrast probe):

- No colour and no font family is written in any panel, the kit or the canvases: they come from the skin.
- Each shipped skin names a value for every colour Paper has.
- A skin's stylesheet styles only under its own class (`.skin-<id>`), and styles the kit's primitives, their slots and
  states, so a mod's panel built from the kit takes it too.
- Every skin keeps its fills bright, so `on-fill` text stays dark; text on art stays light.
- The contrast probe wears every skin on every screen and reads each label against the pixels behind it, to WCAG AA.

## Skins from mods

- **A mod can be a skin.** A pack of `kind: skin` in the mods folder, worn with `?skin=mod:<id>` (or named by an
  experience). It may extend any shipped skin and bring its own fonts and icons, under the same schema and checks.
- **A theme over the skin.** Any pack may carry a `theme`: token values laid over whichever skin is worn (the example
  mod's lamplit chart room). Unloading the pack gives the skin's values back.
- **The Look tab** of the in-game editor edits the worn skin's tokens live, as the workspace pack's theme, and keeps
  where the windows open; exported, it is a mod ([technical/architecture.md](../technical/architecture.md)).
- **A template:** `skin` is one of the module templates; an agent can draft one (scaffold, set its tokens, wear it with
  `ui.skin`, screenshot each screen) through the game's agent protocol.

The guides are [../../docs/MODDING.md](../../docs/MODDING.md) and [../../docs/EXTENDING.md](../../docs/EXTENDING.md).

Related: [interface.md](interface.md) · [art-direction.md](art-direction.md)
