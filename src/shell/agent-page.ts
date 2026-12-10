// The engine host in the page (docs/architecture.md section 10): the page world over the shell's
// activity (the Chart Room, the 3D world), with what only a page has (the view, the camera, the panels, the skin, the
// real-time clock). `window.oogHost` is its host. Two ways in from outside:
//   - `?agent=<level>` (the `--browser` target: headless Chrome, which is ours) grants that level at once (a player's
//     build grants no more than `play`);
//   - the dev bridge (`--attach`, development only): with `?bridge=1` the game opens the bridge and shows a token; a
//     call comes through the dev server with it, and a level above `play` is asked of the designer. While an agent is
//     attached, a badge says so, with Revoke.
import { EngineHost, HostError, levelRank, LEVELS, type Level } from '../agent/protocol';
import './agent.css';
import { addCalls } from '../agent/calls';
import type { InlinePack, ModsPort, NewSession, PagePorts, Phase, SessionLike, World } from '../agent/world';
import { packData, runScript, type Script } from '../agent/code';
import { importModule, startMods } from './mod-manager';
import type { SimPlugin } from '../game/owf/session/game';
import { manifestOf } from '../platform/content';
import { Director, directorBeats, experienceFrom, launch } from './experience';
import type { Content } from '../game/owf/content';
import { isJsonObject, plain, textOf, type Json, type JsonObject } from '../kernel';
import { SEASONS } from './modes/setup';

/** A string field of a message as text. */

import type { ViewGoal } from '../present/render/camera';
import { App } from './app';
import { DevelopApp } from './develop';
import type { Shell } from './shell';
import { nextFrame } from '../present/lifecycle';
import { viewShare } from './view-share';
import { SKINS, wornSkin } from '../present/theme/skin';
import { CREW, VESSEL } from '../libs/maritime/components';
import { LENS_NAMES } from '../present/ui/context';
import { books, turbineSites } from '../game/owf/construct/helpers';

declare global {
  interface Window {
    /** The page's engine host (the protocol's calls). */
    oogHost?: EngineHost;
  }
}

/** A 3D game the page started on its own (not handed over in a session), seen as a session. */
const bare = (app: App): SessionLike => ({
  phase: app.mode === 'operate' ? 'operate' : 'construct',
  seed: app.seed,
  game: app.game,
  dev: null,
  store: app.game.store,
  log: app.game.log,
  snapshot: () => app.game.store.snapshot(),
  toConstruction: () => undefined,
  toOperations: () => undefined,
});

/** The address a new session opens. */
function addressOf(o: NewSession, mods: string[]): string {
  const m = mods.length ? `&mods=${mods.join(',')}` : '';
  const season = Object.entries(SEASONS).find(([, s]) => s === o.scenario)?.[0];

  if (o.scenario === 'develop') return `?mode=develop&new=1&seed=${o.seed}${m}`;

  if (o.scenario.startsWith('operate'))
    return `?mode=operate&seed=${o.seed}${season ? `&season=${season}` : ''}&play&paused${m}`;

  return `?mode=classic&seed=${o.seed}&rings=${o.rings ?? 3}&play&paused${m}`;
}

export class PageWorld implements World {
  readonly where = 'page';
  private modIds: string[] = [];
  private seenActivity: App | DevelopApp | null = null;
  /** The director playing on the page, if one is. */
  private directing: Director | null = null;
  private pristine: Content | null = null;
  /** The modules given whole (module.load live, mods.load), by id: a new session's app takes them too. */
  private inline = new Map<string, InlinePack>();
  /** The app they were last loaded into. */
  private carriedTo: App | DevelopApp | null = null;
  readonly page: PagePorts;

  readonly mods: ModsPort;

  constructor(private readonly shell: Shell) {
    this.page = this.ports();
    this.mods = this.modsPort();
  }

