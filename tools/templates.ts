// Module templates (docs/architecture.md section 10.6): `module.scaffold { kind, id }` (`oog new`) writes a
// manifest, its data or code, a test and a README, which pass `module.check` as written. Data kinds copy what they
// change from the core pack (a class, a map, a scenario), so they start valid; code kinds import only the Mod API's
// types and are handed the API at load.
import { isJsonObject, objectOf, type Json, type JsonObject } from '../src/kernel/json.ts';
import type { PACK_DIRS } from '../src/platform/content/folders.ts';

/** A pack's file read as JSON: `read('core', 'fleet.json')`. */
export type PackReader = (kind: keyof typeof PACK_DIRS, file: string) => Json;

export const KINDS = {
  vessel: 'A vessel class and one of her in the roster (data; she sails from the next new game).',
  role: 'A vessel with a role of her own: her class, her place in the roster, and her plan as code (a patrol).',
  system: 'A system of the sim: it runs each substep and keeps its own state in the store (a resource), with a query.',
  query: 'A named query: what an agent, a panel or a study reads by name.',
  panel: 'A HUD panel drawn with the kit, reading the game by its queries.',
  policy: "A player in the player's place (for studies): it answers the crews' calls by its rule.",
  map: 'A map (a copy of the core map to change: the coast, the harbour, the banks).',
  scenario: 'A scenario (a copy of the core whole-farm scenario to change: its start, its farm, its map).',
  step: "A step type: what a plan's step of its kind does as it starts, works and ends, with a query of what it did.",
  command: "A command of its own (logged and replayed like the game's) and the query that reads what it changed.",
  lens: "A lens: a view in the 3D world shown while it is on (its button on the chart's lens bar).",
  view: 'A view: something of the sim drawn in the 3D world all the time, from its own data.',
  skin: "A skin: the interface's colours and type as tokens, over the paper skin.",
  mapgen: "A map generator: code that makes the map from the game's seed as the game starts.",
  experience: 'An experience: a guided demo of the game, its beats as data.',
};

export type Kind = keyof typeof KINDS;

const isKind = (k: string): k is Kind => Object.hasOwn(KINDS, k);

const title = (id: string) =>
  id.replace(/(^|-)(\w)/g, (_, d: string, c: string) => `${d ? ' ' : ''}${c.toUpperCase()}`);

const camel = (id: string) => id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

const json = (v: Json) => `${JSON.stringify(v, null, 2)}\n`;

function pack(id: string, kind: Kind, files: JsonObject, extra: JsonObject = {}) {
  return json({
    _about: `${title(id)}: ${KINDS[kind]} (made by module.scaffold { kind: '${kind}', id: '${id}' })`,
    id,
    version: '0.1.0',
    name: title(id),
    api: '^1.0',
    kind: extra.code ? 'code' : 'data',
    dependsOn: { core: '^1.0' },
    files,
    ...extra,
  });
}

const readme = (id: string, kind: Kind, how: string) => `# ${title(id)}

${KINDS[kind]}

Made by \`module.scaffold { kind: '${kind}', id: '${id}' }\`. ${how}

- Check it: \`module.check { id: '${id}' }\` (build, types, lint, the pack, its tests, a clean unload, determinism).
- Try it: \`module.load { id: '${id}', target: 'fork' }\`, then \`module.fork { name: 'time.advance', args: { hours: 12 } }\`; \`module.logs { id: '${id}' }\` shows what its code said.
- Keep it: \`mods.promote { id: '${id}' }\` makes it a mod a new game loads (\`?mods=${id}\`).
`;

/** A data test: the pack's files parse and hold what the module adds. */
const dataTest = (
  id: string,
  file: string,
  check: string,
) => `// ${title(id)}: its pack holds what it adds (module.check runs this).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const text = (f: string): string => readFileSync(new URL(\`../\${f}\`, import.meta.url), 'utf8');

describe('${id}', () => {
  it('holds what it adds', () => {
    const data = text('${file}');

    expect(() => void JSON.parse(data)).not.toThrow();
    expect(data).toContain(${JSON.stringify(check)});
  });
});
`;

