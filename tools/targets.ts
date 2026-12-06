// Where `oog mcp` and `oog call` send the protocol's calls (docs/architecture.md section 10.4):
//   headless  the engine host in this process (tools/agent-node.ts, bundled by esbuild): no view
//   browser   the game in headless Chrome, driven over the DevTools protocol (as snap.mjs is); screenshots of the page
//   attach    the designer's running game, through the dev server's bridge (tools/oog-dev.ts), paired by a token
// Each is a Target: { call(name, args, { progress, signal, by }), close() }.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isJsonObject, isNumber, isString, objectOf, valueAt, type Json, type JsonObject } from '../src/kernel/json.ts';
import { packFile, type PACK_DIRS } from '../src/platform/content/folders.ts';
import type { CallContext, Level } from '../src/agent/protocol.ts';
import type * as AgentNode from './agent-node.ts';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The headless host's bundle (tools/agent-node.ts, for Node). */
export const BUNDLE = join(ROOT, 'node_modules/.oog/agent-node.mjs');

/** A pack's file on disk: `publicFile('core', 'fleet.json')` (the packs' folders: src/platform/content/folders.ts). */
export const publicFile = (kind: keyof typeof PACK_DIRS, file: string): string =>
  join(ROOT, 'public', packFile(kind, file));

/** The levels a connection may be granted (the host's own list: src/agent/protocol.ts). */
export const LEVELS = ['observe', 'play', 'direct', 'author'] as const satisfies readonly Level[];

/** A level named on the command line, if it is one. */
export const levelOf = (s: string | undefined): Level | undefined => LEVELS.find((l) => l === s);

/** What a call may be given: a way to report progress, a signal to stop it, who is calling. */
export type CallOptions = Partial<CallContext>;

/** Where the calls go. */
export interface Target {
  call(name: string, args?: Json, cx?: CallOptions): Promise<Json>;
  close(): Promise<void>;
}

/** A call that could not be made, with the host's code for why ('bad-args', 'not-granted'…). */
export class CallError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

/** An error's code, if it carries one (the host's HostError, a CallError). */
export const codeOf = (e: Error): string | undefined => ('code' in e && isString(e.code) ? e.code : undefined);

/** JSON text as plain data, for the caller to read with the kernel's guards. */
export function parseJson(text: string): Json {
  // SAFETY: JSON.parse returns JSON values only
  return JSON.parse(text) as Json;
}

/** Build the host's bundle for Node. */
export async function buildBundle(): Promise<void> {
  await build({
    entryPoints: [join(ROOT, 'tools/agent-node.ts')],
    outfile: BUNDLE,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'error',
    alias: { '@oog/api': join(ROOT, 'src/api/index.ts') },
    loader: { '.css': 'empty', '.glsl': 'text' },
  });
}

/** The host's bundle, imported: as it was last built (a build that changed it, a copy of its own), or the one this
 *  process has (a worker's runs). */
export async function importBundle(fresh = true): Promise<typeof AgentNode> {
  const href = pathToFileURL(BUNDLE).href,
    // (by its content, not the clock: a module imported is never freed, so a new address for every headless target
    // kept a whole engine for each, and a server checking module after module grew ~50 MB a check; a session's state
    // is its own, not the engine module's, so targets of one build share it)
    built = fresh ? createHash('sha1').update(readFileSync(BUNDLE)).digest('hex').slice(0, 16) : null;

  // SAFETY: the bundle is tools/agent-node.ts built by buildBundle (the caller builds it first)
  return (await import(built ? `${href}?b=${built}` : href)) as typeof AgentNode;
}

/** The headless host: tools/agent-node.ts bundled for Node, then imported. */
export async function headlessTarget(level: Level = 'direct'): Promise<Target> {
  await buildBundle();
  const { host } = (await importBundle()).headless(ROOT, level);
  host.client = 'oog';

  return {
    call: async (name, args = {}, cx = {}) => {
      try {
        return await host.call(name, args, cx);
      } catch (e) {
        if (!(e instanceof Error)) throw e;

        throw new CallError(e.message, codeOf(e));
      }
    },
    close: () => Promise.resolve(),
  };
}

const sleep = (ms: number) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });

interface DevServer {
  url: string;
  close(): Promise<void>;
}

