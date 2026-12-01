// The mod manager's window (Shift+M): the mods in the running game, a code mod's trust mark, Reload and
// Unload, and a pack to load by its folder's address. Drawn with the kit: a window with its mods as a
// table (a code mod's pill says it runs code).
import type { Hud, Panel } from '../game/owf/ui';
import { mount } from '../present/ui/dom';
import { button, draw, html, nothing, pill, table, win } from '../present/ui/kit';
import type { ModManager } from './mod-manager';

export function makeModPanel(hud: Hud, mods: ModManager): Panel & { toggle(): void } {
  const el = mount(hud.root, 'div', 'modManager', 'paper pop hidden');

  let address = 'mods/example-tug',
    note = '';

  const act = async (what: () => Promise<void>, done: string): Promise<void> => {
    try {
      await what();
      note = done;
    } catch (e) {
      note = `Not done: ${e instanceof Error ? e.message : String(e)}`;
    }

    fill();
  };

  function fill(): void {
    draw(
      el,
      win({
        title: 'Mods',
        sub: 'in this game',
        close: () => el.classList.add('hidden'),
        body: html`${
          mods.loaded.size
            ? table({
                head: ['Mod', 'Version', ''],
                rows: [...mods.loaded.values()].map((m) => [
                  html`<b>${m.manifest.name}</b> <small>${m.id}</small>
                    ${m.code ? pill('runs code', 'mid') : nothing}`,
                  m.manifest.version,
                  html`${m.code ? button({ label: 'Reload', click: () => void act(() => mods.reload(m.id), `${m.id} reloaded`) }) : nothing}
                  ${button({ label: 'Unload', click: () => void act(() => Promise.resolve(mods.unload(m.id)), `${m.id} unloaded`) })}`,
                ]),
              })
            : html`<small>No mod loaded in this game.</small>`
        }
        <div class="row">
          <input
            .value=${address}
            @input=${(e: Event) => (address = e.target instanceof HTMLInputElement ? e.target.value : address)}
          />
          ${button({
            label: 'Load',
            on: true,
            click: () =>
              void act(async () => {
                await mods.load(address);
              }, `loaded ${address}`),
          })}
        </div>
        <small>${note}</small>`,
      }),
    );
  }

  return {
    toggle: () => hud.toggle('modManager', fill),
    close: () => {
      if (el.classList.contains('hidden')) return false;
      el.classList.add('hidden');

      return true;
    },
  };
}
