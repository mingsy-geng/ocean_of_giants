// The operations books: the energy from the wind's potential to what was sold, by cause; the money in and
// out; the turbine-hours for the availabilities; the fleet's days; month by month. Plain data in the store (saved).

import { resource } from '../../../kernel';
import {
  Desk,
  type DeskStats,
  type EnergyBooks,
  OpsBooks,
  Season,
  type ValueBooks,
  Wear,
  type WearStats,
} from './state-types';
import { Crises } from './crises-types';

export const emptyDeskStats = (): DeskStats => ({
  trips: 0,
  resets: 0,
  resetsOk: 0,
  repeats: 0,
  blind: 0,
  blindDamage: 0,
  toTeam: 0,
  opened: {},
  done: {},
  runs: 0,
  drops: 0,
  bundled: 0,
  recalls: 0,
  strandedH: 0,
  rescues: 0,
  overnight: 0,
  minorsStopped: 0,
  jackups: 0,
  jackupDays: 0,
  jackupCost: 0,
  daysYou: 0,
  daysDesk: 0,
});

export const DESK = resource('desk', Desk);

export const SMALL_KIT = 'small';

export const WEAR = resource('wear', Wear);

export const emptyWearStats = (): WearStats => ({
  right: 0,
  false: 0,
  missed: 0,
  failures: 0,
  inspections: 0,
  exchanges: 0,
  secondary: 0,
  partWaitDays: 0,
  kitWaits: 0,
});

export const emptyEnergy = (): EnergyBooks => ({
  gross: 0,
  wake: 0,
  faults: 0,
  stops: 0,
  price: 0,
  derate: 0,
  erosion: 0,
  birds: 0,
  grid: 0,
  electrical: 0,
  exported: 0,
  potential: 0,
});

export const emptyValue = (): ValueBooks => ({
  faults: 0,
  stops: 0,
  derate: 0,
  erosion: 0,
  birds: 0,
  grid: 0,
  potential: 0,
});

export const OPS = resource('ops', OpsBooks);

export const SEASON = resource('season', Season);

export const CRISES = resource('crises', Crises);

export {
  BladeCampaign,
  Blades,
  BoatPlan,
  DayLog,
  DayPlan,
  DayReport,
  Desk,
  DeskStats,
  EnergyBooks,
  FleetDays,
  Hire,
  HourBooks,
  Jackup,
  LossBooks,
  MoneyBooks,
  MonthBooks,
  OpsBooks,
  PartHealth,
  Run,
  Season,
  SeasonStats,
  ServiceCampaign,
  ServiceOrder,
  Story,
  ValueBooks,
  Visit,
  Wear,
  WearStats,
} from './state-types';

export { CableRecord, CableRepair, Crises, CrisesStats, GridOutage, Serial, Strike, Warning } from './crises-types';
