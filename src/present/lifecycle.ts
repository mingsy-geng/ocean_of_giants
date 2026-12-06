// The presentation's lifecycle (docs/architecture.md section 12): an activity (a page's app: the
// menu, the Chart Room, the 3D world) owns an AbortController; every listener it or its panels put on the window or
// the document takes its signal, and every animation subscribes to the page's one frame loop with it. Aborting the
// signal (the activity unmounts) takes them all away.

/** The page's one animation-frame loop: each subscriber gets the frame's time, while its signal lives. */
export class FrameLoop {
  private subs = new Set<(t: number) => void>();
  private running = false;

  add(fn: (t: number) => void, signal?: AbortSignal): () => void {
    const off = (): void => void this.subs.delete(fn);

    if (signal?.aborted) return off;
    this.subs.add(fn);
    signal?.addEventListener('abort', off, { once: true });

    if (!this.running) {
      this.running = true;
      requestAnimationFrame(this.tick);
    }

    return off;
  }

  /** How many subscribe now (the lifecycle tests). */
  get size(): number {
    return this.subs.size;
  }

  private tick = (t: number): void => {
    // (a copy: a subscriber may leave during the frame)
    for (const f of Array.from(this.subs))
      try {
        f(t);
      } catch (e) {
        // one subscriber that throws must not stop the page's one loop: every later frame (a loading screen's paint,
        // the next activity's mount) waits on it, and the page would hang on its loading screen
        console.error(e);
      }

    if (this.subs.size) requestAnimationFrame(this.tick);
    else this.running = false;
  };
}

/** The page's loop (the shell's: one page, one loop). */
export const frames = new FrameLoop();

/** The next frame, once (a paint before a long step). */
export const nextFrame = (signal?: AbortSignal): Promise<number> =>
  new Promise((resolve) => {
    const off = frames.add((t) => {
      off();
      resolve(t);
    }, signal);
  });
