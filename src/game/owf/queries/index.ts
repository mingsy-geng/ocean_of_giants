// The read model: everything the UI, the renderer and audio read about the game,
// in one place. They import from here, never from planners, step types or systems.
export { when, clock, hourOf, LOG, NOTICES } from '../../../libs/maritime/journal';

export {
  JOBS,
  pending,
  needsGo,
  callKey,
  sequenceConfidence,
  limitOf,
  inPlay,
  forecastEta,
  estimate,
  crewOf,
  vesselOf,
  crews,
  crewByRole,
  wx,
  type Confidence,
  type StepForecast,
} from '../../../libs/maritime/jobs/engine';

export { siteJobs, targetName, canRedirect, orderTarget, type SiteJob, type OrderResult } from '../construct/orders';

export { summary, type Summary } from '../construct/summary';

export { burnRate } from '../construct/systems/books';

export { nextDelivery } from '../construct/systems/supply';

export { crewDays, crewOverdue } from '../construct/systems/endurance';

export { usingPam, pileNoise, legPos } from '../construct/piling';

export { surveyed, cableSurveyed } from '../construct/survey';

export { tow, towVessel } from '../construct/systems/tow';

export { remainingHours } from '../construct/roles/piles';

export {
  books,
  piling,
  totalCost,
  turbineSites,
  stations,
  oss,
  rcs,
  site,
  siteReq,
  cable,
  allCables,
  exportCables,
  hoseAt,
  hoseById,
  jacketOf,
} from '../construct/helpers';

export { FAULTS, TRANSFERS, type Books, type Hose, type PileJob } from '../construct/state';

export * from './board';

export * from './advice';

export { survivalHs } from '../construct/systems/storm';

export { helmRefusal } from '../construct/helm';

export * from './status';

// leaf models the views read: the weather against a limit, visibility and the tide; the piling noise
export { sailHours } from '../../../libs/maritime/jobs/steps';

export {
  within,
  whyNot,
  limitRatio,
  visibilityKm,
  rainIntensity,
  tideState,
  SUMMER_SUN,
  type SunPath,
  type WeatherNow,
} from '../../../libs/maritime/env/conditions';

// operations: the calendar, the Control Room's strips, the report card
export { MONTHS, WEEKDAYS } from '../../../libs/maritime/env/calendar';

export * from '../operate/queries';

// a turbine's SCADA reading (its card)
export * from './scada';

export { ops, yearEnd } from '../operate/books';

// the morning plan, the warnings, the stores
export * from '../operate/views';

export { proposeDay, deskPlan, type Morning, type BoatProposal } from '../operate/day';

export { desk } from '../operate/faults';

export { STORIES, storyOf } from '../operate/story';

export type { WarningAct } from '../operate/wear';

export { JACKUP } from '../operate/jackup';

export { REPAIR_AT } from '../operate/campaigns';

export * from '../operate/crisisviews';

export * from '../operate/fleetviews';

export { safetyReport, type SafetyReport } from '../operate/safety';

export type { WarrantyCard, WarrantyOption } from '../operate/warranty';

export type { ServiceOrder } from '../operate/state';

export { operating } from '../session/phase';

export type { BoatPlan, DayPlan } from '../operate/state';

export { MITIGATION, HEARING, PILE, MMO_ZONE, radiusFor, selAt } from '../../../libs/maritime/env/noise';

export { MARINE_BOOKS, WIND, FARM, VESSEL, CREW, TOW } from '../../../libs/maritime/components';

export { SHORE, GRID } from '../components';

export { hammerStarted } from '../construct/piling';
