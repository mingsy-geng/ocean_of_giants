// What the demo director reports to the capture tool each frame (tools/capture.mjs): the beat, and at the end the
// markers the edit is cut to (video/, Remotion).
export interface Marker {
  beat: string;
  frame: number;
  t: number;
  day: number;
  time: string;
  /** The closing summary's: turbines live, days taken, the cost (EUR). */
  live?: number;
  days?: number;
  cost?: number;
}

/** A captain's line on the radio, logged for the edit's subtitles. */
export interface VoiceMark {
  frame: number;
  id: string;
  event: string;
  n: number;
  why: string;
  beat: string;
}

export interface FrameState {
  frame: number;
  done: boolean;
  beat: string;
  markers?: { beats: Marker[]; wx: number[][]; voices: VoiceMark[] };
}
