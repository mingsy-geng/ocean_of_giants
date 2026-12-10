// A Gaussian-splat renderer for a wake film (film.ts), in three.js: one instanced quad per tracer particle, each an
// anisotropic 3D Gaussian projected to the screen as 3D Gaussian splatting does (EWA: the covariance carried through
// the view and the projection's Jacobian, its 2x2 image's eigenvectors spanning the quad). Everything happens on the
// GPU: a particle's position at the loop time is read from the film (a half-float texture, Catmull-Rom between its
// recorded ages), and its shape from its streak - each particle of a streak (the particles one blade point released
// one after another) is stretched to reach the next, so a streak draws as one continuous tube: the tip vortices'
// helix near the rotor, a tangle further down. Scattered (volume) particles are rounder, bigger and fainter: the
// wake's mist. A tube thins as it is stretched and fades as it spreads (its smoke conserved, roughly), and fades out
// at the end of its life.
//
// Two looks. `smoke` draws the wake as condensation shows it: the tip vortices' tubes and the wake's mist, white.
// `flow` draws what the wind does, as Lissaman's wake model sketches it: every particle - the ones the blades shed and
// the ambient air around the rotor - coloured and weighted by how much slower than the inflow it is moving (a version
// 2 film carries each particle's deficit), so the near wake shows its dark core narrowing as the mixing layer grows
// in from the tips and out into the ambient air it entrains, and the far wake a widening, fading cone; the
// time-averaged deficit profiles at 1 .. 7 diameters may be drawn over it as lines (wakeProfiles).
//
// Blending is premultiplied alpha without sorting: in `smoke` the splats share one colour, for which compositing does
// not depend on the order; in `flow` the colours are near enough for the error not to show. The mesh is in the
// wake's own frame (rotor radii from the hub, x downwind, y to the left looking downwind, z up); place() puts it in
// the world.
import * as THREE from 'three';
import type { WakeFilm } from './film';

const MAX_SEEDS = 64;

/** The most downstream rotors a wake can be taken in by. */
export const MAX_DISCS = 8;

/** The look: tube radius at release and its growth, the mist's size, opacities, the colour, how far it is drawn. */
export interface WakeLook {
  /** Tube radius at release (rotor radii) and its growth per square-root revolution. */
  tube0: number;
  tube1: number;
  /** A volume particle's radius at release and its growth. */
  mist0: number;
  mist1: number;
  /** Peak opacity of a streak splat, and of a mist splat when the film releases 48 a revolution (scaled by its own). */
  streak: number;
  mist: number;
  /** How much of a streak's opacity the vortex cores carry (0: none, 1: only the cores show). */
  cores: number;
  /** Streaks released at this radius (rotor radii) or further out draw as tubes (the tip vortices); the rest as mist. */
  tip: number;
  color: THREE.ColorRepresentation;
  /** The wake drawn to this many radii downwind, faded over the last two. */
  reach: number;
  /** `smoke` (condensation, white) or `flow` (coloured by the velocity deficit; a version 2 film). */
  mode: 'smoke' | 'flow';
  /** In `flow`: a mist splat's opacity at full deficit (48 releases a revolution), and the colours from a little
   *  slowed to much slowed (the wake lens's sheet's). */
  flow: number;
  pale: THREE.ColorRepresentation;
  deep: THREE.ColorRepresentation;
}

export const WAKE_LOOK: WakeLook = {
  tube0: 0.02,
  tube1: 0.022,
  mist0: 0.1,
  mist1: 0.12,
  streak: 0.28,
  mist: 0.0011,
  cores: 0.5,
  tip: 0.9,
  color: '#F4F7FA',
  reach: 13,
  mode: 'smoke',
  flow: 0.01,
  pale: '#F2F6FF',
  deep: '#16246A',
};

