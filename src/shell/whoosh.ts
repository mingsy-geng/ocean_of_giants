// The whoosh (split out of the app): how near a turning turbine is to the camera, in front of it, and its
// rotor's speed; the audio engine plays the blades' pass from it.
import * as THREE from 'three';
import type { DioramaCamera } from '../present/render/camera';
import type { Game } from '../game/owf/session/game';
import { turbineSites } from '../game/owf/queries';

/** How near the nearest turning turbine in view is (0 far, 1 close) and its rotor's speed (rpm). */
export interface Whoosh {
  near: number;
  rpm: number;
}

export function whooshOf(camera: DioramaCamera, game: Game, under: boolean): Whoosh {
  const cam = camera,
    e = cam.active.matrixWorld.elements;

  // the whoosh: from a turning turbine close to the camera and in front of it
  let near = 0,
    rpm = 0;

  const p = cam.camera.position,
    fwd = new THREE.Vector3(-e[8], -e[9], -e[10]);

  if (!under && cam.mode !== 'chart')
    for (const s of turbineSites(game))
      if (s.run) {
        const dx = s.x - p.x,
          dy = 150 - p.y,
          dz = s.z - p.z,
          d = Math.hypot(dx, dy, dz);

        if (d < 450 && dx * fwd.x + dy * fwd.y + dz * fwd.z > 0) {
          const k = 1 - THREE.MathUtils.smoothstep(d, 150, 450);

          if (k > near) {
            near = k;
            rpm = s.rpm ?? 7;
          }
        }
      }

  return { near, rpm };
}
