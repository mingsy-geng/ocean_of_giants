// The main menu's app: what the menu shows (the Chart Room's save, the pre-designed farms, the music) and where
// each choice goes. Every page is its own app, so a choice is an address:
//   Develop     ?mode=develop (&new, &tutorial)          the Chart Room; FID → Construct with the player's pack
//   Construct   ?mode=classic&pack=build&farm=<id>       a pre-designed farm's campaign (public/data/farms/<id>.json)
//               ?mode=classic&pack=build                 the player's own farm, from the Chart Room's FID
//               ?mode=classic                            the map's reference farm
//   Operate     ?mode=operate                            the built farm's year
// The finished campaign's report card leads on to Operate with the same farm (ui/panels/help.ts, operateHref).
import type { Content } from '../game/owf/content';
import { Type } from '@sinclair/typebox';
import { expectSchema, fromJSON } from '../kernel';
import { monthLabel, readBuildPack } from '../game/owf/develop';
import { Jukebox } from '../present/audio/jukebox';
import { MainMenu, STAKES_CHOICES, type FarmChoice, type MenuPick } from '../game/owf/menu/menu';
import { COPILOT_SETTING, STAKES_SETTING, copilotOn } from './player-options';
import type { Loading } from './loading';
import { PACK_KEY, SAVE_KEY, savedDevState } from './develop';
import { webStorage } from './persistence';
import { modsTail } from '../game/owf/ui/address';
import { applyTheme } from '../present/theme/theme';
import { SoundPanel } from '../present/ui/sound-panel';
import { playerSettings, skinName, switchSkin, wearChosen } from './skins';
import { SkinPanel } from '../present/ui/skin-panel';
import { pageFullScreen } from '../present/ui/fullscreen';
import { go } from '../present/ui/dom';
import { packFile } from '../platform/content';

/** The shipped farms' index (data/farms/index.json, tools/farms.ts writes it), as a schema. */
const FarmIndex = Type.Object({
  farms: Type.Array(
    Type.Object({ id: Type.String(), name: Type.String(), blurb: Type.String(), facts: Type.String() }),
  ),
});

/** The farms shipped with the game (none if the index is missing; one that isn't an index says so). */
async function shippedFarms(): Promise<FarmChoice[]> {
  try {
    const r = await fetch(packFile('farms', 'index.json'));

    return expectSchema(FarmIndex, fromJSON(await r.text()), packFile('farms', 'index.json')).farms.map((f) => ({
      id: f.id,
      name: f.name,
      blurb: f.blurb,
      facts: f.facts,
    }));
  } catch (e) {
    console.warn('[menu] the shipped farms:', e instanceof Error ? e.message : e);

    return [];
  }
}

export class MenuApp {
  private store = webStorage(() => localStorage);
  /** The menu's life: its listeners and its frames go with it. */
  readonly life = new AbortController();
  private music = new Jukebox('title', this.life.signal);
  private settings = playerSettings();
  /** The skin worn (the chooser in the footer switches it). */
  skin = 'paper';

  constructor(
    private content: Content,
    private loading: Loading,
    /** The address it was opened with (not the window's: an experience opens it in place). */
    private params: URLSearchParams = new URLSearchParams(location.search),
  ) {}

  /** Leave the page (the shell swaps the activity): stop the music, abort its life. */
  unmount(): void {
    this.music.stop();
    this.life.abort();
  }

