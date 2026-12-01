// Underwater sound from construction, and what the animals hear of it. Impact piling is the loud one: a single
// hammer strike on a 10 m monopile reaches ~178 dB re 1 uPa^2 s (SEL) at 750 m unmitigated. The level falls off by
// practical spreading (15 log r) plus absorption, and a noise-mitigation system round the pile takes a fixed number of
// decibels off everything outside it. Each animal group belongs to a hearing group (Southall et al. 2019) with a level
// that disturbs it (it flees) and cumulative doses that injure its hearing for a while (TTS) or for good (PTS).
// Thresholds: NMFS 2018, Southall et al. 2019. Distances are real metres.

export const PILE = {
  sel750: 178, // dB re 1 uPa^2 s, single strike at 750 m, unmitigated (8-11 m monopiles: 170-180)
  strikesPerMin: 30, // full energy (hammers run 15-60 blows/min)
  softStartDb: -10, // a soft start begins at ~10% hammer energy
};

/**
 * Absorption on top of 15 log r, calibrated so that unmitigated piling disturbs harbour porpoises (143 dB SEL) out to
 * ~18 km, as observed at Horns Rev II (20 km) and in the German Bight (17 km).
 */
export const ABSORB_DB_PER_KM = 0.83;

export type CurtainKind = 'none' | 'bbc' | 'dbbc';

export const MITIGATION: Record<CurtainKind, { dB: number; rings: number[]; label: string }> = {
  none: { dB: 0, rings: [], label: 'no bubble curtain' },
  bbc: { dB: 11, rings: [80], label: 'big bubble curtain' }, // single BBC: 8-14 dB
  dbbc: { dB: 15, rings: [75, 130], label: 'double big bubble curtain' }, // DBBC: 12-18 dB; rings 70-85 and 120-150 m
};

/**
 * Hearing groups: disturbance (the unweighted single-strike SEL that makes the group flee) and impulsive-noise injury
 * onsets as cumulative SEL (Southall et al. 2019 / NMFS 2018; fish: FHWG 186 / 203 dB). `w` stands in for the
 * frequency weighting (dB off the broadband dose), tuned so a fleeing animal ends up as the assessments do. A game
 * fudge, flagged.
 */
export interface HearingGroup {
  label: string;
  disturb: number;
  tts: number;
  pts: number;
  w: number;
}

export const HEARING = {
  vhf: { label: 'porpoises', disturb: 143, tts: 140, pts: 155, w: 38 },
  hf: { label: 'dolphins and orcas', disturb: 165, tts: 170, pts: 185, w: 35 },
  lf: { label: 'baleen whales', disturb: 140, tts: 168, pts: 183, w: 8 },
  pw: { label: 'seals', disturb: 148, tts: 170, pts: 185, w: 22 },
  fish: { label: 'fish', disturb: 150, tts: 186, pts: 203, w: 0 },
} satisfies Record<string, HearingGroup>;

/** An acoustic deterrent switched on before piling clears its range (real m). */
export const ADD_RANGE = { vhf: 3000, pw: 1500, lf: 1000 } satisfies Record<string, number>;

/** The mitigation zone a marine mammal observer keeps clear before the hammer starts (real m, JNCC practice). */
export const MMO_ZONE = 500;

export interface NoiseSource {
  sel750: number;
  mit: number;
}

/** Single-strike SEL (dB) at r real metres from a source. */
export function selAt(src: NoiseSource, r: number): number {
  const d = Math.max(r, 30);

  return src.sel750 - src.mit - 15 * Math.log10(d / 750) - (ABSORB_DB_PER_KM * (d - 750)) / 1000;
}

/** Distance (real m) at which the single-strike SEL falls to `level` (bisection; levels fall monotonically). */
export function radiusFor(src: NoiseSource, level: number): number {
  let lo = 30,
    hi = 200000;

  if (selAt(src, lo) < level) return 0;

  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2;

    if (selAt(src, m) > level) lo = m;
    else hi = m;
  }

  return lo;
}

/** Energy of n strikes at a level, for cumulative SEL: SELcum = 10 log10(sum 10^(SEL/10)). */
export const energy = (sel: number, strikes: number): number => strikes * Math.pow(10, sel / 10);

export const dB = (e: number): number => (e > 0 ? 10 * Math.log10(e) : -Infinity);