  /** Mods and scripts in the 3D world: through its mod manager. */
  private modsPort(): ModsPort {
    const app = (): App => this.app();

    return {
      list: () =>
        plain(
          [...app().mods.loaded.values()].map((m) => ({
            id: m.id,
            name: m.manifest.name,
            version: m.manifest.version,
            code: m.code,
          })),
        ),
      load: async (p) => {
        const manifest = manifestOf(p.manifest, 'the module'),
          data = packData(manifest, p.files),
          a = app();

        const m = await a.mods.loadInline(manifest, data, p.code);
        this.inline.set(manifest.id, p);
        this.carriedTo = a;

        return plain({ id: m.id, plugins: (m.plugin?.sim ?? []).map((s) => s.id), keys: [...data.keys()] });
      },
      fromUrl: async (url) => plain({ id: (await app().mods.load(url)).id }),
      reload: (id) => app().mods.reload(id),
      unload: (id) => {
        const a = app();

        if (!a.mods.loaded.has(id))
          throw new Error(`no mod '${id}' is loaded (${[...a.mods.loaded.keys()].join(', ') || 'none is'})`);
        a.mods.unload(id);
        this.inline.delete(id);
      },
      // a new session is a new app (the shell swapped it): the modules given whole go into it too
      carry: async () => {
        const a = this.act(),
          ids = [...this.inline.keys()];

        if (!ids.length || a === this.carriedTo) return { carried: [], waiting: [] };

        if (!(a instanceof App)) return { carried: [], waiting: ids };
        this.carriedTo = a;

        for (const p of this.inline.values()) {
          const manifest = manifestOf(p.manifest, 'the module');

          if (!a.mods.loaded.has(manifest.id)) await a.mods.loadInline(manifest, packData(manifest, p.files), p.code);
        }

        return { carried: ids, waiting: [] };
      },
      logs: (id) => app().mods.logs.get(id) ?? [],
      exec: async (code) => {
        const m = await importModule(code);

        if (!(m.default instanceof Function)) throw new Error('a script exports a function as its default');

        // SAFETY: a script built by `oog` (script.run) exports a function of its context, checked above
        return runScript(m.default as Script, app().game, code);
      },
    };
  }

  private act(): App | DevelopApp | null {
    const a = this.shell.activity;

    return a instanceof App || a instanceof DevelopApp ? a : null;
  }

  private app(): App {
    const a = this.act();

    if (!(a instanceof App)) throw new Error('this needs the 3D world (session.new a scenario, or hand over at FID)');

    return a;
  }

  /** (the content as the activity started, for a replay: kept the first time the host sees it) */
  private notice(): void {
    const a = this.act();

    if (a !== this.seenActivity) {
      this.seenActivity = a;
      this.pristine = a ? structuredClone(a instanceof App ? a.game.content : a.content) : null;
    }
  }

  content(): Content {
    this.notice();
    const a = this.act();

    if (!a) throw new Error('no game on the page (the main menu): session.new first');

    return a instanceof App ? a.game.content : a.content;
  }

  freshContent(): Content {
    this.notice();

    return structuredClone(this.pristine ?? this.content());
  }

  /** The mods the game started with (`?mods=`), their code imported afresh (for a replay). */
  async freshPlugins(): Promise<SimPlugin[]> {
    const a = this.act(),
      ids = a instanceof App ? [...a.mods.loaded.values()].flatMap((m) => (m.atStart ? [m.id] : [])) : [];

    return (await startMods(ids)).flatMap((m) => m.plugin?.sim ?? []);
  }

  readonly importer = importModule;

  session(): SessionLike | null {
    this.notice();
    const a = this.act();

    if (a instanceof DevelopApp) return a.owf;

    return a instanceof App ? (a.owf ?? bare(a)) : null;
  }

  history() {
    const a = this.act();

    return a instanceof App ? (a.hud.get('editor')?.editor.history ?? null) : null;
  }

  useMods(ids: string[]): void {
    this.modIds = ids;
  }

  async newSession(o: NewSession): Promise<void> {
    await this.shell.open(addressOf(o, this.modIds), true);
    this.notice();
  }

