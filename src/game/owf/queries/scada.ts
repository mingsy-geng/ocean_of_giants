// A turbine's SCADA reading: what the farm's supervisory control shows of one turbine now - its state and why, its
// power against its rating, the wind at its hub against the free stream (what the wakes upwind take), the rotor's
// speed, the blades' pitch (working, or feathered when the rotor is still), the thrust it puts on the wind, the
// turbulence it stands in, its yaw against the wind, and its alarms: a fault and what is being done about it, a part
// the monitoring (or SCADA itself) warns of, a derate, a team on it. In operations the farm strip's state (the
// Control Room's) gives the why; in construction, the site's own flags (a turbine up but not yet commissioned is
// still, waiting).
import type { SimContext } from '../../../libs/maritime/context';
import type { Site } from '../../../libs/maritime/components';
import { IEA15, type TurbineModel } from '../../../libs/maritime/env/wakes';
import { vesselOf } from '../../../libs/maritime/jobs/engine';
import { turbineSites } from '../construct/helpers';
import { farmStrip, type StripState, type StripTurbine } from '../operate/queries';
import { operating } from '../session/phase';

/** The headline: making power, idling in light wind, parked out of its wind range (or for the price, the birds),
 *  stopped (a fault, a team's work, a lift next door, the cable), or not yet commissioned. */
export type ScadaState = 'running' | 'idle' | 'parked' | 'stopped' | 'fault' | 'commissioning';

export interface ScadaReading {
  id: string;
  name: string;
  /** The turbine model and its rating (MW). */
  model: string;
  rated: number;
  state: ScadaState;
  /** The state in words, with its reason. */
  status: string;
  /** The rotor is turning (its wake is the running one), or still (the parked one). */
  turning: boolean;
  /** Power now (MW) and as a share of its rating. */
  power: number;
  load: number;
  /** The wind at its hub (m/s), the free stream's, and the share the wakes upwind take from it. */
  wind: number;
  free: number;
  wakeLoss: number;
  /** Rotor speed (rpm), the blades' pitch in words, the thrust coefficient. */
  rpm: number;
  pitch: string;
  ct: number;
  /** The turbulence intensity at its hub (the wakes' added in). */
  ti: number;
  /** Where the wind comes from (degrees, compass) and how far the nacelle is turned off it (degrees). */
  windFrom: number;
  yawError: number;
  /** Its alarms, in words (none: an empty list); an operating farm's money lost an hour stopped (€). */
  alarms: string[];
  lostPerHour: number | null;
}

const STOPPED: Partial<Record<StripState, string>> = {
  reset: 'tripped: the desk is resetting it',
  price: 'parked: the price is below zero',
  birds: 'parked: a migration night (the consent)',
  cable: 'stopped: its array cable has failed',
  stopped: 'stopped',
};

const deg = (rad: number) => (rad * 180) / Math.PI;

/** The headline and its words. */
interface Headline {
  state: ScadaState;
  status: string;
}

/** One turbine's SCADA reading now, by its site id (a substation, or no such site: an error). */
export function scadaOf(ctx: SimContext, id: string): ScadaReading {
  const s = turbineSites(ctx).find((x) => x.id === id);

  if (!s) throw new Error(`no turbine ${id}: SCADA reads the farm's turbines (sites T…, by id)`);

  const T: TurbineModel = ctx.wakeOpts.turbine ?? IEA15,
    w = ctx.windNow(),
    strip = operating(ctx) ? farmStrip(ctx).find((x) => x.id === id) : undefined;

  // (the free stream the wake solution was made in: what the turbines upwind see - the hub's wind now differs from
  // it by the solution's rounding)
  const up = Math.max(0, ...turbineSites(ctx).map((x) => (x.live ? (x.u ?? 0) : 0))),
    free = up > 0 ? up : w.hub,
    u = s.u ?? free,
    on = !!s.run && !s.fault && !s.stopped,
    p = on ? (s.p ?? 0) : 0,
    turning = on && (s.ct ?? 0) > 0;

  const { state, status } = stateOf(s, T, u, strip?.state, strip?.why ?? null),
    pitch = !turning
      ? 'feathered (90°): the rotor still'
      : u > T.ratedWind
        ? 'pitching to hold rated power'
        : 'working';

  const alarms = alarmsOf(ctx, s, strip);

  return {
    id: s.id,
    name: s.name,
    model: T.name,
    rated: T.rated,
    state,
    status,
    turning,
    power: p,
    load: p / T.rated,
    wind: u,
    free,
    wakeLoss: free > 0 ? Math.max(0, 1 - u / free) : 0,
    rpm: turning ? (s.rpm ?? 0) : 0,
    pitch,
    ct: turning ? (s.ct ?? 0) : 0,
    ti: s.tiEff ?? s.ti ?? 0,
    windFrom: w.from,
    yawError: deg(s.yawOffset ?? 0),
    alarms,
    lostPerHour: strip && strip.state !== 'run' ? strip.lostPerHour : null,
  };
}

/** Its alarms, in words: a fault, a warned part, a derate, the rotor slowed, a team on it, minors, SCADA's hint. */
function alarmsOf(ctx: SimContext, s: Site, strip: StripTurbine | undefined): string[] {
  const derated = !!s.derate || !!strip?.derated,
    team = strip?.crew ? `${vesselOf(ctx, strip.crew).name}'s team on it` : '',
    minors = strip?.minors ?? 0;

  return [
    s.fault ? `fault: ${strip?.why ?? 'a fault stops it'}` : '',
    strip?.warning ? `warning: ${strip.warning}` : '',
    derated ? 'derated to spare a warned part' : '',
    s.bulletin ? "derated under the OEM's bulletin until its blades are inspected" : '',
    s.safe ? 'erosion-safe mode: the rotor slowed in heavy rain' : '',
    team,
    minors ? `${minors} minor${minors > 1 ? 's' : ''} to do` : '',
    strip?.hint ? `~${strip.hint}% under its neighbours (an eroded edge unseen?)` : '',
  ].filter(Boolean);
}

function stateOf(s: Site, T: TurbineModel, u: number, strip: StripState | undefined, why: string | null): Headline {
  if (!s.live)
    return (s.stage ?? 0) >= 6
      ? { state: 'commissioning', status: 'installed: waiting to be commissioned' }
      : { state: 'stopped', status: `going up (${s.stage ?? 0} of 6)` };

  if (s.fault) return { state: 'fault', status: `down: ${why ?? 'a fault'}` };

  if (s.run && !s.stopped) {
    if (u < T.cutIn) return { state: 'idle', status: `idling: ${u.toFixed(1)} m/s is under its cut-in (${T.cutIn})` };

    if (u > T.cutOut)
      return { state: 'parked', status: `parked: ${u.toFixed(1)} m/s is over its cut-out (${T.cutOut})` };

    return { state: 'running', status: u >= T.ratedWind ? 'running at rated power' : 'running' };
  }

  if (strip === 'price' || strip === 'birds' || s.stopped === 'price' || s.stopped === 'birds') {
    const k = strip === 'birds' || s.stopped === 'birds' ? 'birds' : 'price';

    return { state: 'parked', status: STOPPED[k] ?? 'parked' };
  }

  if (strip === 'work') return { state: 'stopped', status: 'stopped while a team works on it' };

  if (strip && STOPPED[strip]) return { state: 'stopped', status: STOPPED[strip] };

  return { state: 'stopped', status: s.stopped ? 'stopped for a lift next door' : 'stopped' };
}
