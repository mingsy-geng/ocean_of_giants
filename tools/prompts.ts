// The MCP server's prompts (docs/architecture.md section 10.4): task templates an agent starts from.
// Each says what to read first, which calls do the work, and how to check it.
import { isString, type Json, type JsonObject } from '../src/kernel/json.ts';

/** A prompt: its name, what it is for, its arguments, and its text from them. */
export interface Prompt {
  name: string;
  title: string;
  description: string;
  arguments: { name: string; description: string }[];
  text: (args: Args) => string;
}

/** A prompt's arguments, as the client gave them (text, or absent). */
type Args = Partial<Record<string, string>>;

const READ = 'Read inspect_manifest first (or oog://manifest), and docs/reference/ for the exact schemas.';
const CHECK = 'Finish with session_replay: the session must replay from its log the same.';

export const PROMPTS: Prompt[] = [
  {
    name: 'play-to-fid',
    title: 'Play to FID',
    description: 'Play the Chart Room from the lease to FID as a careful developer.',
    arguments: [
      { name: 'seed', description: 'The seed (7 if not given).' },
      { name: 'goal', description: 'cheapest, energy or kindest.' },
    ],
    text: (a) => `${READ}
Start a session: session_new { scenario: "develop", seed: ${a.seed ?? 7} }. Then, by command_dispatch:
1. "desk", then "leaseBid" a little over the CFO's estimate (query_run "state": /lease/estimate).
2. Surveys ("survey": lidar for 24 months, then geophysics, the CPTs, the ROV on mapped clusters), "grid".
3. "design" with the Chief Engineer's draft (query_run "draft" { goal: "${a.goal ?? 'kindest'}" }).
4. Once the birds are counted for 24 months: "envelope" (query_run "envelope") and "apply"; answer each concern raised with "mitigate".
5. Each board meeting: time_advance { turns: 1 } (a turn runs the months until the board has something to hear; months: 1 is one month). Its result has the board's agenda: answer what it asks (each choice carries its command, \`cmd\`: command_dispatch { type: cmd.type, payload: cmd }; an item without choices says in its text what it asks: the CfD round "cfdBid", a concern's deadline "mitigate" or "contest", the munitions "uxo"). FID must come before the option on the seabed runs out (query_run "time": /optionEnds).
6. When query_run "readiness" says ready: "fid" { choice: "open" } (the board meets), then "fid" { choice: "go" }.
${CHECK}`,
  },
  {
    name: 'build-the-farm',
    title: 'Build the farm',
    description: 'Hand FID over to construction and build the farm.',
    arguments: [],
    text: () => `${READ}
session_handover (FID to construction). Then time_advance { until: { query: "books", pointer: "/done", test: { eq: true } }, auto: 0.6, budget: 600 } (auto lets the dev autopilot answer the calls; or answer them yourself with command_dispatch "go"). query_run "summary" gives the cost and the days. ${CHECK}`,
  },
  {
    name: 'run-a-winter',
    title: 'Run a winter of operations',
    description: 'Hand the built farm over to operations and run a winter.',
    arguments: [{ name: 'days', description: 'How many days (90 if not given).' }],
    text: (a) => `${READ}
session_handover (construction to operations: a farm FID built, as build-the-farm leaves it; or start in operations with session_new { scenario: "operate-winter", seed: 7 }). time_advance { hours: ${24 * Number(a.days ?? 90)}, budget: 900 }. query_run lists what operations answer (the books, the report card). ${CHECK}`,
  },
  {
    name: 'edit-the-map',
    title: 'Edit the map',
    description: 'Move the harbour, redraw a coast, move the island: edits the designer can undo.',
    arguments: [{ name: 'what', description: 'What to change.' }],
    text: (a) => `${READ}
The map is content: inspect_schema { key: "maps" } and store/the oog://schema/maps resource. Edit it with editor_apply { target: "maps/north-sea-east", ops: [JSON Patch], label } (paths within the map: /island/x, /berths/2/lx, /coastLocal/5...). The harbour's points (berths, moorings, anchorages) are in the port's frame; the coast is too, so to move the harbour along the shore move /quay and shift /coastLocal by the opposite. The world follows at once (the sea, the lanes, the routes). ${a.what ? `The change: ${a.what}.` : ''} editor_history shows it; editor_undo takes it back. With a page target, view_screenshot shows it. ${CHECK}`,
  },
  {
    name: 'add-a-vessel',
    title: 'Add a vessel',
    description: 'Add a vessel class and put one in the roster (a data mod).',
    arguments: [{ name: 'what', description: 'The vessel.' }],
    text: (a) => `${READ}
Vessels are the fleet content (inspect_schema { key: "fleet" }; inspect_describe { kind: "content", key: "fleet" }). Try it live: content_patch { key: "fleet", ops } adds a class and a roster entry. Keep it as a mod with module_scaffold { kind: "vessel", id } and module_write, then module_check and module_load (the author level). ${a.what ? `The vessel: ${a.what}.` : ''}`,
  },
  {
    name: 'write-a-role',
    title: 'Write a role',
    description: "A vessel's work as a module (TypeScript, the Mod API).",
    arguments: [{ name: 'what', description: 'What she does.' }],
    text: (a) => `${READ}
inspect_describe an existing role from inspect_registries ("roles"); module_scaffold { kind: "role", id }; module_write your files; module_check until it passes (its diagnostics say what to fix); module_load { target: "fork" }; time_advance; module_logs. ${a.what ? `The role: ${a.what}.` : ''}`,
  },
  {
    name: 'add-a-panel',
    title: 'Add a panel',
    description: 'A HUD panel as a module, drawn with the kit.',
    arguments: [],
    text: () =>
      `${READ} module_scaffold { kind: "panel", id }; module_write; module_check; module_load { target: "live" } (a page target) and view_screenshot.`,
  },
  {
    name: 'make-a-skin',
    title: 'Make a skin from a concept image',
    description: 'A skin pack (tokens, a sheet, fonts) from a concept image.',
    arguments: [{ name: 'image', description: 'The concept image.' }],
    text: (a) => `${READ}
module_scaffold { kind: "skin", id }: its skin.json sets the tokens (docs/architecture.md section 12), its sheet styles the kit's classes under .skin-<id>. Look at the concept${a.image ? ` (${a.image})` : ''}; set the roles first (surface, ink, line, accent, highlight...), then the chart palette. With a page target: ui_skin { id } and view_screenshot each screen beside the concept.`,
  },
  {
    name: 'make-a-demo',
    title: 'Make a demo',
    description: 'A guided demo as beats (camera, clock, captions, narration).',
    arguments: [],
    text: () =>
      `${READ} A demo is beats as data (an experience's manifest, public/data/experiences/turbine-demo.json): director_play { beats } plays them; experience_launch { manifest } runs one in kiosk mode.`,
  },
  {
    name: 'run-a-study',
    title: 'Run a study',
    description: 'A batch of seeds with a policy, to a CSV.',
    arguments: [{ name: 'what', description: 'The question.' }],
    text: (a) =>
      `${READ} A study runs headless over seeds, from a study experience (public/data/experiences/om-study.json): \`node tools/oog.ts study <id>\` (the page refuses one). ${a.what ? `The question: ${a.what}.` : ''}`,
  },
];

/** The client's arguments as text: only the strings it gave. */
const argsOf = (o: JsonObject): Args =>
  Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => isString(e[1])));

export const promptMessages = (p: Prompt, args: JsonObject): Json[] => [
  { role: 'user', content: { type: 'text', text: p.text(argsOf(args)) } },
];
