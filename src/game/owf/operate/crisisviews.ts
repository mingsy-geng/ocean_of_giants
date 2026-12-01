// What the crises look like to the desk, the Control Room and the report card: a line for each
// crisis in hand (a cable's repair chain, an export outage, a storm, the OEM's bulletin, struck turbines waiting), and
// the year's account of them with the warranty card.
import type { SimContext } from '../../../libs/maritime/context';
import { CABLE, childOf } from '../../../libs/maritime/components';
import { siteReq } from '../construct/helpers';
import { ops } from './books';
import { orderOf } from './faults';
import { crisesOf, exportLost } from './crises';
import { warrantyCard, type WarrantyCard } from './warranty';
import type { CrisesStats } from './state';
import { calendarOf } from '../../../libs/maritime/env/calendar';

export interface CrisisLine {
  key: string;
  text: string;
  tone: 'bad' | 'warn' | 'info';
}

/** The crises in hand, a line each. */
export function crisisLines(ctx: SimContext): CrisisLine[] {
  const C = crisesOf(ctx),
    K = ctx.content.operations.crises,
    cal = calendarOf(ctx),
    day = (t: number) => Math.floor((ctx.t - t) / 24) + 1,
    out: CrisisLine[] = [];

  for (const R of C.repairs) {
    const c = ctx.store.req(R.cable, CABLE),
      name = siteReq(ctx, childOf(c)).name,
      stage =
        R.stage === 'locate'
          ? ctx.t < R.at
            ? 'locating it soon'
            : `locating it (Hs ${K.cables.locate.hs} m or less)`
          : R.stage === 'spread'
            ? `${R.mode === 'own' ? 'our spread' : 'the insurer’s spread'} due ${cal.label(R.at)}`
            : `Spindle at sea${R.joints > 1 ? ` (joint ${R.joints}: the last lost to the sea)` : ''}`;

    out.push({ key: R.id, tone: 'bad', text: `Cable to ${name}: ${R.sites.length} off, day ${day(R.t)} · ${stage}` });
  }

  for (const G of C.grid)
    out.push({
      key: G.id,
      tone: 'bad',
      text: `${G.kind === 'export' ? 'An export circuit (the OFTO’s)' : `A transformer${G.spare ? ' (the spare going in)' : ''}`}: ${Math.round(G.share * 100)}% of the export lost, day ${day(G.t)} · ${G.stage === 'wait' ? `the work from ${cal.label(G.at)}` : `in hand (Hs ${G.hs} m or less)`}`,
    });

  if (C.storm.shelter) out.push({ key: 'storm', tone: 'warn', text: 'A storm: Beacon in port until it passes' });
  else if (ctx.t < C.storm.tiredUntil)
    out.push({ key: 'tired', tone: 'info', text: 'Beacon rode out a storm: her teams are tired today' });

  const Z = C.serial;

  if (Z && !Z.issued)
    out.push({
      key: 'serial',
      tone: 'warn',
      text: `A blade failed at ${siteReq(ctx, Z.site).name}: the OEM’s bulletin may follow (${cal.label(Z.bulletinT)})`,
    });
  else if (Z) {
    const xs = Object.values(Z.sites),
      left = xs.filter((x) => x.state !== 'ok').length;

    if (left)
      out.push({
        key: 'serial',
        tone: 'warn',
        text: `The OEM’s bulletin: ${xs.length - xs.filter((x) => x.state === 'inspect').length} of ${xs.length} inspected; ${xs.filter((x) => x.state === 'fix').length} to strengthen, ${xs.filter((x) => x.state === 'exchange').length} to exchange`,
      });
  }

  const struck = C.strikes.filter((x) => x.order && orderOf(ctx, x.order)).length;

  if (struck)
    out.push({
      key: 'strikes',
      tone: 'warn',
      text: `${struck} struck turbine${struck > 1 ? 's' : ''} stopped until inspected`,
    });

  return out;
}

/** The year's crises, for the report card. */
export interface CrisesReport extends CrisesStats {
  /** What the export's outages and the cables' faults cost (MWh, € at the strike). */
  gridMWh: number;
  gridEur: number;
  cableMWh: number;
  exportLostNow: number;
  warranty: WarrantyCard;
}

export function crisesReport(ctx: SimContext): CrisesReport {
  const O = ops(ctx);

  return {
    ...crisesOf(ctx).stats,
    gridMWh: O.energy.grid,
    gridEur: O.value.grid,
    cableMWh: O.byClass.mwh.cable ?? 0,
    exportLostNow: exportLost(ctx),
    warranty: warrantyCard(ctx),
  };
}

/** The array cables, for the season board: their record from the build, the survey (on, how far, what it found),
 *  the rock placed. */
export interface CablesView {
  total: number;
  /** Cables with a record from the build: left exposed, laid in a rough sea, or repaired. */
  marked: number;
  survey: {
    on: boolean;
    rock: boolean;
    seen: number;
    shallow: number;
    rocked: number;
    cost: number;
    rockCost: number;
    now: string | null;
  };
  dayRate: number;
  rockEur: number;
}

export function cablesView(ctx: SimContext): CablesView {
  const C = crisesOf(ctx),
    K = ctx.content.operations.crises.cables,
    rs = Object.values(C.cables),
    V = C.survey;

  return {
    total: rs.length,
    marked: rs.filter((r) => r.exposedDays > 0 || r.layHs > K.risk.lay_hs_over || r.repaired).length,
    survey: {
      on: V.on,
      rock: V.rock,
      seen: rs.filter((r) => r.seenT != null).length,
      shallow: rs.filter((r) => r.seen != null && r.seen < K.risk.exposed_m * 2).length,
      rocked: C.stats.rocked,
      cost: C.stats.surveyCost,
      rockCost: C.stats.rockCost,
      now: V.on && V.cable ? siteReq(ctx, childOf(ctx.store.req(V.cable, CABLE))).name : null,
    },
    dayRate: K.survey.day_rate_eur,
    rockEur: K.survey.rock_eur,
  };
}
