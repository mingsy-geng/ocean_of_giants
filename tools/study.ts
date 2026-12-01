// The batch runner (docs/architecture.md section 11): a study experience (public/data/experiences/<id>.json,
// kind 'study') run headless in worker threads: its scenario over seeds × variants, each variant's commands given at
// the start (a strategy), its mods loaded (a policy in the player's place), each run to its end (the report card done,
// or its own `until`), then its measures (a query and a pointer each) as a row of a CSV.
//   node tools/oog.ts study <id> [--seeds N] [--workers N]
import { availableParallelism } from 'node:os';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { isJsonObject, isNumber, isString, objectOf, valueAt, type Json, type JsonObject } from '../src/kernel/json.ts';
import { ROOT, buildBundle, importBundle, parseJson, publicFile } from './targets.ts';

/** A study's variant: its id and the commands it starts with. */
type Variant = { id: string; commands: { type: string; payload: Json }[] };

/** A measure: a column of the CSV, a query's answer at a pointer. */
type Measure = { name: string; query: string; pointer: string };

/** A study, as its experience gives it (checked as it is read). */
type Study = {
  scenario: string;
  rings?: number;
  mods: string[];
  seeds: { from: number; count: number };
  variants: Variant[];
  measure: Measure[];
  until: Json;
  /** The dev autopilot's bar for answering calls, if the study lets it play. */
  auto?: number;
  out: string;
};

/** A run's row: its variant, its seed, whether it reached its end, then each measure. */
type Row = { variant: string; seed: number; reached: boolean; values: Record<string, Json> };

/** A job for a worker: a variant at a seed (null: no more). */
type Job = { variant: Variant; seed: number } | null;

const listOf = (v: Json | undefined): Json[] => (Array.isArray(v) ? v : []);

const textOf = (v: Json | undefined, what: string): string => {
  if (!isString(v)) throw new Error(`the study's ${what} is not text`);

  return v;
};

/** The study's part of an experience, read and checked. */
function studyOf(exp: JsonObject): Study {
  const S = objectOf(exp.study),
    seeds = objectOf(S.seeds);

  return {
    scenario: textOf(S.scenario, 'scenario'),
    rings: isNumber(S.rings) ? S.rings : undefined,
    mods: listOf(S.mods).filter(isString),
    seeds: { from: isNumber(seeds.from) ? seeds.from : 1, count: isNumber(seeds.count) ? seeds.count : 1 },
    variants: listOf(S.variants).map((v) => {
      const o = objectOf(v);

      return {
        id: textOf(o.id, 'variant id'),
        commands: listOf(o.commands).map((c) => {
          const x = objectOf(c);

          return { type: textOf(x.type, 'command'), payload: x.payload ?? {} };
        }),
      };
    }),
    measure: listOf(S.measure).map((m) => {
      const o = objectOf(m);

      return {
        name: textOf(o.name, 'measure'),
        query: textOf(o.query, 'query'),
        pointer: isString(o.pointer) ? o.pointer : '',
      };
    }),
    until: S.until ?? { query: 'reportCard', pointer: '/done', test: { eq: true } },
    auto: isNumber(S.auto) ? S.auto : undefined,
    out: textOf(S.out, 'out'),
  };
}