  /** FID's farm to construction, or the built farm to operations: by the address, as the game's own buttons go. */
  async handOver(): Promise<void> {
    const s = this.session(),
      m = this.modIds.length ? `&mods=${this.modIds.join(',')}` : '';

    if (!s) throw new Error('no session: session.new first');
    const next: Phase = s.phase === 'develop' ? 'construct' : 'operate';

    // (as the headless session's handover: an unbuilt farm stays, the page not left for an operations page)
    if (s.phase === 'construct' && s.game && !books(s.game).done)
      throw new Error('the farm is not built yet: books /done is false (time.advance until it is, then hand over)');

    await this.shell.open(
      next === 'construct' ? `?pack=build&play&paused${m}` : `?mode=operate&pack=check&play&paused${m}`,
      true,
    );

    if (this.session()?.phase !== next)
      throw new Error(
        `the session did not hand over to ${next} (${next === 'construct' ? "is FID's Go given? `readiness`, then `fid`" : 'is the farm built?'})`,
      );
  }

  private ports(): PagePorts {
    return {
      screenshot: async () => {
        await nextFrame();

        // the designer's view, shared: the page as they see it, the HUD in it
        if (viewShare.on) return viewShare.frame();

        const a = this.act(),
          canvas = document.getElementById(a instanceof DevelopApp ? 'cr-canvas' : 'view');

        if (!(canvas instanceof HTMLCanvasElement)) throw new Error('nothing drawn to take');
        // (in the shell's frame loop, after the app's frame has drawn and before the page composites it: the buffer
        // still holds it)
        await nextFrame();

        return { mime: 'image/png', data: canvas.toDataURL('image/png').split(',')[1] ?? '', hud: false };
      },
      viewState: (): Json => {
        const a = this.act();

        // (the page's own, the dev bridge's badge among them, is not a panel an agent may close)
        const open = Array.from(document.querySelectorAll<HTMLElement>('.paper[id]:not(.hidden)'))
          .filter((e) => e.dataset.keep !== 'page')
          .map((e) => e.id);

        if (a instanceof App) {
          const c = a.camera;

          return plain({
            activity: '3d',
            address: location.search,
            skin: a.skin,
            lens: { ...a.lens, ...Object.fromEntries(a.pluginLenses().map((l) => [l.id, l.on])) },
            camera: {
              x: c.goal.target.x,
              z: c.goal.target.z,
              dist: c.goal.dist,
              yaw: c.goal.yaw,
              pitch: c.goal.pitch,
              mode: c.mode,
            },
            selected: a.sel,
            selectedSite: a.ui.view.selectedSite,
            panels: open,
            // what plays on the page: a director's beats (director.play), an experience (experience.launch)
            director: this.directing?.state() ?? null,
            experience: new URLSearchParams(location.search).get('experience'),
          });
        }

        return plain({ activity: a ? 'chartroom' : 'menu', address: location.search, skin: wornSkin(), panels: open });
      },
      activity: (query) => this.shell.open(query, true),
      camera: (o) => {
        const a = this.app(),
          c = a.camera;

        if (o.follow) {
          a.lookAt(vesselId(a, o.follow));

          return;
        }

        const view: ViewGoal = {};

        if (o.dist !== undefined) view.dist = o.dist;

        if (o.yaw !== undefined) view.yaw = o.yaw;

        if (o.pitch !== undefined) view.pitch = o.pitch;
        c.jumpTo(o.x ?? c.goal.target.x, o.z ?? c.goal.target.z, view);
      },
      lens: (name, on) => {
        // (the built-in lenses, `sea`, and any a plugin adds: render.lenses); the app's own switch toggles, so a lens
        // already as asked is left
        const a = this.app(),
          own = LENS_NAMES.find((n) => n === name),
          now = own ? a.lens[own] : a.pluginLenses().find((l) => l.id === name)?.on;

        if (name === 'sea' || now === undefined || now !== on) a.setLens(name);
      },
      panel: (id, open) => {
        const el = document.getElementById(id),
          a = this.act();

        if (!el) {
          const ids = Array.from(document.querySelectorAll<HTMLElement>('.paper[id]'))
            .filter((e) => e.dataset.keep !== 'page')
            .map((e) => e.id);

          throw new Error(`no panel '${id}' on the page (${ids.join(', ') || 'none'})`);
        }

        // the page's own (the agent badge and its Revoke) can't be hidden by an agent
        if (el.dataset.keep === 'page') throw new Error(`'${id}' is the page's, not a panel`);

        // the Chart Room's card is the room's: it draws the one its state names (hidden here, the next draw showed
        // it again), so it closes through the room
        if (a instanceof DevelopApp && id === 'cr-card' && !open) {
          a.room.openCard(null);

          return;
        }

        el.classList.toggle('hidden', !open);
      },
      skin: async (id) => {
        const a = this.shell.activity;

        if (!SKINS.some((k) => k.id === id) && !/^mod:[a-z0-9][a-z0-9.-]*$/.test(id))
          throw new Error(
            `no skin '${id}' (the game's: ${SKINS.map((k) => k.id).join(', ')}; a mod's or a module's: mod:<its id>)`,
          );

        if (a?.setSkin) await a.setSkin(id);
        else {
          const { wearSkin } = await import('./skins');
          await wearSkin(id);
        }
      },
      action: (name) => {
        const fn = this.app().present.actions.get(name);

        if (fn) fn(new KeyboardEvent('keydown'));
        else dispatchEvent(new KeyboardEvent('keydown', { key: keyOf(this.app(), name) }));
      },
      pick: (entity) => {
        const a = this.app();

        // a turbine by its site id (its SCADA card); else a vessel
        if (entity !== null && turbineSites(a.game).some((s) => s.id === entity)) {
          a.ui.view.selectedSite = entity;

          return;
        }

        a.ui.view.selectedSite = null;
        a.select(entity === null ? null : vesselId(a, entity), false);
      },
      experience: async (m) => {
        const exp = experienceFrom(m);

        const restart = (): void => {
          void launch(this.shell, exp, restart).then((d) => (this.directing = d));
        };

        this.directing?.stop();
        this.directing = await launch(this.shell, exp, restart);

        return plain({ id: exp.id, kind: exp.kind, address: location.search });
      },
      director: (beats) => {
        if (beats === null) {
          this.directing?.stop();
          this.directing = null;

          return null;
        }

        this.directing?.stop();
        this.directing = new Director(this.app(), directorBeats(beats), {
          auto: 0.6,
          kiosk: false,
          onEnd: () => undefined,
        });

        return this.directing.state();
      },
      clock: (o) => {
        const t = this.app().time;

        if (o.pause === true && !t.paused) t.togglePause();
        else if (o.pause === false && t.paused) t.togglePause();

        if (o.speed !== undefined) t.setSpeed(o.speed);

        return { paused: t.paused, speed: t.speed };
      },
    };
  }
}

