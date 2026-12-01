// Time of day and weather in the light: the sun's path over a North Sea summer day, the sky's
// colours (the art style's noon sky, golden hour, night, cloud), fog, the sun and hemisphere lights, the sea, and
// the NPR light tint. For the underwater view, the light under the sea: how much reaches the surface (sun
// height, cloud, night) and the refracted sun's angle below it (Snell's law, n = 1.333). The clouds' shadows
// on the ground and the sea (materials.js nprCloud), their cover and darkness from the weather.
import * as THREE from 'three';
import { NPR } from '../npr/materials';
import { setNightWindows } from './models';
import type { StyleDef } from '../npr/materials';
import type { SkyView } from './sky';
import type { SeaView } from './sea';
import { SUMMER_SUN } from '../../../game/owf/queries';

const col = (h: string) => new THREE.Color(h);

const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

export class Env {
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  night = 0;
  day = 1;
  cloud = 0.2;
  skyZen = '#4F8FC4';
  skyHor = '#CDE3E4';
  horizon = new THREE.Color('#CDE3E4');
  elev = 0;
  sunDir = new THREE.Vector3(0, 1, 0);
  constructor(scene: THREE.Scene) {
    this.scene = scene;
    scene.fog = new THREE.FogExp2('#CDE3E4', 0.00011);
    this.sun = new THREE.DirectionalLight('#FFF4E0', 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    Object.assign(this.sun.shadow.camera, { left: -1500, right: 1500, top: 1500, bottom: -1500, near: 10, far: 14000 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 1.5;
    this.hemi = new THREE.HemisphereLight('#BFE0F0', '#1F7C82', 1.1);
    scene.add(this.sun, this.sun.target, this.hemi);
  }

  // An art style's noon sky (the concept palettes) and the world light's reference (see materials.js).
  setStyle(S: StyleDef, sky: SkyView): void {
    this.skyZen = S.sky.zen;
    this.skyHor = S.sky.hor;
    sky.uniforms.uStreaks.value = S.streaks ?? 0;
    const c = new THREE.Color(S.sky.zen).lerp(new THREE.Color('#DCEFF5'), 0.4).lerp(new THREE.Color('#1F7C82'), 0.5);
    NPR.uAmbRef.value = lum(c) * 1.7;
  }

  // hour: fractional hour of day; w: weather ({u10}); focus: where the camera looks (the shadow box follows it);
  // sun: the day's path (the summer's unless a calendar gives another), its arc as wide as the day is long.
  update(hour: number, w: { u10: number }, focus: THREE.Vector3, sky: SkyView, sea: SeaView, sun = SUMMER_SUN): void {
    const rise = sun.rise,
      set = sun.set,
      span = Math.min(300, (270 * (set - rise)) / 17.1);

    let elev: number, az: number;

    if (hour > rise && hour < set) {
      const f = (hour - rise) / (set - rise);
      elev = sun.peak * Math.sin(Math.PI * f);
      az = 180 - span / 2 + span * f;
    } else {
      const f = ((hour - set + 24) % 24) / (24 - (set - rise));
      elev = -sun.low * Math.sin(Math.PI * f);
      az = 180 + span / 2 + (360 - span) * f;
    }

    const e = THREE.MathUtils.degToRad(elev),
      a = THREE.MathUtils.degToRad(az);

    const dir = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
    const day = (this.day = THREE.MathUtils.smoothstep(elev, -6, 8));
    const golden = day * (1 - THREE.MathUtils.smoothstep(elev, 4, 24));
    this.night = 1 - day;
    const cloud = (this.cloud = THREE.MathUtils.clamp((w.u10 - 5) / 9, 0.12, 0.85));

    const zen = col('#0B1830')
      .lerp(col(this.skyZen), day)
      .lerp(col('#6D8CB2'), golden * 0.6)
      .lerp(col('#7D8B96'), (cloud - 0.12) * 0.8 * day);

    const hor = col('#1B3350')
      .lerp(col(this.skyHor), day)
      .lerp(col('#F2C48E'), golden * 0.8)
      .lerp(col('#B6C0C4'), (cloud - 0.12) * 0.8 * day);

    const sunCol = col('#FFF4E0').lerp(col('#FFB36B'), golden);
    const su = sky.uniforms;
    su.uZenith.value.copy(zen);
    su.uHorizon.value.copy(hor);
    su.uSunDir.value.copy(dir);
    su.uSunCol.value.copy(sunCol).multiplyScalar(day);
    su.uCloud.value = cloud;
    su.uCloudCol.value.copy(
      col('#FFFFFF')
        .lerp(col('#8E9AA3'), cloud * 0.7)
        .lerp(col('#F7C9A0'), golden * 0.5)
        .multiplyScalar(0.25 + 0.75 * day),
    );
    const fog = this.scene.fog;

    if (fog instanceof THREE.FogExp2) {
      fog.color.copy(hor);
      fog.density = 0.00009 + 0.000012 * Math.max(0, w.u10 - 7);
    }

    this.horizon = hor;

    const lightDir = elev > -3 ? dir : new THREE.Vector3(-0.4, 0.6, 0.5).normalize(); // moonlight at night
    this.sun.target.position.set(focus.x, 0, focus.z);
    this.sun.position.copy(lightDir).multiplyScalar(6000).add(this.sun.target.position);
    this.sun.color.copy(elev > -3 ? sunCol : col('#9DB6E8'));
    this.sun.intensity = elev > -3 ? 2.6 * day * (1 - 0.5 * cloud) + 0.05 : 0.35;
    this.hemi.color.copy(zen).lerp(col('#DCEFF5'), 0.4 * day);
    this.hemi.groundColor.copy(col('#0E3D47').lerp(col('#1F7C82'), day));
    this.hemi.intensity = 0.45 + 1.25 * day;
    const u = sea.uniforms;
    u.uSunDir.value.copy(dir);
    u.uDay.value = day * (1 - 0.6 * cloud);
    setNightWindows(this.night);
    NPR.uNight.value = this.night;
    const noon = col('#FFF4E0');

    const rel = new THREE.Vector3(sunCol.r / noon.r, sunCol.g / noon.g, sunCol.b / noon.b).multiplyScalar(
      lum(noon) / lum(sunCol),
    );

    NPR.uLightTint.value.set(0.62, 0.72, 1.0).lerp(rel, day);

    // under the sea: the refracted sun (zenith angle in water from Snell's law) and the light at the surface
    const zenAir = Math.PI / 2 - Math.max(e, THREE.MathUtils.degToRad(2));
    NPR.uWaterSun.value = Math.cos(Math.asin(Math.sin(zenAir) / 1.333));
    NPR.uWaterLight.value = Math.max(
      0.06,
      day * (1 - 0.45 * cloud) * (0.35 + 0.65 * THREE.MathUtils.smoothstep(elev, 0, 35)),
    );
    this.elev = elev;
    this.sunDir = dir;
    // the clouds' shadows: broken cloud in fair weather (sunny spells), most of the sky in a blow, near-total and
    // darker in a storm; by day only (at night the moon's light is too flat to throw them)
    const storm = THREE.MathUtils.smoothstep(w.u10, 10, 18);
    NPR.uCloudCover.value = 0.34 + (0.6 * (cloud - 0.12)) / 0.73;
    NPR.uCloudShade.value = day * (0.55 + 0.3 * storm);
  }
  // The clouds drift with the wind (a time-lapse of it: at the game's speeds the real drift would strobe, and in
  // real time it would barely move at this scale), in real seconds.
  drift(dt: number, w: { u10: number }, windDir: { x: number; y: number }): void {
    const v = (6 + w.u10) * 22 * dt;
    NPR.uCloudOff.value.x -= windDir.x * v;
    NPR.uCloudOff.value.y -= windDir.y * v;

    if (Math.abs(NPR.uCloudOff.value.x) > 4e6 || Math.abs(NPR.uCloudOff.value.y) > 4e6) NPR.uCloudOff.value.set(0, 0);
  }
}