/** A CSV cell: a number as it is (to 4 places), text quoted when it must be, anything else as quoted JSON. */
function cell(v: Json | undefined): string {
  if (v == null) return '';

  if (isNumber(v) && Number.isFinite(v)) return String(Math.round(v * 1e4) / 1e4);
  const s = isString(v) ? v : JSON.stringify(v);

  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** One run: a fresh headless session, the variant's commands, to the end, its measures. */
async function run(S: Study, variant: Variant, seed: number): Promise<Row> {
  const { headless } = await importBundle(false);
  const { host } = headless(ROOT, 'direct');
  const start: JsonObject = { scenario: S.scenario, seed, mods: S.mods };

  if (S.rings !== undefined) start.rings = S.rings;
  await host.call('session.new', start);

  for (const c of variant.commands) {
    const r = objectOf(await host.call('command.dispatch', { type: c.type, payload: c.payload }));

    if (r.ok !== true) throw new Error(`${variant.id}: ${c.type} refused: ${isString(r.why) ? r.why : '?'}`);
  }

  const advance: JsonObject = { until: S.until, budget: 3600 };

  if (S.auto !== undefined) advance.auto = S.auto;
  const end = objectOf(await host.call('time.advance', advance));
  const values: Record<string, Json> = {};

  for (const m of S.measure)
    values[m.name] = valueAt(await host.call('query.run', { name: m.query }), m.pointer) ?? null;

  return { variant: variant.id, seed, reached: end.reached === true, values };
}

// (a worker: runs jobs until it is sent null)
if (!isMainThread && parentPort) {
  const port = parentPort;
  // SAFETY: the main thread starts each worker with { study } (study() below)
  const S = (workerData as { study: Study }).study;

  for (;;) {
    const job = await new Promise<Job>((ok) => {
      port.once('message', ok);
    });

    if (!job) break;

    try {
      port.postMessage({ row: await run(S, job.variant, job.seed) });
    } catch (e) {
      port.postMessage({ error: `${job.variant.id} seed ${job.seed}: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  process.exit(0);
}

/** A worker's answer: a row, or why its run failed. */
type Answer = { row: Row } | { error: string };

export interface StudyOptions {
  seeds?: number;
  workers?: number;
  /** The CSV's path (the study's own `out` if not given). */
  out?: string;
}

/** A measure's summary over a variant's runs. */
type Spread = { mean: number; p10: number; p90: number };

/** A variant's summary: its runs, and each measure's spread. */
type SummaryLine = Record<string, Spread | number>;

export interface StudyResult {
  csv: string;
  runs: number;
  errors: string[];
  seconds: number;
  summary: Record<string, SummaryLine>;
}

/** Run a study (its id, or a manifest's path); the CSV's path. */
export async function study(idOrPath: string, o: StudyOptions = {}): Promise<StudyResult> {
  // (a path, the game's experience by id, or a mod's: <mod>:<id>)
  const [mod, own] = idOrPath.includes(':') ? idOrPath.split(':') : [null, idOrPath];

  const file = idOrPath.endsWith('.json')
    ? idOrPath
    : mod
      ? publicFile('mods', `${mod}/experiences/${own}.json`)
      : publicFile('experiences', `${own}.json`);

  if (!existsSync(file)) throw new Error(`there is no study '${idOrPath}' (${relative(ROOT, file)})`);
  const exp = objectOf(parseJson(readFileSync(file, 'utf8')));

  if (exp.kind !== 'study' || !isJsonObject(exp.study))
    throw new Error(`${isString(exp.id) ? exp.id : file} is not a study`);

  const S = studyOf(exp),
    count = o.seeds ?? S.seeds.count;

  await buildBundle(); // (the workers import it)

  const jobs: Job[] = S.variants.flatMap((variant) =>
    Array.from({ length: count }, (_, i) => ({ variant, seed: S.seeds.from + i })),
  );

  const total = jobs.length,
    rows: Row[] = [],
    errors: string[] = [],
    t0 = Date.now(),
    n = Math.max(1, Math.min(o.workers ?? availableParallelism() - 1, total));

  await new Promise<void>((done) => {
    let live = n;

    for (let w = 0; w < n; w++) {
      const worker = new Worker(new URL(import.meta.url), { workerData: { study: S } });
      const feed = () => worker.postMessage(jobs.shift() ?? null);

      worker.on('message', (m: Answer) => {
        if ('row' in m) rows.push(m.row);
        else errors.push(m.error);

        const k = rows.length + errors.length,
          s = (Date.now() - t0) / 1000;

        process.stderr.write(
          `\r${k} of ${total} runs, ${s.toFixed(0)} s (${((s / k) * (total - k)).toFixed(0)} s to go)   `,
        );
        feed();
      });
      worker.on('exit', () => {
        if (--live === 0) done();
      });
      worker.on('error', (e) => errors.push(String(e)));
      feed();
    }
  });
  process.stderr.write('\n');

  rows.sort((a, b) => (a.variant === b.variant ? a.seed - b.seed : a.variant.localeCompare(b.variant)));
  const cols = S.measure.map((m) => m.name);
  const out = join(ROOT, o.out ?? S.out);
  mkdirSync(dirname(out), { recursive: true });

  const lines = rows.map((r) =>
    [cell(r.variant), cell(r.seed), cell(r.reached), ...cols.map((c) => cell(r.values[c]))].join(','),
  );

  writeFileSync(out, `${['variant', 'seed', 'reached', ...cols].join(',')}\n${lines.join('\n')}\n`);

  // a summary by variant: each measure's mean, P10 and P90
  const summary: StudyResult['summary'] = {};

  for (const v of S.variants) {
    const mine = rows.filter((r) => r.variant === v.id);

    const spreads = S.measure.flatMap((m): [string, Spread][] => {
      const xs = mine
        .flatMap((r) => {
          const x = r.values[m.name];

          return isNumber(x) && Number.isFinite(x) ? [x] : [];
        })
        .sort((a, b) => a - b);

      const q = (p: number) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? 0;

      return xs.length ? [[m.name, { mean: xs.reduce((a, b) => a + b, 0) / xs.length, p10: q(0.1), p90: q(0.9) }]] : [];
    });

    summary[v.id] = { runs: mine.length, ...Object.fromEntries(spreads) };
  }

  return { csv: out, runs: rows.length, errors, seconds: (Date.now() - t0) / 1000, summary };
}
