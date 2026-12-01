// The pre-designed farms for the main menu's Construct: the careful developer (tests/helpers/develop.ts) plays
// each of the Chief Engineer's goals from the lease to FID, and the build pack it leaves is written to
// public/data/farms/<id>.json with the words the menu shows. Rerun after the develop numbers change:
//   npx tsx tools/farms.ts
import { writeFileSync, mkdirSync } from 'node:fs';
import { careful } from '../tests/helpers/develop';
import { buildPack, devCommand, ledgerOf, type AutoGoal } from '../src/game/owf/develop';
import { PACK_DIRS } from '../src/platform/content/folders';

const FARMS: { id: string; goal: AutoGoal; seed: number; name: string; blurb: string; epci?: boolean }[] = [
  {
    id: 'tight',
    goal: 'cheapest',
    seed: 11,
    name: 'The Tight Grid',
    blurb: 'Packed close by the landfall for the strongest bid: short cables and cheap steel, paid for in wakes.',
  },
  {
    id: 'windward',
    goal: 'energy',
    seed: 7,
    name: 'The Windward Spread',
    blurb: 'Out to the zone’s edges for the fewest wakes: the most energy, the longest strings, under one EPCI wrap.',
    epci: true,
  },
  {
    id: 'harmony',
    goal: 'kindest',
    seed: 5,
    name: 'The Good Neighbour',
    blurb: 'Fewer, taller turbines far from St Ives, a lane for the fishers and conditions on the build to match.',
  },
];

const out = new URL(`../public/${PACK_DIRS.farms}/`, import.meta.url);

mkdirSync(out, { recursive: true });

const index = [];

for (const f of FARMS) {
  // the first seed from f.seed on that the careful developer takes to FID
  let G = null;

  for (let seed = f.seed; seed < f.seed + 40 && !G; seed++) {
    const run = careful(seed, f.goal);

    if (run.won && run.G.s.stage === 'fid' && devCommand(run.G, { type: 'fid', choice: 'go', pkg: null }).ok) G = run.G;
  }

  if (!G) throw new Error(`${f.id}: no seed reached FID`);

  const pack = buildPack(G);

  if (f.epci) pack.epci = true;
  const L = ledgerOf(G);

  writeFileSync(new URL(`${f.id}.json`, out), JSON.stringify(pack));
  const facts = `${pack.turbines.length} × ${pack.model.rated} MW (${pack.model.name}) · ${pack.strings.length} strings · ${pack.ppa ? 'a corporate PPA' : `CfD €${pack.strike.toFixed(0)}`} · ${pack.epci ? 'EPCI' : 'multi-contract'}${pack.conditions.length ? ` · ${pack.conditions.length} conditions` : ''}`;
  index.push({ id: f.id, name: f.name, blurb: f.blurb, facts, mw: Math.round(L.n * L.model.rated) });
  console.log(f.id, facts);
}

writeFileSync(new URL('index.json', out), `${JSON.stringify({ farms: index }, null, 2)}\n`);
