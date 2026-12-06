// The author's calls (docs/architecture.md section 10.3): an agent writes TypeScript modules that
// hot-load, in a loop of calls. They run here, in the `oog` process (esbuild, tsc, ESLint, oxlint and vitest live in
// Node, never in the page); the game only receives built code (`mods.load`, `script.exec`) on its target:
//   module.scaffold(kind, id)   a template that passes its checks (templates.ts), in mods/.scratch/<id>/
//   module.write(id, files)     its files written (paths kept inside its folder)
//   module.read(id)             its files, as they are
//   module.check(id)            structured diagnostics: build, types, lint, the pack, its tests, unload, determinism
//   module.load(id, target)     built and loaded into a fork (a headless session here) or live (the target)
//   module.unload / logs        out again; what its code said (api.log)
//   mods.promote(id)            the scratch module kept as a mod (mods/<id>/, public/mods/<id>/, its code built)
//   script.run(source, target)  a TypeScript snippet with { api, game, query, dispatch }, run once; its source logged
import { build, transform, type BuildFailure } from 'esbuild';
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, normalize, relative, sep } from 'node:path';
import type * as TS from 'typescript';
import { isJsonObject, isNumber, isString, objectOf, valueAt, type Json, type JsonObject } from '../src/kernel/json.ts';
import type { Level } from '../src/agent/protocol.ts';
import { KINDS, scaffold } from './templates.ts';
import {
  CallError,
  ROOT,
  headlessTarget,
  importBundle,
  parseJson,
  publicFile,
  type CallOptions,
  type Target,
} from './targets.ts';

/** The project's oxlint config for scratch modules (in .oog): the same rules and plugins (by absolute paths),
 *  without the ignore of mods/.scratch/. */
