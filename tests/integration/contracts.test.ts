// The contracts: every shipped file validates against its schema, a broken one fails with its path, and
// every schema is consistent (a value made from it conforms to it).
import { readdirSync, readFileSync } from 'node:fs';
import { KindGuard, type TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';
import { conforms, fromJSON, issues, toJSON } from '../../src/kernel';
import { BuildPack, readBuildPack } from '../../src/game/owf/develop';
import { parseSave, saveToJSON, snapshotGame } from '../../src/game/owf/session/save';
import { createSim } from '../../src/game/owf/session/create';
import * as maritime from '../../src/libs/maritime/schemas';
import * as components from '../../src/libs/maritime/components';
import * as events from '../../src/libs/maritime/events';
import * as content from '../../src/game/owf/content';
import * as operate from '../../src/game/owf/operate/state';
import * as construct from '../../src/game/owf/construct/state';
import * as develop from '../../src/game/owf/develop';
import * as commands from '../../src/game/owf/session/commands';
import { freshContent } from '../helpers/content';

const FARMS = new URL('../../public/data/farms/', import.meta.url);

describe('the shipped files', () => {
  it('the core pack and the example mod load, every table checked', () => {
    expect(() => freshContent(['core', '../mods/example'])).not.toThrow();
  });

  for (const f of readdirSync(FARMS).filter((x) => x.endsWith('.json') && x !== 'index.json'))
    it(`the farm ${f} is a build pack`, () => {
      const j = fromJSON(readFileSync(new URL(f, FARMS), 'utf8'));
      expect(issues(BuildPack, j)).toEqual([]);
      expect(readBuildPack(j)).not.toBeNull();
    });
});

describe('a broken file', () => {
  it('a damaged save names the path of what is wrong', () => {
    const g = createSim({ content: freshContent(), seed: 7, rings: 1 });
    const text = saveToJSON(snapshotGame(g)).replace('"rings":1', '"rings":"one"');
    const r = parseSave(text);
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.why).toBe('a damaged save (/rings: Expected number)');
  });

  it('a build pack with a turbine out of place reads as none', () => {
    const f = 'tight.json';
    const j = fromJSON(readFileSync(new URL(f, FARMS), 'utf8').replace('"depth":', '"depth":"deep","was":'));
    expect(readBuildPack(j)).toBeNull();
    expect(issues(BuildPack, j)[0]?.path).toMatch(/^\/turbines\/\d+\/depth$/);
  });
});

describe('the schemas', () => {
  const modules = { maritime, components, events, content, operate, construct, develop, commands };

  for (const [m, mod] of Object.entries(modules)) {
    const schemas: [string, TSchema][] = [];

    for (const [k, v] of Object.entries(mod)) if (KindGuard.IsSchema(v)) schemas.push([k, v]);

    it(`${m}: ${schemas.length} schemas, each making a value that conforms to it`, () => {
      expect(schemas.length).toBeGreaterThan(0);

      for (const [k, s] of schemas) {
        const v = Value.Create(s);
        expect(conforms(s, v), `${m}.${k}: ${toJSON(issues(s, v))}`).toBe(true);
      }
    });
  }
});
