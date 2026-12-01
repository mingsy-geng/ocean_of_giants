// The dev server's oog plugin: what the running game asks of the disk in development, and the agents' way in.
//   the editors' workspace written out as a mod (POST /__oog/mods/<id> with { manifest, files }:
//       public/mods/<id>/pack.json and its files). Only under public/mods/, only paths inside the mod's folder, JSON.
//   the dev bridge (POST /__oog/bridge with { token, level, client, name, args }): the call goes to the game over
//       Vite's own socket (the `oog:call` event); the game checks the token it shows, asks the designer for a level
//       above play, makes the call and answers (`oog:reply`). The answer is a stream of JSON lines: the call's
//       id first ({ call }), its progress as it goes ({ progress }), then the result; POST /__oog/bridge/cancel with
//       { token, id } stops it.
//   a mod's built code (public/mods/<id>/code/index.js) built from mods/<id>/ as the game asks for it, when it
//       is older than its source: `?mods=` and the mod manager load a mod's code from there, not from a bundle.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { buildMod } from './mod-build.ts';
import { fromJSON, isJsonObject, isNumber, type Json, type JsonObject } from '../src/kernel';
import { PACK_DIRS } from '../src/platform/content/folders.ts';

const MODS = fileURLToPath(new URL(`../public/${PACK_DIRS.mods}/`, import.meta.url));

const body = (req: IncomingMessage): Promise<string> =>
  new Promise((ok, fail) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => {
      s += c;

      if (s.length > 20e6) fail(new Error('too big'));
    });
    req.on('end', () => ok(s));
    req.on('error', fail);
  });

/** Write a mod's files under public/mods/<id>/ (each path kept inside it). */
export function writeMod(id: string, manifest: JsonObject, files: JsonObject): string[] {
  if (!/^[a-z0-9][a-z0-9.-]*$/.test(id)) throw new Error(`not a mod id: ${id}`);

  const root = join(MODS, id),
    written: string[] = [];

  const all = Object.entries({ 'pack.json': manifest, ...files });

  // (every path checked before anything is written)
  for (const [path] of all) {
    const full = normalize(join(root, path));

    if (!full.startsWith(root + sep) || !path.endsWith('.json')) throw new Error(`not a file of the mod: ${path}`);
  }

  for (const [path, value] of all) {
    const full = normalize(join(root, path));
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, `${JSON.stringify(value, null, 2)}\n`);
    written.push(path);
  }

  return written;
}

async function handle(req: IncomingMessage, res: ServerResponse, id: string): Promise<void> {
  try {
    const parsed = fromJSON(await body(req));

    if (!isJsonObject(parsed) || !isJsonObject(parsed.manifest) || !isJsonObject(parsed.files))
      throw new Error('send { manifest, files }');
    const written = writeMod(id, parsed.manifest, parsed.files);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: true, written }));
  } catch (e) {
    res.statusCode = 400;
    res.end(e instanceof Error ? e.message : String(e));
  }
}

export function oogDev(): Plugin {
  return {
    name: 'oog-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const m = /^\/mods\/([a-z0-9][a-z0-9.-]*)\/code\/index\.js(?:\?|$)/.exec(req.url ?? '');

        const id = m?.[1];

        if (!id) {
          next();

          return;
        }

        void (async () => {
          try {
            await buildMod(id, true);
            next();
          } catch (e) {
            next(e instanceof Error ? e : new Error(String(e)));
          }
        })();
      });

      const waiting = new Map<number, (r: Json) => void>(),
        acked = new Map<number, () => void>(),
        streams = new Map<number, ServerResponse>();

      let n = 0;

      server.ws.on('oog:reply', (data: Json) => {
        if (isJsonObject(data) && isNumber(data.id)) waiting.get(data.id)?.(data);
      });
      // (the game whose token it is says so at once; the others stay quiet)
      server.ws.on('oog:ack', (data: Json) => {
        if (isJsonObject(data) && isNumber(data.id)) acked.get(data.id)?.();
      });
      server.ws.on('oog:progress', (data: Json) => {
        if (isJsonObject(data) && isNumber(data.id))
          streams.get(data.id)?.write(`${JSON.stringify({ progress: data })}\n`);
      });
      server.middlewares.use('/__oog/bridge', (req, res, next) => {
        if (req.method !== 'POST') {
          next();

          return;
        }

        void (async () => {
          res.setHeader('content-type', 'application/x-ndjson');

          try {
            const call = fromJSON(await body(req));

            if (!isJsonObject(call)) throw new Error('send { token, level, client, name, args }');

            // (a cancel: the game whose token it is stops the call)
            if (req.url?.startsWith('/cancel')) {
              server.ws.send({
                type: 'custom',
                event: 'oog:cancel',
                data: { token: call.token ?? null, id: call.id ?? null },
              });
              res.end(`${JSON.stringify({ ok: true })}\n`);

              return;
            }

            const id = ++n;
            let late: ReturnType<typeof setTimeout> | undefined, quiet: ReturnType<typeof setTimeout> | undefined;

            // (every timer cleared and every rejection handled: a call nobody answers must not take the server down)
            const answer = new Promise<Json>((ok, fail) => {
              waiting.set(id, ok);
              late = setTimeout(() => fail(new Error('no answer from the game')), 15 * 60e3);
            });

            const ack = new Promise<void>((ok, fail) => {
              acked.set(id, ok);
              quiet = setTimeout(
                () => fail(new Error('no game with that token (open it with ?bridge=1, use the token it shows)')),
                5000,
              );
            });

            answer.catch(() => undefined);
            server.ws.send({ type: 'custom', event: 'oog:call', data: { ...call, id } });

            let r: Json;

            try {
              await ack;
              res.write(`${JSON.stringify({ call: id })}\n`);
              streams.set(id, res);
              r = await answer;
            } finally {
              clearTimeout(quiet);
              clearTimeout(late);
              acked.delete(id);
              waiting.delete(id);
              streams.delete(id);
            }

            res.end(`${JSON.stringify(r)}\n`);
          } catch (e) {
            res.end(`${JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) })}\n`);
          }
        })();
      });
      server.middlewares.use('/__oog/mods/', (req, res, next) => {
        const id = (req.url ?? '').replace(/^\//, '').split(/[/?]/)[0];

        if (req.method !== 'POST' || !id) {
          next();

          return;
        }

        void handle(req, res, id);
      });
    },
  };
}
