// Vessel navigation: a grid over the map (40 m cells) that knows the chart depth and how far each cell is from the
// nearest structure (turbines, substations, jacked-up vessels, breakwaters). A vessel may use a cell if the chart
// shows her draft plus under-keel clearance and it keeps her clearance from structures. Routes are A* on that grid
// (8 neighbours, octile distance; cells just outside the clearance, or with little water under the keel, cost more),
// string-pulled into a few straight legs by line-of-sight tests. Vessels plan on the chart, not the survey, as real
// ones do. A derived service: rebuilt from the map and the structures in the state, never saved.
import type { Rect } from '../schemas';
import type { Bathymetry } from '../env/bathymetry';
import type { P2 } from '../../../kernel';

export type { P2 } from '../../../kernel';

/** What a vessel needs: her draft (m) and clearance from structures (drawn m). */
export interface NavNeeds {
  draft: number;
  clearance: number;
}

/** A structure to keep clear of, as a disc. */
export interface Structure extends P2 {
  r: number;
}

export const NCELL = 40;

/** Under-keel clearance, m. */
export const UKC = 1.5;

const DIAG = Math.SQRT2;

const NB: [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, DIAG],
  [1, -1, DIAG],
  [-1, 1, DIAG],
  [-1, -1, DIAG],
];

export class NavGrid {
  readonly nx: number;
  readonly nz: number;
  readonly depth: Float32Array;
  readonly sdist: Float32Array;
  structures: Structure[] = [];
  private readonly b: Rect;
  // A* scratch, reused between searches (a generation counter clears it)
  private g: Float32Array;
  private from: Int32Array;
  private seen: Uint32Array;
  private closed: Uint32Array;
  private gen = 0;
  private heapI: Int32Array;
  private heapF: Float32Array;

  constructor(bathy: Bathymetry, bounds: Rect) {
    this.b = bounds;
    this.nx = Math.round((bounds.x1 - bounds.x0) / NCELL);
    this.nz = Math.round((bounds.z1 - bounds.z0) / NCELL);
    const n = this.nx * this.nz;
    this.depth = new Float32Array(n);
    this.sdist = new Float32Array(n).fill(1e9);

    for (let j = 0; j < this.nz; j++)
      for (let i = 0; i < this.nx; i++) this.depth[j * this.nx + i] = bathy.chartDepth(...this.centre(i, j));
    this.g = new Float32Array(n);
    this.from = new Int32Array(n);
    this.seen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.heapI = new Int32Array(n);
    this.heapF = new Float32Array(n);
  }

  centre(i: number, j: number): [number, number] {
    return [this.b.x0 + (i + 0.5) * NCELL, this.b.z0 + (j + 0.5) * NCELL];
  }
  cell(x: number, z: number): [number, number] {
    return [Math.floor((x - this.b.x0) / NCELL), Math.floor((z - this.b.z0) / NCELL)];
  }
  inside(i: number, j: number): boolean {
    return i >= 0 && j >= 0 && i < this.nx && j < this.nz;
  }

  /** Structures as discs: each cell keeps its distance to the nearest edge (out to 600 m). */
  setStructures(list: Structure[]): void {
    this.sdist.fill(1e9);

    for (const s of list) {
      const reach = s.r + 600,
        [ci, cj] = this.cell(s.x, s.z),
        n = Math.ceil(reach / NCELL);

      for (let j = cj - n; j <= cj + n; j++)
        for (let i = ci - n; i <= ci + n; i++) {
          if (!this.inside(i, j)) continue;

          const [x, z] = this.centre(i, j),
            d = Math.hypot(x - s.x, z - s.z) - s.r,
            k = j * this.nx + i;

          if (d < this.sdist[k]) this.sdist[k] = d;
        }
    }

    this.structures = list;
  }

  free(k: number, v: NavNeeds): boolean {
    return this.depth[k] >= v.draft + UKC && this.sdist[k] >= v.clearance;
  }
  freeAt(x: number, z: number, v: NavNeeds): boolean {
    const [i, j] = this.cell(x, z);

    return this.inside(i, j) && this.free(j * this.nx + i, v);
  }
  depthOk(x: number, z: number, v: NavNeeds): boolean {
    const [i, j] = this.cell(x, z);

    return this.inside(i, j) && this.depth[j * this.nx + i] >= v.draft + UKC;
  }
  /** Exact distance to the nearest structure's edge (the grid only knows it per cell); `ignore`: one to leave out. */
  structDist(x: number, z: number, ignore?: P2 | null): number {
    let d = 1e9;

    for (const s of this.structures) {
      if (ignore && Math.abs(s.x - ignore.x) < 1 && Math.abs(s.z - ignore.z) < 1) continue;
      d = Math.min(d, Math.hypot(x - s.x, z - s.z) - s.r);
    }

    return d;
  }

  /** Nearest usable cell to (x, z), searching outward in rings (the goal may be on a bank or inside a clearance). */
  snap(x: number, z: number, v: NavNeeds, maxR = 60): number {
    const [ci, cj] = this.cell(x, z);

    for (let r = 0; r <= maxR; r++) {
      let best = -1,
        bd = Infinity;

      for (let j = cj - r; j <= cj + r; j++)
        for (let i = ci - r; i <= ci + r; i++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || !this.inside(i, j)) continue;
          const k = j * this.nx + i;

          if (!this.free(k, v)) continue;

          const [px, pz] = this.centre(i, j),
            d = Math.hypot(px - x, pz - z);

          if (d < bd) {
            bd = d;
            best = k;
          }
        }

      if (best >= 0) return best;
    }

