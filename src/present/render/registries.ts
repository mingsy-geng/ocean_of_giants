// The presentation's tables as registries (docs/architecture.md section 5): each role's work, each
// vessel's gear. The app owns them, so a plugin's entries are its own and go when it unloads. And the
// views and lenses plugins add: a view draws something of the sim in the 3D world all the time; a lens, only while
// it is on (the chart's lens buttons and `ui.lens` turn it on and off, beside the built-in ones).
import type * as THREE from 'three';
import { Registry, type Owners } from '../../kernel';
import type { SimContext } from '../../libs/maritime/context';
import type { WorkPresenter } from './works';
import type { GearBuilder } from './views/fleet';

/** A view as it runs: it reads the sim each frame; disposed, it takes its objects out of the scene. */
export interface ViewInstance {
  update(dt: number, ctx: SimContext): void;
  dispose(): void;
}

/** A view of the sim in the 3D world: made with the scene to add its objects to. */
export interface ViewDef {
  make(scene: THREE.Object3D, ctx: SimContext): ViewInstance;
}

/** A lens: a view shown only while it is on. */
export interface LensDef {
  label: string;
  view: ViewDef;
}

export interface RenderRegistries {
  work: Registry<WorkPresenter>;
  gear: Registry<GearBuilder>;
  views: Registry<ViewDef>;
  lenses: Registry<LensDef>;
}

export const renderRegistries = (owners: Owners): RenderRegistries => ({
  work: new Registry('vessel work', owners),
  gear: new Registry('vessel gear', owners),
  views: new Registry('view', owners),
  lenses: new Registry('lens', owners),
});

/** The views and lenses on in a scene, kept in step with their registries (an entry added, swapped or gone). */
export class PluginViews {
  private readonly on = new Map<string, { def: ViewDef; inst: ViewInstance }>();
  /** The lenses turned on (by name). */
  readonly lenses = new Set<string>();

  constructor(
    private readonly registries: RenderRegistries,
    private readonly scene: THREE.Object3D,
  ) {}

  update(dt: number, ctx: SimContext): void {
    const want = new Map<string, ViewDef>(this.registries.views.entries().map(([k, v]) => [`view:${k}`, v]));

    for (const [k, l] of this.registries.lenses.entries()) if (this.lenses.has(k)) want.set(`lens:${k}`, l.view);

    for (const [k, v] of this.on)
      if (want.get(k) !== v.def) {
        v.inst.dispose();
        this.on.delete(k);
      }

    for (const [k, def] of want) if (!this.on.has(k)) this.on.set(k, { def, inst: def.make(this.scene, ctx) });

    for (const v of this.on.values()) v.inst.update(dt, ctx);
  }

  dispose(): void {
    for (const v of this.on.values()) v.inst.dispose();
    this.on.clear();
  }
}
