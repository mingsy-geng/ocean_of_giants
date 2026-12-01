// Video capture runs slower than real time (a frame is rendered, then screenshotted), so the page's own clock is
// replaced by one that moves 1/30 s a frame: toasts, the report's delay and the HUD's animations last as long in the
// video as they do in play.
export interface VirtualClock {
  /** Move time on, running the timers that fall due. */
  tick(ms: number): void;
}

export function virtualClock(): VirtualClock {
  let now = performance.now(),
    next = 1;

  const timers = new Map<number, { at: number; fn: () => void }>();
  performance.now = () => now;
  // SAFETY: the page only ever calls setTimeout(callback, ms) (no code strings, no extra arguments), which is all
  // this replacement takes.
  window.setTimeout = ((fn: () => void, ms = 0) => {
    const id = next++;
    timers.set(id, { at: now + ms, fn });

    return id;
  }) as typeof setTimeout;
  // SAFETY: as setTimeout above: the page clears timers by the ids this clock gave out.
  window.clearTimeout = ((id?: number) => {
    if (id != null) timers.delete(id);
  }) as typeof clearTimeout;

  return {
    tick(ms) {
      now += ms;
      const due = [...timers].filter(([, t]) => t.at <= now).sort((a, b) => a[1].at - b[1].at);

      for (const [id, t] of due) {
        timers.delete(id);
        t.fn();
      }
    },
  };
}
