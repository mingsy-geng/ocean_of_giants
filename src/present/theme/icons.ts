// The interface's icon slots (docs/architecture.md section 12): each control's icon by its role, the same name
// wherever it is drawn (the kit's `icon(slot)`). Paper's icon for a slot is the built-in one: a glyph in the
// control's own font, or its drawing. A skin may bring its own picture for any slot (its file's `icons`): an SVG,
// tinted with the control's colour (a mask), or shown in its own colours. Wearing it swaps the pictures by a
// stylesheet, so every icon on the page changes at once and no panel redraws.

/** One stroke or shape of a drawn icon: its path data and how it is painted (tokens for the colours). */
export interface IconPath {
  d: string;
  fill?: string;
  stroke?: string;
  width?: number;
  join?: 'round' | 'miter';
  cap?: 'round' | 'butt';
}

/** A slot's picture in paper: a glyph (text), or a drawing on its grid (`size` px square; none: 1em, on the text's
 *  baseline as a line icon). */
export type PaperIcon = { glyph: string } | { viewBox: string; size?: number; paths: IconPath[] };

export interface IconSlot {
  /** What the slot is for (the skins' API: docs/reference). */
  doc: string;
  paper: PaperIcon;
}

const INK = 'var(--ink)';

/** A drawing on its own grid, `size` px square. */
const drawn = (viewBox: string, size: number, paths: IconPath[]): PaperIcon => ({ viewBox, size, paths });

/** A line icon on a 16-unit square in the text's colour (the kit's own, before the slots). */
const line = (d: string): PaperIcon => ({
  viewBox: '0 0 16 16',
  paths: [{ d, fill: 'none', stroke: 'currentColor', width: 1.6, join: 'round', cap: 'round' }],
});

/** A Drawing Board icon in paper: a line drawing on the skins' 24-unit grid, in the text's colour, at the text's
 *  size. */
const tool = (d: string): PaperIcon => ({
  viewBox: '0 0 24 24',
  paths: [{ d, fill: 'none', stroke: 'currentColor', width: 2.2, join: 'round', cap: 'round' }],
});

