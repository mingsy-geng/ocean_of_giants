// The world at the start and the fleet under way, against the baseline (tests/fixtures/model-baseline.json): the sites, cables and
// fleet as built, marine life as spawned, then 14 hours of six vessels routed through the harbour and the farm,
// giving way to each other, one anchoring and weighing again, with the animals reacting, all as the baseline had them.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Game } from '../../src/game/owf/session/game';
import { CABLE, MARINE, SITE, VESSEL } from '../../src/libs/maritime/components';
import { sail } from '../../src/libs/maritime/fleet/sailing';
import { canAnchor, letGo } from '../../src/libs/maritime/fleet/anchoring';
import { structures } from '../../src/libs/maritime/fleet/structures';
import { coreContent } from '../helpers/content';
import { RECORDING } from '../helpers/recordings';
import { fromJSON, isJsonObject, toJSON, type Json } from '../../src/kernel';
import leaf from '../fixtures/model-baseline.json';

const r = (x: number) => (Number.isFinite(x) ? +x.toPrecision(12) : String(x));

const pt = (p: { x: number; z: number }) => ({ x: r(p.x), z: r(p.z) });

describe('the world at the start', () => {
  const g = new Game({ content: coreContent(), seed: 7, rings: 3 });
  const S = g.store;

  it('builds the farm, the substations and the cables as the baseline did', () => {
    const sites = S.all(SITE).filter((s) => !s.station);
    expect(r(g.size)).toBe(leaf.world.size);
    expect(
      sites.map((s) => ({ id: s.id, q: s.q, r: s.r, x: r(s.x), z: r(s.z), depth: r(s.depth), jacket: !!s.jacket })),
    ).toEqual(leaf.world.sites);
    expect(r(S.req('oss', SITE).depth)).toBe(leaf.world.oss.depth);
    expect({ ...pt(S.req('rcs', SITE)), depth: r(S.req('rcs', SITE).depth) }).toEqual(leaf.world.rcs);
    expect(S.all(CABLE).map((c) => ({ id: c.id, km: r(c.km), pts: c.pts.map(pt) }))).toEqual(leaf.world.cables);
    expect(structures(g).length).toBe(leaf.world.structures);
  });

  it('puts the fleet where the baseline had it', () => {
    expect(
      S.all(VESSEL).map((a) => ({
        id: a.id,
        name: a.name,
        kind: a.kind,
        ...pt(a.pos),
        heading: r(a.heading),
        hidden: a.hidden,
        alongside: a.alongside,
        state: a.state,
      })),
    ).toEqual(leaf.world.fleet.map((a) => ({ ...a, alongside: a.alongside })));
  });

  it('routes vessels with A* exactly as the baseline did', () => {
    for (const rt of leaf.routes) {
      const c = g.cls(rt.kind);
      const path = g.nav.plan(rt.from, rt.to, { draft: c.draft, clearance: c.clearance });
      expect(path ? path.map(pt) : null).toEqual(rt.path);
    }
  });

  it('spawns marine life as the baseline did', () => {
    expect(
      S.all(MARINE).map((m) => ({
        id: m.id,
        sp: m.sp,
        n: m.n,
        ...pt(m.pos),
        heading: r(m.heading),
        depth: r(m.depth),
        wantDepth: r(m.wantDepth),
        timer: r(m.timer),
      })),
    ).toEqual(leaf.world.marine);
  });
});

/** The fleet under way as recorded (`RECORD=1 npx vitest run tests/integration/world.test.ts`, on the reference
 *  behaviour): its frames written back into the baseline, the rest of it as it was. */
function recordFrames(frames: Json[]): void {
  const file = new URL('../fixtures/model-baseline.json', import.meta.url),
    all = fromJSON(readFileSync(file, 'utf8')),
    motion = isJsonObject(all) ? all.motion : null;

  if (!isJsonObject(all) || !isJsonObject(motion)) throw new Error('model-baseline.json has no motion');
  motion.frames = frames;
  writeFileSync(file, `${toJSON(all)}\n`);
}

describe('the fleet under way', () => {
  it('sails, gives way, anchors and weighs exactly as the baseline did, with marine life alongside', () => {
    const made: Json[] = [];
    const g = new Game({ content: coreContent(), seed: 7, rings: 3 });
    const V = (id: string) => g.store.req(id, VESSEL);

    for (const o of leaf.motion.orders) sail(g, V(o.id), o.to, 'probe');

    let anchored = false,
      weighed = false,
      f = 0;

    for (let k = 1; k <= 56; k++) {
      g.advance(0.25);
      const ctv = V('ctv1');

      if (!anchored && !ctv.path) {
        anchored = true;
        ctv.hold = 1e9;

        if (canAnchor(g, ctv)) letGo(g, ctv);
      }

      if (anchored && !weighed && g.t >= 10) {
        weighed = true;
        sail(g, ctv, { x: 300, z: 900 }, 'probe 2');
      }

      if (k % 2 === 0) {
        const agents = g.store
          .all(VESSEL)
          .filter((a) => !a.hidden && !a.onshore)
          .map((a) => ({
            id: a.id,
            ...pt(a.pos),
            h: r(a.heading),
            v: r(a.v),
            state: a.state,
            anchor: a.anchor ? a.anchor.phase : null,
          }));

        const marine = g.store.all(MARINE).map((m) => ({ id: m.id, ...pt(m.pos), mode: m.mode, depth: r(m.depth) }));

        if (RECORDING) {
          made.push(fromJSON(toJSON({ t: r(g.t), agents, marine })));
          continue;
        }

        const want = leaf.motion.frames[f++];
        expect({ t: r(g.t), agents }, `hour ${want.t}`).toEqual({ t: want.t, agents: want.agents });
        expect(marine, `marine, hour ${want.t}`).toEqual(want.marine);
      }
    }

    if (RECORDING) recordFrames(made);
    else expect(f).toBe(leaf.motion.frames.length);
  });
});