    return -1;
  }

  /** The straight line from a to b stays in usable water: every cell it passes through (a grid walk). */
  lineFree(a: P2, b: P2, v: NavNeeds): boolean {
    const NX = this.nx;

    const fx = (a.x - this.b.x0) / NCELL,
      fz = (a.z - this.b.z0) / NCELL,
      tx = (b.x - this.b.x0) / NCELL,
      tz = (b.z - this.b.z0) / NCELL;

    let i = Math.floor(fx),
      j = Math.floor(fz);

    const iE = Math.floor(tx),
      jE = Math.floor(tz),
      dx = tx - fx,
      dz = tz - fz;

    const si = Math.sign(dx),
      sj = Math.sign(dz);

    const tdx = si ? Math.abs(1 / dx) : Infinity,
      tdz = sj ? Math.abs(1 / dz) : Infinity;

    let tmx = si > 0 ? (i + 1 - fx) * tdx : si < 0 ? (fx - i) * tdx : Infinity;
    let tmz = sj > 0 ? (j + 1 - fz) * tdz : sj < 0 ? (fz - j) * tdz : Infinity;

    for (let n = 0; n < 4000; n++) {
      if (!this.inside(i, j) || !this.free(j * NX + i, v)) return false;

      if (i === iE && j === jE) return true;

      if (tmx < tmz) {
        if (tmx > 1) return true;
        i += si;
        tmx += tdx;
      } else {
        if (tmz > 1) return true;
        j += sj;
        tmz += tdz;
      }
    }

    return true;
  }

  /** Extra cost of a cell for this vessel: close to a structure, or little water under the keel. */
  penalty(k: number, v: NavNeeds): number {
    const s = this.sdist[k] - v.clearance,
      d = this.depth[k] - v.draft - UKC;

    return 1 + 1.6 * Math.max(0, 1 - s / (v.clearance * 1.5)) + 0.6 * Math.max(0, 1 - d / 4);
  }

  /**
   * A* from a to b for vessel needs v; returns straight legs ending at b (or at the nearest usable point to it), or
   * null if there is no way through.
   */
  plan(a: P2, b: P2, v: NavNeeds): P2[] | null {
    const NX = this.nx;

    const s = this.snap(a.x, a.z, v),
      t = this.snap(b.x, b.z, v);

    if (s < 0 || t < 0) return null;

    const ti = t % NX,
      tj = Math.floor(t / NX);

    const gen = ++this.gen;
    const { g, from, seen, closed, heapI, heapF } = this;
    let size = 0;

    const push = (k: number, f: number) => {
      // binary heap on f
      let i = size++;

      while (i > 0) {
        const p = (i - 1) >> 1;

        if (heapF[p] <= f) break;
        heapI[i] = heapI[p];
        heapF[i] = heapF[p];
        i = p;
      }

      heapI[i] = k;
      heapF[i] = f;
    };

    const pop = () => {
      const top = heapI[0],
        k = heapI[--size],
        f = heapF[size];

      let i = 0;

      for (;;) {
        let c = 2 * i + 1;

        if (c >= size) break;

        if (c + 1 < size && heapF[c + 1] < heapF[c]) c++;

        if (heapF[c] >= f) break;
        heapI[i] = heapI[c];
        heapF[i] = heapF[c];
        i = c;
      }

      heapI[i] = k;
      heapF[i] = f;

      return top;
    };

    const h = (i: number, j: number) => {
      const dx = Math.abs(i - ti),
        dz = Math.abs(j - tj);

      return (Math.max(dx, dz) + (DIAG - 1) * Math.min(dx, dz)) * NCELL;
    };

    g[s] = 0;
    seen[s] = gen;
    from[s] = -1;
    push(s, h(s % NX, Math.floor(s / NX)));

    let found = false,
      expanded = 0;

    while (size > 0 && expanded < 400000) {
      const k = pop();

      if (closed[k] === gen) continue;
      closed[k] = gen;
      expanded++;

      if (k === t) {
        found = true;
        break;
      }

      const i = k % NX,
        j = Math.floor(k / NX);

      for (const [di, dj, w] of NB) {
        const ni = i + di,
          nj = j + dj;

        if (!this.inside(ni, nj)) continue;
        const nk = nj * NX + ni;

        if (closed[nk] === gen || !this.free(nk, v)) continue;

        if (di && dj && (!this.free(j * NX + ni, v) || !this.free(nj * NX + i, v))) continue; // no corner cutting
        const ng = g[k] + w * NCELL * this.penalty(nk, v);

        if (seen[nk] !== gen || ng < g[nk]) {
          seen[nk] = gen;
          g[nk] = ng;
          from[nk] = k;
          push(nk, ng + h(ni, nj));
        }
      }
    }

    if (!found) return null;
    const cells: P2[] = [];

    for (let k = t; k >= 0; k = from[k]) {
      const [x, z] = this.centre(k % NX, Math.floor(k / NX));
      cells.push({ x, z });
    }

    cells.reverse();
    cells[0] = { x: a.x, z: a.z };
    const end = this.freeAt(b.x, b.z, v) ? { x: b.x, z: b.z } : cells[cells.length - 1];
    cells[cells.length - 1] = end;

    return this.smooth(cells, v);
  }

  /**
   * String-pulling: keep a point only where the straight line from the last kept one would leave usable water, with a
   * margin (a metre more water, 20 m more clearance), so the legs don't run along the very edge of the shallows.
   */
  smooth(cells: P2[], v: NavNeeds): P2[] {
    const out = [cells[0]],
      safe = { draft: v.draft + 1, clearance: v.clearance + 20 };

    let anchor = 0;

    for (let i = 2; i < cells.length; i++) {
      if (!this.lineFree(cells[anchor], cells[i], safe)) {
        anchor = i - 1;
        out.push(cells[anchor]);
      }
    }

    out.push(cells[cells.length - 1]);

    return out;
  }
}
