// The game's check of a content edit, past the key's schema (platform/content/revisions.ts asks it before
// anything changes, so a refused edit leaves the content, the game and the history as they were). A map edit may
// make no new error (libs/maritime/map-check.ts: errors it had before don't hold up other edits); the map in play
// must build, its seabed and its navigation grid (built here, and kept for the rebuild that follows); every berth the
// content names (where a roster vessel starts, the summer's crew boat's, Petrel's) must stay on the map in play; and
// every vessel class it names, in the fleet's classes (a vessel's class is read as she sails).
import { conforms, isJsonObject, isString, toJSON, type Json } from '../../../kernel';
import { FleetDef, MapDef, MapGeometry, OperationsDef, type Content } from '../content';
import { mapIssues } from '../../../libs/maritime/map-check';
import { Bathymetry } from '../../../libs/maritime/env/bathymetry';
import { NavGrid } from '../../../libs/maritime/fleet/nav';

/** A map built for the check: the rebuild after the edit takes it rather than build it again. */
export interface BuiltMap {
  def: MapDef;
  map: MapGeometry;
  bathy: Bathymetry;
  nav: NavGrid;
}

/** The berths the content names, each with who names it. */
export function namedBerths(fleet: Content['fleet'], ops: Content['operations']): Map<string, string> {
  const out = new Map<string, string>();

  for (const v of fleet.roster)
    if (v.start.berth) out.set(v.start.berth, `${v.name} starts there (the fleet's roster)`);

  out.set(ops.techs.boat.berth, `${ops.techs.boat.name} lies there (operations: the summer's crew boat)`);
  out.set(ops.charters.swath.berth, `${ops.charters.swath.name} lies there (operations: her charter)`);

  return out;
}

/** The vessel classes the content names, each with who sails as it. */
export function namedClasses(fleet: Content['fleet'], ops: Content['operations']): Map<string, string> {
  const out = new Map<string, string>();

  for (const v of fleet.roster) out.set(v.class, `${v.name} sails as it (the fleet's roster)`);

  out.set(ops.techs.boat.class, `${ops.techs.boat.name} sails as it (operations: the summer's crew boat)`);
  out.set(ops.charters.swath.class, `${ops.charters.swath.name} sails as it (operations: her charter)`);

  return out;
}

/** A named class the fleet has not, of those it had (or newly named): why the edit is refused, or null. */
function classesMissing(
  named: Map<string, string>,
  classes: Content['fleet']['classes'],
  asked: (c: string) => boolean,
): string | null {
  for (const [c, who] of named)
    if (asked(c) && !Object.hasOwn(classes, c)) return `the fleet has no vessel class ${c}, and ${who}`;

  return null;
}

/** A named berth the map has not (of those `asked`: an edit answers for what it changes, not what was wrong
 *  before it): why the edit is refused, or null. */
function berthsMissing(named: Map<string, string>, map: MapDef, asked: (id: string) => boolean): string | null {
  const ids = new Set(map.berths.map((b) => b.id));

  for (const [id, who] of named)
    if (asked(id) && !ids.has(id)) return `the map ${map.id} has no berth ${id}, and ${who}: give her another first`;

  return null;
}

const key = (i: { path: string; message: string }): string => `${i.path} ${i.message}`;

/** A map's edit: its new errors, or why it doesn't build; else the map in play built. */
function checkMap(id: string, was: Json | undefined, now: MapDef, inPlay: boolean): string | BuiltMap | null {
  const errors = mapIssues(now).filter((i) => i.level === 'error');

  if (errors.length) {
    const had = new Set(conforms(MapDef, was) ? mapIssues(was).map(key) : []),
      fresh = errors.filter((e) => !had.has(key(e)));

    if (fresh.length) return `map ${id}: ${fresh.map((e) => `${e.path}: ${e.message}`).join('; ')}`;
  }

  if (!inPlay) return null;

  try {
    const map = new MapGeometry(now),
      bathy = new Bathymetry(map);

    return { def: now, map, bathy, nav: new NavGrid(bathy, map.bounds) };
  } catch (e) {
    return `map ${id} can't be built: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** The check of an edit on `key` (`before` its value now, `after` the edit's): why not, or null; `built` is told the
 *  map in play as built for it. */
export function checkContent(
  content: Content,
  mapId: string,
  k: string,
  before: Json,
  after: Json,
  built: (b: BuiltMap) => void,
): string | null {
  if (k === 'maps' && isJsonObject(after)) {
    const was = isJsonObject(before) ? before : {};

    for (const [id, now] of Object.entries(after)) {
      if (!conforms(MapDef, now) || toJSON(was[id] ?? null) === toJSON(now)) continue;

      const r = checkMap(id, was[id], now, id === mapId);

      if (isString(r)) return r;

      if (id === mapId) {
        const had = new Set(conforms(MapDef, was[id]) ? was[id].berths.map((b) => b.id) : []),
          why = berthsMissing(namedBerths(content.fleet, content.operations), now, (b) => had.has(b));

        if (why) return why;

        if (r) built(r);
      }
    }

    return null;
  }

  // a berth the roster or the operations newly name: on the map in play; a class they name: in the fleet's classes
  const map = content.maps[mapId],
    berths = namedBerths(content.fleet, content.operations),
    classes = namedClasses(content.fleet, content.operations),
    freshBerth = (b: string): boolean => !berths.has(b),
    hadClass = (c: string): boolean => !classes.has(c) || Object.hasOwn(content.fleet.classes, c);

  if (k === 'fleet' && conforms(FleetDef, after))
    return (
      (map ? berthsMissing(namedBerths(after, content.operations), map, freshBerth) : null) ??
      classesMissing(namedClasses(after, content.operations), after.classes, hadClass)
    );

  if (k === 'operations' && conforms(OperationsDef, after))
    return (
      (map ? berthsMissing(namedBerths(content.fleet, after), map, freshBerth) : null) ??
      classesMissing(namedClasses(content.fleet, after), content.fleet.classes, hadClass)
    );

  return null;
}
