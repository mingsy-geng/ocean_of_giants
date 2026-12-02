// Full screen (present/ui/fullscreen.ts): in the desktop build, the window's own (Neutralino's calls), restored from
// maximized first on Windows and maximized again after; in a browser, the page's (the Fullscreen API).
import { describe, expect, it } from 'vitest';
import { fullScreenOf, type NativeWindow, type PageScreen } from '../../../src/present/ui/fullscreen';

/** A desktop window that records the calls made of it. */
function fakeWindow(maximized: boolean): NativeWindow & { calls: string[]; full: boolean; maximized: boolean } {
  const calls: string[] = [];

  const w = {
    calls,
    full: false,
    maximized,
    setFullScreen: () => {
      w.calls.push('setFullScreen');
      w.full = true;

      return Promise.resolve();
    },
    exitFullScreen: () => {
      w.calls.push('exitFullScreen');
      w.full = false;

      return Promise.resolve();
    },
    isFullScreen: () => Promise.resolve(w.full),
    isMaximized: () => Promise.resolve(w.maximized),
    maximize: () => {
      w.calls.push('maximize');
      w.maximized = true;

      return Promise.resolve();
    },
    unmaximize: () => {
      w.calls.push('unmaximize');
      w.maximized = false;

      return Promise.resolve();
    },
  };

  return w;
}

/** A browser page with the Fullscreen API: its element in full screen, if any, set as a browser would. */
interface FakePage extends PageScreen {
  fullscreenElement: object | null;
}

/** A browser page (`enabled`: the browser lets it fill the screen). */
function fakePage(enabled = true): FakePage {
  const root = {};

  const p: FakePage = {
    fullscreenEnabled: enabled,
    fullscreenElement: null,
    documentElement: {
      requestFullscreen: () => {
        p.fullscreenElement = root;

        return Promise.resolve();
      },
    },
    exitFullscreen: () => {
      p.fullscreenElement = null;

      return Promise.resolve();
    },
  };

  return p;
}

describe('full screen in the desktop window', () => {
  it('fills the screen and gives the window back', async () => {
    const w = fakeWindow(false),
      fs = fullScreenOf(fakePage(), w, true);

    expect(fs.desktop).toBe(true);
    expect(fs.available).toBe(true);
    expect(fs.on).toBe(false);
    expect(await fs.toggle()).toBe(true);
    expect(fs.on).toBe(true);
    expect(await fs.toggle()).toBe(false);
    expect(fs.on).toBe(false);
    expect(w.calls).toEqual(['setFullScreen', 'exitFullScreen']);
  });

  // Windows keeps the taskbar over a maximized window gone full screen
  it('on Windows, restores a maximized window first and maximizes it again after', async () => {
    const w = fakeWindow(true),
      fs = fullScreenOf(fakePage(), w, true);

    await fs.toggle();
    await fs.toggle();
    expect(w.calls).toEqual(['unmaximize', 'setFullScreen', 'exitFullScreen', 'maximize']);
    expect(w.maximized).toBe(true);
  });

  it('elsewhere, leaves a maximized window as it is', async () => {
    const w = fakeWindow(true),
      fs = fullScreenOf(fakePage(), w, false);

    await fs.toggle();
    await fs.toggle();
    expect(w.calls).toEqual(['setFullScreen', 'exitFullScreen']);
  });

  it('asks the window first: one made full screen outside the game comes back', async () => {
    const w = fakeWindow(false),
      fs = fullScreenOf(fakePage(), w, true);

    w.full = true; // (macOS's green button, Linux's window manager)
    expect(await fs.toggle()).toBe(false);
    expect(w.calls).toEqual(['exitFullScreen']);
  });
});

describe('full screen in a browser', () => {
  it("is the page's", async () => {
    const page = fakePage(),
      fs = fullScreenOf(page, null);

    expect(fs.desktop).toBe(false);
    expect(fs.available).toBe(true);
    expect(await fs.toggle()).toBe(true);
    expect(fs.on).toBe(true);
    expect(page.fullscreenElement).not.toBeNull();
    expect(await fs.toggle()).toBe(false);
    expect(fs.on).toBe(false);
  });

  it('follows the page out when the browser leaves full screen (Esc)', async () => {
    const page = fakePage(),
      fs = fullScreenOf(page, null);

    await fs.toggle();
    page.fullscreenElement = null;
    expect(fs.on).toBe(false);
  });

  it('is not offered where the browser refuses it', () => {
    expect(fullScreenOf(fakePage(false), null).available).toBe(false);
  });
});
