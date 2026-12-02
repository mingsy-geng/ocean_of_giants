// Full screen: the game over the whole monitor, with no window frame and no taskbar. In the desktop build it is the
// window's own, through Neutralino's client library (desktop/neutralino.config.json injects it into the page and
// allows these window calls alone): the web view's HTML full screen would fill the window only, under its title bar,
// and Maximize leaves the taskbar. F11 toggles it there, on every page. In a browser it is the page's (the
// Fullscreen API), and F11 stays the browser's own (full screen too). The main menu's footer and the 3D game's
// settings have it as well.

/** The desktop window's calls (Neutralino's `window`; desktop/neutralino.config.json allows these alone). */
export interface NativeWindow {
  setFullScreen(): Promise<void>;
  exitFullScreen(): Promise<void>;
  isFullScreen(): Promise<boolean>;
  isMaximized(): Promise<boolean>;
  maximize(): Promise<void>;
  unmaximize(): Promise<void>;
}

/** The page's own full screen (the document's Fullscreen API). */
export interface PageScreen {
  readonly fullscreenEnabled: boolean;
  readonly fullscreenElement: object | null;
  readonly documentElement: { requestFullscreen(): Promise<void> };
  exitFullscreen(): Promise<void>;
}

export interface FullScreen {
  /** The desktop window's (F11 is the game's), not a browser page's (F11 is the browser's). */
  readonly desktop: boolean;
  /** Whether the game can fill the screen here (a browser may refuse a page: an iframe without allow="fullscreen"). */
  readonly available: boolean;
  /** Whether it fills the screen now (the desktop window's, as last set or asked). */
  readonly on: boolean;
  /** Fill the screen, or give the window back: resolves to whether it fills the screen. */
  toggle(): Promise<boolean>;
}

/** Full screen in the desktop window (`native`) or, without one, in a browser's page. `windows`: Windows keeps its
 *  taskbar over a maximized window gone full screen, so the window is restored first and maximized again after (as
 *  Chromium does). */
export function fullScreenOf(page: PageScreen, native: NativeWindow | null, windows = false): FullScreen {
  if (!native)
    return {
      desktop: false,
      get available() {
        return page.fullscreenEnabled;
      },
      get on() {
        return page.fullscreenElement !== null;
      },
      async toggle() {
        if (page.fullscreenElement) await page.exitFullscreen();
        else await page.documentElement.requestFullscreen();

        return page.fullscreenElement !== null;
      },
    };

  let on = false,
    remaximize = false;

  return {
    desktop: true,
    available: true,
    get on() {
      return on;
    },
    async toggle() {
      // (asked, not remembered: macOS's green button or Linux's window manager may have changed it)
      if (await native.isFullScreen()) {
        await native.exitFullScreen();

        if (remaximize) await native.maximize();
        remaximize = false;

        return (on = false);
      }

      remaximize = windows && (await native.isMaximized());

      if (remaximize) await native.unmaximize();
      await native.setFullScreen();

      return (on = true);
    },
  };
}

declare global {
  interface Window {
    /** Neutralino's client library: the desktop build injects it into the page (desktop/neutralino.config.json). */
    Neutralino?: { init(): void; window: NativeWindow };
    /** The system the desktop build runs on ('Windows', 'Darwin', 'Linux'): one of Neutralino's globals. */
    NL_OS?: string;
  }
}

let page: FullScreen | undefined;

/** The page's full screen: the desktop window's when the page runs in the desktop build, else the browser page's.
 *  The desktop's connection to its shell opens on the first ask (a player who never asks never opens it). */
export function pageFullScreen(): FullScreen {
  if (page) return page;
  const nl = window.Neutralino;

  if (!nl) return (page = fullScreenOf(document, null));

  // (the client library connects once, however often it is asked)
  const connect = (): NativeWindow => {
    nl.init();

    return nl.window;
  };

  const lazy: NativeWindow = {
    setFullScreen: () => connect().setFullScreen(),
    exitFullScreen: () => connect().exitFullScreen(),
    isFullScreen: () => connect().isFullScreen(),
    isMaximized: () => connect().isMaximized(),
    maximize: () => connect().maximize(),
    unmaximize: () => connect().unmaximize(),
  };

  return (page = fullScreenOf(document, lazy, window.NL_OS === 'Windows'));
}

/** F11 toggles full screen on every page of the desktop build (in a browser it is left to the browser). */
export function fullScreenKey(signal?: AbortSignal): void {
  if (!window.Neutralino) return;

  addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'F11' || e.repeat) return;
      e.preventDefault();
      void pageFullScreen().toggle();
    },
    { signal },
  );
}
