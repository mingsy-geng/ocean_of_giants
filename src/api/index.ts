// The Mod API: the one surface mods import, as `@oog/api`. Internals
// can move between versions while mods keep working. It holds what the example mods and the templates need.
// Everything here is re-exported: the API owns no code of its own.
export const API_VERSION = '1.0.0';

// the kernel: state as resources and components
export { component, resource } from '../kernel';

// the sim: plugins, and the queries a system or a panel reads
export type { SimPlugin } from '../game/owf/session/game';

export { within, wx } from '../game/owf/queries';

// the presentation: the HUD's panels; a view or a lens in the 3D world
export { mount, type Hud, type Panel, type PanelDef } from '../game/owf/ui';

export type { LensDef, ViewDef, ViewInstance } from '../present/render/registries';

// what the kit's templates and primitives make (`api.html`, `api.table`, `api.icon`)
export type { Cell, IconName, View } from '../present/ui/kit';

// the sim's context (what a system, a step type, a view reads) and a plugin's own command
export type { PluginCommand, SimContext } from '../libs/maritime/context';

// the Chart Room's lenses, tools and cards a mod adds (`ModPlugin.chartroom(reg)`)
export type {
  CardDef,
  ChartRoomRegistries,
  ChartViewport,
  LensDef as ChartLensDef,
  ToolDef,
} from '../game/owf/chartroom/model';

// the shell: a mod's code, and the app it wires itself into
export type { App } from '../shell/app';

export type { ModPlugin } from '../shell/mod-plugin';

// The runtime API a mod's code is handed (a mod imports only these types; the shell builds the object).
export type { ModFactory, OogApi } from '../shell/mod-api';

// The same object, for a module's own tests (its code is still handed it: it imports only the types).
export { oogApi } from '../shell/mod-api';

export type { Json, JsonObject } from '../kernel';