const vertexShader = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  #define MAX_SEEDS ${MAX_SEEDS}
  #define MAX_DISCS ${MAX_DISCS}
  uniform highp sampler2D uData;
  uniform int uS, uPerRow, uNSeed, uNE;
  uniform float uDe, uLoop, uLife, uD0, uG, uLnG;
  uniform vec4 uSeeds[ MAX_SEEDS ];
  uniform float uTime, uOpacity;
  uniform float uSpin, uRoll;         // the blades turn with the loop time (1) or stand still (0); the film rolled
                                      // about the rotor's axis by uRoll (a parked rotor's blades where they stopped)
  uniform float uTube0, uTube1, uMist0, uMist1, uStreakA, uMistA, uCores, uTip, uReach, uSea;
  uniform vec2 uPx;          // one pixel in NDC (x, y)
  uniform vec3 uSun;                  // toward the sun, in the wake's frame
  uniform vec4 uDiscs[ MAX_DISCS ];   // downstream rotors: centre (wake frame) and radius
  uniform int uNDisc;
  uniform float uKeep;
  uniform float uPacked, uMode, uFlowA;
  uniform vec3 uColor, uPale, uDeep;
  varying vec2 vXY;
  varying float vA;
  varying vec3 vColor;

  vec3 roll( vec3 v ) {
    float c = cos( uRoll ), s = sin( uRoll );
    return vec3( v.x, c * v.y - s * v.z, s * v.y + c * v.z );
  }
  vec4 texel( int p, int s ) {
    return texelFetch( uData, ivec2( ( p % uPerRow ) * uS + s, p / uPerRow ), 0 );
  }
  vec4 cr( vec4 p0, vec4 p1, vec4 p2, vec4 p3, float f ) {
    return 0.5 * ( 2.0 * p1 + ( p2 - p0 ) * f + ( 2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3 ) * f * f
                   + ( 3.0 * p1 - p0 - 3.0 * p2 + p3 ) * f * f * f );
  }
  // a sample's fourth number: its core weight and deficit (version 2 packs both as 64 c + d; version 1 the weight)
  vec2 attr( float w ) {
    if ( uPacked < 0.5 ) return vec2( w, 0.0 );
    float c = floor( w / 64.0 + 0.001 );
    return vec2( c / 31.0, ( w - 64.0 * c ) / 63.0 * 1.25 - 0.25 );
  }
  // particle p at age a (revolutions): Catmull-Rom over its samples, uniform in the sample index; its core weight
  // and deficit in q
  vec3 at( int p, float a, out vec2 q ) {
    float s = clamp( log( 1.0 + uG * a / uD0 ) / uLnG, 0.0, float( uS - 1 ) - 1e-4 );
    int i = int( floor( s ) );
    float f = s - float( i );
    vec4 p0 = texel( p, max( i - 1, 0 ) ), p1 = texel( p, i ), p2 = texel( p, i + 1 ), p3 = texel( p, min( i + 2, uS - 1 ) );
    vec2 q0 = attr( p0.w ), q1 = attr( p1.w ), q2 = attr( p2.w ), q3 = attr( p3.w );
    q = cr( vec4( q0, 0.0, 0.0 ), vec4( q1, 0.0, 0.0 ), vec4( q2, 0.0, 0.0 ), vec4( q3, 0.0, 0.0 ), f ).xy;
    return roll( cr( p0, p1, p2, p3, f ).xyz );
  }
  // where seed sd is (turning with blade 1, or still with it) at loop time t
  vec3 seedAt( int sd, float t ) {
    vec4 s = uSeeds[ sd ];
    float psi = 6.28318530718 * t * uSpin + s.y + uRoll;
    return vec3( s.z, s.x * sin( psi ), -s.x * cos( psi ) );
  }
  void cull() { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); vA = 0.0; }

  void main() {
    int p = gl_InstanceID;
    int e = p / uNSeed, sd = p - e * uNSeed;
    float age = mod( uTime - float( e ) * uDe, uLoop );
    if ( age > uLife ) { cull(); return; }
    vec2 q, qn;
    vec3 c = at( p, age, q );
    float kind = uSeeds[ sd ].w;
    bool flow = uMode > 0.5;
    // ambient air is clear: drawn only by what the wind does to it
    if ( kind > 1.5 && !flow ) { cull(); return; }
    bool streak = kind > 0.5 && kind < 1.5 && uSeeds[ sd ].x >= uTip;
    // the next particle along the streak (or, for the youngest, its seed), else where this one was a moment ago
    vec3 n;
    if ( streak ) {
      float an = age - uDe;
      n = an >= 0.0 ? at( ( ( e + 1 ) % uNE ) * uNSeed + sd, an, qn ) : seedAt( sd, uTime );
    } else n = at( p, max( age - 0.08, 0.0 ), qn );
    vec3 t = c - n;
    float L = length( t );
    vec3 dir = L > 1e-6 ? t / L : vec3( 1.0, 0.0, 0.0 );
    float sq = sqrt( age );
    float r = streak ? uTube0 + uTube1 * sq : uMist0 + uMist1 * sq;
    float l = streak ? max( r, 0.55 * L ) : max( r, 0.5 * L + r );
    vec3 ctr = streak ? c - 0.5 * t : c;
    // opacity: the smoke a splat carries spread over its tube's section and length
    float spread = streak ? min( 1.0, uTube0 / r ) * min( 1.0, 2.0 * r / max( l, 1e-6 ) ) : 48.0 * uDe * min( 1.0, uMist0 / r );
    float a = flow ? ( streak ? 0.5 * uStreakA : uFlowA ) * spread * smoothstep( 0.04, 0.35, q.y )
                   : ( streak ? uStreakA * mix( 1.0, q.x, uCores ) : uMistA ) * spread;
    // a grain: each particle a little denser or thinner than the next, as condensation is
    float h = fract( sin( float( p ) * 12.9898 ) * 43758.5453 );
    a *= streak ? 0.8 + 0.4 * h : 0.5 + h;
    a *= smoothstep( 0.0, 0.03, age ) * ( 1.0 - smoothstep( 0.7 * uLife, uLife, age ) );
    a *= 1.0 - smoothstep( uReach - 2.0, uReach, ctr.x );
    a *= smoothstep( uSea, uSea + 0.08, ctr.z );
    // a rotor downstream takes the wake in: what has passed through its disc fades to uKeep (its own wake goes on)
    for ( int k = 0; k < MAX_DISCS; k ++ ) {
      if ( k >= uNDisc ) break;
      vec4 dk = uDiscs[ k ];
      float inside = 1.0 - smoothstep( 0.85 * dk.w, 1.2 * dk.w, length( ctr.yz - dk.yz ) );
      a *= 1.0 - ( 1.0 - uKeep ) * inside * smoothstep( dk.x - 0.15, dk.x + 0.7, ctr.x );
    }
    a *= uOpacity;
    if ( a < 0.002 ) { cull(); return; }

    // the covariance, in the model frame, then the view's
    mat3 S = r * r * mat3( 1.0 ) + ( l * l - r * r ) * outerProduct( dir, dir );
    mat3 MV = mat3( modelViewMatrix );
    mat3 V = MV * S * transpose( MV );
    vec4 mv = modelViewMatrix * vec4( ctr, 1.0 );
    vec4 clip = projectionMatrix * mv;
    if ( clip.w <= 0.0 ) { cull(); return; }
    // the projection's Jacobian (NDC per view unit) at the centre
    float iz = 1.0 / mv.z;
    float P0 = projectionMatrix[ 0 ][ 0 ], P1 = projectionMatrix[ 1 ][ 1 ];
    vec3 j0 = vec3( -P0 * iz, 0.0, P0 * mv.x * iz * iz ), j1 = vec3( 0.0, -P1 * iz, P1 * mv.y * iz * iz );
    float A = dot( j0, V * j0 ) + 0.3 * uPx.x * uPx.x;
    float B = dot( j0, V * j1 );
    float C = dot( j1, V * j1 ) + 0.3 * uPx.y * uPx.y;
    float mid = 0.5 * ( A + C ), rad = length( vec2( 0.5 * ( A - C ), B ) );
    float l1 = mid + rad, l2 = max( mid - rad, 1e-9 );
    vec2 v1 = abs( B ) > 1e-12 ? normalize( vec2( B, l1 - A ) ) : ( A >= C ? vec2( 1.0, 0.0 ) : vec2( 0.0, 1.0 ) );
    vec2 v2 = vec2( -v1.y, v1.x );
    // 2.5 standard deviations; huge splats (the camera inside the wake) capped and faded
    float s1 = min( sqrt( l1 ), 0.6 ), s2 = min( sqrt( l2 ), 0.6 );
    a *= smoothstep( 0.6, 0.3, sqrt( l2 ) );
    vec2 off = 2.5 * ( position.x * s1 * v1 + position.y * s2 * v2 );
    gl_Position = clip + vec4( off * clip.w, 0.0, 0.0 );
    vXY = 2.5 * position.xy;
    vA = a;
    // lit as a cloud is: the side toward the sun bright, the far side and the underside greyer, the cores brighter
    vec3 out_ = length( ctr.yz ) > 0.25 ? normalize( vec3( 0.0, ctr.yz ) ) : vec3( 0.0, 0.0, 1.0 );
    float lit = 0.5 + 0.5 * dot( out_, uSun );
    float shade = mix( 0.66, 1.0, lit ) * mix( 0.85, 1.0, smoothstep( -1.2, 1.0, ctr.z ) );
    vColor = flow ? mix( uPale, uDeep, smoothstep( 0.08, 0.42, q.y ) ) * mix( 0.85, 1.0, shade )
                  : uColor * shade * ( 1.0 + 0.08 * q.x );
    vec4 mvPosition = mv;
    #include <fog_vertex>
  }`;

const fragmentShader = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform float uLight;
  varying vec2 vXY;
  varying float vA;
  varying vec3 vColor;
  void main() {
    float a = vA * exp( -0.5 * dot( vXY, vXY ) );
    if ( a < 1.0 / 255.0 ) discard;
    gl_FragColor = vec4( vColor * uLight, a );
    #include <fog_fragment>
    gl_FragColor.rgb *= gl_FragColor.a;
  }`;

