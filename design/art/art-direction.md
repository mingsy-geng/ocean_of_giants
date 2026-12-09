# Art direction

Ocean of Giants looks like **a living tabletop diorama of the sea**: chunky, readable, toy-like shapes with soft light
and a warm palette, built on the true silhouettes of real turbines, foundations and vessels. The weather paints the
mood. Three kinds of picture make up the game: the 3D world (Construct, Operate and the 3D check of a design), the
charts (the Chart Room's, and the 3D world zoomed far out), and the faces (the captains and the advisors). The
interface around them is [interface.md](interface.md); its look is the player's choice of [skin](skins.md), which never
touches the world.

## Pillars

1. **Readable first.** Silhouettes and colour-coding read at a glance at any zoom. Where truth would vanish (a 20 cm
   cable, a porpoise 3 km away), the game draws it larger and says so here.
2. **Toy-scale honesty.** The turbines are giants at true size; the distances between things are compressed so a farm
   reads as a cluster and the port fits on the same map. The simulation always works in real metres.
3. **Weather is mood.** Golden hours, cloud shadows, rain, haze, moonlight and storm light give each day its feel, and
   each of them is also information: a dull sea under cloud, whitecaps in a blow.
4. **Authentic silhouettes.** Every vessel, foundation and crane is the real type, recognisable to someone from the
   industry ([appendices/construction-sequence.md](../appendices/construction-sequence.md)).
5. **Warmth in people.** Captains and advisors are friendly caricatures, never grotesque.

## Scale: what is true and what is drawn larger

The diorama keeps the objects true and compresses the gaps (public/data/core/ballpark.json, `farm` and `campaign`).

| Thing                                          | In the simulation                 | As drawn                                                                                           |
| ---------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------- |
| Turbine spacing                                | 1,900 m (7 to 10 rotor diameters) | 420 m, about 1.75 rotor diameters, as in the key art                                               |
| Farm to the marshalling quay                   | 60 km                             | 16 km; sailing and lay times use the drawn distance × 4                                            |
| Turbines, foundations, vessels, pylons         | true size                         | true size                                                                                          |
| Cottages and the towns' roads                  | true size                         | 1.8×; a 5 m street is drawn 9 m                                                                    |
| Marine animals                                 | true size                         | true size close up, enlarged as the camera pulls back so each stays a few pixels long              |
| Seabed plants                                  | true size                         | at least about 30-46 px tall, up to 6× true size, never taller than 85% of the water they stand in |
| The trencher, the fall pipe's ROV and its rock | true size                         | 2×                                                                                                 |
| An anchor, its day-shape ball and anchor light | true size                         | 3×                                                                                                 |
| Bubble-curtain bubbles                         | centimetres, rising about 0.3 m/s | 1 m clusters rising about 2.5 m/s                                                                  |
| Cables, power lines, anchor chains             | 0.2 m and less                    | a few pixels wide at any zoom, like lines on a chart                                               |
| Lamps at night                                 | points                            | glow sprites of a fixed size on screen                                                             |

The wake lens draws wakes at their true angle and width over the drawn farm, so they look slim beside the rotors; a
short rotor-wide "near wake" joins each rotor to its true wake. The turbines nearest the view also trail their wakes
in 3D: a loop of tracer particles that a lattice Boltzmann simulation of one rotor released from its blades, drawn as
Gaussian splats, the tip vortices leaving the blades as a helix of white tubes that turns with the rotor and rolls up
into mist downstream. A wake that reaches a rotor downstream is taken in by it, and a turbine standing in another's
wake trails a second film, of a rotor behind another, whose wake is more turbulent and mixes out sooner. Each turbine
model has its own films (and the Harmony farm's 18 MW on its taller hub its own), simulated in a stable marine boundary layer (shear, veer and buoyancy), so the far wake
flattens and spreads sideways as in the Horns Rev photographs. Shift+K switches them to the flow style, Lissaman's
picture of a wake: coloured by how much it slows the wind, with its velocity profiles drawn at each diameter. The
Wakes panel sets their colours and opacity. Without the lens, the weather shows the wakes it condenses, white as in
the photographs and only as strong as the moisture makes them: the tip vortices' helix first, then the whole wake
as a low mist trailing downwind; on most days, none.

## The shading: three art styles

Every surface in the world shares one toon shading model. The light reaching a surface (the sun with its cast
shadows, plus the sky) becomes a value; the style's tone ramp turns that value into warm cream in the sun and cool grey
in the shade, applied to the surface's own colour; the shade takes some of the hue of the light that reached it (the
sky's cyan above, the sea's teal below). Corners darken in two steps toward the shade tone (a contact shade), then each
style inks and finishes the frame its own way. The tones below are ratios against a white turbine, so a yellow
transition piece or an orange hull gets the same warm-light, cool-shade treatment (src/present/render/npr/materials.ts,
`STYLES`; src/present/render/pipeline.ts).

|                           | Tone ramp (shade to light)                                   | Extras                                                                                | Ink                                                                                                                                                                                           | Finish                                                                                                                                               |
| ------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A · pixel**             | three hard bands: `#848C93`, `#C2C6CA`, `#EDEFEF`            | a 1-pixel checker nudge at band edges                                                 | whole pixels, 2 px on the shadow side                                                                                                                                                         | rendered at half resolution (one art pixel per 2×2 screen pixels) and quantised to a fixed palette of the key art's teals, whites, greys and accents |
| **B · diorama** (default) | four eased tones: `#8F969E`, `#B7BCC0`, `#E2D5C6`, `#F7E3C9` | the shade tinted by the sky; a sky-coloured bounce rim away from the sun; a sun sheen | navy `#1C2B3A` in shadow to slate in the light, heavier in shadow and close to the camera, contours over creases, growing outward so they never eat into a shape, fading out over the far sea | a tilt-shift blur: the miniature look                                                                                                                |
| **C · painterly**         | three eased golden tones: `#7A6448`, `#BFA67C`, `#F7E6BA`    | brush-stroke noise before the ramp; darker paint toward silhouettes                   | soft brown `#4A4038`, lost in the light, found in shadow, one-sided and thin                                                                                                                  | an anisotropic Kuwahara filter (shading turns into brush strokes that follow edges) and paper grain                                                  |

- Style B is the game's look. A and C are chosen in Settings (the three buttons under **Art style**) or with `?style=`
  on the address. The style is a setting of the view: it changes nothing in the game.
- Each style has its own noon sky. Golden hour and moonlight tint the whole ramp, so the time of day reads in every
  style.
- The sea, the seabed, the animals, the plants and the chart all go through the same shading, so a style holds
  everywhere.

## Palette

| Role                         | Colours                                                                                                                                                                                  |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The sea                      | teals: deep `#0F6A76`, shallow `#2B9C9C` (src/present/render/views/sea.ts)                                                                                                               |
| Turbines                     | white towers and blades; the transition piece sunflower yellow `#F7C548`; the monopile rust brown-red `#8A3B22` (primer and mill scale) on the quay, on deck, on the hook and in the sea |
| Vessels and things to act on | safety orange and sunflower                                                                                                                                                              |
| Towns                        | whitewash and pastels (mint, blush, sky, butter, lilac); doors teal, navy, red, mustard and green; slate roofs with teal and terracotta accents                                          |
| Lines                        | navy ink                                                                                                                                                                                 |
| Meaning                      | harmony green and alert red are kept for meaning in the interface and the lenses                                                                                                         |

The construction state on the sea and on the charts uses the skin's chart palette (paper's values from
public/data/skins/paper/skin.json):

