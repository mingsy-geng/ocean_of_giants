# Changelog

## 1.1.1

Every standing turbine's wake under the wake lens, a stopped rotor's wake of its own, and a turbine's SCADA reading
when it is clicked.

- **Every turbine's wake under the wake lens (K).** The lens draws the 3D wake of every turbine standing in the farm,
  not the few nearest the view (each is culled off screen); the weather's visible wakes stay with the nearest few.
- **A stopped rotor's wake.** A turbine that is not turning - tripped, down for a fault, stopped for the price, a
  migration night or a team's work, parked out of its wind range, or up and waiting to be commissioned - trails a
  wake of its own: the wind streaming past its still, feathered blades, from a new lattice Boltzmann simulation of
  each turbine model with its rotor held still and its blades pitched to feather (a thrust coefficient of about
  0.001: the air goes on almost as it came), drawn as a streak from each still blade's tip, swaying in the turbulence
  as it goes downwind. It streams at the wind's speed at the hub and is turned to where the blades stopped.
- **Click a turbine for its SCADA reading.** A card where a vessel's goes: its state and why (running, idling under
  cut-in, parked over cut-out or for the price, tripped, down and what is being done, stopped for a team), its power
  against its rating, the wind at its hub against the free stream (what the wakes upwind take), the rotor's speed,
  the blades' pitch, its thrust, its yaw against the wind, its turbulence and its alarms (a fault, a warned part, a
  derate, a team on it). Under the wake lens the selected turbine's wake is drawn alone; Esc or a click on open water
  lets it go. Agents read the same with the `scada` query, and `ui.pick` takes a turbine's site id.
- **The 2D wake field at hub height is off by default.** The Wakes panel (Settings > Wakes…) has a box to show it
  under the 3D wakes again; the lens's legend follows.

## 1.1.0

Turbine wakes in 3D, from a lattice Boltzmann simulation of each turbine model, and the wakes the weather makes visible.