/** A dev server for the browser target, unless one is given (`--url`). */
async function devServer(url: string | undefined): Promise<DevServer> {
  if (url) return { url, close: () => Promise.resolve() };
  const { createServer } = await import('vite');

  const server = await createServer({
    root: ROOT,
    configFile: join(ROOT, 'vite.config.ts'),
    server: { port: 0, host: '127.0.0.1' },
    logLevel: 'error',
  });

  await server.listen();
  const addr = server.httpServer?.address();

  if (!addr || isString(addr)) throw new Error('the dev server has no port');

  return { url: `http://127.0.0.1:${addr.port}/`, close: () => server.close() };
}

const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Headless Chrome on a profile of its own, and `end()`, which stops it and removes the profile however
 *  this process ends (close, an error, exit, Ctrl+C, the MCP client's SIGTERM). Before, each run left its profile in
 *  the temp folder, and an `oog mcp` killed by its client left Chrome running. */
/** A headless Chrome of our own, and how to stop it. */
interface Chrome {
  end: () => void;
}

function launchChrome(args: string[]): Chrome {
  const chrome = process.env.CHROME ?? 'google-chrome',
    profile = mkdtempSync(join(tmpdir(), 'oog-')),
    // (its own process group, so its helpers, which write to the profile as they go, are stopped with it)
    proc = spawn(chrome, [`--user-data-dir=${profile}`, ...args], { stdio: 'ignore', detached: true });

  let ended = false;

  // (sync, so it can run on exit: the whole group is stopped at once, so nothing writes to the profile after it)
  const end = () => {
    if (ended) return;
    ended = true;
    process.off('exit', end);

    try {
      if (proc.pid !== undefined) process.kill(-proc.pid, 'SIGKILL');
    } catch {
      // (already gone)
    }

    pause(100);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
  };

  process.once('exit', end);

  for (const [sig, n] of [
    ['SIGINT', 2],
    ['SIGTERM', 15],
    ['SIGHUP', 1],
  ] as const)
    process.once(sig, () => process.exit(128 + n));

  return { end };
}

export interface BrowserOptions {
  level?: Level;
  /** A dev server already running (else one is started). */
  url?: string;
  /** The window, as `1600x900`. */
  size?: string;
}

/** The game in headless Chrome: the page's own host (`window.oogHost`), granted `level` by the address. */
export async function browserTarget(o: BrowserOptions = {}): Promise<Target> {
  const dev = await devServer(o.url),
    [W = 1600, H = 900] = (o.size ?? '1600x900').split('x').map(Number);

  const port = 9300 + Math.floor(Math.random() * 500);

  const { end } = launchChrome([
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--window-size=${W},${H}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--use-angle=vulkan',
    '--enable-features=Vulkan',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ]);

  try {
    return await drive({ port, W, H, level: o.level ?? 'direct', dev, end });
  } catch (e) {
    end();
    await dev.close();
    throw e;
  }
}

/** A page of the game in headless Chrome, for a test that works its DOM (the copilot's run): an address at
 *  the dev server, and an expression evaluated in the page (awaited). */
export interface BrowserPage {
  evaluate(expression: string): Promise<Json>;
  close(): Promise<void>;
}

export async function browserPage(query: string, o: BrowserOptions = {}): Promise<BrowserPage> {
  const dev = await devServer(o.url),
    [W = 1600, H = 900] = (o.size ?? '1600x900').split('x').map(Number),
    port = 9300 + Math.floor(Math.random() * 500);

  const { end } = launchChrome([
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--window-size=${W},${H}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--use-angle=vulkan',
    '--enable-features=Vulkan',
    'about:blank',
  ]);

  const close = async () => {
    end();
    await dev.close();
  };

  try {
    const ws = new WebSocket(await pageSocket(port));
    await new Promise((r) => {
      ws.addEventListener('open', r);
    });
    let id = 0;
    const pending = new Map<number, (msg: Json) => void>();

    ws.addEventListener('message', (m: MessageEvent<string>) => {
      const msg = parseJson(m.data),
        at = valueAt(msg, '/id');

      if (isNumber(at)) {
        pending.get(at)?.(msg);
        pending.delete(at);
      }
    });

    const send = (method: string, params: Json = {}) =>
      new Promise<Json>((r) => {
        const i = ++id;
        pending.set(i, r);
        ws.send(JSON.stringify({ id: i, method, params }));
      });

    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `${dev.url}${query}` });

    return {
      evaluate: async (expression) => {
        const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }),
          failed = valueAt(r, '/result/exceptionDetails/exception/description');

        if (isString(failed)) throw new Error(failed.split('\n')[0]);

        return valueAt(r, '/result/result/value') ?? null;
      },
      close: async () => {
        ws.close();
        await close();
      },
    };
  } catch (e) {
    await close();
    throw e;
  }
}

