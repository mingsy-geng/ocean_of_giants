// The recordings the game must keep: the careful developer's runs (seeds ×
// goals: every meeting's state, the dossier and the build pack), a year of operations, the Tight Grid's campaign and
// the careful developer's own farm built. Every change keeps them unchanged.
//   RECORD=1 npx vitest run tests/integration/recordings   (and recordings.slow with --project slow) rewrites them.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fromJSON, isJsonObject, toJSON, type Json } from '../../src/kernel';
import { createSim } from '../../src/game/owf/session/create';
import { books } from '../../src/game/owf/construct/helpers';
import { summary } from '../../src/game/owf/construct/summary';
import { reportCard } from '../../src/game/owf/operate/queries';
import type { Game } from '../../src/game/owf/session/game';
import {
  PACK_SCENARIOS,
  addPackScenarios,
  buildPack,
  devCommand,
  ledgerOf,
  type AutoGoal,
  type BuildPack,
} from '../../src/game/owf/develop';
import { careful } from './develop';
import { freshContent } from './content';
import { playOut } from './campaign';

function sortKeys(j: Json): Json {
  if (Array.isArray(j)) return j.map(sortKeys);

  if (isJsonObject(j))
    return Object.fromEntries(
      Object.keys(j)
        .sort()
        .map((k) => [k, sortKeys(j[k])]),
    );

  return j;
}

/** A short fingerprint of plain data, independent of key order (a refactor may build objects in another order). */
export const digest = <T>(v: T): string =>
  createHash('sha256')
    .update(JSON.stringify(sortKeys(fromJSON(toJSON(v)))))
    .digest('hex')
    .slice(0, 16);

export const RECORDING = process.env.RECORD === '1';

const fixture = (name: string): URL => new URL(`../fixtures/${name}`, import.meta.url);

/** The recorded value of `key` in a fixture file (or, when recording, the value just made, written back). */
export function recorded<T>(file: string, key: string, made: T): Json {
  const url = fixture(file),
    now = fromJSON(toJSON(made));

  let all: Json = {};

  try {
    all = fromJSON(readFileSync(url, 'utf8'));
  } catch {
    if (!RECORDING) throw new Error(`no recordings in ${file}: run with RECORD=1 on the reference behaviour first`);
  }

  if (!isJsonObject(all)) throw new Error(`${file} is not an object`);

  if (RECORDING) {
    all[key] = now;
    writeFileSync(url, `${toJSON(sortKeys(all), 1)}\n`);
  }

  const v = all[key];

  if (v === undefined) throw new Error(`${file} has no recording "${key}"`);

  return v;
}

export const DEV_SEEDS = [3, 7, 11, 21, 42];

export const DEV_GOALS: readonly AutoGoal[] = ['cheapest', 'energy', 'kindest'];

/** The careful developer from the lease to FID (Go), as a recording. */
export function developRun(seed: number, goal: AutoGoal, markup = 2) {
  const meetings: string[] = [];
  const run = careful(seed, goal, markup, 80, (G) => meetings.push(digest(G.s)));
  const { G } = run;

  const before = { stage: G.s.stage, month: G.s.month, won: run.won, meetings: run.meetings };
  const go = run.won && G.s.stage === 'fid' ? devCommand(G, { type: 'fid', choice: 'go', pkg: null }).ok : false;

  const L = run.won ? ledgerOf(G) : null;

  return {
    ...before,
    go,
    trace: meetings,
    final: digest(G.s),
    dossier: G.s.dossier ? digest(G.s.dossier) : null,
    pack: go ? digest(buildPack(G)) : null,
    numbers: L && { n: L.n, mw: L.mw, lcoe: L.lcoe, floor: L.floor, capex: L.capex.total, p50: L.energy.p50 },
  };
}

/** What a construction campaign ended with: its summary and the store, fingerprinted. */
export function campaignRecord(g: Game) {
  const S = summary(g);

  return {
    done: S.done,
    days: S.days,
    cost: S.cost,
    storms: S.storms,
    faults: S.faults,
    aborts: S.aborts,
    holds: S.holds,
    breaches: S.breaches,
    firstPowerDay: S.firstPowerDay,
    exportLiveDay: S.exportLiveDay,
    spreads: digest(S.bySpread),
    store: digest(g.store.snapshot()),
  };
}

/** A pre-designed farm (public/data/farms/<id>.json) built to the end. */
export function farmCampaign(id: string, seed = 7) {
  // SAFETY: tools/farms.ts writes buildPack()'s result as it is (tests/unit/sim/farms.test.ts checks it builds)
  const pack = JSON.parse(
      readFileSync(new URL(`../../public/data/farms/${id}.json`, import.meta.url), 'utf8'),
    ) as BuildPack,
    content = freshContent();

  addPackScenarios(content, pack);
  const g = createSim({ content, scenario: PACK_SCENARIOS.build, seed });

  while (g.t < 420 * 24 && !books(g).done) playOut(g, g.t / 24 + 5);

  return campaignRecord(g);
}

/** The careful developer's own farm (seed 7, kindest, the lease won at twice the estimate) built to the end. */
export function carefulBuilt() {
  const G = careful(7, 'kindest', 2).G;
  devCommand(G, { type: 'fid', choice: 'go', pkg: null });
  const content = freshContent();
  addPackScenarios(content, buildPack(G));
  const g = createSim({ content, scenario: PACK_SCENARIOS.build, seed: 7 });

  while (g.t < 420 * 24 && !books(g).done) playOut(g, g.t / 24 + 5);

  return campaignRecord(g);
}

/** A year of operations without its script (operate-year.slow.test.ts's baseline). */
export function operatingYear(seed: number) {
  const content = freshContent();
  delete content.scenarios['operate-year'].script;
  const g = createSim({ content, scenario: 'operate-year', seed });
  g.advance(365 * 24);

  return { report: digest(reportCard(g)), net: reportCard(g).net, store: digest(g.store.snapshot()) };
}