/** One turbine's wake, drawn from a film. Several may share a film's texture (makeWakeTexture). */
export class WakeSplats {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly uniforms;
  private readonly look: WakeLook;

  constructor(
    readonly film: WakeFilm,
    tex: THREE.DataTexture = makeWakeTexture(film),
    look: Partial<WakeLook> = {},
  ) {
    const h = film.header;
    this.look = { ...WAKE_LOOK, ...look };
    const L = this.look;

    const seeds = Array.from({ length: MAX_SEEDS }, (_, i) => {
      const s = h.seeds[i] ?? [0, 0, 0, 0];

      return new THREE.Vector4(s[0], s[1], s[2], s[3]);
    });

    this.uniforms = {
      uData: { value: tex },
      uS: { value: h.samples },
      uPerRow: { value: perRow(h.samples) },
      uNSeed: { value: h.nseed },
      uNE: { value: h.ne },
      uDe: { value: h.de },
      uLoop: { value: h.loop },
      uLife: { value: h.life },
      uD0: { value: h.d0 },
      uG: { value: h.g },
      uLnG: { value: Math.log(1 + h.g) },
      uSeeds: { value: seeds },
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uSpin: { value: h.spin ?? 1 },
      uRoll: { value: 0 },
      uTube0: { value: L.tube0 },
      uTube1: { value: L.tube1 },
      uMist0: { value: L.mist0 },
      uMist1: { value: L.mist1 },
      uStreakA: { value: L.streak },
      uMistA: { value: L.mist },
      uCores: { value: L.cores },
      uTip: { value: L.tip },
      uReach: { value: L.reach },
      uSea: { value: -h.hub },
      uPx: { value: new THREE.Vector2(1 / 800, 1 / 450) },
      uSun: { value: new THREE.Vector3(0, 0.5, 0.87) },
      uLight: { value: 1 },
      uDiscs: { value: Array.from({ length: MAX_DISCS }, () => new THREE.Vector4()) },
      uNDisc: { value: 0 },
      uKeep: { value: 0.15 },
      uColor: { value: new THREE.Color(L.color) },
      uPale: { value: new THREE.Color(L.pale) },
      uDeep: { value: new THREE.Color(L.deep) },
      uPacked: { value: h.version >= 2 ? 1 : 0 },
      uMode: { value: L.mode === 'flow' && h.version >= 2 ? 1 : 0 },
      uFlowA: { value: L.flow },
    } satisfies Record<string, THREE.IUniform>;

    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 1, 3, 2]);
    geo.instanceCount = h.np;

    // (round the rotor's axis: a parked film is turned about it to where its blades stopped)
    const [x0, y0, z0, x1, y1, z1] = h.bounds,
      m = Math.max(-y0, y1, -z0, z1),
      box = new THREE.Box3(new THREE.Vector3(x0, -m, -m), new THREE.Vector3(x1, m, m)).expandByScalar(1);

    geo.boundingBox = box;
    geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());

    const mat = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...this.uniforms },
      vertexShader,
      fragmentShader,
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      fog: true,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.userData.noInk = true;
    this.mesh.renderOrder = 4;
    // one pixel in NDC for the render target being drawn (the pixel-art style draws at half resolution)
    const size = new THREE.Vector2();
    this.mesh.onBeforeRender = (renderer) => {
      const rt = renderer.getRenderTarget();

      if (rt) size.set(rt.width, rt.height);
      else renderer.getDrawingBufferSize(size);
      this.uniforms.uPx.value.set(2 / Math.max(1, size.x), 2 / Math.max(1, size.y));
    };
  }

  /** At the rotor's centre, the wake along the wind (x, z: unit, world), the rotor's radius in metres. */
  place(hub: THREE.Vector3, flow: { x: number; z: number }, radius: number): void {
    const f = new THREE.Vector3(flow.x, 0, flow.z).normalize(),
      up = new THREE.Vector3(0, 1, 0),
      left = new THREE.Vector3().crossVectors(up, f);

    this.mesh.matrixAutoUpdate = false;
    this.mesh.matrix
      .makeBasis(f, left, up)
      .scale(new THREE.Vector3(radius, radius, radius))
      .setPosition(hub);
    this.mesh.matrixWorldNeedsUpdate = true;
  }

  /** Turn the film about the rotor's axis (rad, in the azimuth's sense): a parked rotor's film to where its blades
   *  stopped. */
  setRoll(rad: number): void {
    this.uniforms.uRoll.value = rad;
  }

  /** Whether the film's blades turn with its loop time (a parked rotor's do not). */
  get spins(): boolean {
    return (this.film.header.spin ?? 1) === 1;
  }

  /** The rotors downstream that take this wake in: each centre in the wake's frame and radius (rotor radii). */
  setDiscs(discs: readonly { x: number; y: number; z: number; r: number }[]): void {
    const n = Math.min(MAX_DISCS, discs.length);

    for (let i = 0; i < n; i++) this.uniforms.uDiscs.value[i].set(discs[i].x, discs[i].y, discs[i].z, discs[i].r);
    this.uniforms.uNDisc.value = n;
  }

  /** The light: toward the sun (world, unit; turned into the wake's frame) and how bright the day is (0..1). */
  setLight(sun: THREE.Vector3, light: number): void {
    const m = this.mesh.matrix.elements,
      sx = Math.hypot(m[0], m[1], m[2]) || 1;

    // the basis is orthogonal and uniformly scaled: its transpose over the scale turns world into the wake's frame
    this.uniforms.uSun.value
      .set(
        (m[0] * sun.x + m[1] * sun.y + m[2] * sun.z) / sx,
        (m[4] * sun.x + m[5] * sun.y + m[6] * sun.z) / sx,
        (m[8] * sun.x + m[9] * sun.y + m[10] * sun.z) / sx,
      )
      .normalize();
    this.uniforms.uLight.value = light;
  }

  /** The look: condensation (`smoke`) or what the wind does (`flow`; a version 2 film, else smoke). */
  setMode(mode: WakeLook['mode']): void {
    this.uniforms.uMode.value = mode === 'flow' && this.film.header.version >= 2 ? 1 : 0;
  }

  /** The colours: the smoke's, and the flow style's from a little slowed to much slowed. */
  setColors(color: THREE.ColorRepresentation, pale: THREE.ColorRepresentation, deep: THREE.ColorRepresentation): void {
    this.uniforms.uColor.value.set(color);
    this.uniforms.uPale.value.set(pale);
    this.uniforms.uDeep.value.set(deep);
  }

  /** The loop time (revolutions; blade 1 at azimuth 2 pi t) and the overall opacity. */
  set(time: number, opacity: number): void {
    this.uniforms.uTime.value = ((time % this.film.header.loop) + this.film.header.loop) % this.film.header.loop;
    this.uniforms.uOpacity.value = opacity;
    this.mesh.visible = opacity > 0.002;
  }

  dispose(disposeTexture = false): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();

    if (disposeTexture) this.uniforms.uData.value.dispose();
  }
}