/** The page Chrome opened, and how to reach it. */
interface Driven {
  port: number;
  W: number;
  H: number;
  level: Level;
  dev: DevServer;
  end: () => void;
}

/** The page's debugging socket, once Chrome lists it. */
async function pageSocket(port: number): Promise<string> {
  for (let i = 0; i < 60; i++) {
    await sleep(200);

    try {
      const list = parseJson(await (await fetch(`http://127.0.0.1:${port}/json/list`)).text());
      const page = (Array.isArray(list) ? list : []).find((t) => isJsonObject(t) && t.type === 'page');
      const ws = valueAt(page, '/webSocketDebuggerUrl');

      if (isString(ws)) return ws;
    } catch {
      // (not up yet)
    }
  }

  throw new Error('chrome did not start (set CHROME to its path)');
}

/** Drive the page Chrome opened: the game at the dev server, its host, the calls. */
async function drive({ port, W, H, level, dev, end }: Driven): Promise<Target> {
  const ws = new WebSocket(await pageSocket(port));
  await new Promise((r) => {
    ws.addEventListener('open', r);
  });
  let id = 0;

  const pending = new Map<number, (msg: Json) => void>(),
    progress = new Map<number, NonNullable<CallOptions['progress']>>();

  ws.addEventListener('message', (m: MessageEvent<string>) => {
    const msg = parseJson(m.data),
      at = valueAt(msg, '/id');

    if (isNumber(at)) {
      pending.get(at)?.(msg);
      pending.delete(at);
    } else if (valueAt(msg, '/method') === 'Runtime.bindingCalled' && valueAt(msg, '/params/name') === 'oogProgress') {
      const payload = valueAt(msg, '/params/payload'),
        p = objectOf(isString(payload) ? parseJson(payload) : null);

      if (isNumber(p.call) && isNumber(p.done))
        progress.get(p.call)?.(p.done, isNumber(p.total) ? p.total : null, isString(p.message) ? p.message : '');
    }
  });

  const send = (method: string, params: Json = {}) =>
    new Promise<Json>((r) => {
      const i = ++id;
      pending.set(i, r);
      ws.send(JSON.stringify({ id: i, method, params }));
    });

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Runtime.addBinding', { name: 'oogProgress' });
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  const page = new URL(dev.url);

  page.searchParams.set('agent', level); // (an address with a query of its own keeps it)
  await send('Page.navigate', { url: page.href });

  // the page's host, once the shell is up
  for (let i = 0; i < 150; i++) {
    const r = await send('Runtime.evaluate', { expression: 'Boolean(window.oogHost)', returnByValue: true });

    if (valueAt(r, '/result/result/value') === true) break;
    await sleep(200);
  }

  let n = 0;

  return {
    call: async (name, args = {}, cx = {}) => {
      if (name === 'view.screenshot') {
        // (a loading screen fading out, its work done, is waited out: a picture taken just after a session.new or an
        // experience's launch showed it half gone over the page; one still loading is what the page shows)
        await send('Runtime.evaluate', {
          expression: `new Promise((r) => {
            const t0 = performance.now(),
              tick = () =>
                document.querySelector('#loading.done') && performance.now() - t0 < 2000
                  ? setTimeout(tick, 50)
                  : requestAnimationFrame(() => requestAnimationFrame(r));
            tick();
          })`,
          awaitPromise: true,
        });

        // a size asked for: the page scaled to fit it, its shape kept (the page itself stays at --size)
        const want = objectOf(args),
          w = isNumber(want.width) && want.width > 0 ? want.width : null,
          h = isNumber(want.height) && want.height > 0 ? want.height : null;

        let clip: JsonObject | undefined;

        if (w || h) {
          const m = await send('Page.getLayoutMetrics', {}),
            vw = Number(valueAt(m, '/result/cssVisualViewport/clientWidth') ?? 0),
            vh = Number(valueAt(m, '/result/cssVisualViewport/clientHeight') ?? 0),
            scale = Math.min(w ? w / vw : Infinity, h ? h / vh : Infinity);

          if (vw > 0 && vh > 0 && Number.isFinite(scale)) clip = { x: 0, y: 0, width: vw, height: vh, scale };
        }

        const shot = await send('Page.captureScreenshot', clip ? { format: 'png', clip } : { format: 'png' });

        return { mime: 'image/png', data: valueAt(shot, '/result/data') ?? null };
      }

      const tag = ++n;

      if (cx.progress) progress.set(tag, cx.progress);
      const expr = `window.oogHost.call(${JSON.stringify(name)}, ${JSON.stringify(args)}, { by: ${JSON.stringify(cx.by ?? 'agent')}, progress: (d, t, m) => window.oogProgress(JSON.stringify({ call: ${tag}, done: d, total: t, message: m })) })`;
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      progress.delete(tag);

      const failed = valueAt(r, '/result/exceptionDetails');

      if (failed !== undefined) {
        const desc = valueAt(failed, '/exception/description'),
          plain = valueAt(failed, '/text'),
          text = isString(desc) ? desc : isString(plain) ? plain : 'the call failed';

        throw new CallError(text.split('\n')[0] ?? text, /\[(\S+)\]/.exec(text)?.[1]);
      }

      return valueAt(r, '/result/result/value') ?? null;
    },
    close: async () => {
      ws.close();
      end();
      await dev.close();
    },
  };
}