/** A code test: the factory, handed the API, says what it adds. */
const codeTest = (
  id: string,
  expectSim: string[],
  expectApp = false,
) => `// ${title(id)}: handed the Mod API, its factory says what it adds (module.check runs this; the unload and the
// determinism of its code in a game are module.check's own stages).
import { describe, expect, it } from 'vitest';
import { oogApi } from '@oog/api';
import make from '../src/index';

describe('${id}', () => {
  it('adds its plugins', () => {
    const mod = make(oogApi);

    expect((mod.sim ?? []).map((p) => p.id)).toEqual(${JSON.stringify(expectSim)});
    expect('app' in mod).toBe(${expectApp});
  });
});
`;

/** The files of a new module: path -> text. `read` reads the game's packs (to copy from). */
export function scaffold(kind: string, id: string, read: PackReader) {
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(id)) throw new Error(`an id is lower case, digits and dashes: '${id}'`);

  if (!isKind(kind)) throw new Error(`no template '${kind}' (${Object.keys(KINDS).join(', ')})`);
  const fleet = () => objectOf(read('core', 'fleet.json'));

  /** A class of the core fleet, to copy. */
  const classOf = (F: JsonObject, c: string) => objectOf(objectOf(F.classes)[c]);

  switch (kind) {
    case 'vessel': {
      const F = fleet(),
        cls = { ...classOf(F, 'ctv'), label: title(id) },
        boat = (Array.isArray(F.roster) ? F.roster : []).find((r) => isJsonObject(r) && r.class === 'ctv'),
        entry = { ...objectOf(boat), id: `${id}1`, name: title(id), class: id };

      return {
        'pack.json': pack(id, kind, { fleet: 'fleet.json' }),
        'fleet.json': json({ classes: { [id]: cls }, roster: { $by: 'id', items: [entry] } }),
        [`test/${id}.test.ts`]: dataTest(id, 'fleet.json', id),
        'README.md': readme(
          id,
          kind,
          `Her class is a copy of the crew boat's (fleet.json): change her speed, her draft, her label; her role is the crew boats' ('ctv').`,
        ),
      };
    }

    case 'role': {
      const F = fleet(),
        cls = { ...classOf(F, 'ahts'), label: title(id) };

      return {
        'pack.json': pack(
          id,
          kind,
          { fleet: 'fleet.json', rules: 'rules.json', [id]: `${id}.json` },
          { code: 'code/index.js' },
        ),
        // (her terms: a contractor's day rate, where she stands by, how she starts)
        'rules.json': json({
          vessels: { [id]: { group: 'contractors', day_rate: 6500, standby: 'anchor', start: 'hire', mobilise_h: 0 } },
        }),
        'fleet.json': json({
          classes: { [id]: cls },
          roles: { [id]: { label: title(id), noOrders: 'she keeps her patrol by herself' } },
          roster: {
            $by: 'id',
            items: [
              { id, name: title(id), class: id, role: id, start: { port: [300, 330], yawFromQuay: Math.PI / 2 } },
            ],
          },
        }),
        [`${id}.json`]: json({
          standby_h: 2,
          legs: [
            [-1800, 1400],
            [1800, 1400],
          ],
        }),
        'src/index.ts': `// ${title(id)}: ${KINDS.role}
import type { JsonObject, ModFactory, SimPlugin } from '@oog/api';

const ID = '${id}';

const make: ModFactory = (api) => {
  const Numbers = api.Type.Object({
    standby_h: api.Type.Number({ minimum: 0 }),
    legs: api.Type.Array(api.Type.Tuple([api.Type.Number(), api.Type.Number()]), { minItems: 2 }),
  });

  const FALLBACK = { standby_h: 2, legs: [[-1800, 1400] satisfies [number, number], [1800, 1400] satisfies [number, number]] };

  /** Her numbers, from the pack (${id}.json, the content's \`extra\`): edit them and her next plan takes them. */
  const numbers = (extra: JsonObject) => (api.conforms(Numbers, extra[ID]) ? extra[ID] : FALLBACK);

  let leave: (() => void) | null = null;

  const sim: SimPlugin = {
    id: ID,
    dependsOn: ['owf.construct'],
    register({ game, reg }) {
      reg.roles.add(
        ID,
        {
          id: ID,
          plan(ctx, crew) {
            const N = numbers(ctx.content.extra),
              me = api.vesselOf(ctx, crew).pos,
              far = N.legs.reduce((a, b) => (Math.hypot(b[0] - me.x, b[1] - me.z) > Math.hypot(a[0] - me.x, a[1] - me.z) ? b : a));

            api.log('patrol to', far[0], far[1]);

            return [
              api.sailStep(ctx, crew, { x: far[0], z: far[1] }, 'patrol: the next leg'),
              api.workStep('standby', \`standing by for \${N.standby_h} h\`, N.standby_h, 'standby', null),
            ];
          },
        },
        '${title(id)} keeps a patrol between two legs, standing by at each',
      );

      // her vessel and her crew (the roster's entry the pack adds), once
      if (!game.store.exists(ID)) {
        const e = game.content.fleet.roster.find((r) => r.id === ID);

        if (e) {
          api.spawnVessel(game, e);
          game.store.set(ID, api.CREW, api.makeCrew(game, ID));
        }
      }

      leave = () => game.store.despawn(ID);
    },
    // unloaded, she leaves the game (reloaded, she stays: the new code takes her over)
    dispose(why) {
      if (why === 'unload') leave?.();
    },
  };

  return { sim: [sim] };
};

export default make;
`,
        [`test/${id}.test.ts`]: codeTest(id, [id]),
        'README.md': readme(
          id,
          kind,
          `Her class is a copy of the anchor handler's (fleet.json); her plan is src/index.ts; her numbers are ${id}.json.`,
        ),
      };
    }

    case 'system': {
      const C = camel(id);

      return {
        'pack.json': pack(id, kind, {}, { code: 'code/index.js' }),
        'src/index.ts': `// ${title(id)}: ${KINDS.system}
import type { ModFactory, SimPlugin } from '@oog/api';

const ID = '${id}';

const make: ModFactory = (api) => {
  /** Its state: in the store, so it saves, loads and replays with the game. */
  const ${C} = api.resource(\`\${ID}.state\`, api.Type.Object({ hours: api.Type.Number(), windy: api.Type.Number() }), () => ({
    hours: 0,
    windy: 0,
  }));

  const sim: SimPlugin = {
    id: ID,
    register({ schedule, reg }) {
      schedule.add({
        id: \`\${ID}.count\`,
        order: 300,
        run(ctx, dtH) {
          const s = ctx.store.resource(${C}),
            w = api.wx(ctx, ctx.t);

          s.hours += dtH;

          if (w.u10 >= 12) s.windy += dtH;
        },
      });
      reg.queries.add(
        ID,
        api.defineQuery(ID, api.Type.Object({}), 'The hours counted, and those with a wind of 12 m/s or more.', (ctx) =>
          ctx.store.resource(${C}),
        ),
        'The hours counted, and the windy ones',
      );
    },
  };

  return { sim: [sim] };
};

export default make;
`,
        [`test/${id}.test.ts`]: codeTest(id, [id]),
        'README.md': readme(id, kind, `Its system is src/index.ts; \`query.run { name: '${id}' }\` reads its state.`),
      };
    }

    case 'query':
      return {
        'pack.json': pack(id, kind, {}, { code: 'code/index.js' }),
        'src/index.ts': `// ${title(id)}: ${KINDS.query}
import type { ModFactory, SimPlugin } from '@oog/api';

const ID = '${id}';

const make: ModFactory = (api) => {
  const sim: SimPlugin = {
    id: ID,
    register({ reg }) {
      reg.queries.add(
        ID,
        api.defineQuery(ID, api.Type.Object({}), 'How many vessels are at sea now, and how many alongside.', (ctx) => {
          const all = ctx.store.all(api.VESSEL).filter((v) => !v.hidden);

          return { atSea: all.filter((v) => !v.alongside).length, alongside: all.filter((v) => v.alongside).length };
        }),
        'Vessels at sea and alongside',
      );
    },
  };

  return { sim: [sim] };
};

export default make;
`,
        [`test/${id}.test.ts`]: codeTest(id, [id]),
        'README.md': readme(id, kind, `\`query.run { name: '${id}' }\` answers it.`),
      };

    case 'panel':
      return {
        'pack.json': pack(id, kind, {}, { code: 'code/index.js' }),
        'src/index.ts': `// ${title(id)}: ${KINDS.panel}
import type { App, Hud, ModFactory, Panel } from '@oog/api';

const ID = '${camel(id)}';

const make: ModFactory = (api) => {
  function makePanel(hud: Hud): Panel {
    const el = api.mount(hud.root, 'aside', ID, 'paper');
    el.style.cssText = 'left:10px;top:120px;width:220px;padding:6px 9px;font-size:11.5px';

    return {
      update() {
        const t = hud.ctx.game().t;

        // (the kit: a window's bar over a gauge and a table; the skin draws them)
        api.draw(
          el,
          api.win({
            title: '${title(id)}',
            close: () => el.remove(),
            body: api.html\`\${api.gauge({ label: 'The day', value: t % 24, max: 24, unit: ' h', digits: 1 })}
              \${api.table({ rows: [['Since the start', Math.floor(t / 24)], ['Hour', Math.floor(t % 24)]] })}\`,
          }),
        );
      },
    };
  }

  return {
    app(app: App) {
      app.present.panels.add(ID, { id: ID, make: makePanel });
    },
  };
};

export default make;
`,
        [`test/${id}.test.ts`]: codeTest(id, [], true),
        'README.md': readme(
          id,
          kind,
          'Its panel is src/index.ts (the kit: api.win, api.gauge, api.table, api.html, api.draw); it shows in a page (module.load to "live").',
        ),
      };

    case 'policy':
      return {
        'pack.json': pack(id, kind, { [id]: `${id}.json` }, { code: 'code/index.js' }),
        [`${id}.json`]: json({ goAt: 0.6 }),
        'src/index.ts': `// ${title(id)}: ${KINDS.policy}
import type { JsonObject, ModFactory, SimPlugin } from '@oog/api';

const ID = '${id}';

const make: ModFactory = (api) => {
  const Rule = api.Type.Object({ goAt: api.Type.Number({ minimum: 0, maximum: 1 }) });

  /** Its rule, from the pack (${id}.json): GO when the sequence's chance in the forecast is at least goAt. */
  const rule = (extra: JsonObject) => (api.conforms(Rule, extra[ID]) ? extra[ID] : { goAt: 0.6 });

  const sim: SimPlugin = {
    id: ID,
    register({ schedule }) {
      schedule.add({
        id: \`\${ID}.calls\`,
        order: 290,
        run(ctx) {
          const goAt = rule(ctx.content.extra).goAt;

          for (const crew of api.pending(ctx))
            if (api.sequenceConfidence(ctx, crew).p >= goAt) ctx.commands.dispatch('go', { crew: crew.id, source: 'auto' });
        },
      });
    },
  };

  return { sim: [sim] };
};

export default make;
`,
        [`test/${id}.test.ts`]: codeTest(id, [id]),
        'README.md': readme(
          id,
          kind,
          `Its rule is ${id}.json (goAt); a study runs it in the player's place over many seeds.`,
        ),
      };

    case 'map': {
      const M = objectOf(read('core', 'maps/north-sea-east.json'));

      return {
        'pack.json': pack(id, kind, { maps: { [id]: `maps/${id}.json` } }),
        [`maps/${id}.json`]: json({ ...M, id, name: title(id) }),
        [`test/${id}.test.ts`]: dataTest(id, `maps/${id}.json`, 'coastLocal'),
        'README.md': readme(
          id,
          kind,
          `A copy of the core map: change it (or edit it in the game's map editor), and point a scenario at it ("map": "${id}").`,
        ),
      };
    }

    case 'scenario': {
      const S = objectOf(read('core', 'scenarios/whole-farm.json'));

      return {
        'pack.json': pack(id, kind, { scenarios: { [id]: `scenarios/${id}.json` } }),
        [`scenarios/${id}.json`]: json({ ...S, id, name: title(id) }),
        [`test/${id}.test.ts`]: dataTest(id, `scenarios/${id}.json`, id),
        'README.md': readme(
          id,
          kind,
          `A copy of the core whole-farm scenario: \`session.new { scenario: '${id}', mods: ['${id}'] }\` once promoted.`,
        ),
      };
    }

    case 'step':
      return {
        'pack.json': pack(id, kind, {}, { code: 'code/index.js' }),
        'src/index.ts': `// ${title(id)}: ${KINDS.step}
import type { ModFactory, SimPlugin } from '@oog/api';

const ID = '${id}';

const make: ModFactory = (api) => {
  /** What its steps have done: in the store, so it saves, loads and replays with the game. */
  const Done = api.resource(\`\${ID}.done\`, api.Type.Object({ steps: api.Type.Number(), hours: api.Type.Number() }), () => ({
    steps: 0,
    hours: 0,
  }));

  const sim: SimPlugin = {
    id: ID,
    register({ reg }) {
      // a plan's step of this type (api.workStep(id, label, hours, act, limit, { type: ID })) runs these as it goes
      reg.stepTypes.add(
        ID,
        {
          start(_ctx, crew, step) {
            api.log(crew.id, 'starts', step.label);
          },
          tick(ctx, _crew, _step, _f, h) {
            ctx.store.resource(Done).hours += h;
          },
          done(ctx, crew, step) {
            ctx.store.resource(Done).steps += 1;
            api.log(crew.id, 'done with', step.label);
          },
        },
        'A step that counts its own hours at work and the steps done',
      );
      reg.queries.add(
        ID,
        api.defineQuery(ID, api.Type.Object({}), 'The steps of this type done, and their hours at work.', (ctx) =>
          ctx.store.resource(Done),
        ),
        'Its steps done',
      );
    },
  };

  return { sim: [sim] };
};

export default make;
`,
        [`test/${id}.test.ts`]: codeTest(id, [id]),
        'README.md': readme(
          id,
          kind,
          `Its step type is src/index.ts; a role's plan uses it: \`api.workStep('${id}', 'a label', hours, 'standby', null, { type: '${id}' })\` (the role template's plan shows where). \`query.run { name: '${id}' }\` reads what its steps did.`,
        ),
      };

    case 'command':
      return {
        'pack.json': pack(id, kind, {}, { code: 'code/index.js' }),
        'src/index.ts': `// ${title(id)}: ${KINDS.command}
import type { ModFactory, SimPlugin } from '@oog/api';

const ID = '${id}';

const make: ModFactory = (api) => {
  const Mark = api.Type.Object({ x: api.Type.Number(), z: api.Type.Number(), note: api.Type.String({ maxLength: 80 }) });

  /** The marks: in the store, so they save, load and replay with the game. */
  const Marks = api.resource(
    \`\${ID}.marks\`,
    api.Type.Object({ marks: api.Type.Array(api.Type.Intersect([Mark, api.Type.Object({ t: api.Type.Number() })])) }),
    () => ({ marks: [] }),
  );

  const sim: SimPlugin = {
    id: ID,
    register({ reg }) {
      // the command: \`plugin.command { name: ID, args: { x, z, note } }\` (checked against Mark, logged, replayed)
      reg.commands.add(
        ID,
        {
          args: Mark,
          doc: 'Put a mark on the chart: where, and a note.',
          run(ctx, args) {
            if (!api.conforms(Mark, args)) return { ok: false, why: 'a mark is x, z and a note' };
            ctx.store.resource(Marks).marks.push({ x: args.x, z: args.z, note: args.note, t: ctx.t });

            return { ok: true };
          },
        },
        'Put a mark on the chart',
      );
      // and its query: what the command made
      reg.queries.add(
        ID,
        api.defineQuery(ID, api.Type.Object({}), 'The marks put on the chart, each with its time.', (ctx) =>
          ctx.store.resource(Marks),
        ),
        'The marks',
      );
    },
  };

  return { sim: [sim] };
};

export default make;
`,
        [`test/${id}.test.ts`]: codeTest(id, [id]),
        'README.md': readme(
          id,
          kind,
          `Its command and its query are src/index.ts: \`command.dispatch { type: 'plugin.command', payload: { name: '${id}', args: { x: 0, z: 0, note: 'here' } } }\`, then \`query.run { name: '${id}' }\`.`,
        ),
      };

    case 'lens':
      return {
        'pack.json': pack(id, kind, {}, { code: 'code/index.js' }),
        'src/index.ts': `// ${title(id)}: ${KINDS.lens}
import type { App, LensDef, ModFactory } from '@oog/api';

const ID = '${id}';

const make: ModFactory = (api) => {
  const T = api.three;

  /** A ring round each vessel at sea (500 m), while the lens is on. */
  const lens: LensDef = {
    label: '${title(id)}',
    view: {
      make(scene) {
        const group = new T.Group(),
          geo = new T.RingGeometry(480, 520, 64).rotateX(-Math.PI / 2),
          mat = new T.MeshBasicMaterial({ color: 0xffb000, transparent: true, opacity: 0.6, depthWrite: false }),
          rings = new Map<string, InstanceType<typeof T.Mesh>>();

        scene.add(group);

        return {
          update(_dt, ctx) {
            const seen = new Set<string>();

            for (const id of ctx.store.ids(api.VESSEL)) {
              const v = ctx.store.get(id, api.VESSEL);

              if (!v || v.hidden || v.alongside) continue;
              seen.add(id);
              let ring = rings.get(id);

              if (!ring) {
                ring = new T.Mesh(geo, mat);
                group.add(ring);
                rings.set(id, ring);
              }

              ring.position.set(v.pos.x, 3, v.pos.z);
            }

            for (const [id, ring] of rings)
              if (!seen.has(id)) {
                group.remove(ring);
                rings.delete(id);
              }
          },
          dispose() {
            scene.remove(group);
            geo.dispose();
            mat.dispose();
          },
        };
      },
    },
  };

  return {
    app(app: App) {
      app.present.render.lenses.add(ID, lens, 'A ring of 500 m round each vessel at sea');
    },
  };
};

export default make;
`,
        [`test/${id}.test.ts`]: codeTest(id, [], true),
        'README.md': readme(
          id,
          kind,
          `Its lens is src/index.ts (three.js is api.three); in a page its button is on the chart's lens bar, or \`ui.lens { name: '${id}' }\`.`,
        ),
      };

    case 'view':
      return {
        'pack.json': pack(id, kind, { [id]: `${id}.json` }, { code: 'code/index.js' }),
        [`${id}.json`]: json({
          buoys: [
            [-1200, 3000],
            [-600, 3200],
            [0, 3300],
          ],
        }),
        'src/index.ts': `// ${title(id)}: ${KINDS.view}
import type { App, JsonObject, ModFactory, ViewDef } from '@oog/api';

const ID = '${id}';

const make: ModFactory = (api) => {
  const T = api.three,
    Numbers = api.Type.Object({ buoys: api.Type.Array(api.Type.Tuple([api.Type.Number(), api.Type.Number()])) });

  /** Where the buoys are, from the pack (${id}.json, the content's \`extra\`). */
  const numbers = (extra: JsonObject) => (api.conforms(Numbers, extra[ID]) ? extra[ID] : { buoys: [] });

  /** A buoy at each point, riding the swell (the view's own time: it draws, it changes nothing). */
  const view: ViewDef = {
    make(scene, ctx) {
      const group = new T.Group(),
        geo = new T.CylinderGeometry(6, 8, 18, 12),
        mat = new T.MeshStandardMaterial({ color: 0xffcc00, roughness: 0.6 });

      for (const [x, z] of numbers(ctx.content.extra).buoys) {
        const m = new T.Mesh(geo, mat);
        m.position.set(x, 4, z);
        group.add(m);
      }

      scene.add(group);
      let t = 0;

      return {
        update(dt) {
          t += dt;
          group.children.forEach((m, i) => {
            m.position.y = 4 + Math.sin(t * 1.3 + i) * 1.2;
          });
        },
        dispose() {
          scene.remove(group);
          geo.dispose();
          mat.dispose();
        },
      };
    },
  };

  return {
    app(app: App) {
      app.present.render.views.add(ID, view, 'Buoys at the points of ${id}.json');
    },
  };
};

export default make;
`,
        [`test/${id}.test.ts`]: codeTest(id, [], true),
        'README.md': readme(
          id,
          kind,
          `Its view is src/index.ts (three.js is api.three); its points are ${id}.json. It shows in a page (module.load to "live").`,
        ),
      };

    case 'skin': {
      const base = objectOf(read('skins', 'night-watch/skin.json'));

      return {
        'pack.json': pack(id, kind, { skin: 'skin.json' }, { kind: 'skin' }),
        'skin.json': json({
          extends: 'paper',
          tokens: Object.fromEntries(Object.entries(objectOf(base.tokens)).slice(0, 12)),
          // (its own picture for an icon slot; the rest keep paper's: the slots are in docs/reference/api.md)
          icons: { settings: 'icons/settings.svg' },
        }),
        'icons/settings.svg':
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="6" fill="none" stroke="#000" stroke-width="2"/><circle cx="12" cy="12" r="2" fill="#000"/></svg>\n',
        [`test/${id}.test.ts`]: `// ${title(id)}: its skin file is a skin (module.check runs this).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { oogApi } from '@oog/api';

describe('${id}', () => {
  it('is a skin', () => {
    const skin: unknown = JSON.parse(readFileSync(new URL('../skin.json', import.meta.url), 'utf8'));

    expect(oogApi.conforms(oogApi.schemas.SkinFile, skin)).toBe(true);
  });
});
`,
        'README.md': readme(
          id,
          kind,
          `Its tokens are skin.json (it starts from Night Watch's first colours, over paper), and its icons too: icons/settings.svg is its picture for the settings slot (the other slots keep paper's). Once promoted, wear it with \`?skin=mod:${id}\`.`,
        ),
      };
    }

    case 'mapgen':
      return {
        'pack.json': pack(id, kind, {}, { code: 'code/index.js' }),
        'src/index.ts': `// ${title(id)}: ${KINDS.mapgen}
import type { ModFactory, SimPlugin } from '@oog/api';

const ID = '${id}';

/** A small seeded generator (mulberry32): the same seed, the same map. */
function rng(seed: number): () => number {
  let a = seed >>> 0;

  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const make: ModFactory = (api) => {
  let undo: (() => void) | null = null;

  const sim: SimPlugin = {
    id: ID,
    register({ game }) {
      // the island, somewhere to the north of the farm, from the game's seed
      const r = rng(game.seed * 7919 + 17),
        a = -Math.PI / 2 + (r() - 0.5) * 1.6,
        d = 2800 + r() * 1400,
        island = { x: Math.round(Math.cos(a) * d), z: Math.round(Math.sin(a) * d), r: Math.round(450 + r() * 300) };

      const done = game.revisions.patch('maps', [{ op: 'replace', path: \`/\${game.scenario.map}/island\`, value: island }], ID);

      if (!done.ok) return;
      api.log('the island at', island.x, island.z, 'radius', island.r);
      undo = () => void game.revisions.patch('maps', done.inverse, \`unload:\${ID}\`);
    },
    // unloaded, the map as it was (reloaded, the new code makes it again)
    dispose() {
      undo?.();
      undo = null;
    },
  };

  return { sim: [sim] };
};

export default make;
`,
        [`test/${id}.test.ts`]: codeTest(id, [id]),
        'README.md': readme(
          id,
          kind,
          'Its generator is src/index.ts: as a game starts (or as it loads), it places the island from the seed; change what it makes (the coast, the banks) the same way, by patches on the map.',
        ),
      };

    case 'experience':
      return {
        'pack.json': pack(id, kind, {}),
        [`experiences/${id}.json`]: json({
          id,
          name: title(id),
          about: 'A short guided look at the farm: made by module.scaffold; its beats are data.',
          kind: 'demo',
          address: '?mode=classic&seed=7&rings=1&play&paused',
          beats: [
            {
              id: 'farm',
              caption: 'The farm from the air.',
              camera: { at: 'farm', dist: 5200, pitch: 0.5 },
              seconds: 8,
              orbit: 0.05,
            },
            {
              id: 'quay',
              caption: 'Six hours on, at the quay.',
              cut: { hours: 6 },
              camera: { at: 'quay', dist: 1800, pitch: 0.4 },
              seconds: 8,
              rate: 0.5,
            },
            {
              id: 'wtiv',
              caption: 'The installation vessel at work.',
              camera: { at: 'vessel:wtiv', dist: 900, pitch: 0.35, follow: true },
              seconds: 10,
              rate: 0.3,
            },
          ],
        }),
        [`test/${id}.test.ts`]: `// ${title(id)}: its experience is one (module.check runs this).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { oogApi } from '@oog/api';

describe('${id}', () => {
  it('is an experience', () => {
    const exp: unknown = JSON.parse(readFileSync(new URL('../experiences/${id}.json', import.meta.url), 'utf8'));

    expect(oogApi.conforms(oogApi.schemas.Experience, exp)).toBe(true);
  });
});
`,
        'README.md': readme(
          id,
          kind,
          `Its beats are experiences/${id}.json (the experience schema: docs/reference/); once promoted, open it with \`?experience=${id}:${id}\`, or \`experience.launch { manifest }\` now.`,
        ),
      };

    default:
      throw new Error('no such template');
  }
}
