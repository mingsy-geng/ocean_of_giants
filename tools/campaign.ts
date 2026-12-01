// Runs a whole campaign headless with the test auto-pilot (GO at a confidence, the storm call's defaults,
// yours mobilised when suggested, risks accepted) and prints a line a day and the report.
//   npx tsx tools/campaign.ts [seed] [rings] [days] [goAt]      (V=1: the whole log)
import { readFileSync } from 'node:fs';
import { loadPacksSync } from '../src/game/owf/content';
import { fromJSON } from '../src/kernel';
import { createSim } from '../src/game/owf/session/create';
import { autopilot } from '../src/game/owf/session/autopilot';
import { summary } from '../src/game/owf/construct/summary';
import { books } from '../src/game/owf/construct/helpers';
import { SITE, CABLE } from '../src/libs/maritime/components';
import { PACK_DIRS } from '../src/platform/content/folders';

const [seed = 7, rings = 1, days = 260, goAt = 0.6] = process.argv.slice(2).map(Number);

const content = loadPacksSync((p) => fromJSON(readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8')), '', [
  PACK_DIRS.core,
]);

const t0 = Date.now();

const g = createSim({ content, seed, rings });

if (process.env.V) g.events.on('log', (e) => console.log(`  ${e.t.toFixed(2)} ${e.who ? e.who + ': ' : ''}${e.text}`));

let last = -1;

while (g.t < days * 24 && !books(g).done) {
  autopilot(g, goAt);
  g.advance(0.25);
  const d = Math.floor(g.t / 24);

  if (d !== last) {
    last = d;

    const S = g.store.all(SITE).filter((s) => !s.station),
      n = (f: (s: (typeof S)[number]) => boolean) => S.filter(f).length;

    const cab = g.store.all(CABLE).filter((c) => !c.export && c.state === 'buried').length;
    console.log(
      `D${d + 1} €${(Object.values(books(g).ledger).reduce((a, b) => a + b, 0) / 1e6).toFixed(1)}M piles ${n((x) => x.found >= 1)} tp ${n((x) => x.found >= 2)} trb ${n((x) => (x.stage ?? 0) >= 6)} live ${n((x) => !!x.live)}/${S.length} buried ${cab}`,
    );
  }
}

const S = summary(g);

console.log(
  JSON.stringify({
    done: S.done,
    days: +S.days.toFixed(2),
    live: S.live,
    cost: Math.round(S.cost),
    storms: S.storms,
    faults: S.faults,
    aborts: S.aborts,
    holds: S.holds,
    breaches: S.breaches,
    firstPowerDay: S.firstPowerDay,
    exportLiveDay: S.exportLiveDay,
    ms: Date.now() - t0,
  }),
);
