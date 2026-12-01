// The example mod's code (docs/MODDING.md): what a mod can add in code, beside its pack's data.
//   sim  a system that keeps a statistic of its own, as a resource (so it is saved with the game): the hours the
//        weather was within the blade-lift limit, of the hours played;
//   app  a HUD panel that shows it, with the mod's patched tow limit read back from the content.
// Load it with ?mods=example (the pack in public/mods/example/ loads with it), or from the mod manager.
// A mod imports only types from the Mod API: the API itself is handed to it, so a
// build of it (`oog mod build example`) loads from any address into a running game.
import type { App, Hud, ModFactory, Panel, SimPlugin } from '@oog/api';

export interface GoodWeather {
  hours: number;
  good: number;
}

const exampleMod: ModFactory = (api) => {
  const GOOD_WEATHER = api.resource<GoodWeather>('example.goodWeather', () => ({ hours: 0, good: 0 }));

  const sim: SimPlugin = {
    id: 'example',
    dependsOn: ['owf.construct'],
    register({ schedule }) {
      schedule.add({
        id: 'example.goodWeather',
        order: 900, // after the construction phase's systems
        run(ctx, h) {
          const r = ctx.store.resource(GOOD_WEATHER),
            lim = ctx.content.rules.limits.lift_blade;

          r.hours += h;

          if (api.within(lim, api.wx(ctx))) r.good += h;
        },
      });
    },
  };

  function makePanel(hud: Hud): Panel {
    const el = api.mount(hud.root, 'aside', 'exampleMod', 'paper');
    // (above the farm banner a build pack's game shows at 300px: src/shell/modes/setup.ts)
    el.style.cssText = 'right:10px;bottom:336px;width:222px;padding:7px 9px;font-size:11.5px;line-height:1.35';
    let t = Infinity; // (filled at its first update, paused or not: then twice a second)

    return {
      update(dt) {
        t += dt;

        if (t < 0.5) return;
        t = 0;

        const g = hud.ctx.game(),
          r = g.store.resource(GOOD_WEATHER);

        const pct = r.hours ? Math.round((r.good / r.hours) * 100) : 0;
        api.draw(
          el,
          api.html`<h3 style="font-size:13px">Example mod</h3>
            Blade-lift weather: <b>${pct}%</b> of ${Math.round(r.hours)} h<br /><small
              >Shire tows below Hs ${g.content.rules.limits.tow?.hs ?? '?'} m</small
            >`,
        );
      },
    };
  }

  return {
    sim: [sim],
    app(app: App) {
      app.present.panels.add('exampleMod', { id: 'exampleMod', make: makePanel });
    },
  };
};

export default exampleMod;
