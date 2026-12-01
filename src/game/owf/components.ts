// The game's own state beside the maritime library's: the landfall's works and the grid's connection (an
// offshore wind farm's, not every maritime world's). The library keeps what its systems use (the sites and cables at
// sea, the vessels and crews, the farm's wakes, the marine life).
import { Type, type Static } from '@sinclair/typebox';
import { resource } from '../../kernel';

export const ShoreState = Type.Object({
  hdd: Type.Number(),
  tjb: Type.Number(),
  joint: Type.Number(),
  jointed: Type.Boolean(),
});

export type ShoreState = Static<typeof ShoreState>;

export const GridState = Type.Object({
  exportLive: Type.Boolean(),
});

export type GridState = Static<typeof GridState>;

export const SHORE = resource('shore', ShoreState, () => ({ hdd: 0, tjb: 0, joint: 0, jointed: false }));

export const GRID = resource('grid', GridState, () => ({ exportLive: false }));
