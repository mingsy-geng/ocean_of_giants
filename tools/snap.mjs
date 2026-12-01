#!/usr/bin/env node
// Headless check of a browser page: loads a URL in headless Chrome (DevTools protocol over Node's
// built-in WebSocket, no dependencies), prints console errors/logs, optionally runs JS steps, and saves
// screenshots.
//   node tools/snap.mjs URL OUT.png [--size 1600x900] [--wait 4000] [--step "js" OUT2.png]...
// Each --step evaluates JS in the page (await-able), waits --wait ms, then captures to its PNG ('-' = none);
// a .json target saves the step's return value instead (e.g. frames grabbed from a canvas).
// Note: headless Chrome's Vulkan path loses the WebGL context once ~0.5 s after start on any page; three.js
// restores it, so one 'Context Lost/Restored' pair in the log is the environment, not the page.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);

const url = args[0],
  first = args[1];

const opt = (k, d) => {
  const i = args.indexOf(k);

  return i > 0 ? args[i + 1] : d;
};

const [W, H] = opt('--size', '1600x900').split('x').map(Number);
const wait = +opt('--wait', '4000');
const steps = [];

for (let i = 0; i < args.length; i++) if (args[i] === '--step') steps.push([args[i + 1], args[i + 2]]);

const chrome = process.env.CHROME || 'google-chrome';
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), 'snap-'));

const proc = spawn(
  chrome,
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    `--window-size=${W},${H}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--use-angle=vulkan',
    '--enable-features=Vulkan',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ],
  { stdio: 'ignore', detached: true },
);

// Chrome runs in its own process group on its own profile; both go when this script ends, however it ends.
const ending = () => {
  try {
    process.kill(-proc.pid, 'SIGKILL');
  } catch {
    // (already gone)
  }

  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
};

process.once('exit', ending);

for (const [sig, n] of [
  ['SIGINT', 2],
  ['SIGTERM', 15],
  ['SIGHUP', 1],
])
  process.once(sig, () => process.exit(128 + n));

const sleep = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });

let target;

for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);

  try {
    target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
  } catch {
    // (not listening yet)
  }
}

if (!target) {
  console.error('chrome did not start');
  process.exit(2);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);

await new Promise((r) => {
  ws.addEventListener('open', r);
});

let id = 0;
const pending = new Map();

ws.addEventListener('message', (m) => {
  const msg = JSON.parse(m.data);

  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);

    return;
  }

  if (msg.method === 'Runtime.consoleAPICalled')
    console.log(
      `[console.${msg.params.type}]`,
      msg.params.args
        .map((a) => a.value ?? a.description ?? '')
        .join(' ')
        .slice(0, 800),
    );

  if (msg.method === 'Runtime.exceptionThrown')
    console.log('[exception]', msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);

  if (msg.method === 'Log.entryAdded' && msg.params.entry.level !== 'verbose')
    console.log(`[log.${msg.params.entry.level}]`, msg.params.entry.text.slice(0, 400));
});

const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id;
    pending.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });

await send('Runtime.enable');

await send('Log.enable');

await send('Page.enable');

await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });

await send('Page.navigate', { url });

await sleep(wait);

const shot = async (file) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(file, Buffer.from(r.result.data, 'base64'));
  console.log('saved', file);
};

const gl = process.env.NOPROBE
  ? { result: { result: { value: 'probe skipped' } } }
  : await send('Runtime.evaluate', {
      expression: `(() => { const c = document.createElement('canvas').getContext('webgl2'); const d = c && c.getExtension('WEBGL_debug_renderer_info'); return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'no webgl2'; })()`,
      returnByValue: true,
    });

console.log('[gpu]', gl.result?.result?.value);

if (first && first !== '-') await shot(first);

for (const [js, file] of steps) {
  const r = await send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true });

  if (r.result?.exceptionDetails) console.log('[step error]', r.result.exceptionDetails.exception?.description);
  else if (r.result?.result?.value !== undefined)
    console.log('[step]', JSON.stringify(r.result.result.value).slice(0, 600));

  if (file && file.endsWith('.json')) {
    writeFileSync(file, JSON.stringify(r.result?.result?.value ?? null));
    console.log('saved', file);
    continue;
  }

  await sleep(wait);

  if (file && file !== '-') await shot(file);
}

ws.close();

process.exit(0);