function scratchOxlintConfig(): string {
  const base = readFileSync(join(ROOT, 'oxlint.config.ts'), 'utf8'),
    out = join(ROOT, '.oog', 'oxlint.scratch.config.ts');

  if (!base.includes("'mods/.scratch/**',") || !base.includes("specifier: './"))
    throw new Error('oxlint.config.ts changed: the scratch config cannot be made from it');

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(
    out,
    base
      .replace("    'mods/.scratch/**',\n", '')
      .replace("    '.oog/**',\n", '')
      .replace(/specifier: '\.\//g, `specifier: '${ROOT.replace(/\/$/, '')}/`),
  );

  return out;
}

const SCRATCH = join(ROOT, 'mods/.scratch');

const dirOf = (id: string): string => {
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(id)) throw new CallError(`not a module id: '${id}'`, 'bad-args');

  return join(SCRATCH, id);
};

/** A module's folder: the scratch one, or (`shipped`: to read, check or load, never to write)
 *  a mod the game ships or one promoted, seen as a module (shippedView). */
const need = (id: string, shipped = false): string => {
  const d = dirOf(id);

  if (existsSync(join(d, 'pack.json'))) return d;
  const view = shipped ? shippedView(id) : null;

  if (view) return view;

  throw new CallError(`no module '${id}' (module.scaffold makes one)`, 'refused');
};

/** Where a shipped mod's view keeps its files. */
const SHIPPED = join(ROOT, '.oog/shipped');

/**
 * A mod the game ships, or one promoted, in a module's layout, to read, check or load: the
 * promotion's split undone (its pack and data from public/mods/<id>/, its code from mods/<id>/ into src/, its tests
 * into test/, importing ../src/ again), made afresh in .oog/shipped/<id>/. Null: no such mod.
 */
function shippedView(id: string): string | null {
  const pub = publicFile('mods', id),
    code = join(ROOT, 'mods', id),
    view = join(SHIPPED, id);

  if (!existsSync(join(pub, 'pack.json'))) return null;
  rmSync(view, { recursive: true, force: true });

  const put = (to: string, text: string | null, from: string): void => {
    mkdirSync(dirname(to), { recursive: true });

    if (text === null) cpSync(from, to);
    else writeFileSync(to, text);
  };

  for (const f of walk(pub)) if (!relative(pub, f).startsWith(`code${sep}`)) put(join(view, relative(pub, f)), null, f);

  for (const f of walk(code)) {
    const rel = relative(code, f);

    if (rel.startsWith(`test${sep}`))
      put(join(view, rel), readFileSync(f, 'utf8').replace(/(['"])\.\.\/(?!src\/|\.\.)/g, '$1../src/'), f);
    else put(join(view, 'src', rel), null, f);
  }

  return view;
}

/** A path in a shipped mod's view, as the files it came from (the diagnostics name those). */
const shippedPath = (id: string, file: string): string => {
  const view = relative(ROOT, join(SHIPPED, id));

  return file
    .replace(`${view}/src/`, `mods/${id}/`)
    .replace(`${view}/test/`, `mods/${id}/test/`)
    .replace(`${view}/`, `${relative(ROOT, publicFile('mods', id))}/`);
};

const walk = (d: string): string[] =>
  existsSync(d)
    ? readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))
    : [];

const json = (path: string): Json => parseJson(readFileSync(path, 'utf8'));

/** A text argument (the call's schema has checked it is one), or ''. */
const text = (v: Json | undefined): string => (isString(v) ? v : '');

/** A diagnostic: where, how bad, what. */
type Diagnostic = {
  stage: Stage;
  severity: 'error' | 'warning';
  message: string;
  file?: string;
  line?: number;
  col?: number;
  rule?: string;
};

/** The calls this layer adds, as the manifest lists them. */
const SPECS = [
  [
    'module.scaffold',
    `Write a new module from a template that passes its checks. Kinds: ${Object.entries(KINDS)
      .map(([k, d]) => `${k} (${d})`)
      .join('; ')}`,
    { kind: { type: 'string', enum: Object.keys(KINDS) }, id: { type: 'string' } },
    ['kind', 'id'],
  ],
  [
    'module.write',
    "Write a module's files ({ path: text }, inside its folder: pack.json, data, src/*.ts, test/*.test.ts).",
    { id: { type: 'string' }, files: { type: 'object', additionalProperties: { type: 'string' } } },
    ['id', 'files'],
  ],
  ['module.read', "A module's files, as they are.", { id: { type: 'string' } }, ['id']],
  [
    'module.check',
    'Check a module: build (esbuild), types (tsc against the Mod API), lint (the zones, anti-slop), the pack (its schemas), its own tests, a clean unload and determinism, on a headless fork. Returns structured diagnostics.',
    { id: { type: 'string' }, stages: { type: 'array', items: { type: 'string' } } },
    ['id'],
  ],
  [
    'module.load',
    "Build a module and load it: into a fork ('fork', the default) or into the target's game ('live'). The fork is a headless session in oog, made at the first call that needs it (with this call's `scenario` and `seed`, else 'whole-farm', seed 7, one ring of turbines) and kept between calls: a later `scenario` or `seed` does not remake it (module.fork { name: 'session.new', args } does, the modules loaded carried into it: module.unload one to leave it out).",
    {
      id: { type: 'string' },
      target: { type: 'string', enum: ['fork', 'live'] },
      scenario: { type: 'string' },
      seed: { type: 'number' },
    },
    ['id'],
  ],
  [
    'module.unload',
    'Unload a module from the fork or the live game: the game is as it was.',
    { id: { type: 'string' }, target: { type: 'string', enum: ['fork', 'live'] } },
    ['id'],
  ],
  [
    'module.logs',
    "What a module's code said (api.log), in the fork or the live game.",
    { id: { type: 'string' }, target: { type: 'string', enum: ['fork', 'live'] } },
    ['id'],
  ],
  [
    'module.fork',
    "The fork's host: any protocol call on the headless session modules load into ('fork' of module.load): { name, args }.",
    { name: { type: 'string' }, args: { type: 'object' } },
    ['name'],
  ],
  [
    'mods.promote',
    'Keep a scratch module as a mod: mods/<id>/ (its code), public/mods/<id>/ (its pack, its built code), so a new game loads it (?mods=<id>).',
    { id: { type: 'string' } },
    ['id'],
  ],
  [
    'script.run',
    "Run a TypeScript snippet once (development): its body gets { api, game, query, dispatch } and may return JSON. Its types are stripped, not checked (module.check checks a module's). Its source is logged (.oog/scripts.jsonl). Target 'fork' (the default: module.load's headless fork, not the session you play) or 'live' (the target's game).",
    { source: { type: 'string' }, target: { type: 'string', enum: ['fork', 'live'] } },
    ['source'],
  ],
] as const satisfies readonly (readonly [string, string, JsonObject, readonly string[]])[];

type AuthorCall = (typeof SPECS)[number][0];

/** An author call's entry in the manifest. */
type AuthorCallInfo = { name: AuthorCall; level: 'author'; doc: string; args: JsonObject };

export const AUTHOR_CALLS: AuthorCallInfo[] = SPECS.map(([name, doc, properties, required]) => ({
  name,
  level: 'author',
  doc,
  args: { type: 'object', properties, required: [...required] },
}));

const authorCall = (name: string): AuthorCall | undefined => AUTHOR_CALLS.find((c) => c.name === name)?.name;

/** Build a module's code (its src/index.ts) to one ES module's text; null if it has no code. */
async function buildCode(dir: string): Promise<string | null> {
  const entry = join(dir, 'src/index.ts');

  if (!existsSync(entry)) return null;

  const r = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    external: ['@oog/api'],
    logLevel: 'silent',
  });

  return r.outputFiles[0]?.text ?? null;
}

/** A module as a pack given whole: its manifest, its data files by path, its built code. */
async function packOf(id: string): Promise<JsonObject> {
  const dir = need(id, true),
    manifest = objectOf(json(join(dir, 'pack.json'))),
    files: JsonObject = {};

  for (const f of Object.values(objectOf(manifest.files)).flatMap((v) => (isJsonObject(v) ? Object.values(v) : [v])))
    if (isString(f)) files[f] = json(join(dir, f));

  return { manifest, files, code: await buildCode(dir) };
}

const at = (file: string) => relative(ROOT, file);

/** An esbuild failure: its messages. */
const isBuildFailure = (e: Error): e is BuildFailure & Error => 'errors' in e && Array.isArray(e.errors);

/** A diagnostic with TypeScript's file: where it is. */
const inFile = (d: TS.Diagnostic): d is TS.Diagnostic & { file: TS.SourceFile } => d.file !== undefined;

const STAGE_NAMES = ['pack', 'build', 'types', 'lint', 'tests', 'unload', 'determinism'] as const;

type Stage = (typeof STAGE_NAMES)[number];

/** Each check's stage, returning its diagnostics. */
const STAGES: Record<Stage, (dir: string, id: string) => Diagnostic[] | Promise<Diagnostic[]>> = {
  async pack(dir) {
    const { checkPack } = await importBundle(false);
    const why = checkPack(ROOT, relative(ROOT, dir));

    return why ? [{ stage: 'pack', severity: 'error', file: at(join(dir, 'pack.json')), message: why }] : [];
  },
  async build(dir) {
    if (!existsSync(join(dir, 'src/index.ts'))) return [];

    try {
      await build({
        entryPoints: [join(dir, 'src/index.ts')],
        bundle: true,
        write: false,
        format: 'esm',
        external: ['@oog/api'],
        logLevel: 'silent',
      });

      return [];
    } catch (e) {
      if (!(e instanceof Error)) throw e;

      if (!isBuildFailure(e)) return [{ stage: 'build', severity: 'error', message: e.message }];

      return e.errors.map((x) => ({
        stage: 'build',
        severity: 'error',
        file: x.location?.file,
        line: x.location?.line,
        col: x.location?.column,
        message: x.text,
      }));
    }
  },
  async types(dir) {
    const files = walk(dir).filter((f) => f.endsWith('.ts'));

    if (!files.length) return [];
    const ts = (await import('typescript')).default;
    const cfg = ts.readConfigFile(join(ROOT, 'tsconfig.json'), (p) => ts.sys.readFile(p));
    const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, ROOT);
    const program = ts.createProgram(files, { ...parsed.options, noEmit: true });

    return ts
      .getPreEmitDiagnostics(program)
      .filter(inFile)
      .filter((d) => normalize(d.file.fileName).startsWith(dir + sep))
      .map((d) => {
        const p = d.file.getLineAndCharacterOfPosition(d.start ?? 0);

        return {
          stage: 'types',
          severity: 'error',
          file: at(d.file.fileName),
          line: p.line + 1,
          col: p.character + 1,
          rule: `TS${d.code}`,
          message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
        };
      });
  },
  async lint(dir) {
    const files = walk(dir).filter((f) => f.endsWith('.ts'));

    if (!files.length) return [];
    const { ESLint } = await import('eslint');
    // (the project's tsconfig leaves scratch modules out: the lint's type-aware parser gets one with this module in)
    const tsconfig = join(ROOT, `.oog/tsconfig.${basename(dir)}.json`);
    mkdirSync(dirname(tsconfig), { recursive: true });
    writeFileSync(
      tsconfig,
      JSON.stringify({
        extends: '../tsconfig.json',
        include: [relative(dirname(tsconfig), dir), '../src'],
        exclude: [],
      }),
    );

    const eslint = new ESLint({
      cwd: ROOT,
      ignore: false,
      overrideConfig: {
        languageOptions: { parserOptions: { projectService: false, project: [tsconfig], tsconfigRootDir: ROOT } },
      },
    });

    const out: Diagnostic[] = [],
      results = await eslint.lintFiles(files);

    // typescript-eslint keeps the program it built for each tsconfig (one a module): a long-lived server checking
    // module after module kept them all, ~270 MB each, until it ran out of memory (at about the 13th)
    (await import('@typescript-eslint/parser')).clearCaches();

    for (const r of results)
      for (const m of r.messages)
        out.push({
          stage: 'lint',
          severity: m.severity === 2 ? 'error' : 'warning',
          file: at(r.filePath),
          line: m.line,
          col: m.column,
          rule: m.ruleId ?? 'eslint',
          message: m.message,
        });

    // the project's oxlint config, minus its ignoring of the scratch folder: `--no-ignore` alone still honours a
    // config's ignorePatterns, so a scratch module was never linted (oxlint found no files, and said so as text)
    const ox = spawnSync('npx', ['oxlint', '-c', scratchOxlintConfig(), '-f', 'json', ...files], {
      cwd: ROOT,
      encoding: 'utf8',
    });

    if (`${ox.stdout}${ox.stderr}`.includes('No files found to lint'))
      out.push({ stage: 'lint', severity: 'error', message: "oxlint found none of the module's files to lint" });

    try {
      const report = parseJson(ox.stdout.slice(ox.stdout.indexOf('{'))),
        found = valueAt(report, '/diagnostics');

      for (const d of Array.isArray(found) ? found : []) {
        const line = valueAt(d, '/labels/0/span/line'),
          col = valueAt(d, '/labels/0/span/column'),
          o = objectOf(d);

        out.push({
          stage: 'lint',
          severity: o.severity === 'error' ? 'error' : 'warning',
          file: isString(o.filename) ? o.filename : undefined,
          line: isNumber(line) ? line : undefined,
          col: isNumber(col) ? col : undefined,
          rule: isString(o.code) ? o.code : undefined,
          message: text(o.message),
        });
      }
    } catch {
      out.push({
        stage: 'lint',
        severity: 'error',
        message: `oxlint's report could not be read: ${ox.stderr || ox.stdout}`.slice(0, 400),
      });
    }

    return out;
  },
  tests(dir) {
    if (!walk(join(dir, 'test')).some((f) => f.endsWith('.test.ts'))) return [];
    const report = join(ROOT, `.oog/vitest-${Date.now()}.json`);
    mkdirSync(dirname(report), { recursive: true });
    spawnSync(
      'npx',
      ['vitest', 'run', '--project', 'mods', relative(ROOT, dir), '--reporter=json', `--outputFile=${report}`],
      { cwd: ROOT, encoding: 'utf8' },
    );

    if (!existsSync(report)) return [{ stage: 'tests', severity: 'error', message: 'the tests did not run' }];

    const r = objectOf(json(report)),
      results = Array.isArray(r.testResults) ? r.testResults : [];

    rmSync(report);

    const failed = results.flatMap((f): Diagnostic[] => {
      const file = objectOf(f),
        asserts = Array.isArray(file.assertionResults) ? file.assertionResults : [];

      return asserts.flatMap((x): Diagnostic[] => {
        const a = objectOf(x),
          line = valueAt(a, '/location/line'),
          why = Array.isArray(a.failureMessages) ? a.failureMessages.filter(isString).join(' ') : '';

        return a.status === 'passed'
          ? []
          : [
              {
                stage: 'tests',
                severity: 'error',
                file: at(text(file.name)),
                line: isNumber(line) ? line : undefined,
                message: `${text(a.fullName)}: ${why.split('\n')[0] ?? ''}`,
              },
            ];
      });
    });

    return r.success === false && !results.length
      ? [...failed, { stage: 'tests', severity: 'error', message: 'the tests failed to run' }]
      : failed;
  },
  async unload(_dir, id) {
    const pack = await packOf(id),
      t = await headlessTarget('author');

    await t.call('session.new', { scenario: 'whole-farm', seed: 7, rings: 1 });

    const before = JSON.stringify(await t.call('inspect.registries')),
      plugins = JSON.stringify(await t.call('inspect.plugins'));

    const out: Diagnostic[] = [];

    for (let round = 1; round <= 2; round++) {
      await t.call('mods.load', pack);
      await t.call('time.advance', { hours: 2, auto: 0.6 });
      await t.call('mods.unload', { id });

      if (
        JSON.stringify(await t.call('inspect.registries')) !== before ||
        JSON.stringify(await t.call('inspect.plugins')) !== plugins
      )
        out.push({
          stage: 'unload',
          severity: 'error',
          message: `after unload ${round}, the registries or plugins are not as they were: something it registered stayed`,
        });
    }

    return out;
  },
  async determinism(_dir, id) {
    const pack = await packOf(id);

    const run = async () => {
      const t = await headlessTarget('author');
      await t.call('session.new', { scenario: 'whole-farm', seed: 7, rings: 1 });
      await t.call('mods.load', pack);
      await t.call('time.advance', { hours: 8, auto: 0.6 });

      return JSON.stringify(valueAt(await t.call('session.snapshot'), '/state'));
    };

    return (await run()) === (await run())
      ? []
      : [
          {
            stage: 'determinism',
            severity: 'error',
            message:
              'two runs from the same seed with it loaded parted: does it use Math.random, the clock, or state outside the store?',
          },
        ];
  },
};

