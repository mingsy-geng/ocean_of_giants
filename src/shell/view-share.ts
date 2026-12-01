// The view shared with an attached agent (`oog mcp --attach`): the designer shares this tab once, from the
// agent's badge, and a screenshot is then the page as they see it, the HUD with it, not the 3D canvas alone (the
// `--browser` target takes the whole page itself). Until they share it, or after they stop, a screenshot is the canvas.
import type { Picture } from '../agent/world';

/** Chrome's option to offer this tab first (not yet in TypeScript's DOM types). */
interface TabShareOptions extends DisplayMediaStreamOptions {
  preferCurrentTab?: boolean;
}

const TAB: TabShareOptions = {
  video: { displaySurface: 'browser', frameRate: 5 },
  audio: false,
  preferCurrentTab: true,
};

class ViewShare {
  private stream: MediaStream | null = null;
  private readonly video = document.createElement('video');
  private readonly listeners = new Set<() => void>();

  get on(): boolean {
    return this.stream !== null;
  }

  /** Tell `fn` when sharing starts or stops (the badge redraws). */
  watch(fn: () => void): void {
    this.listeners.add(fn);
  }

  /** Ask the designer to share this tab (a click of theirs: the browser asks them which, this tab offered first). */
  async start(): Promise<void> {
    if (this.stream) return;
    const s = await navigator.mediaDevices.getDisplayMedia(TAB);

    this.stream = s;
    this.video.muted = true;
    this.video.srcObject = s;
    await this.video.play();

    for (const t of s.getVideoTracks()) t.addEventListener('ended', () => this.stop(), { once: true });
    this.tell();
  }

  stop(): void {
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
    this.video.srcObject = null;
    this.tell();
  }

  /** The tab as it is now (a frame of the share), as PNG. */
  async frame(): Promise<Picture> {
    // (a frame or two, so what was just asked of the page is in it)
    await new Promise<void>((ok) => {
      setTimeout(ok, 400);
    });

    const v = this.video,
      c = document.createElement('canvas');

    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const g = c.getContext('2d');

    if (!g || !c.width) throw new Error('the shared view has no picture yet');
    g.drawImage(v, 0, 0);

    return { mime: 'image/png', data: c.toDataURL('image/png').split(',')[1] ?? '', hud: true };
  }

  private tell(): void {
    for (const fn of this.listeners) fn();
  }
}

/** The page's one share. */
export const viewShare = new ViewShare();
