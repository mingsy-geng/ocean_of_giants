#!/usr/bin/env node
// `oog`, the engine's command line (docs/architecture.md section 10): the agents' and the modders' tools.
// TypeScript that Node runs as it is (its types stripped).
//   node tools/oog.ts mod build [<id>]  mods/<id>/index.ts -> public/mods/<id>/code/index.js (none named: all)
//   node tools/oog.ts mod dev <id>      the same, again on every change (the running game reloads it)
//   node tools/oog.ts mcp [--headless | --browser | --attach] [--level observe|play|direct|author] [--url U]
//                         [--token T] [--expose commands]       the MCP server on stdio
//   node tools/oog.ts call <name> ['<json args>'] [the same target options]     one call, its result as JSON
//   node tools/oog.ts new <kind> <id>       module.scaffold; then `oog call module.check '{"id":"<id>"}' --level author`
//   node tools/oog.ts docs                  the generated reference: docs/reference/
//   node tools/oog.ts study <id> [--seeds N] [--workers N] [--out F]   a study experience, headless, to its CSV
//   node tools/oog.ts --help                 this list
import { context } from 'esbuild';
import { buildMod, codeMods, modOptions } from './mod-build.ts';
import { codeOf, levelOf, parseJson, type Target } from './targets.ts';

const [, , area, verb, id] = process.argv;

/** A command-line option's value (`--level direct`). */
const opt = (k: string): string | undefined => {
  const i = process.argv.indexOf(`--${k}`);

  return i < 0 ? undefined : process.argv[i + 1];
};

/** Whether a flag is given (`--browser`). */
const flag = (k: string): boolean => process.argv.includes(`--${k}`);

const fail = (why: string): never => {
  console.error(`oog: ${why}`);
  process.exit(1);
};

/** The target the options name (headless by default). */
async function target(): Promise<Target> {
  const { headlessTarget, browserTarget, attachTarget } = await import('./targets.ts');
  const { withAuthor } = await import('./author.ts');
  const named = opt('level');

  const level = named
    ? (levelOf(named) ?? fail(`no level '${named}': observe, play, direct or author`))
    : flag('attach')
      ? 'play'
      : area === 'new'
        ? 'author'
        : 'direct';

  // the author's calls run here, in Node; the target gets built code
  if (flag('browser')) return withAuthor(await browserTarget({ level, url: opt('url'), size: opt('size') }), level);

  if (flag('attach'))
    return withAuthor(attachTarget({ level, url: opt('url'), token: opt('token'), client: opt('client') }), level);

  return withAuthor(await headlessTarget(level), level);
}

const need = (v: string | undefined, what: string): string => v ?? fail(`${what}, please`);

/** What the command line takes (`--help`, and after a wrong one). */
const USAGE = `usage:
  oog mod build [<id>]                  a mod's code built (none named: all)
  oog mod dev <id>                      the same, again on every change
  oog mcp [--headless|--browser|--attach] [--level observe|play|direct|author] [--url U] [--token T]
  oog call <name> ['<json args>'] [the same target options]
  oog new <kind> <id>                   a module from a template (then module.check)
  oog docs                              the generated reference (docs/reference/)
  oog study <id> [--seeds N] [--workers N] [--out file.csv]
  oog --help                            this`;

// asked for, the usage is an answer, not a failure
if (area === '--help' || area === '-h' || area === 'help') {
  console.log(USAGE);
  process.exit(0);
}

if (area === 'mod' && verb === 'build') {
  // (every mod with code when none is named, or --all)
  for (const m of id && id !== '--all' ? [id] : codeMods()) {
    await buildMod(m);
    console.log(`oog: ${m} built`);
  }
} else if (area === 'mod' && verb === 'dev') {
  const mod = need(id, 'the mod to watch');

  const ctx = await context({
    ...modOptions(mod),
    plugins: [
      {
        name: 'say',
        setup: (b) => {
          b.onEnd((r) => console.log(`oog: ${mod} built (${r.errors.length} errors)`));
        },
      },
    ],
  });

  await ctx.watch();
  console.log(`oog: watching mods/${mod}; the running game reloads it as it changes`);
} else if (area === 'mcp') {
  const { serve } = await import('./mcp.ts');
  await serve(await target(), { exposeCommands: opt('expose') === 'commands' });
} else if (area === 'call') {
  const t = await target();

  try {
    const args = id && !id.startsWith('--') ? parseJson(id) : {};

    const r = await t.call(need(verb, 'the call'), args, {
      progress: (d, n, m) => process.stderr.write(`\r${m}${n ? ` (${Math.round((d / n) * 100)}%)` : ''}   `),
    });

    process.stdout.write(`${JSON.stringify(r, null, 1)}\n`);
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e));
    const code = codeOf(err);

    console.error(`oog: ${code ? `[${code}] ` : ''}${err.message}`);
    process.exitCode = 1;
  } finally {
    await t.close();
  }
} else if (area === 'new') {
  const t = await target();

  try {
    console.log(
      JSON.stringify(
        await t.call('module.scaffold', { kind: need(verb, 'the kind'), id: need(id, 'the id') }),
        null,
        1,
      ),
    );
  } finally {
    await t.close();
  }
} else if (area === 'study') {
  const { study } = await import('./study.ts');

  const seeds = opt('seeds'),
    workers = opt('workers');

  // a study that won't run says why, without its stack
  try {
    const r = await study(need(verb, 'the study'), {
      seeds: seeds ? Number(seeds) : undefined,
      workers: workers ? Number(workers) : undefined,
      out: opt('out'),
    });

    console.log(JSON.stringify(r, null, 1));
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
} else if (area === 'docs') {
  const { writeDocs } = await import('./docs.ts');
  console.log(`oog: the reference is in ${await writeDocs()}`);
} else fail(USAGE);
