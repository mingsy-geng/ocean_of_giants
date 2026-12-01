// The Chart Room's own state: the tool in hand, the lens, what
// is being drawn, the view, and the host it talks to. The host owns the game; the Chart Room reads its ledger and
// state and acts only by dispatching commands (presentation never writes the game).
import type { ChartPoint } from '../content';
import type { DevCommand, DevGame, DevResult, Design, Ledger } from '../develop';
import { Registry } from '../../../kernel';
import type { IconName, View } from '../../../present/ui/kit';

export type BuiltinTool =
  'select' | 'turbine' | 'row' | 'fill' | 'erase' | 'string' | 'ring' | 'oss' | 'export' | 'giveback';

/** A tool: the room's own, or one a mod registers (`tools`). */
export type Tool = BuiltinTool | (string & {});

export const TOOLS: { id: BuiltinTool; label: string; key: string; tip: string; icon: IconName }[] = [
  {
    id: 'select',
    icon: 'tool-select',
    label: 'Select',
    key: 'Q',
    tip: 'Click a turbine to see it; drag it to nudge it; drag the substation to move it; click a cable to pick its string (Delete removes either).',
  },
  {
    id: 'turbine',
    icon: 'tool-turbine',
    label: 'Turbine',
    key: 'T',
    tip: 'Place one turbine. The ring shows its spacing in rotors to its neighbours.',
  },
  { id: 'row', icon: 'tool-row', label: 'Row', key: 'R', tip: 'Drag a line: turbines drop at the spacing you set.' },
  {
    id: 'fill',
    icon: 'tool-fill',
    label: 'Fill',
    key: 'F',
    tip: 'Drag a box: filled staggered at the spacing you set.',
  },
  {
    id: 'erase',
    icon: 'tool-erase',
    label: 'Erase',
    key: 'E',
    tip: 'Click a turbine or a cable, or drag a box, to take them out.',
  },
  {
    id: 'string',
    icon: 'tool-string',
    label: 'String',
    key: 'S',
    tip: 'Click turbines in order from the substation, or start on a string’s far end to carry it on; Enter (or a right-click) lays the cable. The meter fills to the 66 kV cable’s rating.',
  },
  {
    id: 'ring',
    icon: 'tool-ring',
    label: 'Ring',
    key: 'G',
    tip: 'Click the far end of one string, then of another: a ring (dearer; a fault loses little).',
  },
  {
    id: 'oss',
    icon: 'tool-oss',
    label: 'Substation',
    key: 'O',
    tip: 'Click to move the offshore substation (or drag it with Select); its strings and the export follow.',
  },
  {
    id: 'export',
    icon: 'tool-export',
    label: 'Export',
    key: 'X',
    tip: 'Click the export cable’s bends toward the landfall; Enter to lay it. Round the reef, the wreck and the munitions.',
  },
  {
    id: 'giveback',
    icon: 'tool-giveback',
    label: 'Give back',
    key: 'B',
    tip: 'Drag a corridor to keep clear: a fishing lane, a shipping buffer, a bird hotspot. It costs space; it wins Harmony.',
  },
];

export type BuiltinLens =
  'wind' | 'ground' | 'depth' | 'birds' | 'sealife' | 'fishing' | 'shipping' | 'view' | 'cables';

/** A lens: the room's own, or one a mod registers (`lenses`). */
export type Lens = BuiltinLens | (string & {});

export const LENSES: { id: BuiltinLens; label: string; tip: string }[] = [
  {
    id: 'wind',
    label: 'Wind & wakes',
    tip: 'The wind rose, each turbine’s plume and what it loses to wakes',
  },
  {
    id: 'ground',
    label: 'Ground',
    tip: 'Each spot’s foundation: monopile, jacket, boulders or rock; the CPTs. Grey where no survey has looked',
  },
  { id: 'depth', label: 'Depth', tip: 'Bathymetry; past the jacket line a monopile won’t do' },
  { id: 'birds', label: 'Birds', tip: 'Kittiwakes at sea (birds a km²): the desk’s guess until the counts are in' },
  { id: 'sealife', label: 'Sea life', tip: 'The reef, the porpoises’ grounds and the piling’s noise' },
  { id: 'fishing', label: 'Fishing', tip: 'The trawl grounds (the Mackerel Bank) and the pots' },
  { id: 'shipping', label: 'Shipping & radar', tip: 'The lane and the air base’s radar view' },
  { id: 'view', label: 'The view', tip: 'Rings at 15, 20 and 30 km from St Ives and the island town' },
  {
    id: 'cables',
    label: 'Cable risk',
    tip: 'Sand waves, contacts and anchoring: where a cable must be buried deep or rocked',
  },
];

export type GiveKind = 'fishing' | 'shipping' | 'birds';

/** What the Chart Room is doing: plain, per session (not the game's). */
export interface RoomState {
  tool: Tool;
  lens: Lens;
  spacingD: number;
  give: GiveKind;
  selected: string | null;
  /** The string picked with Select (a click on its cable): Delete takes it out. */
  selectedString: string | null;
  /** A string being clicked out, and the export's bends being clicked. */
  stringIds: string[];
  /** The string being carried on past its far end (the String tool's first click was on it), or null. */
  stringFrom: string | null;
  exportPts: ChartPoint[];
  ringFrom: string | null;
  /** A drag in progress (row, fill, erase box, give back, a turbine moved, the substation moved: `oss`). */
  drag: { a: ChartPoint; b: ChartPoint; id: string | null; oss?: true } | null;
  hover: ChartPoint | null;
  card: Card | null;
}

