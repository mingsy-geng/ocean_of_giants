// A wake film: tracer particles that a lattice Boltzmann simulation of one turbine (LatticeBoltzmann.jl's
// examples/turbine_wake3d.jl, an actuator-line LES of a 15 MW-class rotor over the sea) released from points turning
// with its blades and followed downstream, recorded as a loop. The file (.wsplat, little-endian):
//
//   "WSPL", u32 version (1 or 2), u32 header length, the header (JSON, padded to 4 bytes), then Float16
//   [particle][age][4]: position in rotor radii from the hub (x downwind, y to the left looking downwind, z up) and,
//   in version 1, a vortex-core weight in 0..1; in version 2 two numbers packed as an exact integer 64 c + d: the
//   core weight c / 31 and the velocity deficit against the inflow at the particle's height, d / 63 * 1.25 - 0.25.
//   Version 2's seeds say their kind (0 mist over the disc, 1 a streak on a blade, 2 ambient air outside the rotor),
//   and its header carries the time-averaged deficit profiles at 1 .. 7 diameters and the inflow it was made in.
//
// Ages follow a(j) = d0 ((1 + g)^j - 1) / g revolutions, j = 0 .. samples - 1 (fine near the rotor, where the tip
// vortices are a helix, coarse in the diffuse far wake). Particle p is release e = floor(p / nseed) of seed
// p mod nseed; release e leaves its seed at loop time e * de revolutions, and the loop is `loop` revolutions long:
// the rotor turns a whole number of times in it and the simulation's inflow turbulence repeats with it, so the film
// closes on itself. Seed s turns with blade 1, whose azimuth is 2 pi t at loop time t; a blade at azimuth psi points
// along (0, sin psi, -cos psi) (clockwise seen from upwind).
import { Type, type Static } from '@sinclair/typebox';
import { expectSchema, fromJSON } from '../../../kernel';

const Profiles = Type.Object({
  /** Stations downwind (rotor radii), the offsets across and up (rotor radii from the hub), each station's deficit. */
  x: Type.Array(Type.Number()),
  y: Type.Array(Type.Number()),
  dy: Type.Array(Type.Array(Type.Number())),
  z: Type.Array(Type.Number()),
  dz: Type.Array(Type.Array(Type.Number())),
});

const Header = Type.Object({
  version: Type.Union([Type.Literal(1), Type.Literal(2)]),
  /** Particles, seeds (the first `nstreak` of them streak seeds on the blades), releases per loop. */
  np: Type.Integer({ minimum: 1 }),
  samples: Type.Integer({ minimum: 4 }),
  nseed: Type.Integer({ minimum: 1, maximum: 64 }),
  nstreak: Type.Integer({ minimum: 0 }),
  ne: Type.Integer({ minimum: 1 }),
  /** Revolutions between releases, the loop's length and each particle's life. */
  de: Type.Number({ exclusiveMinimum: 0 }),
  loop: Type.Number({ exclusiveMinimum: 0 }),
  life: Type.Number({ exclusiveMinimum: 0 }),
  /** The ages' first step (revolutions) and growth. */
  d0: Type.Number({ exclusiveMinimum: 0 }),
  g: Type.Number({ exclusiveMinimum: 0 }),
  /** Each seed: radius (rotor radii), azimuth from blade 1 (rad), distance behind the disc (radii), its kind (0 mist,
   *  1 streak; version 2: 2 ambient). */
  seeds: Type.Array(Type.Tuple([Type.Number(), Type.Number(), Type.Number(), Type.Number()])),
  /** Hub height over the sea (rotor radii), the rotor's thrust and power coefficients, its tip-speed ratio. */
  hub: Type.Number(),
  ct: Type.Number(),
  cp: Type.Number(),
  tsr: Type.Number(),
  /** Version 2: the inflow - veer (degrees per diameter of height), Froude number (0: neutral), shear exponent. */
  veer: Type.Optional(Type.Number()),
  froude: Type.Optional(Type.Number()),
  shear: Type.Optional(Type.Number()),
  /** 0: a parked rotor's film - its blades held still (blade 1 at azimuth 0), the loop time only streaming the
   *  wind past them; 1 (or left out): a turning rotor's, blade 1 at azimuth 2 pi t. */
  spin: Type.Optional(Type.Union([Type.Literal(0), Type.Literal(1)])),
  profiles: Type.Optional(Profiles),
  /** min x, y, z, max x, y, z of every recorded position (rotor radii). */
  bounds: Type.Tuple([Type.Number(), Type.Number(), Type.Number(), Type.Number(), Type.Number(), Type.Number()]),
  source: Type.String(),
});

export type WakeFilmHeader = Static<typeof Header>;

export type WakeProfiles = Static<typeof Profiles>;

export interface WakeFilm {
  header: WakeFilmHeader;
  /** Float16 bits, [particle][age][4]. */
  data: Uint16Array;
}

/** A .wsplat file read and checked: a file that isn't one says what is wrong. */
export function parseWakeFilm(buf: ArrayBuffer, name = 'the wake film'): WakeFilm {
  const dv = new DataView(buf);

  if (buf.byteLength < 12 || String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'WSPL')
    throw new Error(`${name} is not a wake film (no WSPL mark)`);

  const version = dv.getUint32(4, true),
    len = dv.getUint32(8, true);

  if (version !== 1 && version !== 2)
    throw new Error(`${name} is version ${version}; this game reads versions 1 and 2`);
  const text = new TextDecoder().decode(new Uint8Array(buf, 12, len));
  const header = expectSchema(Header, fromJSON(text), name);

  if (header.seeds.length !== header.nseed)
    throw new Error(`${name}: ${header.seeds.length} seeds for nseed ${header.nseed}`);

  if (header.np !== header.nseed * header.ne) throw new Error(`${name}: np ${header.np} is not nseed x ne`);

  const n = header.np * header.samples * 4,
    off = 12 + len;

  if (buf.byteLength < off + 2 * n) throw new Error(`${name} is cut short: ${buf.byteLength} bytes for ${off + 2 * n}`);

  return { header, data: new Uint16Array(buf.slice(off, off + 2 * n)) };
}

/** The film from its address (fetched and checked). */
export async function loadWakeFilm(url: string): Promise<WakeFilm> {
  const r = await fetch(url);

  if (!r.ok) throw new Error(`the wake film ${url}: HTTP ${r.status}`);

  return parseWakeFilm(await r.arrayBuffer(), url);
}