export const ICON_SLOTS = {
  play: {
    doc: 'Play the clock (the ribbon; paused, it shows this).',
    paper: drawn('0 0 20 20', 18, [{ d: 'M6 3 L17 10 L6 17Z', fill: INK }]),
  },
  pause: {
    doc: 'Pause the clock (the ribbon; running, it shows this).',
    paper: drawn('0 0 20 20', 18, [{ d: 'M5 3 H8.5 V17 H5Z M11.5 3 H15 V17 H11.5Z', fill: INK }]),
  },
  saves: {
    doc: 'Save and load (the ribbon).',
    paper: drawn('0 0 20 20', 17, [
      { d: 'M3 3h11l3 3v11H3z', fill: 'none', stroke: INK, width: 2, join: 'round' },
      { d: 'M6 3v5h7V3M6 17v-5h8v5', fill: 'none', stroke: INK, width: 1.8 },
    ]),
  },
  settings: { doc: 'Settings (the ribbon).', paper: { glyph: '⚙' } },
  sound: { doc: 'Sound: the volumes, the music (the ribbon, the menus).', paper: { glyph: '♪' } },
  help: { doc: 'Help (the ribbon, the Chart Room).', paper: { glyph: '?' } },
  why: { doc: 'Why a number is what it is (the ledger, the goals).', paper: { glyph: '?' } },
  close: { doc: 'Close a window, a card or a notice.', paper: { glyph: '✕' } },
  remove: { doc: 'Take an item off a list (a vessel’s queue).', paper: { glyph: '✕' } },
  fold: { doc: 'Fold a panel down to its line (or a section shut); shown while it is open.', paper: { glyph: '▾' } },
  unfold: { doc: 'Open a folded panel or section; shown while it is shut.', paper: { glyph: '▸' } },
  log: { doc: 'Open the radio log (the line of the last calls).', paper: { glyph: '▾' } },
  'unfold-up': { doc: 'Open a panel folded to the foot of the screen (the board, the plan).', paper: { glyph: '▴' } },
  undo: { doc: 'Undo an edit (the editors).', paper: { glyph: '↶' } },
  redo: { doc: 'Redo an edit (the editors).', paper: { glyph: '↷' } },
  'lens-sea': { doc: 'The sea: every lens off (the chart panel).', paper: { glyph: '∼' } },
  'lens-under': { doc: 'The underwater lens.', paper: { glyph: '⌒' } },
  'lens-wake': { doc: 'The wake lens.', paper: { glyph: '≺' } },
  'lens-noise': { doc: 'The noise lens.', paper: { glyph: '◎' } },
  'lens-survey': { doc: 'The survey lens.', paper: { glyph: '⁙' } },
  // ("start using the icons in the UI") the text-only controls' slots; paper keeps the glyphs it
  // drew there (◀, ▸, the speaker), and draws the two that had none
  back: { doc: 'Back a step (the tour).', paper: { glyph: '◀' } },
  next: { doc: 'On a step: the tour’s Next, the Chart Room’s next month.', paper: { glyph: '▸' } },
  'main-menu': { doc: 'Back to the main menu (the Chart Room, the start card, the 3D game).', paper: { glyph: '◀' } },
  voice: { doc: 'The advisors’ voices on (the tour; shown while they speak).', paper: { glyph: '🔊' } },
  'voice-off': { doc: 'The advisors’ voices off (the tour; shown while they are silent).', paper: { glyph: '🔈' } },
  skin: {
    doc: 'The skin chooser (the main menu, the Chart Room).',
    paper: line(
      'M8 2.5c-3.3 0-5.5 2.4-5.5 5.4s2.3 5.6 5.4 5.6c1 0 1.4-.6 1.4-1.2 0-.9-.8-1.1-.8-1.9 0-.7.6-1.1 1.3-1.1h1.6c1.6 0 3.1-1.2 3.1-3.1 0-2.6-2.7-3.7-6.5-3.7zM5.3 7.6h.01M7.6 5.3h.01M10.6 5.5h.01',
    ),
  },
  tutorial: {
    doc: 'The narrated tour (the Chart Room).',
    paper: line('M1.5 6.5L8 3.5l6.5 3L8 9.5zM4.5 8v3.2c0 .9 1.6 1.8 3.5 1.8s3.5-.9 3.5-1.8V8M14.5 6.5v4'),
  },
  copilot: {
    doc: 'The copilot: an advisor proposes each decision and shows how it is done (the Chart Room).',
    paper: line('M2.5 4.5v9.5l2.6-2.4 1.8 3.9 1.5-.7-1.8-3.8h3.5zM9 1.5h5.5v4h-2.2L10.6 7V5.5H9z'),
  },
  warn: { doc: 'A warning (for a mod’s panel).', paper: line('M8 2l6.5 12h-13zM8 6v4M8 12v.5') },
  ok: { doc: 'Done, or in order (for a mod’s panel).', paper: line('M3 8.5l3 3 7-7') },
  no: { doc: 'Not done, or refused (for a mod’s panel).', paper: line('M4 4l8 8M12 4l-8 8') },
  // ("add icon to the drawing board in develop for all skins") the Chart Room's Drawing Board
  'tool-select': {
    doc: 'The Drawing Board’s Select tool (the Chart Room).',
    paper: tool('M6 3v16l4-4 3 6 2.5-1-3-6H18z'),
  },
  'tool-turbine': {
    doc: 'The Drawing Board’s Turbine tool, and the turbine model.',
    paper: tool(
      'M12 11v10M8.5 21h7M12 9V2.5M12 9l-5.8 3.6M12 9l5.8 3.6M10.6 9a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0',
    ),
  },
  'tool-row': {
    doc: 'The Drawing Board’s Row tool.',
    paper: tool(
      'M2.8 12a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M9.8 12a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M16.8 12a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0',
    ),
  },
  'tool-fill': {
    doc: 'The Drawing Board’s Fill tool.',
    paper: tool(
      'M3.5 3.5h17v17h-17zM6.8 8a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0M14.8 8a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0M10.8 12a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0M6.8 16a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0M14.8 16a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0',
    ),
  },
  'tool-erase': {
    doc: 'The Drawing Board’s Erase tool.',
    paper: tool('M3.5 15.5l9-9 7 7-7 7h-4zM8 11l7 7M12.5 20.5H21'),
  },
  'tool-string': {
    doc: 'The Drawing Board’s String tool (a string out from the substation).',
    paper: tool(
      'M3 15.5h4.5V20H3zM7.5 15.5l3.4-4.1M14.6 9.2l2.9-1.7M10.4 10a2 2 0 1 0 4 0a2 2 0 1 0-4 0M17.6 6.5a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
    ),
  },
  'tool-ring': {
    doc: 'The Drawing Board’s Ring tool (two strings closed into a loop).',
    paper: tool(
      'M7 7h10a5 5 0 0 1 0 10H7a5 5 0 0 1 0-10zM.8 10h4v4h-4zM10.8 7a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0M10.8 17a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0M20.8 12a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0',
    ),
  },
  'tool-oss': {
    doc: 'The Drawing Board’s Substation tool.',
    paper: tool('M5.5 6.5h13v6h-13zM8 12.5l-1.2 9M16 12.5l1.2 9M12 6.5V2.5M2.5 17h19'),
  },
  'tool-export': {
    doc: 'The Drawing Board’s Export tool (the cable ashore).',
    paper: tool('M2.5 10h4v4h-4zM6.5 12h5l3 4.5h4.5M19.5 2.5c-1.6 2.6 1.2 4.6-.4 7.2s1.8 4.7.2 7.3-1 3.3-.3 4.5'),
  },
  'tool-giveback': {
    doc: 'The Drawing Board’s Give back tool (a corridor kept clear).',
    paper: tool('M3.5 19.5L15 4.5M9 21L20.5 6M7.4 18.2l1.4-1.8M10.8 13.8l1.4-1.8M14.2 9.4l1.4-1.8'),
  },
  auto: {
    doc: 'The Chief Engineer’s drafts (the Drawing Board’s Auto…).',
    paper: tool('M4 20l11-11M17 3v3M17 10v3M12.5 8h3M18.5 8h3M14 6.5l-.5-.5'),
  },
  blueprints: {
    doc: 'The saved designs (the Drawing Board’s Blueprints).',
    paper: tool('M8 7V3h12v14h-4M4 7h12v14H4zM7 12h6M7 16h6'),
  },
  fit: {
    doc: 'The whole lease in view (the Drawing Board’s Fit the chart).',
    paper: tool('M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5'),
  },
  clear: {
    doc: 'Clear the draft (the Drawing Board).',
    paper: tool('M4.5 7h15M9.5 7V4h5v3M6.5 7l1 14h9l1-14M10 10.5v7M14 10.5v7'),
  },
  'check-3d': {
    doc: 'The design in the 3D sea (the Drawing Board’s 3D check).',
    paper: tool('M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9'),
  },
} satisfies Record<string, IconSlot>;