export type BuiltinCard =
  | 'meeting'
  | 'lease'
  | 'surveys'
  | 'consent'
  | 'procure'
  | 'cfd'
  | 'fid'
  | 'dossier'
  | 'blueprints'
  | 'model'
  | 'auto'
  | 'help';

/** A card: the room's own, or one a mod registers (`cards`). */
export type Card = BuiltinCard | (string & {});

/** The Chart Room's lenses, tools and cards as registries: its own (drawn, run and shown by its code, by id)
 *  and those a mod adds (`ModPlugin.chartroom(reg)`), each with what it draws over the chart, does on a click, or
 *  shows. A mod's lens draws after the room's; its tool is clicked with a point of the chart; its card is a view. */
export interface LensDef {
  label: string;
  tip: string;
  /** Its key's swatches: a CSS background and what it means (the room's own have theirs in panels.ts). */
  key?: [string, string][];
  paint?(c: CanvasRenderingContext2D, view: ChartViewport, G: DevGame, L: Ledger): void;
}

export interface ToolDef {
  label: string;
  key: string;
  tip: string;
  /** Its icon on the Drawing Board: a slot (a skin draws it), or none. */
  icon?: IconName;
  click?(at: ChartPoint, room: { game(): DevGame; dispatch(c: DevCommand): DevResult }): void;
}

export interface CardDef {
  label: string;
  /** What it shows (a string is shown as text: markup is the kit's `html`). */
  view?(G: DevGame, L: Ledger): View | string;
}

/** Where the chart is looking (the metres in the middle, pixels a metre, the canvas's size). */
export interface ChartViewport {
  cx: number;
  cz: number;
  s: number;
  w: number;
  h: number;
}

export interface ChartRoomRegistries {
  lenses: Registry<LensDef>;
  tools: Registry<ToolDef>;
  cards: Registry<CardDef>;
}

const CARD_LABELS: Record<BuiltinCard, string> = {
  meeting: 'The board',
  lease: 'The Bid Room',
  surveys: 'Surveys',
  consent: 'Consent',
  procure: 'Procurement',
  cfd: 'The CfD round',
  fid: 'FID',
  dossier: 'The dossier',
  blueprints: 'Blueprints',
  model: 'The model',
  auto: 'Auto',
  help: 'Help',
};

/** The room's registries, its own lenses, tools and cards in them (in their order). */
export function chartRoomRegistries(): ChartRoomRegistries {
  const reg: ChartRoomRegistries = {
    lenses: new Registry<LensDef>('chart lens'),
    tools: new Registry<ToolDef>('chart tool'),
    cards: new Registry<CardDef>('chart card'),
  };

  for (const l of LENSES) reg.lenses.add(l.id, { label: l.label, tip: l.tip });

  for (const t of TOOLS) reg.tools.add(t.id, { label: t.label, key: t.key, tip: t.tip, icon: t.icon });

  for (const [id, label] of Object.entries(CARD_LABELS)) reg.cards.add(id, { label });

  return reg;
}

/** Whether a card is the room's own. */
export const isBuiltinCard = (c: string): c is BuiltinCard => c in CARD_LABELS;

/** What the Chart Room asks of its host (the app). */
export interface RoomHost {
  /** The activity's life: the room's window listeners go with it. */
  readonly life: AbortController;
  game(): DevGame;
  ledger(): Ledger;
  /** A design's ledger (kept: the same design is not solved twice). */
  ledgerOf(d: Design): Ledger;
  dispatch(c: DevCommand): DevResult;
  /** The design changed (a stroke of the pencil): the board answers with its deltas. */
  draw(d: Design, label: string): void;
  undo(): void;
  /** Put back what Undo took (Ctrl+Y, Ctrl+Shift+Z). */
  redo(): void;
  check3d(): void;
  build3d(): void;
  restart(seed: number): void;
  save(): void;
  /** The narrated tour of the room. */
  tutorial(): void;
  /** Back to the main menu. */
  menu(): void;
  /** The music on or off: whether it is on now. */
  toggleMusic(): boolean;
  /** The sound panel: the levels and mute. */
  sound(): void;
  readonly musicOn: boolean;
  /** The skin chooser, under the top bar's Skin; the skin worn, by name. */
  skins(): void;
  readonly skinName: string;
  /** The copilot as the player left it, and turning it on or off (kept in the player's settings). */
  readonly copilotOn: boolean;
  setCopilot(on: boolean): void;
  /** The copilot's targets as the player kept them (JSON, or none), and keeping them. */
  readonly copilotTargets: string | null;
  keepCopilotTargets(json: string): void;
}

export function newRoomState(): RoomState {
  return {
    tool: 'select',
    lens: 'ground',
    spacingD: 7,
    give: 'fishing',
    selected: null,
    selectedString: null,
    stringIds: [],
    stringFrom: null,
    exportPts: [],
    ringFrom: null,
    drag: null,
    hover: null,
    card: null,
  };
}
