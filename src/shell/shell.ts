// The shell is the page (docs/architecture.md section 7): it loads the content once (per set of mods),
// mounts the activity the address names (the main menu, the Chart Room, the 3D world) and swaps it in place when the
// address changes: a link inside the game (`go()`, present/ui/dom.ts), the browser's back and forward. No page
// reloads; the addresses keep their meaning (`?mode=…`), as deep links. An activity unmounts by aborting its
// life (its listeners and frames go) and the shell clears what it put on the page.
import type { Content } from '../game/owf/content';
import type { OwfSession } from '../game/owf/session/session';
import { loadingScreen, type Loading } from './loading';
import { frames } from '../present/lifecycle';

/** What the shell mounts: an app that can leave the page, and the session it plays (if one). */
export interface Activity {
  unmount(): void;
  /** Its session: the shell carries it to the next activity, which takes it if its address continues it. */
  readonly owf?: OwfSession;
  /** Wear another skin now and remember it (the menu, the Chart Room, the 3D game: each marks the one worn). */
  setSkin?(id: string): Promise<void>;
}

/** Mount the activity for an address (main.ts: the menu, the Chart Room, the 3D world). */
export type Mounter = (
  params: URLSearchParams,
  content: Content,
  loading: Loading,
  carried: OwfSession | null,
) => Promise<Activity>;

export class Shell {
  /** The page's frame loop (the lifecycle checks count its subscribers). */
  readonly frames = frames;
  private current: Activity | null = null;
  private content = new Map<string, Promise<Content>>();
  /** The page as it came: the canvas, the loading screen, the HUD (what each mount starts from). */
  private readonly loadingTemplate: Node | null;
  private busy: Promise<void> = Promise.resolve();
  /** An address failed to open: its leavings (half a mount, the fatal screen) go with the next. */
  private spoilt = false;

  constructor(
    private readonly mount: Mounter,
    private readonly loadContent: (mods: string[]) => Promise<Content>,
    signal: AbortSignal,
    /** An address that failed to open: shown with a way back (the page's fatal screen). */
    private readonly failed: (e: Error) => void = (e) => console.error(e),
    /** An experience's address come back to (browser Back): launched, not opened as a mode. */
    private readonly experience: (id: string) => void = () => {},
  ) {
    this.loadingTemplate = document.getElementById('loading')?.cloneNode(true) ?? null;
    addEventListener('oog:go', (e) => e instanceof CustomEvent && this.go(String(e.detail)), { signal });
    addEventListener(
      'popstate',
      () => {
        const exp = new URLSearchParams(location.search).get('experience');

        if (exp) this.experience(exp);
        else void this.open(location.search, false);
      },
      { signal },
    );
  }

  /** The activity on the page now (the engine host's page world reads it). */
  get activity(): Activity | null {
    return this.current;
  }

  /** Go to an address: a new history entry, then the activity it names. */
  go(query: string): void {
    void this.open(query, true);
  }

  /** Open an address in this page (`push`: a new history entry). */
  open(query: string, push: boolean): Promise<void> {
    // (a failure is shown, and the chain goes on: one address that won't open must not stop every later one)
    this.busy = this.busy.then(() => this.guarded(query, push));

    return this.busy;
  }

  private async guarded(query: string, push: boolean): Promise<void> {
    try {
      await this.openNow(query, push);
    } catch (e) {
      this.spoilt = true;
      this.failed(e instanceof Error ? e : new Error(String(e)));
    }
  }

  private async openNow(query: string, push: boolean): Promise<void> {
    const q = query === './' ? '' : query; // (the menu's address without mods)
    const params = new URLSearchParams(q);
    const mods = [...new Set((params.get('mods') ?? '').split(',').filter(Boolean))]; // (a mod named twice is one)

    if (push) history.pushState(null, '', `${location.pathname}${q.startsWith('?') || !q ? q : `?${q}`}`);

    let carried: OwfSession | null = null;

    if (this.current) {
      carried = this.current.owf ?? null;
      this.current.unmount();
      this.current = null;
      this.resetPage();
    } else if (this.spoilt) this.resetPage();

    this.spoilt = false;

    const loading = loadingScreen();
    loading.set(0.04, params.has('load') ? 'Opening the saved game…' : 'Reading the project’s numbers…');
    const key = mods.join(',');
    // (a mod kept in this browser, `@workspace`, changes between games: read afresh each time)
    let content = mods.some((m) => m.startsWith('@')) ? undefined : this.content.get(key);

    if (!content) this.content.set(key, (content = this.loadContent(mods)));

    // (content that failed to load is not kept: the next try reads it again)
    try {
      this.current = await this.mount(params, await content, loading, carried);
    } catch (e) {
      if (this.content.get(key) === content) await content.catch(() => this.content.delete(key));
      throw e;
    }
  }

  /** The page back as it came: an empty HUD, the 3D canvas, the loading screen; nothing an activity added. */
  private resetPage(): void {
    // (a fresh HUD element, not the old one emptied: an activity that drew into it with the kit (the menu, the Chart
    // Room) left the renderer's record of it there, and the next activity's draw would update those removed nodes,
    // throwing, so the page stayed on its loading screen)
    // a bare one: the old one's mode classes (`mode-operate`) would hide the next one's panels
    const hud = document.getElementById('hud'),
      fresh = document.createElement('div');

    fresh.id = 'hud';
    hud?.replaceWith(fresh);

    // what belongs to the page, not an activity, stays (the dev bridge's badge: `data-keep`)
    for (const el of Array.from(document.body.children))
      if (
        !['view', 'hud', 'loading'].includes(el.id) &&
        el.tagName !== 'SCRIPT' &&
        !(el instanceof HTMLElement && el.dataset.keep === 'page')
      )
        el.remove();

    if (!document.getElementById('view')) {
      const canvas = document.createElement('canvas');
      canvas.id = 'view';
      document.body.prepend(canvas);
    }

    if (!document.getElementById('loading') && this.loadingTemplate)
      document.getElementById('view')?.after(this.loadingTemplate.cloneNode(true));

    document.documentElement.removeAttribute('style');
  }
}