/**
 * The loop time that keeps a film's tip vortices on a turning rotor's blades. A three-bladed rotor looks the same
 * every third of a turn, so the film's time is held to the blades' azimuth modulo 1/3 and otherwise advances with
 * the rotor's turning: blade(dir) each frame with a blade's world direction (from the hub to its tip); `time` is the
 * film's loop time. A rotor that stops leaves the time where it is.
 */
export class WakeClock {
  time = 0;
  private last: number | null = null;

  /** A blade's azimuth in the wake's frame (flow: the wind's direction, world xz): the film's convention. */
  static azimuth(dir: THREE.Vector3, flow: { x: number; z: number }): number {
    const n = Math.hypot(flow.x, flow.z) || 1,
      fx = flow.x / n,
      fz = flow.z / n;

    // left of the wind looking downwind (up x flow) and up
    const y = dir.x * fz - dir.z * fx,
      z = dir.y;

    return Math.atan2(y, -z);
  }

  blade(dir: THREE.Vector3, flow: { x: number; z: number }): number {
    const psi = WakeClock.azimuth(dir, flow) / (2 * Math.PI); // revolutions

    if (this.last === null) this.time = psi;
    else {
      const third = 1 / 3;
      let d = (psi - this.last) % third;

      if (d > third / 2) d -= third;
      else if (d < -third / 2) d += third;
      this.time += d;
    }

    this.last = psi;

    return this.time;
  }
}

