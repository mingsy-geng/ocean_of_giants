// What the UI is given (ui/context.ts): the game and its commands, the clock, and narrow handles on the camera, the
// 3D view and the sound, made from the app's own pieces.
import * as THREE from 'three';
import type { UiCamera, UiContext } from '../game/owf/ui';
import type { App } from './app';
import { readWakePrefs, wakePrefsText, WAKE_PREFS_KEY } from '../present/theme/wakes';

const V = new THREE.Vector3();

export function makeUiContext(app: App): UiContext {
  const cam = app.camera,
    P = app.presenter,
    audio = app.audio;

  // the wakes' settings, as the player left them (kept between games)
  P.wakeSplats.prefs = readWakePrefs(app.settings.get(WAKE_PREFS_KEY));

  const camera: UiCamera = {
    get mode() {
      return cam.mode;
    },
    get reach() {
      return cam.reach;
    },
    get dist() {
      return cam.dist;
    },
    get chartWidth() {
      return cam.chart.width;
    },
    get focus() {
      return cam.focus;
    },
    get position() {
      return cam.camera.position;
    },
    get following() {
      return cam.following;
    },
    set following(v) {
      cam.following = v;
    },
    project(x, y, z) {
      V.set(x, y, z).project(cam.active);

      if (V.z > 1 || Math.abs(V.x) > 1.1 || Math.abs(V.y) > 1.1) return null;

      return { x: (V.x * 0.5 + 0.5) * innerWidth, y: (-V.y * 0.5 + 0.5) * innerHeight };
    },
    jumpTo: (x, z, goal) => cam.jumpTo(x, z, goal),
    chartAt: (x, z, width) => cam.chartAt(x, z, width),
    setMode: (m) => cam.setMode(m),
  };

  return {
    game: () => app.game,
    query: (name, args = {}) => app.game.query(name, args),
    dispatch: (type, payload) => app.game.commands.dispatch(type, payload),
    time: app.time,
    camera,
    view: {
      get night() {
        return P.night;
      },
      roll: (id) => P.views[id]?.rock.rotation.x ?? 0,
      get revealAll() {
        return P.seabed.uniforms.uRevealAll.value > 0;
      },
      set revealAll(on) {
        P.seabed.uniforms.uRevealAll.value = on ? 1 : 0;
      },
      get wakePrefs() {
        return { ...P.wakeSplats.prefs };
      },
      set wakePrefs(p) {
        P.wakeSplats.prefs = { ...p };
        app.settings.set(WAKE_PREFS_KEY, wakePrefsText(p));
      },
      get wakeAir() {
        return { moisture: P.wakeSplats.moisture, seen: P.wakeSplats.seen };
      },
      get selectedSite() {
        return P.selectedSite;
      },
      // (one card at a time: a turbine selected lets a vessel go)
      set selectedSite(id) {
        P.selectedSite = id;

        if (id && app.sel) app.select(null);
        app.hud.get('turbineCard')?.select(id);
      },
    },
    audio,
    app,
  };
}
