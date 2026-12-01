// The handoff: the build pack becomes a scenario the 3D game plays. The player's
// layout is moved so its substation stands on the map's OSS and drawn at the diorama's scale (the map draws 420 m
// for 1900 m: ballpark.json), so the wakes, solved at real scale, are the Drawing Board's. Each string becomes its
// cables, turbine to turbine back to the OSS. The construction campaign builds it (`whole-farm`); the 3D check shows
// it built and turning (`operate-year`).
import { MapGeometry, mapOf, type ChartPoint, type Content, type ScenarioDef } from '../content';
import { conforms, type Json, type P2 } from '../../../kernel';
import { BuildPack } from './fid';

/** The construction campaign opens on 1 May of the installation summer (so the piling season, January to April, is
 *  kept); the fishers' season, August to October, is its days 93 to 184. */
export const CABLE_SEASON: [number, number] = [93, 184];

/** How far a pack's turbines stand off the island's shore at least (drawn m: the map's own farm's, ~790). */
const ISLAND_CLEAR = 780;

export const PACK_SCENARIOS = { build: 'develop-build', check: 'develop-check' } as const;

export type PackUse = keyof typeof PACK_SCENARIOS;

/** The pack's farm in one of Operate's seasons (its first winter, its summer campaign). */
export const packSeason = (season: 'summer' | 'winter'): string => `${PACK_SCENARIOS.check}-${season}`;

/** The player's export route on the map: a similarity (turn and scale) taking the chart's substation and landfall
 *  onto the map's OSS and landfall carries the route's bends with it. */
export function exportOnMap(content: Content, mapId: string, pack: BuildPack): P2[] {
  const m = new MapGeometry(mapOf(content, mapId)),
    r = pack.exportRoute,
    a = r[0],
    b = r[r.length - 1],
    A = { x: m.oss.x, z: m.oss.z },
    B = { x: m.landfall.x, z: m.landfall.z };

  // complex numbers: z' = A + (p - a) * (B - A) / (b - a)
  const dx = b.x - a.x,
    dz = b.z - a.z,
    ex = B.x - A.x,
    ez = B.z - A.z,
    n = dx * dx + dz * dz || 1,
    kr = (ex * dx + ez * dz) / n,
    ki = (ez * dx - ex * dz) / n;

  const to = (p: ChartPoint): P2 => {
    const px = p.x - a.x,
      pz = p.z - a.z;

    return { x: Math.round(A.x + px * kr - pz * ki), z: Math.round(A.z + px * ki + pz * kr) };
  };

  return r.slice(1, -1).map(to);
}

const routeKm = (pts: readonly ChartPoint[]) =>
  pts.reduce((s, p, i) => s + (i ? Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0), 0) / 1000;

/** The scenario a build pack plays as: the campaign that builds it, or the finished farm for the 3D check. */
export function packScenario(content: Content, pack: BuildPack, use: PackUse, baseId?: string): ScenarioDef {
  const base = content.scenarios[baseId ?? (use === 'build' ? 'whole-farm' : 'operate-year')],
    k = content.ballpark.farm.spacing_m_visual / content.ballpark.farm.spacing_m_real,
    o = pack.oss;

  // the chart's zone and the map's island are different coasts: a farm that would crowd the island is moved off it,
  // to the map's own farm's clearance from its shore (the substation and the export stay where the map has them)
  const isl = mapOf(content, base.map).island,
    shore = pack.turbines.reduce(
      (best, t) => {
        const x = (t.x - o.x) * k,
          z = (t.z - o.z) * k,
          d = Math.hypot(x - isl.x, z - isl.z) - isl.r;

        return d < best.d ? { d, x, z } : best;
      },
      { d: Infinity, x: 0, z: 0 },
    ),
    push = Math.max(0, ISLAND_CLEAR - shore.d),
    len = Math.hypot(shore.x - isl.x, shore.z - isl.z) || 1,
    dx = (push * (shore.x - isl.x)) / len,
    dz = (push * (shore.z - isl.z)) / len;

  const sites = pack.turbines.map((t) => ({
    id: t.id,
    x: Math.round((t.x - o.x) * k + dx),
    z: Math.round((t.z - o.z) * k + dz),
    jacket: t.jacket,
    ground: t.ground,
    surveyed: t.surveyed,
  }));

  const cables = pack.strings.flatMap((s) => s.ids.map((id, i) => ({ child: id, parent: i ? s.ids[i - 1] : 'oss' })));

  // the closest two turbines, drawn: below the map's own spacing the vessels' clearance shrinks with it
  const near = Math.min(...sites.flatMap((a, i) => sites.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.z - b.z)))),
    navClearance = Math.max(0.5, Math.min(1, near / content.ballpark.farm.spacing_m_visual));

  return {
    ...base,
    id: PACK_SCENARIOS[use],
    name: use === 'build' ? 'Your farm, from FID' : 'Your farm: the 3D check',
    // its array cables at the layout's own scale (the diorama shrank it by k): as long as the player drew them
    farm: { ...base.farm, layout: 'custom', custom: { sites, cables, km_per_drawn_km: 1 / k } },
    turbine: { ...pack.model, model: `turbine-${pack.model.rated}mw` },
    // (the EPCI wrap is the construction contract's: the operating year charters its boats at their own rates)
    contract: {
      epci: use === 'build' && pack.epci,
      slotEnd: content.develop.construct.slot_days,
      installYear: pack.installYear,
    },
    exportRoute: { via: exportOnMap(content, base.map, pack), km: routeKm(pack.exportRoute) },
    navClearance,
    consent: {
      curtain: pack.curtain,
      cableBlock: pack.cableSeason ? CABLE_SEASON : null,
      birdNights: pack.nights,
      conditions: pack.conditions,
    },
  };
}

/** Put a pack's scenarios in the content (so a game, and its saves, can name them). */
export function addPackScenarios(content: Content, pack: BuildPack): void {
  for (const use of ['build', 'check'] as const)
    content.scenarios[PACK_SCENARIOS[use]] = packScenario(content, pack, use);

  // the farm's first winter and its summer campaign too (Operate's start card offers them)
  for (const season of ['summer', 'winter'] as const) {
    const id = packSeason(season);

    if (content.scenarios[`operate-${season}`])
      content.scenarios[id] = { ...packScenario(content, pack, 'check', `operate-${season}`), id };
  }

  // the strike won pays in the operating year
  if (pack.strike > 0)
    content.operations.contract = {
      ...content.operations.contract,
      name: pack.ppa ? 'a corporate PPA' : pack.strikeIsFloor ? 'your strike floor (a CfD not yet won)' : 'your CfD',
      strike_eur: +pack.strike.toFixed(2),
    };
}

/** A build pack as the JSON it is (a save carries it as it came). */
export type PackJson = Json & BuildPack;

/** A build pack from JSON (a shipped farm, the Chart Room's hand-over, a save), checked against its schema:
 *  a damaged one reads as none instead of failing later. */
export function readBuildPack(v: Json | undefined): PackJson | null {
  return conforms(BuildPack, v) && v.v === 1 && v.turbines.length > 0 ? v : null;
}