/** The game a call names: the fork (a headless session here) or the target's ('live'). */
type Where = 'fork' | 'live';

const whereOf = (v: Json | undefined): Where => (v === 'live' ? 'live' : 'fork');

/** The author layer over a target: its calls here, the rest passed on. */
export function withAuthor(target: Target, level: Level = 'direct'): Target {
  let fork: Target | null = null;

  const forkHost = async (scenario = 'whole-farm', seed = 7): Promise<Target> => {
    if (!fork) {
      fork = await headlessTarget('author');
      await fork.call('session.new', { scenario, seed, rings: 1 });
    }

    return fork;
  };

  const where = (t: Where) => (t === 'live' ? Promise.resolve(target) : forkHost());

  const write = (id: string, files: JsonObject): Json => {
    const dir = dirOf(id),
      written: string[] = [];

    for (const [path, body] of Object.entries(files)) {
      const full = normalize(join(dir, path));

      if (!full.startsWith(dir + sep)) throw new CallError(`not a file of the module: ${path}`, 'bad-args');

      if (!isString(body)) throw new CallError(`not text: ${path}`, 'bad-args');
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, body);
      written.push(path);
    }

    return { id, folder: relative(ROOT, dir), written };
  };

  const calls: Record<AuthorCall, (a: JsonObject) => Json | Promise<Json>> = {
    'module.scaffold': (a) => {
      const id = text(a.id),
        dir = dirOf(id);

      if (existsSync(dir)) throw new CallError(`module '${id}' is there already (module.read shows it)`, 'refused');

      return write(
        id,
        scaffold(text(a.kind), id, (kind, f) => json(publicFile(kind, f))),
      );
    },
    'module.write': (a) => write(text(a.id), objectOf(a.files)),
    'module.read': (a) => {
      const dir = need(text(a.id), true);

      return Object.fromEntries(walk(dir).map((f) => [relative(dir, f), readFileSync(f, 'utf8')]));
    },
    'module.check': async (a) => {
      const id = text(a.id),
        dir = need(id, true),
        asked = Array.isArray(a.stages) ? a.stages.filter(isString) : [],
        diagnostics: Diagnostic[] = [],
        ran: Json[] = [];

      await headlessTarget('author'); // (builds the headless bundle the pack stage reads)

      for (const s of STAGE_NAMES.filter((x) => !asked.length || asked.includes(x))) {
        // (the game-running stages need the module to build and its pack to load)
        if ((s === 'unload' || s === 'determinism') && diagnostics.some((d) => d.severity === 'error')) {
          diagnostics.push({ stage: s, severity: 'warning', message: 'skipped: fix the errors above first' });
          ran.push({ stage: s, ok: false, skipped: true });
          continue;
        }

        const before = diagnostics.length;

        try {
          diagnostics.push(...(await STAGES[s](dir, id)));
        } catch (e) {
          diagnostics.push({ stage: s, severity: 'error', message: e instanceof Error ? e.message : String(e) });
        }

        // which stages ran and how each went, beside the diagnostics
        ran.push({ stage: s, ok: !diagnostics.slice(before).some((d) => d.severity === 'error') });
      }

      // (a shipped mod's diagnostics name its own files, not its view's)
      if (dir.startsWith(SHIPPED)) for (const d of diagnostics) if (d.file) d.file = shippedPath(id, d.file);

      return { id, ok: !diagnostics.some((d) => d.severity === 'error'), stages: ran, diagnostics };
    },
    'module.load': async (a) => {
      const t = whereOf(a.target),
        pack = await packOf(text(a.id)),
        host =
          t === 'live' ? target : await forkHost(text(a.scenario) || undefined, isNumber(a.seed) ? a.seed : undefined);

      const r = { target: t, ...objectOf(await host.call('mods.load', pack)) };

      // (headless, a module's app hooks don't run: its panel, lens or view is seen in a page)
      return t === 'fork' && pack.code !== null
        ? {
            ...r,
            page: "its app hooks (a panel, a lens, a view) run only in a page: module.load { target: 'live' } with --browser or --attach",
          }
        : r;
    },
    'module.unload': async (a) => (await where(whereOf(a.target))).call('mods.unload', { id: text(a.id) }),
    'module.logs': async (a) => (await where(whereOf(a.target))).call('mods.logs', { id: text(a.id) }),
    'module.fork': async (a) => {
      // (a call's own arguments go in `args`: beside it, they were dropped and the call ran without them)
      const stray = Object.keys(a).filter((k) => k !== 'name' && k !== 'args');

      if (stray.length)
        throw new CallError(
          `module.fork takes { name, args }: ${stray.map((k) => `'${k}'`).join(', ')} go in args (${text(a.name) || 'the call'}'s own arguments)`,
          'refused',
        );

      return (await forkHost()).call(text(a.name), a.args ?? {});
    },
    'mods.promote': async (a) => {
      const id = text(a.id),
        dir = need(id),
        manifest = objectOf(json(join(dir, 'pack.json'))),
        pub = publicFile('mods', id),
        code = join(ROOT, 'mods', id);

      if (existsSync(pub) || existsSync(code)) throw new CallError(`a mod '${id}' is there already`, 'refused');
      mkdirSync(pub, { recursive: true });

      for (const f of walk(dir)) {
        const rel = relative(dir, f);

        if (rel.startsWith(`src${sep}`)) cpSync(f, join(code, rel.replace(/^src[/\\]/, '')));
        // (a mod's code sits at mods/<id>/index.ts: its tests import it from there)
        else if (rel.startsWith(`test${sep}`)) {
          mkdirSync(dirname(join(code, rel)), { recursive: true });
          writeFileSync(join(code, rel), readFileSync(f, 'utf8').replace(/(['"])\.\.\/src\//g, '$1../'));
        } else if (rel !== 'pack.json') cpSync(f, join(pub, rel));
      }

      const built = await buildCode(dir);

      if (built) {
        mkdirSync(join(pub, 'code'), { recursive: true });
        writeFileSync(join(pub, 'code/index.js'), built);
        manifest.code = 'code/index.js';
        manifest.kind = 'code';
      }

      writeFileSync(join(pub, 'pack.json'), `${JSON.stringify(manifest, null, 2)}\n`);
      rmSync(dir, { recursive: true });

      return { id, pack: relative(ROOT, pub), code: built ? relative(ROOT, code) : null, load: `?mods=${id}` };
    },
    'script.run': async (a) => {
      const source = text(a.source),
        t = whereOf(a.target);

      const body = await transform(`export default async ({ api, game, query, dispatch }) => {\n${source}\n};`, {
        loader: 'ts',
        format: 'esm',
        target: 'es2022',
      });

      mkdirSync(join(ROOT, '.oog'), { recursive: true });
      appendFileSync(
        join(ROOT, '.oog/scripts.jsonl'),
        `${JSON.stringify({ at: new Date().toISOString(), target: t, source })}\n`,
      );

      return (await where(t)).call('script.exec', { code: body.code });
    },
  };

  return {
    async call(name: string, args: Json = {}, cx: CallOptions = {}): Promise<Json> {
      const a = objectOf(args);

      if (name === 'inspect.manifest') {
        const m = objectOf(await target.call(name, args, cx)),
          theirs = Array.isArray(m.calls) ? m.calls : [];

        return {
          ...m,
          calls: [...theirs, ...AUTHOR_CALLS.map(({ name: n, level: l, doc }) => ({ name: n, level: l, doc }))],
        };
      }

      const mine = authorCall(name);

      if (name === 'inspect.describe' && a.kind === 'call') {
        const info = AUTHOR_CALLS.find((c) => c.name === a.key);

        if (info) return info;
      }

      if (!mine) return target.call(name, args, cx);

      if (level !== 'author')
        throw new CallError(
          `'${name}' needs the level 'author'; this connection has '${level}' (oog mcp --level author)`,
          'not-granted',
        );

      return calls[mine](a);
    },
    async close() {
      await fork?.close();
      await target.close();
    },
  };
}
