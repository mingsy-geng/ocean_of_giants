// A game with the built-in sim plugins: the construction phase and operations, which does
// nothing unless the scenario operates. Mods add their plugins after these.
import { Game, type GameOptions, type SimPlugin } from './game';
import { constructPlugin } from '../construct/plugin';
import { operatePlugin } from '../operate/plugin';

export const BUILTIN_SIM_PLUGINS: SimPlugin[] = [constructPlugin, operatePlugin];

export function createSim(opts: GameOptions): Game {
  return new Game({ ...opts, plugins: [...BUILTIN_SIM_PLUGINS, ...(opts.plugins ?? [])] });
}
