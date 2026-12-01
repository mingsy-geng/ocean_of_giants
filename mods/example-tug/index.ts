// The example tug: a mod that brings a vessel class, a role, a panel and a
// model into a running game. Its pack (public/mods/example-tug/) adds the class, the roster entry, her terms, her
// model and her numbers (tug.json); this code spawns her, gives her a patrol between two legs with a stand-by at
// each, and a panel that says what she is doing. Unloaded, she goes and the game is as it was.
import type { App, Hud, JsonObject, ModFactory, Panel, SimPlugin } from '@oog/api';

const TUG = 'tug2';

const exampleTug: ModFactory = (api) => {
  const Numbers = api.Type.Object({
    standby_h: api.Type.Number({ minimum: 0 }),
    legs: api.Type.Array(api.Type.Tuple([api.Type.Number(), api.Type.Number()]), { minItems: 2 }),
  });

  const FALLBACK = {
    standby_h: 2,
    legs: [[-1800, 1400] satisfies [number, number], [1800, 1400] satisfies [number, number]],
  };

  /** Her numbers, from the pack (tug.json, the content's `extra.tug`): edit them and the next plan takes them. */
  const numbers = (extra: JsonObject) => (api.conforms(Numbers, extra.tug) ? extra.tug : FALLBACK);

  let leave: (() => void) | null = null;

  const sim: SimPlugin = {
    id: 'example-tug',
    dependsOn: ['owf.construct'],
    register({ game, reg }) {
      reg.roles.add(
        TUG,
        {
          id: TUG,
          plan(ctx, crew) {
            const N = numbers(ctx.content.extra),
              me = api.vesselOf(ctx, crew).pos,
              // the leg further from her: there and back
              far = N.legs.reduce((a, b) =>
                Math.hypot(b[0] - me.x, b[1] - me.z) > Math.hypot(a[0] - me.x, a[1] - me.z) ? b : a,
              );

            return [
              api.sailStep(ctx, crew, { x: far[0], z: far[1] }, 'patrol: the next leg'),
              api.workStep('standby', `standing by for ${N.standby_h} h`, N.standby_h, 'standby', null),
            ];
          },
        },
        'Puffin keeps a patrol between two legs, standing by at each',
      );

      // her vessel and her crew (the roster's entry the pack adds), once
      if (!game.store.exists(TUG)) {
        const e = game.content.fleet.roster.find((r) => r.id === TUG);

        if (e) {
          api.spawnVessel(game, e);
          game.store.set(TUG, api.CREW, api.makeCrew(game, TUG));
        }
      }

      leave = () => game.store.despawn(TUG);
    },
    // unloaded, she leaves the game (reloaded, she stays as she is: the new code takes her over)
    dispose(why) {
      if (why === 'unload') leave?.();
    },
  };

  function makePanel(hud: Hud): Panel {
    const el = api.mount(hud.root, 'aside', 'exampleTug', 'paper');
    el.style.cssText = 'left:10px;bottom:336px;width:230px;padding:7px 9px;font-size:11.5px;line-height:1.35';

    return {
      update() {
        const g = hud.ctx.game(),
          crew = g.store.get(TUG, api.CREW);

        api.draw(
          el,
          api.html`<h3 style="font-size:13px">Puffin, patrol tug</h3>
            ${crew ? api.html`${crew.plan[crew.i]?.label ?? 'waiting for her plan'}` : api.html`<small>not in this game</small>`}`,
        );
      },
    };
  }

  return {
    sim: [sim],
    app(app: App) {
      app.present.panels.add('exampleTug', { id: 'exampleTug', make: makePanel });
    },
  };
};

export default exampleTug;
