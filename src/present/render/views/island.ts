// The island from the key art: sand ring, green top and a striped lighthouse whose lamp turns at night; a
// hill and a Cornish village (town.js): a harbour facing the farm, cottages ringed round the hill, the church
// on top.
import * as THREE from 'three';
import type { Models } from './models';
import { toon, glow, PAL } from '../npr/materials';
import { beachMat, ISLE_SAND } from './shore';
import { makeKit, makeIslandHill, islandTown, buildTown, islandRoads, islandHeight, makeRoads } from './town';

/** The island: its group in the scene, and its update (the lighthouse's beam and lamp at night). */
export interface IslandView {
  group: THREE.Group;
  update(night: number, t: number): void;
}

export function makeIsland(pos: THREE.Vector3, models: Models): IslandView {
  const g = new THREE.Group();
  g.position.copy(pos);

  const sh = <T extends THREE.Object3D>(o: T): T => {
    o.castShadow = true;
    o.receiveShadow = true;

    return o;
  };

  // the sand: a cone at 1:17.5 from 2 m down to -6 m, so the tide (shore.js) moves the waterline ~30 m across it
  const S = ISLE_SAND;
  const sand = sh(new THREE.Mesh(new THREE.CylinderGeometry(S.r0, S.r1, S.y0 - S.y1, 96, 1, true), beachMat()));
  sand.position.y = (S.y0 + S.y1) / 2;
  const cap = sh(new THREE.Mesh(new THREE.CircleGeometry(S.r0, 96).rotateX(-Math.PI / 2), beachMat(PAL.sand, true)));
  cap.position.y = S.y0;
  g.add(cap);
  const grass = sh(new THREE.Mesh(new THREE.CylinderGeometry(430, 470, 10, 40), toon('#7FB26A')));
  grass.position.y = 1;
  g.add(sand, grass);
  // a hill in the middle and the village round it (town.js); its harbour faces the farm
  const kit = makeKit(models.buildings);

  const front = Math.atan2(-pos.z, -pos.x),
    town = islandTown(kit, front);

  g.add(makeIslandHill(), buildTown(kit, town), makeRoads(islandRoads(town, kit, front), islandHeight));
  const lh = new THREE.Group();
  lh.position.set(360, 6, -220);

  for (let i = 0; i < 6; i++) {
    const seg = sh(
      new THREE.Mesh(new THREE.CylinderGeometry(6.5 - i * 0.5, 7 - i * 0.5, 10, 16), toon(i % 2 ? PAL.white : PAL.red)),
    );

    seg.position.y = 5 + i * 10;
    lh.add(seg);
  }

  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 6, 12), glow('#FFE7A8', 2));
  lamp.position.y = 64;

  const beam = new THREE.Mesh(
    new THREE.ConeGeometry(30, 500, 16, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#FFF2C4',
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );

  beam.rotation.z = Math.PI / 2;
  beam.position.set(250, 0, 0);
  beam.userData.noInk = true; // no outline around the light beam
  const beamPivot = new THREE.Group();
  beamPivot.position.y = 64;
  beamPivot.add(beam);
  lh.add(lamp, beamPivot);
  g.add(lh);

  return {
    group: g,
    update(night: number, t: number) {
      beamPivot.visible = night > 0.4;
      beamPivot.rotation.y = t * 0.6;
      lamp.visible = night > 0.2;
    },
  };
}
