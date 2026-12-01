// How each species looks and moves on screen, whatever the game's speed.

type Look = { px: number; cap: number; hz: number; amp: number };

/** A whale's blow: its puffs, height and width (m). */
export type Blow = { n: number; h: number; w: number };

// minimum length on screen (px) and the most a species is enlarged; tail-beat (Hz) and amplitude (of length)
export const LOOK = {
  humpback: { px: 26, cap: 4, hz: 0.22, amp: 0.05 },
  minke: { px: 22, cap: 5, hz: 0.35, amp: 0.05 },
  orca: { px: 20, cap: 7, hz: 0.5, amp: 0.06 },
  dolphin: { px: 14, cap: 10, hz: 1.1, amp: 0.07 },
  porpoise: { px: 12, cap: 14, hz: 1.6, amp: 0.07 },
  seal: { px: 12, cap: 10, hz: 0.8, amp: 0.08 },
  basking: { px: 22, cap: 5, hz: 0.3, amp: 0.05 },
  tuna: { px: 10, cap: 10, hz: 2.2, amp: 0.06 },
  mackerel: { px: 5, cap: 22, hz: 4, amp: 0.08 },
  reef: { px: 5, cap: 7, hz: 2.5, amp: 0.08 },
  flyingfish: { px: 5, cap: 22, hz: 5, amp: 0.08 },
  jelly: { px: 4, cap: 14, hz: 0.5, amp: 0 },
} satisfies Record<string, Look>;

// Natural pacing, whatever the game's speed: the most a body turns (rad per real second), and the shortest real
// time between two surface moments of one kind for a group (the simulation, in game time, would fire them as fast
// as the clock runs: at a 1-minute step a pod would leap every frame).
export const TURN = {
  humpback: 0.25,
  minke: 0.35,
  orca: 0.6,
  dolphin: 1.2,
  porpoise: 1.2,
  seal: 1,
  basking: 0.3,
  tuna: 1.5,
  mackerel: 2.5,
  reef: 2.5,
  flyingfish: 2,
  jelly: 0.3,
} satisfies Record<string, number>;

export const GAP = { blow: 8, breach: 45, fluke: 30, leap: 4, glide: 5, boil: 2.5, splash: 4 } satisfies Record<
  string,
  number
>;

export const BLOW = {
  bushy: { n: 10, h: 4, w: 1.5 },
  faint: { n: 5, h: 1.6, w: 0.6 },
  small: { n: 6, h: 2.2, w: 0.7 },
} satisfies Record<string, Blow>;
