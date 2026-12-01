// The offshore substation (OSS) and the reactive compensation station (RCS): a jacket on four pin piles with a
// topside (models/oss.glb, rcs.glb: Jacket > Pile0-3, Topside > TopsideLights). The model's jacket stands in 30 m
// of water (mudmats at -30, top frame at +22.7); it is stretched to the water depth where it stands, keeping the
// top frame and the topside where they are. The campaign builds them: nothing until Atlas sets the jacket, its pin piles
// standing proud in their sleeves until driven, then the topside; its lamps light up at night once it stands.
import * as THREE from 'three';
import { glow } from '../npr/materials';
import { isMesh, namedParts, numbered } from './models';
import { PILE_UP } from './turbine';
import type { Site } from '../../../libs/maritime/components';
import type { PileJob } from '../../../game/owf/queries';
import { found } from '../../../kernel';

/** What a station's view shows of it: the jacket set and its pin piles, the topside. */
type StationState = Pick<Site, 'jkt' | 'topside'>;

const TOP = 22.7,
  MODEL_DEPTH = 30;

export class StationView {
  site: Site;
  group: THREE.Group;
  model: THREE.Object3D;
  jacket: THREE.Object3D;
  pins: THREE.Object3D[];
  pinHome: number[];
  topside: THREE.Object3D | undefined;
  lamps: THREE.Mesh[];
  constructor(model: THREE.Object3D, at: Site, depth: number) {
    this.site = at;
    this.group = new THREE.Group();
    this.group.position.set(at.x, 0, at.z);
    this.model = model.clone(true);
    this.group.add(this.model);
    const jacket = (this.jacket = found(this.model.getObjectByName('Jacket'), "the station's jacket"));
    const s = (TOP + depth) / (TOP + MODEL_DEPTH);
    jacket.scale.y = s;
    jacket.position.y = TOP * (1 - s);
    this.pins = namedParts(jacket, numbered('Pile', 4));
    this.pinHome = this.pins.map((p) => p.position.y);
    this.topside = this.model.getObjectByName('Topside');
    this.lamps = [];
    this.group.updateMatrixWorld(true);
    this.model.getObjectByName('TopsideLights')?.traverse((o) => {
      if (!isMesh(o)) return;
      const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.4, 10, 8), glow('#FFE7A8', 2.2));
      lamp.position.copy(this.group.worldToLocal(c));
      lamp.position.y += 1.2;
      lamp.visible = false;
      this.group.add(lamp);
      this.lamps.push(lamp);
    });
  }

  // As the sim has it: st = { jkt: { set, legs, grouted }, topside }; pin: the pin pile being driven, if here.
  update(
    night: number,
    st: StationState = { jkt: { set: true, legs: 4, grouted: true }, topside: true },
    pin: PileJob | null = null,
  ): void {
    const jkt = st.jkt ?? { set: true, legs: 4, grouted: true };
    this.jacket.visible = jkt.set;
    this.pins.forEach((p, i) => {
      const done = jkt.grouted || i < jkt.legs,
        driving = pin && pin.leg === i + 1 && pin.phase === 'drive';

      p.position.y = this.pinHome[i] + (done ? 0 : (PILE_UP * (driving ? 1 - (pin.p ?? 0) : 1)) / this.jacket.scale.y);
    });

    if (this.topside) this.topside.visible = !!st.topside;

    for (const l of this.lamps) l.visible = !!st.topside && night > 0.2;
  }
}