- **Wakes in 3D under the wake lens (K).** The turbines nearest the view trail their wakes as Gaussian splats: a loop
  of tracer particles that a lattice Boltzmann simulation released from the rotor's blades (LatticeBoltzmann.jl, an
  actuator-line LES of two rotors in a row, the farm's 1900 m apart, over the sea). The tip vortices leave the blades
  as a helix that turns with the rotor, roll up and break into turbulent mist. Each turbine model (12, 15 and 18 MW)
  has its own films, simulated at its own proportions in a stable marine boundary layer - warm air over a cold sea,
  the weather of the Horns Rev fog photographs - with wind shear, veer and buoyancy, so the far wake stays long and
  spreads sideways rather than up. A wake that reaches a rotor downstream is taken in by it, and a turbine in
  another's wake trails the second rotor's film, whose helix breaks up within a few turns. The Harmony farm's
  Tempest 18-260 has films of its own, simulated on its 180 m hub at its 2.1 km spacing (8.2 D: the rotor in its
  wake sees 0.76 of the wind and makes 0.51 of the power, against 0.72 and 0.48 at the catalogue 18 MW's 7.3 D);
  a farm takes its model's films at the nearest hub height.
- **Two styles for the 3D wakes (Shift+K, or the Wakes panel):** smoke, as condensation shows a wake, and flow, as
  Lissaman's wake model draws one - the wake coloured by how much it slows the wind (a dark core behind the rotor
  narrowing as the mixing layer grows in from the tips and out into the air it entrains), with the time-averaged
  velocity profiles at each diameter downwind drawn over the nearest wake. The films load the first time a wake is
  drawn (about 9 MB for the farm's model).
- **The Wakes panel (Settings > Wakes…):** the lens's style, the smoke's colour (or the flow style's two), and the
  opacity; each change shows at once and is kept between games.
- **Wakes the weather makes visible.** Without the lens, when moist air lifted off a colder sea condenses in a
  turbine's wake (warm, humid, stable air in moderate winds, as in the Horns Rev photographs), the wake shows white:
  the tip vortices first (the low pressure in their cores condenses them from about 93% humidity), the whole wake when
  the cloud base of air lifted off the sea drops under the hub. The weather has no humidity of its own, so the air's
  humidity and its excess over the sea come from the season (stable in spring and early summer) and a slow drift of
  their own from the seed, with the wind, the rain and the hour acting on them: about one hour in thirty shows a
  wake's mist over a year, one in eleven in June, rarely in winter. The panel reads the air now and says why no wake
  shows (too dry, unstable, rain, wind). On by default; off, or as strong as you like, in the panel.
- **Each download can be checked:** the desktop builds are attested to the GitHub Actions run that built them from
  the release's tag: `gh attestation verify FILE --repo mingsy-geng/ocean_of_giants` (the README's
  [Checking a download](README.md#checking-a-download)). They are not code-signed yet.

## 1.0.4

The marshalling quay laid out for its transporters, and the chart readable in the dark skins.

- **The quay's loadouts drive round what is on the quay.** A turbine set's parts no longer slide through the stock
  between them and the vessel: the SPMTs drive each one along a route of straight legs, out of the stock to the
  load-out lane and along it to the crane, its whole footprint kept clear of every stored part, crane and building.
  Anvil's piles and the piles Carrier rolls ashore follow routes too, and Carrier lands the pile nearest the quay
  first.
- **The yard is laid out to be driven:** a clear load-out lane along the quay's edge; behind it each set's three
  blades in one stacking rack, towers on stands, nacelles on transport frames, then the monopiles on saddles, every
  block filling from the back and emptying from the front. The stock is the build pack's own turbine parts. A set's
  blade rack drives to the quay's edge whole and Sea Giant lifts the blades off it, the top one first. The crawler
  cranes are parked behind the stock and the harbour crane stands clear of the barge's roll-off.
- **The chart in the dark skins:** night-watch, blueprint, bridge-glass and instrument tell the sea's depths and
  the land's kinds apart. The hex grid shows or hides (the Chart panel's Grid button, or X), and the chart's legend
  stands beside the Command desk instead of over it. Sites keep their colours after a skin change.

## 1.0.3

Fixes from playtests of construction, a bug report on the map editor, and four rounds of agents playing, editing and
extending the game over its MCP server.

- **The option on the seabed runs ten years**, as a Round 4 lease does: no FID by then and the seabed goes back. The CFO
  warns two years and one year ahead, and the head bar says when the option ends.
- **The Chart Room** holds its rules: a partner only when the board asks for one, a CfD strike over the ceiling
  refused (it was cut to the ceiling), the lidar's news giving its own reading (it gave the wind's true error), a
  package let go saying its deposit is forfeit, a watched index saying which way it went. The tour's offer goes once
  the game is under way.
- **Construction:** Shire tows the barge in on a short line; Sounder keeps 500 m clear of works under way; the jacket
  barge stays in harbour through a storm; a campaign that never finished (a barge sent home twice) finishes. An
  unanswered storm call no longer stops every later storm being called: the call goes as it stands when the storm
  comes.
- **In 3D:** Beacon's gangway lands on the platform, the cable being laid touches down on the seabed, Atlas works the
  right sleeve, Anvil's pile clears her deck, crew boats come alongside rather than circling, and hulls keep clear of
  the breakwater's head.
- **The map editor** refuses an edit the game can't sail (a cell of no size, bounds inside out, a berth a vessel is
  named to) before it changes anything; the selection, the gizmos, undo and redo, and its tabs behave.
- **One bad frame can't hang the page**: the page's frame loop runs on past an error that used to leave it on its
  loading screen.
- **For agents:** refusals name the field, the id and the values meant; a Chart Room turn is a board meeting and says
  what it ran; each clock refuses the other phase's units; modules carry into a new session; `module.check` keeps no
  memory per check (a long-lived server ran out after about a dozen); `session.snapshot` gives a digest or one part;
  every command and query is documented.

## 1.0.2

- **Instrument** is the default skin: a player who never chose one wears it (Paper and the others are in the skin
  chooser, as before).
- In construction, the monopile Anvil upends (and her crane's hook on it) stays with Anvil: it was drawn at the
  substation, where Atlas works on its jacket and topside.

## 1.0.1

- **Full screen** in the desktop builds: F11 on every page, a button on the main menu and a box in the 3D game's
  settings put the window over the whole screen, with no title bar or taskbar (Maximize kept both). In a browser, the
  button and the box use the page's full screen, and F11 stays the browser's.

## 1.0.0

The first release: an offshore wind farm from the seabed to its first years of power.

- **Develop** in the Chart Room: win the lease, survey the site, draw the farm, take it through consent, win a CfD or
  sign a PPA, procure the packages and reach the final investment decision; an optional copilot that proposes each
  decision against the targets you set and shows you how it is done.
- **Construct** the farm in 3D: vessels, weather windows, the consent's rules and storms, in four ways to play.
- **Operate** it for a year, a summer campaign or a first winter: the morning plan, the Control Room, the Ops Desk,
  faults, wear, crises and the report card.
- Six interface skins, a stakeholder setting, pre-designed farms, saves.
- A platform underneath: content packs and mods loaded live, in-game editors, an agent protocol with an MCP server,
  experiences (a guided demo, a sandbox, headless studies), and desktop builds for Windows, macOS and Linux.