export type IconName = keyof typeof ICON_SLOTS;

// SAFETY: ICON_SLOTS is an object literal: its own keys are exactly the slots
export const ICON_NAMES = Object.keys(ICON_SLOTS) as IconName[];

/** Is this one of the slots? */
export const isIconName = (s: string): s is IconName => Object.hasOwn(ICON_SLOTS, s);

/** A skin's picture for a slot: its file (resolved), tinted with the control's colour or in its own. */
export interface SkinIcon {
  url: string;
  tint: boolean;
}

/** The stylesheet that shows a skin's pictures in their slots. In paper a slot has no box of its own (the kit's
 *  `display: contents`), so paper's glyph or drawing lays out as it always did; with a skin's picture the slot becomes
 *  a square of the icon's size, paper's picture hidden in it, the skin's painted there: tinted with the control's
 *  colour through it as a mask, or in its own colours. Slot names and file paths are checked by the skin's schema
 *  (letters, digits, dashes; a path to an .svg), so they go into the sheet as they are. */
export function iconSheet(icons: Readonly<Record<string, SkinIcon>>): string {
  return Object.entries(icons)
    .map(([slot, { url, tint }]) => {
      const sel = `.kit-icon[data-icon="${slot}"]`,
        pic = `url("${url}") center / contain no-repeat`;

      const paint = tint
        ? `background-color: currentColor; -webkit-mask: ${pic}; mask: ${pic};`
        : `background: ${pic};`;

      return `${sel} { display: inline-block; width: var(--icon-size, 1.15em); height: var(--icon-size, 1.15em); vertical-align: middle; overflow: hidden; -webkit-text-fill-color: transparent; ${paint} }
${sel} > * { visibility: hidden; }`;
    })
    .join('\n');
}
