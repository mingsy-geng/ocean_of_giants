// The editor's tabs beyond the map, the scenario and the tables, in the architecture's order of need.
import type { EditorTab } from '../tabs';
import { fleetTab } from './fleet';
import { layoutTab } from './layout';
import { lookTab } from './look';
import { narrativeTab } from './narrative';
import { plansTab } from './plans';

export const EDITOR_TABS: readonly EditorTab[] = [fleetTab, layoutTab, plansTab, lookTab, narrativeTab];