  async boot(): Promise<void> {
    this.loading.set(0.6, 'Laying out the charts…');

    const farms = await shippedFarms(),
      saved = this.savedGame(),
      own = this.ownFarm();

    if (own) farms.unshift(own);
    farms.push({
      id: 'reference',
      name: 'The reference farm',
      blurb:
        'The map’s own East Front: 36 × 15 MW monopiles in tidy rows, two jackets in the deep water, no conditions.',
      facts: '36 × 15 MW · the map’s layout · the standard contract',
    });

    document.getElementById('view')?.remove();
    this.skin = await wearChosen(this.params); // the player's skin
    applyTheme(this.content.extra.theme); // a mod's theme over the skin
    const root = document.getElementById('hud') ?? document.body;

    const sound = new SoundPanel(
      this.music,
      'left:50%;bottom:64px;transform:translateX(-50%)',
      '[data-music]',
      undefined,
      this.life.signal,
    );

    const menu = new MainMenu(
      root,
      {
        saved,
        farms,
        musicOn: this.music.musicOn,
        skin: skinName(this.skin),
        stakes: STAKES_CHOICES.find((s) => s.id === this.settings.get(STAKES_SETTING))?.id ?? 'relaxed',
        copilot: copilotOn(this.settings, true),
        fullScreen: pageFullScreen().available,
      },
      (p) => {
        if (p.go === 'music') sound.toggle();
        else if (p.go === 'skins') skins.toggle();
        else if (p.go === 'fullscreen') void pageFullScreen().toggle();
        else this.go(p);
      },
      this.life.signal,
      (o) => {
        this.settings.set(STAKES_SETTING, o.stakes);
        this.settings.set(COPILOT_SETTING, o.copilot ? '1' : '0');
      },
    );

    // the skin, chosen before a game: every page after wears it
    const skins = new SkinPanel(
      this,
      'left:50%;bottom:64px;transform:translateX(-50%)',
      '[data-skins]',
      () => menu.skinWorn(skinName(this.skin)),
      this.life.signal,
    );

    this.music.start();
    this.loading.done();
  }

  /** The Chart Room's game in progress: its month and stage. */
  private savedGame(): string | null {
    const s = savedDevState(this.store.get(SAVE_KEY), this.content);

    // (a zone lost is no game to continue: the Bid Room's restart is a new one)
    if (!s || s.stage === 'lost') return null;

    const stage =
      s.stage === 'built'
        ? ' · built'
        : s.stage === 'walked'
          ? ' · walked away'
          : s.stage === 'lapsed'
            ? ' · the option ran out'
            : '';

    return `${monthLabel(this.content.develop, s.month)}${stage}`;
  }

  /** The player's own farm, if the Chart Room has taken one to FID. */
  private ownFarm(): FarmChoice | null {
    const text = this.store.get(PACK_KEY),
      save = this.store.get(SAVE_KEY);

    if (!text || !save) return null;

    try {
      const p = readBuildPack(fromJSON(text)),
        s = savedDevState(save, this.content);

      if (!p || s?.stage !== 'built') return null;

      return {
        id: 'own',
        name: 'Your own farm',
        blurb: 'The farm you took to FID in the Chart Room: your layout, your ground, your conditions.',
        facts: `${p.turbines.length} × ${p.model.rated} MW (${p.model.name})`,
      };
    } catch {
      return null;
    }
  }

  /** Wear another skin now, and remember it. */
  setSkin(id: string): Promise<void> {
    return switchSkin(id, this.settings, this.content).then(() => {
      this.skin = id;
    });
  }

  private go(p: Exclude<MenuPick, { go: 'music' } | { go: 'skins' } | { go: 'fullscreen' }>): void {
    this.music.stop();

    const mods = modsTail();

    // a new game takes its stakes from the menu; the copilot is the player's setting, read by the Chart Room
    if (p.go === 'develop') this.settings.set(COPILOT_SETTING, p.copilot ? '1' : '0');

    if (p.go === 'develop')
      go(`?mode=develop${p.fresh ? `&new&stakes=${p.stakes}` : ''}${p.tutorial ? '&tutorial' : ''}${mods}`);
    else if (p.go === 'operate') go(`?mode=operate${mods}`);
    else if (p.farm === 'reference') go(`?mode=classic${mods}`);
    else if (p.farm === 'own') go(`?mode=classic&pack=build${mods}`);
    else go(`?mode=classic&pack=build&farm=${encodeURIComponent(p.farm)}${mods}`);
  }
}