/** The key an action is bound to (for a built-in action without a plugin's handler). */
/** A vessel's id (a crew and her boat: what the card and the camera take), or why not, before anything takes it (a
 *  card that took an id naming nothing threw at every frame after). */
function vesselId(app: App, id: string): string {
  const s = app.game.store;

  if (s.has(id, CREW) && s.has(id, VESSEL)) return id;

  throw new Error(
    `no vessel '${id}' (the vessels: ${s
      .ids(CREW)
      .filter((v) => s.has(v, VESSEL))
      .join(', ')})`,
  );
}

function keyOf(app: App, action: string): string {
  const key = Object.entries(app.present.keyMap()).find(([, a]) => a === action)?.[0];

  if (!key)
    throw new Error(
      `no key does '${action}' (${[...new Set([...app.present.actions.keys(), ...Object.values(app.present.keyMap())])].join(', ')})`,
    );

  return key.replace(/^(ctrl|shift)\+/, '');
}

const wanted = (v: string | null): Level | null => LEVELS.find((l) => l === v) ?? null;

/** The page's host; `?agent=<level>` grants a level (a player's build: no more than play). */
export function pageHost(shell: Shell): EngineHost {
  const asked = wanted(new URLSearchParams(location.search).get('agent')) ?? 'play';
  const cap: Level = import.meta.env.DEV ? 'author' : 'play';
  const host = new EngineHost(levelRank(asked) > levelRank(cap) ? cap : asked);
  addCalls(host, new PageWorld(shell));
  window.oogHost = host;

  return host;
}