| Sites by stage                                                                                                              | Cables by phase                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| planned `#a9d6cf` · pile in `#b0552f` · TP on `#f5b13d` · turbine going up `#f26b21` · installed `#d9e4e6` · live `#eef6f3` | planned cream `#f4e9d8` · laid, exposed orange `#f26b21` · buried dark teal `#0b4a56` · live gold `#ffc94a` · damaged red `#d7262b` |

## The sea

The sea is a flat plane whose whole look is shading: at diorama distance, true-scale waves would be smaller than a
pixel.

- **Waves** are per-pixel normals whose steepness follows the significant wave height; the shortest waves drop out with
  distance so the far sea never aliases into stripes. Whitecaps appear above about 6 m/s of wind.
- **Reflection:** a calm sea mirrors the turbines, as in the key art; a rough one breaks the mirror up.
- **Foam** rings each foundation and trails each ship's wake; a bubble curtain boils in a ring round a pile being
  driven.
- **Clouds' shadows** drift with the wind: under them the sea goes dull and loses its glitter, and the seabed's
  caustics go out. Sunny spells in fair weather, most of the sky in a blow, near-total and darker in a storm, none at
  night.
- **The shore:** the tide moves the land, not the sea. A sand slope runs out from the beaches (none at the quay, which
  is a wall); dry sand above the last high water, a strand line of weed, damp sand darkening toward the water. Surf
  crests run in through a breaker zone that widens with the sea, white water spreads behind each, and each wave runs up
  the sand as a thin sheet with a lace of foam, then drains back leaving it glistening.
