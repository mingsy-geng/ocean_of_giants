// The 3D app's lenses: the built-in ones (under, wake, noise, survey) and those plugins add
// (render.lenses: a mod's lens shows while it is on, beside the built-in ones on the chart's lens bar).
import { LENS_NAMES } from '../present/ui/context';
import type { App } from './app';

/** The lenses plugins add: each by its name, its label, and whether it is on. */
export function pluginLenses(app: App): { id: string; label: string; on: boolean }[] {
  const on = app.presenter.pluginViews.lenses;

  return app.present.render.lenses.entries().map(([id, l]) => ({ id, label: l.label, on: on.has(id) }));
}

/** Turn a lens on or off (`sea`: every lens off). */
export function toggleLens(app: App, name: string): void {
  const L = app.lens,
    own = LENS_NAMES.find((n) => n === name),
    mine = app.presenter.pluginViews.lenses;

  if (name === 'sea') {
    for (const k of LENS_NAMES) L[k] = false;
    mine.clear();
  } else if (own) L[own] = !L[own];
  else if (app.present.render.lenses.has(name)) {
    if (!mine.delete(name)) mine.add(name);
  } else
    throw new Error(`no lens '${name}' (${[...LENS_NAMES, 'sea', ...app.present.render.lenses.keys()].join(', ')})`);
}
