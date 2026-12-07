// The mainland around the marshalling port, in the 3D world: a flat coast (sand beach, grass inland), the
// port model from Blender (models/port-xl.glb: a 1,280 m quay, cranes, laydown yard, hall, breakwater arms) at the quay, a
// Cornish harbour town on hedged hills (town.js), and the landfall east of the port (models/landfall.glb: the transition joint bay where the
// export cable meets the onshore cables, the HDD rig and ducts, the pull-in winch), with buoys marking where
// the HDD ducts come out on the seabed. The farm sees it on the horizon; the camera can fly there.
import * as THREE from 'three';
import { toon, glow, PAL } from '../npr/materials';
import { COAST, QUAY, QUAY_YAW, LANDFALL, HDD_EXIT, portToWorld, worldToPort } from '../map';
import { namedParts, type Models } from './models';
import { QuayYard } from './yard';

import { makeBuoy } from './fleet';
import { makeKit, makeHills, mainlandTown, buildTown, mainlandRoads, mainlandGround, makeRoads } from './town';
import { makeGrid } from './grid';
import { beachMat, makeForeshore } from './shore';
import { type ShoreState } from '../../../game/owf/components';
import { found } from '../../../kernel';

type P2 = { x: number; z: number };

export interface MainlandView {
  group: THREE.Group;
  floating: THREE.Group;
  port: THREE.Group;
  /** The quay's yard: its stock, and where the transporters drive it (yard.ts). */
  yard: QuayYard;
  setLandfall(shore: ShoreState, pulling: boolean, t: number): void;
  update(night: number, t: number): void;
}

// a footprint in the xy plane whose (x, y) is world (x, -z): rotated -90 degrees about x it lies on the sea
function footprint(pts: readonly P2[]): THREE.Shape {
  const s = new THREE.Shape();
  pts.forEach((p, i) => (i ? s.lineTo(p.x, -p.z) : s.moveTo(p.x, -p.z)));

  return s;
}

function slab(pts: readonly P2[], y0: number, y1: number, mat: THREE.Material): THREE.Mesh {
  const geo = new THREE.ExtrudeGeometry(footprint(pts), { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y0, 0);
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;

  return m;
}

export function makeMainland(models: Models): MainlandView {
  const g = new THREE.Group(),
    floating = new THREE.Group(); // floating: things at sea level (the land moves with the tide)

  // beach from the coastline, grass from 180 m inland; the foreshore below the coastline (shore.js) (the seaward points pulled back along port-local z)
  const inland = COAST.map((p, i) => {
    if (i >= COAST.length - 2) return p;
    const l = worldToPort(p.x, p.z);

    return portToWorld(l.x, l.z - 180);
  });

  g.add(slab(COAST, -6, 2.2, beachMat(PAL.sand, true)), slab(inland, -6, 3.2, toon('#8DBB6E')), makeForeshore());

  const port = models.port.clone(true);

  port.position.set(QUAY.x, 0, QUAY.z);
  port.rotation.y = QUAY_YAW;
  g.add(port);
  // the yard's stock and its transporters' lanes (the port model's own yard art is hidden)
  const yard = new QuayYard(port, models);
  const lights: THREE.Mesh[] = [];

  for (const [name, col] of [
    ['HarbourLightRed', PAL.red],
    ['HarbourLightGreen', PAL.green],
  ] as const) {
    const pole = port.getObjectByName(name);

    if (!pole) continue;
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(3, 10, 8), glow(col, 2.4));
    pole.updateWorldMatrix(true, false);
    lamp.position.copy(new THREE.Box3().setFromObject(pole).getCenter(new THREE.Vector3())).setY(19);
    lamp.visible = false;
    g.add(lamp);
    lights.push(lamp);
  }

  // landfall compound with the transition joint bay; buoys over the HDD duct exits
  const land = models.landfall.clone(true);
  land.position.set(LANDFALL.x, 0, LANDFALL.z);
  land.rotation.y = LANDFALL.yaw;
  g.add(land);

  // once the export cable is jointed and live, the joint bay is backfilled and the tent gone;
  // the landfall is built in the campaign: the HDD rig drills the ducts, the joint bay is dug and the tent goes
  // up over it for the joint, then the bay is backfilled and the compound cleared
  const lf: Record<'rig' | 'tent' | 'bay' | 'winch' | 'drum' | 'mast' | 'carriage', THREE.Object3D | undefined> & {
    rods: THREE.Object3D[];
    carriage0?: THREE.Vector3;
  } = {
    rig: land.getObjectByName('HDDRig'),
    tent: land.getObjectByName('JointTent'),
    bay: land.getObjectByName('JointBay'),
    winch: land.getObjectByName('Winch'),
    drum: land.getObjectByName('DrumTrailer') ?? land.getObjectByName('CableDrum'),
    rods: namedParts(land, ['RodRack', 'Rods0', 'Rods1', 'Rods2', 'MudTank0', 'MudTank1']),
    mast: land.getObjectByName('RigMast'),
    carriage: land.getObjectByName('RigCarriage'),
  };

  if (lf.carriage) lf.carriage0 = lf.carriage.position.clone();

  for (const dx of [-60, 60]) {
    const b = makeBuoy(1.2);
    const d = { x: Math.cos(LANDFALL.yaw) * dx, z: -Math.sin(LANDFALL.yaw) * dx }; // along the beach
    b.position.set(HDD_EXIT.x + d.x, 0, HDD_EXIT.z + d.z);
    floating.add(b);
  }

  // the town on the hills behind the coast (town.js: Cornish buildings, hedged fields)
  const kit = makeKit(models.buildings);
  const town = mainlandTown(kit);

  const roads = mainlandRoads(town, kit),
    grid = makeGrid(roads); // the onshore cable, substations and pylons

  g.add(makeHills(), buildTown(kit, town), makeRoads(roads, mainlandGround), grid.group);

  return {
    group: g,
    floating,
    port,
    yard,
    // the landfall's works: shore = world.shore { hdd, tjb, joint, jointed }; pulling: the cable coming ashore now
    setLandfall(shore: ShoreState, pulling: boolean, t: number) {
      const drilling = shore.hdd < 1,
        jointing = shore.tjb >= 1 && !shore.jointed;

      if (lf.rig) lf.rig.visible = drilling;

      for (const o of lf.rods) o.visible = drilling;

      if (lf.carriage && drilling)
        lf.carriage.position.x = found(lf.carriage0, "the drill carriage's rest").x + Math.sin(t * 0.4) * 2.5; // the drill string fed in and out

      if (lf.bay) lf.bay.visible = shore.tjb > 0 && !shore.jointed;

      if (lf.tent) lf.tent.visible = jointing && (shore.joint > 0 || pulling);

      if (lf.winch) lf.winch.visible = !shore.jointed;

      if (lf.drum) lf.drum.visible = !shore.jointed;
    },
    update(night: number, t: number) {
      for (const l of lights) l.visible = night > 0.25 && Math.floor(t * 0.7) % 2 === 0;
      grid.update(night);
    },
  };
}