/** (development) The dev bridge: calls from `oog mcp --attach` through the dev server, with the game's token. */
export function openBridge(host: EngineHost, signal: AbortSignal): void {
  const hot = import.meta.hot;

  if (!import.meta.env.DEV || !hot || !new URLSearchParams(location.search).has('bridge')) return;
  const token = Math.random().toString(36).slice(2, 8).toUpperCase();
  host.granted = 'observe';
  const badge = document.createElement('div');
  badge.id = 'agentBadge';
  badge.className = 'paper';
  badge.dataset.keep = 'page'; // (the page's, not an activity's: the shell keeps it across swaps)
  document.body.append(badge);
  let client = '';

  const show = (extra = ''): void => {
    badge.textContent = client ? `Agent: ${client} · ${host.granted} ` : `Agent bridge · token ${token} `;

    if (client) {
      const b = document.createElement('button'),
        share = document.createElement('button');

      b.textContent = 'Revoke';
      b.onclick = () => {
        host.granted = 'observe';
        client = '';
        viewShare.stop();
        show(' (revoked)');
      };

      // the view shared with the agent: its screenshots are then the page as the designer sees it
      share.textContent = viewShare.on ? 'Stop sharing' : 'Share view';
      share.title = 'Let the agent see the whole page, the HUD too, in its screenshots';
      share.onclick = () => void toggleShare();
      badge.append(share, b);
    }

    if (extra) badge.append(extra);
  };

  /** Share the view with the agent, or stop (the browser asks the designer which tab). */
  const toggleShare = async (): Promise<void> => {
    if (viewShare.on) {
      viewShare.stop();

      return;
    }

    try {
      await viewShare.start();
    } catch (e) {
      show(` (not shared: ${e instanceof Error ? e.message : String(e)})`);
    }
  };

  /** A level above play is the designer's to give. */
  const ask = (who: string, level: Level): Promise<boolean> =>
    new Promise((ok) => {
      show();
      const q = document.createElement('span');
      q.textContent = ` ${who} asks for '${level}': `;

      const yes = document.createElement('button'),
        no = document.createElement('button');

      yes.textContent = 'Allow';
      no.textContent = 'Deny';
      yes.onclick = () => ok(true);
      no.onclick = () => ok(false);
      q.append(yes, no);
      badge.append(q);
    });

  show();
  viewShare.watch(() => show());

  /** The calls running, by the bridge's id: a cancel stops one. */
  const running = new Map<Json, AbortController>();

  hot.on('oog:cancel', (msg: Json) => {
    if (isJsonObject(msg) && msg.token === token) running.get(msg.id ?? null)?.abort();
  });

  hot.on('oog:call', (msg: Json) => {
    void (async () => {
      if (!isJsonObject(msg) || signal.aborted) return;

      const id = msg.id,
        reply = (r: JsonObject): void => hot.send('oog:reply', { ...r, id });

      // (another game's call: it answers its own; this one says it has it)
      if (msg.token !== token) return;
      hot.send('oog:ack', { id });

      const who = textOf(msg.client ?? 'agent'),
        level = wanted(textOf(msg.level)) ?? 'play';

      if (who !== client || levelRank(level) > levelRank(host.granted)) {
        const granted = levelRank(level) <= levelRank('play') || (await ask(who, level));
        client = who;
        host.granted = granted ? level : 'play';
        host.client = who;
        show();
      }

      // its progress sent as it goes (the dev server streams it to the agent); a cancel stops it
      const ctl = new AbortController();
      running.set(id ?? null, ctl);

      try {
        const progress = (done: number, total: number | null, message: string): void =>
          hot.send('oog:progress', { id, done, total, message });

        reply({
          ok: true,
          result: await host.call(textOf(msg.name), msg.args ?? {}, { by: who, progress, signal: ctl.signal }),
        });
      } catch (e) {
        reply({
          ok: false,
          code: e instanceof HostError ? e.code : null,
          error: e instanceof Error ? e.message : String(e),
        });
      } finally {
        running.delete(id ?? null);
      }
    })();
  });
}
