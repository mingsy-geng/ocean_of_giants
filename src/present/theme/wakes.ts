// The player's settings for the turbines' 3D wakes (the Wakes panel), kept between sessions: how the wake lens draws
// them (its style, colours and opacity, and whether the 2D wake field at hub height shows under them), and whether the wakes the weather makes visible are drawn without the lens
// (white condensation, as strong as the moisture makes it, times their own opacity). A kept file from an older
// build, or one spoiled, reads as the defaults; each setting that is missing too.
import { Type, type Static } from '@sinclair/typebox';
import { expectSchema, fromJSON, toJSON } from '../../kernel';

const Hex = Type.String({ pattern: '^#[0-9A-Fa-f]{6}$' });

const Opacity = Type.Number({ minimum: 0, maximum: 2 });

export const WakePrefsFile = Type.Partial(
  Type.Object({
    style: Type.Union([Type.Literal('smoke'), Type.Literal('flow')]),
    color: Hex,
    pale: Hex,
    deep: Hex,
    opacity: Opacity,
    sheet: Type.Boolean(),
    natural: Type.Boolean(),
    naturalOpacity: Opacity,
  }),
);

/** The wake settings. */
export interface WakePrefs {
  /** How the lens draws the wakes: as condensation (`smoke`) or by how they slow the wind (`flow`). */
  style: 'smoke' | 'flow';
  /** The smoke's colour, and the flow style's from a little slowed to much slowed (#rrggbb). */
  color: string;
  pale: string;
  deep: string;
  /** The lens's wakes' opacity, times the film's (0..2). */
  opacity: number;
  /** Under the lens, the 2D wake field too: a sheet at hub height coloured by the wake model's deficit (off: the
   *  3D wakes alone). */
  sheet: boolean;
  /** Draw the wakes the weather makes visible without the lens. */
  natural: boolean;
  /** Their opacity, times the moisture's (0..2). */
  naturalOpacity: number;
}

export const WAKE_PREFS: Readonly<WakePrefs> = {
  style: 'smoke',
  color: '#F4F7FA',
  pale: '#F2F6FF',
  deep: '#16246A',
  opacity: 1,
  sheet: false,
  natural: true,
  naturalOpacity: 1,
};

/** The colour of a wake the weather condenses: white, as the photographs show it (lit by the day). */
export const NATURAL_WHITE = '#FFFFFF';

/** Where the settings are kept (persistence.ts Settings). */
export const WAKE_PREFS_KEY = 'wakes';

/** The settings as kept (the defaults for what is missing, or for all of it if the text isn't a settings file). */
export function readWakePrefs(text: string | null | undefined): WakePrefs {
  try {
    return { ...WAKE_PREFS, ...expectSchema(WakePrefsFile, fromJSON(text ?? '{}'), 'the wake settings') };
  } catch {
    return { ...WAKE_PREFS };
  }
}

/** The settings as text to keep. */
export const wakePrefsText = (p: WakePrefs): string => toJSON(p satisfies Static<typeof WakePrefsFile>);