export interface AttachOptions {
  level?: Level;
  /** The dev server the designer's game runs on. */
  url?: string;
  /** The token the game shows (`?bridge=1`). */
  token?: string;
  /** Who is calling, as the designer's badge shows it. */
  client?: string;
}

/** The designer's game, through the dev server's bridge: paired with the token the game shows. */
export function attachTarget(o: AttachOptions = {}): Target {
  const url = (o.url ?? 'http://127.0.0.1:8808/').replace(/\/?$/, '/'),
    token = o.token;

  if (!token) throw new Error('attach needs the token the game shows (--token): open the game with ?bridge=1');

  const post = (path: string, body: Json, signal?: AbortSignal) =>
    fetch(`${url}__oog/bridge${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });

  return {
    // (the answer streams as JSON lines: the call's id, its progress, then the result; an abort cancels it in the game)
    call: async (name, args = {}, cx = {}) => {
      const r = await post('', { token, level: o.level ?? 'play', client: o.client ?? 'agent', name, args });

      let id: Json = null,
        last: Json = null,
        rest = '';

      const cancel = () => {
        if (id !== null) void post('/cancel', { token, id }).catch(() => undefined);
      };

      cx.signal?.addEventListener('abort', cancel, { once: true });

      const line = (text: string) => {
        if (!text.trim()) return;

        const j = objectOf(parseJson(text)),
          p = j.progress;

        if (j.call !== undefined) id = j.call;
        else if (isJsonObject(p))
          cx.progress?.(
            isNumber(p.done) ? p.done : 0,
            isNumber(p.total) ? p.total : null,
            isString(p.message) ? p.message : '',
          );
        else last = j;
      };

      try {
        if (!r.body) throw new Error('the bridge sent no answer');

        const reader = r.body.getReader(),
          utf8 = new TextDecoder();

        // (a character may be split across chunks: the decoder keeps its first bytes for the next)
        for (let c = await reader.read(); !c.done; c = await reader.read()) {
          rest += utf8.decode(c.value, { stream: true });
          const lines = rest.split('\n');
          rest = lines.pop() ?? '';

          for (const l of lines) line(l);
        }

        line(rest + utf8.decode());
      } finally {
        cx.signal?.removeEventListener('abort', cancel);
      }

      const answer = objectOf(last);

      if (answer.ok !== true)
        throw new CallError(
          isString(answer.error) ? answer.error : 'no answer',
          isString(answer.code) ? answer.code : undefined,
        );

      return answer.result ?? null;
    },
    close: () => Promise.resolve(),
  };
}
