// A new development's options, kept in the player's settings (this browser's, not the game's): the stakes the
// menu last chose, and whether the Chart Room's copilot proposes each decision.
import type { Settings } from './persistence';

export const STAKES_SETTING = 'stakes';

export const COPILOT_SETTING = 'copilot';

/** The copilot's targets (JSON). */
export const COPILOT_TARGETS_SETTING = 'copilot-targets';

/** The copilot as the player left it: on once chosen in the menu or the Chart Room (never set: off, so an address
 *  opened by a tool or a test starts without it). `fresh`: the menu's default for a player who never chose, on. */
export const copilotOn = (s: Settings, fresh = false): boolean => {
  const v = s.get(COPILOT_SETTING);

  return v === null ? fresh : v === '1';
};