- **Under the surface:** large animals show as dark, soft shapes, and their splashes as bursts and spreading rings.
- **On the water:** the reference farm stands on a hex grid, each cell tinted by its stage; a farm the player drew
  stands where it was drawn, a ring tinted by stage round each turbine. Round a pile being driven, the porpoises'
  disturbance zone and the observers' 500 m zone are dashed rings.

## Light, weather and night

- **The sun** follows the hour: golden hour warms the sky's horizon and the light; at night the light turns to a flat
  moonlight, kept readable. Fog thickens toward the horizon.
- **Rain** comes as slanting streaks in a strong breeze and above, thicker with the storm, and it thickens the haze and
  dims the light a little.
- **At night** every window glows warm. A working vessel is an island of white floodlight: masts along her working
  deck, her deck a bright slab, light spilling on the sea. Every vessel shows her navigation lights, and at work the
  red-white-red of a vessel restricted in her ability to manoeuvre; one at anchor shows her anchor light (by day, the
  black ball). The foundations' yellow marine lights flash in unison across the farm. The island's lighthouse turns its
  beam.

## The world's places

- **The farm:** 12, 15 and 18 MW turbines. Each nacelle yaws into the wind on its own drive and each rotor turns at its
  own inflow's speed, so a turbine in a wake visibly turns slower. A monopile runs into the seabed with a rock scour
  apron round it; once its transition piece is on, a J-tube for each cable runs down the pile and the cable leaves in
  its protection toward its neighbour.
- **The substations:** the offshore substation and the reactive compensation station stand on jackets with pin piles,
  their topsides lit at night once standing.
- **The fleet:** the jack-up installation vessels, the heavy-lift crane vessel and its jacket barge under tow, the
  monopile vessel, the cable layers, the trencher's support ship, the fall-pipe vessel, the survey vessel, the anchor
  handler, the service operation vessel with its walk-to-work gangway, the crew boats. They roll and pitch with the
  sea; jack-ups stand on their legs; cranes slew, luff and hoist one joint after another, the load hanging plumb, blades
  going into the hub root first along their own axis. At the quay each pile, tower, nacelle and blade rides a
  transporter to the edge and is lifted from there, and the quay's stock changes item by item.
- **The land:** a mainland coast with the marshalling port (a long quay, cranes, the laydown yard, breakwaters), the
  landfall where the export cable comes ashore (the joint bay, the drilling rig and its ducts, the pull-in winch), and
  behind them the grid: the onshore cable's reinstated strip across the fields, the farm's onshore substation, and
  lattice pylons striding over the hills.
- **The towns** are Cornish harbour towns painted with the warmth of a Studio Ghibli seaside: net lofts, shops with
  striped awnings and the inn along the waterfront, beach huts on the sand, terraces and cottages in rows stepping up
  hedged hills, chapels and villas higher, the church above the town, engine houses on the tops; every house its own
  pastel. Roads join every door.
- **The island:** a sand ring, a green hill, a village climbing from its harbour to the church, and a striped
  lighthouse with the keepers' cottages.

## Lenses in the 3D world

A lens turns the view into a reading of one system. They combine (underwater with noise, for one); a legend above the
board says what each colour and ring means. Keys: U, K, N, Y; the sea (every lens off) from the chart panel.