/**
 * A version 2 film's time-averaged velocity profiles as lines in the wake's frame, drawn as Lissaman's wake model
 * draws them: at each station 1 .. 7 diameters downwind a baseline, arrows from it as long as the wind there
 * (`scale` rotor radii for the free stream) and the curve through their heads - across at hub height and up from
 * the sea - so the wake is the indent, deep and narrow behind the rotor, shallow and wide downwind. Add it to a
 * WakeSplats' mesh to place it with the wake. Null for a film without profiles.
 */
export function wakeProfiles(
  film: WakeFilm,
  scale = 1.3,
  color: THREE.ColorRepresentation = '#FFFFFF',
  reach = Infinity,
) {
  const pr = film.header.profiles;

  if (!pr) return null;
  const v: number[] = [];

  const line = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    v.push(ax, ay, az, bx, by, bz);
  };

  pr.x.forEach((x, i) => {
    if (x > reach) return;

    const across = pr.dy[i] ?? [],
      up = pr.dz[i] ?? [];

    // across, at hub height: the baseline, every fourth arrow, the curve
    line(x, pr.y[0], 0, x, pr.y[pr.y.length - 1], 0);
    pr.y.forEach((y, k) => {
      const u = scale * (1 - (across[k] ?? 0));

      if (k % 4 === 0) line(x, y, 0, x + u, y, 0);

      if (k > 0) line(x + scale * (1 - (across[k - 1] ?? 0)), pr.y[k - 1], 0, x + u, y, 0);
    });
    // up from the sea, through the hub
    line(x, 0, pr.z[0], x, 0, pr.z[pr.z.length - 1]);
    pr.z.forEach((z, k) => {
      const u = scale * (1 - (up[k] ?? 0));

      if (k % 4 === 0) line(x, 0, z, x + u, 0, z);

      if (k > 0) line(x + scale * (1 - (up[k - 1] ?? 0)), 0, pr.z[k - 1], x + u, 0, z);
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));

  const lines = new THREE.LineSegments(
    g,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }),
  );

  lines.userData.noInk = true;
  lines.renderOrder = 5;
  lines.frustumCulled = false;

  return lines;
}

const perRow = (samples: number) => Math.max(1, Math.floor(4096 / samples));

/** The film's positions as a half-float RGBA texture, `perRow` particles to a row. */
export function makeWakeTexture(film: WakeFilm): THREE.DataTexture {
  const { np, samples } = film.header,
    k = perRow(samples),
    w = k * samples,
    rows = Math.ceil(np / k),
    data = new Uint16Array(w * rows * 4);

  data.set(film.data);
  const tex = new THREE.DataTexture(data, w, rows, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  return tex;
}
