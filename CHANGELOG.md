# Changelog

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