| Lens               | What it shows, and how it looks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Sea**            | the plain view: the sea, the work, the tags                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Underwater** (U) | everything above the surface cut away, each hull capped at the waterline as a solid section. The water absorbs red first and keeps blue longest, so the shallows read turquoise and the deep blue (clearer and bluer than the real sea, after Dave the Diver's look). Light shafts slant down along the refracted sun and stay put as the view pans; the frame's edges fall into deep blue; caustics play over shallow, sunny seabed. The seabed shows its true shape, sand waves and sediments where surveyed, and the chart's smooth depths under a dark hatched fog elsewhere. Cables lie on it: orange where laid and exposed, a dashed trench line where buried, gold dashes running toward shore when live. Habitats grow where they would: eelgrass on sand near the shore, kelp on rock, and on every foundation the mussel belt, a turf of hydroids, then anemones and dead man's fingers down over the scour rock; kelp and the growth bands are meshes, meadows and anemones pixel-art sprites, all swaying with the swell and leaning with the tide. The survey vessel shows her multibeam fan |
| **Wake** (K)       | a sheet at hub height coloured by the wind's speed deficit behind each operating rotor, from clear through pale teal to night blue; streaks drift downwind at the local speed, so waked air visibly lags. The four turbines nearest the view trail their wakes in 3D, Gaussian splats of a simulated rotor's tip vortices and mist, turning with the blades                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Noise** (N)      | the bubble curtain's rings, the observers' 500 m zone (cream, dashed) while they watch, the porpoises' disturbance zone (orange, dashed) shrinking with the curtain, each hammer strike as a ring running out over the seabed and cut down where it crosses the curtain, and animal groups fleeing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Survey** (Y)     | surveyed seabed in teal, the rest under the chart's fog; Ctrl+drag a box on the sea to send the survey vessel there                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Marine life is twelve species built as low-poly lofted bodies with per-vertex colour (a dark back over a pale belly,
an orca's eye patch, a humpback's white flippers, a mackerel's bars), on the same toon material as everything else.
Whales and dolphins swim with up-and-down flukes, fish and seals side to side, jellyfish pulse. They turn and leap at
their own species' pace whatever the game's speed: a humpback breaches at most every 45 s.

## The charts

- **The 3D chart:** zoomed out past 9 km, the diorama becomes a north-up isometric hex map in the manner of
  Civilization (an orthographic view about 41° down; src/present/render/camera.ts). Tiles stand at terrain height (sea
  shaded by depth, beach, grass, hills, forest, towns, the port); oversized tokens copy the world (turbines by stage,
  every vessel and the barge tow, the substations as built, the quay's stock); cables by phase; the selected vessel
  ringed, with yellow dashes marching along her route to a ring where she is bound. It is lit by the hour and the
  weather like the 3D view (dawn, dusk, a moonlit night kept readable, cloud shadows, a dark broken sky in a storm) and
  drawn through the same art style. Wheel back in or double-click to drop into the sea there.
- **The Chart Room's chart:** a top-down sea chart in the interface's cream and navy: the land beyond the coast line,
  faint depth contours, the charted marks (the shipping lane, the reef, the wreck, the radar), unsurveyed water under
  a grey hatched fog, a compass rose. Its nine lenses lay SimCity-style data maps over it (wind and wakes, ground,
  depth, birds, sea life, fishing, shipping and radar, the view from shore, cable risk), and the player's design is
  drawn on it ([develop.md](../develop.md)).
- **The minimap** (the chart panel, bottom right of the 3D screen) is a nautical chart: buff land, pale sea, an ink
  coast, the farm's cells by stage, cables, vessels in play as dots and the view as a box.

Both charts and the minimap take their colours from the worn skin's chart palette, and redraw when it changes
([skins.md](skins.md)).

## Portraits and advisors

- **The captains:** sixteen masters, skippers and the landfall foreman, one per vessel or crew, each a friendly
  caricature in bold dark outline and flat colour with soft shading: Vos's silver braid and gold-braided cap, Kovač's
  moustache and pushed-back hard hat, MacLeod's red curls and mud-spattered overalls. On the unit card the portrait
  stands in a **wheelhouse window** in a brass rim: the horizon rolls with the ship, the sky follows the hour and the
  weather, wave glints drift past, stars come out at night. An orange on-air light shows who is speaking. The captain
  is a still.
- **The advisors:** twelve faces round the table in the same style (public/data/core/develop.json, `faces`): the CFO,
  the Chief Engineer, the Head of Consents, the Head of Operations, the bank, the minister, the rival's CEO, the fisher
  captain, the mayor of St Ives, the marine biologist, the harbour master and the grid operator. They speak in the
  Chart Room's cards and thought bubbles, in the copilot, in the 3D world's notices and in the tour.
- **The menu's art:** the title sits over the key art (a jack-up setting a blade among white turbines, a crew boat
  at speed, dolphins, the island and its lighthouse); each phase card has its own illustrated cutaway or scene. The
  tour illustrates its steps with the same art.

Related: [interface.md](interface.md) · [skins.md](skins.md) · [audio.md](audio.md) ·
[systems/sea-and-weather.md](../systems/sea-and-weather.md) · [construct.md](../construct.md)
