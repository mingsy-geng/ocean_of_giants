// The fleet mode: StarCraft and Warcraft's control of units, on the game's fleet and its realism. Every vessel is
// yours (the Ops desk's crew boats stay the desk's unless you take them), and a call doesn't hold the clock: it waits
// as an alert while her day rate runs, so attention is the resource. You select (click, shift-click, a box dragged on
// the sea, ctrl-click for her whole class), keep control groups (ctrl+1..9 to set, 1..9 to recall, twice to look),
// and give orders from the command card's keys or a right-click: on a site, its next job for each vessel that can do
// it (shift: to the end of her list); on the open sea, hold there. The storm call waits too, docked, and takes its
// defaults three hours before the storm if you haven't answered. The camera pans with the arrows, the window's edge
// and the middle button, since the letters are the command card's.
import * as THREE from 'three';
import { lookup } from '../../kernel';
import type { SimContext } from '../../libs/maritime/context';
import { CREW as CREW_OF, type Crew } from '../../libs/maritime/components';
import { books, crewOf, crews, inPlay, needsGo, pending, vesselOf } from '../../game/owf/queries';
import type { FleetAction, FleetAlert, UiFleet } from '../../game/owf/ui';
import { nameOf, taskName } from '../../game/owf/ui';
import type { App } from '../app';

/** The command card's keys, and the fleet's other keys (the rest are the key map's). */
export const FLEET_KEYS = {
  g: 'go',
  w: 'wait',
  s: 'hold',
  r: 'port',
  e: 'release',
  a: 'auto',
  i: 'stormIn',
  o: 'stormRide',
} satisfies Record<string, FleetAction>;

/** How long a storm call waits for you before its defaults are taken: until this many hours before it bites. */
const STORM_DEFAULT_LEAD_H = 3;

/** Alerts kept (newest first), and how long a settled one stays (game hours). */
const ALERTS_MAX = 9,
  ALERT_KEEP_H = 12;

export class FleetControl implements UiFleet {
  selection: string[] = [];
  groups: Record<string, string[]> = {};
  marquee: { x0: number; y0: number; x1: number; y1: number } | null = null;
  alerts: FleetAlert[] = [];
  stormDeadline: number | null = null;
  private lastGroup = { key: '', at: 0 };

  constructor(private readonly app: App) {}

  private get g(): SimContext {
    return this.app.game;
  }

  /** A fresh game: every vessel is yours but the Ops desk's. Then the alerts and the controls. */
  setup(fresh: boolean): void {
    const g = this.g;

    if (fresh)
      for (const c of crews(g))
        if (!c.manual && c.group !== 'ops') g.commands.dispatch('setManual', { crew: c.id, manual: true });

    this.listen();
    this.bind();
  }

  // ---- the selection ----
  select(ids: readonly string[], add = false): void {
    const g = this.g,
      ok = ids.filter((id) => {
        const c = g.store.get(id, CREW_OF);

        return !!c && inPlay(g, c);
      });

    if (add) {
      // shift: add the new ones, or take them out if they were all in
      const all = ok.every((id) => this.selection.includes(id));
      this.selection = all
        ? this.selection.filter((id) => !ok.includes(id))
        : [...this.selection, ...ok.filter((id) => !this.selection.includes(id))];
    } else this.selection = [...ok];

    this.app.select(this.selection[0] ?? null, this.selection.length === 1);
  }

  private selected(): Crew[] {
    const g = this.g;

    return this.selection.map((id) => g.store.get(id, CREW_OF)).filter((c): c is Crew => !!c && inPlay(g, c));
  }

  // ---- orders ----
  act(action: FleetAction): void {
    const g = this.g,
      sel = this.selected(),
      call = books(g).stormCall;

    const done: string[] = [],
      refused: string[] = [];

    const each = (fn: (id: string) => { ok: boolean; why?: string } | null) => {
      for (const c of sel) {
        const r = fn(c.id);

        if (!r) continue;
        (r.ok ? done : refused).push(r.ok ? nameOf(g, c) : `${nameOf(g, c)}: ${r.why ?? 'no'}`);
      }
    };

    if (!sel.length && action === 'go') {
      this.app.go(); // nothing selected: the oldest call (as G in the other modes)

      return;
    }

    switch (action) {
      case 'go':
        each((id) => (needsGo(g, crewOf(g, id)) ? g.commands.dispatch('go', { crew: id }) : null));

        if (done.length) this.app.audio.go();
        break;
      case 'wait':
        each((id) => {
          if (!needsGo(g, crewOf(g, id))) return null;
          this.app.time.acknowledge(id);

          return { ok: true };
        });
        break;
      case 'hold':
        each((id) => {
          const a = vesselOf(g, id);

          return g.commands.dispatch('helm', { crew: id, helm: { kind: 'hold', x: a.pos.x, z: a.pos.z } });
        });
        break;
      case 'port':
        each((id) => g.commands.dispatch('helm', { crew: id, helm: { kind: 'port' } }));
        break;
      case 'release':
        each((id) => (crewOf(g, id).helm ? g.commands.dispatch('helm', { crew: id, helm: null }) : null));
        break;
      case 'auto': {
        // all yours → all the contractor's, else all yours (as an RTS's autocast)
        const toAuto = sel.every((c) => c.manual);
        each((id) => g.commands.dispatch('setManual', { crew: id, manual: !toAuto }));
        this.app.toast(toAuto ? 'Auto: they go by themselves at 70%' : 'Yours: they wait for your GO');

        return;
      }

      case 'stormIn':
      case 'stormRide':
        if (!call) {
          this.app.toast('No storm call');

          return;
        }

        each((id) =>
          id in call.choices
            ? g.commands.dispatch('setStormChoice', { crew: id, choice: action === 'stormIn' ? 'in' : 'ride' })
            : null,
        );
        break;
    }

    this.report(LABELS[action], done, refused);
  }

  /** A right-click on a site: its next job for each selected vessel that can do it (shift: queue it). */
  orderSite(siteId: string, queue: boolean): void {
    const g = this.g,
      done: string[] = [],
      refused: string[] = [];

    for (const c of this.selected()) {
      if (c.helm) g.commands.dispatch('helm', { crew: c.id, helm: null });
      const r = g.commands.dispatch('order', { crew: c.id, site: siteId, mode: queue ? 'queue' : 'next' });

      if (r.ok) done.push(nameOf(g, c));
      else if (this.selection.length === 1) refused.push(`${nameOf(g, c)}: ${r.why ?? 'no'}`);
    }

    if (!done.length && !refused.length) refused.push('none of them works there');
    this.report(queue ? 'Queued' : 'Ordered', done, refused);
  }

  /** A right-click on the open sea: hold there, spread out so they don't all aim for one spot. */
  moveTo(x: number, z: number): void {
    const g = this.g,
      sel = this.selected(),
      done: string[] = [],
      refused: string[] = [];

    sel.forEach((c, k) => {
      const ring = k === 0 ? 0 : 260 * Math.ceil(Math.sqrt(k)),
        an = k * 2.4;

      const r = g.commands.dispatch('helm', {
        crew: c.id,
        helm: { kind: 'hold', x: x + Math.cos(an) * ring, z: z + Math.sin(an) * ring },
      });

      (r.ok ? done : refused).push(r.ok ? nameOf(g, c) : `${nameOf(g, c)}: ${r.why ?? 'no'}`);
    });

    if (done.length) this.app.presenter.showArea({ x0: x - 60, z0: z - 60, x1: x + 60, z1: z + 60 });
    setTimeout(() => this.app.presenter.showArea(null), 900);
    this.report('Under way', done, refused);
  }

  private report(what: string, done: string[], refused: string[]): void {
    const parts = [done.length ? `${what}: ${done.join(', ')}` : '', refused.join(' · ')].filter(Boolean);

    if (parts.length) this.app.toast(parts.join(' · '), refused.length ? 4200 : 2600);
  }

  // ---- control groups ----
  group(n: string, how: 'set' | 'add' | 'recall'): void {
    if (how === 'set' || how === 'add') {
      this.groups[n] =
        how === 'set' ? [...this.selection] : [...new Set([...(this.groups[n] ?? []), ...this.selection])];
      this.app.toast(`Group ${n}: ${this.groups[n].length} vessel${this.groups[n].length === 1 ? '' : 's'}`);

      return;
    }

    const ids = this.groups[n] ?? [];

    if (!ids.length) return;

    const now = performance.now(),
      twice = this.lastGroup.key === n && now - this.lastGroup.at < 450;

    this.lastGroup = { key: n, at: now };
    this.select(ids);

    if (twice) this.look(ids);
  }

  /** Look at a set of vessels: the camera over their middle. */
  private look(ids: readonly string[]): void {
    const vs = ids.flatMap((id) => {
      const a = vesselOf(this.g, id);

      return a.hidden ? [] : [a];
    });

    if (!vs.length) return;

    const x = vs.reduce((s, a) => s + a.pos.x, 0) / vs.length,
      z = vs.reduce((s, a) => s + a.pos.z, 0) / vs.length;

    this.app.camera.jumpTo(x, z, { dist: Math.max(this.app.camera.goal.dist, 1400) });
  }

  // ---- alerts ----
  private alert(a: Omit<FleetAlert, 't'>): void {
    this.alerts = [{ ...a, t: this.g.t }, ...this.alerts.filter((x) => x.key !== a.key)].slice(0, ALERTS_MAX);
  }

  jump(key?: string): void {
    const a = key ? this.alerts.find((x) => x.key === key) : this.alerts[0];

    if (!a) return;

    if (a.crew) {
      this.select([a.crew]);
      this.app.lookAt(a.crew);
    } else if (a.kind === 'storm') this.select(Object.keys(books(this.g).stormCall?.choices ?? {}));
  }

  /** The next vessel waiting for your call (the RTS's idle-worker key). */
  nextWaiting(): void {
    const calls = pending(this.g);

    if (!calls.length) {
      this.app.toast('No one is waiting for your call');

      return;
    }

    const i = calls.findIndex((c) => c.id === this.selection[0]);
    const c = calls[(i + 1) % calls.length];
    this.select([c.id]);
    this.app.lookAt(c.id);
  }

  private listen(): void {
    const ev = this.g.events,
      g = () => this.g;

    ev.on('step.abort', ({ crew, lost }) =>
      this.alert({
        key: `abort:${crew}:${g().t}`,
        text: `${vesselOf(g(), crew).name}: aborted, ${lost.toFixed(1)} h lost`,
        kind: 'bad',
        crew,
      }),
    );
    ev.on('step.hold', ({ crew }) =>
      this.alert({
        key: `hold:${crew}`,
        text: `${vesselOf(g(), crew).name}: paused on the weather`,
        kind: 'warn',
        crew,
      }),
    );
    ev.on('storm', (call) =>
      this.alert({
        key: `storm:${call.start}`,
        text: `${call.revised ? 'Storm revised' : 'Storm coming'}: Hs ${call.peak.toFixed(1)} m. Who goes in? (I in · O ride)`,
        kind: 'storm',
        crew: null,
      }),
    );
    ev.on('damage', ({ crew }) => {
      if (crew)
        this.alert({ key: `damage:${crew}:${g().t}`, text: `${vesselOf(g(), crew).name}: damage`, kind: 'bad', crew });
    });
    ev.on('breach', ({ why }) =>
      this.alert({ key: `breach:${g().t}`, text: `Consent breach: ${why}`, kind: 'bad', crew: null }),
    );
  }

  /** Each frame: a call waiting raises its alert, one answered drops it; the storm call takes its defaults when due. */
  frame(): void {
    const g = this.g,
      calls = this.app.time.unanswered(),
      waiting = new Set(calls.map((c) => c.id));

    for (const c of calls)
      if (!this.alerts.some((a) => a.key === `call:${c.id}`))
        this.alert({
          key: `call:${c.id}`,
          text: `${nameOf(g, c)}: ready to ${taskName(g, c)}`,
          kind: 'call',
          crew: c.id,
        });

    this.alerts = this.alerts.filter((a) =>
      a.kind === 'call'
        ? !!a.crew && waiting.has(a.crew)
        : a.kind === 'storm'
          ? !!books(g).stormCall
          : g.t - a.t < ALERT_KEEP_H,
    );

    this.selection = this.selection.filter((id) => {
      const c = g.store.get(id, CREW_OF);

      return !!c && inPlay(g, c);
    });

    const call = books(g).stormCall;
    this.stormDeadline = call ? Math.max(g.t, call.start - STORM_DEFAULT_LEAD_H) : null;

    if (call && g.t >= call.start - STORM_DEFAULT_LEAD_H) {
      this.app.answerStorm();
      this.app.toast('The storm call took its defaults: you left it unanswered');
    }
  }

  // ---- the controls ----
  private bind(): void {
    const app = this.app,
      cam = app.camera,
      P = app.presenter,
      canvas = app.renderer.domElement;

    cam.rtsKeys = true;

    const ndc = (e: MouseEvent) =>
      new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);

    // the left button (a drag pans in every view): a click selects (shift adds, ctrl her whole
    // class); a Ctrl+drag boxes; the survey lens keeps its own (its Ctrl+drag)
    const survey = cam.leftTool;
    let from: { x: number; y: number } | null = null;

    const clickSelect = (e: MouseEvent): void => {
      app.hud.get('siteMenu')?.close?.();
      const id = P.pickVessel(ndc(e), cam.active, cam.mode === 'chart' ? app.chart : null);

      if (id && id !== 'tow' && e.ctrlKey) {
        const role = crewOf(this.g, id).role;
        this.select(
          crews(this.g)
            .filter((c) => c.role === role)
            .map((c) => c.id),
          e.shiftKey,
        );
      } else if (id && id !== 'tow') this.select([id], e.shiftKey);
      else if (!e.shiftKey) {
        // no vessel: a turbine (its SCADA card, its wake alone under the lens), or open water letting both go
        const t = cam.mode === 'chart' ? null : P.pickTurbine(ndc(e), cam.active);

        this.select([]);
        app.ui.view.selectedSite = t;
      }
    };

    cam.leftTool = (phase, e) => {
      if (survey?.(phase, e)) return true;

      if (phase === 'down') {
        if (!e.ctrlKey) return false; // (the camera takes it: a drag pans, a click is picked up below)
        from = { x: e.clientX, y: e.clientY };

        return true;
      }

      if (!from) return true;

      const box = {
        x0: Math.min(from.x, e.clientX),
        y0: Math.min(from.y, e.clientY),
        x1: Math.max(from.x, e.clientX),
        y1: Math.max(from.y, e.clientY),
      };

      this.marquee = box.x1 - box.x0 > 6 || box.y1 - box.y0 > 6 ? box : null;

      if (phase === 'move') return true;
      from = null;
      this.marquee = null;
      app.hud.get('siteMenu')?.close?.();

      // (a Ctrl+click: her whole class)
      if (box.x1 - box.x0 <= 6 && box.y1 - box.y0 <= 6) {
        clickSelect(e);

        return true;
      }

      const v = new THREE.Vector3(),
        inBox = crews(this.g)
          .filter((c) => inPlay(this.g, c))
          .filter((c) => {
            const a = vesselOf(this.g, c);
            v.set(a.pos.x, 10, a.pos.z).project(cam.active);

            if (v.z > 1) return false;

            const x = (v.x * 0.5 + 0.5) * innerWidth,
              y = (-v.y * 0.5 + 0.5) * innerHeight;

            return x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
          })
          .map((c) => c.id);

      this.select(inBox, e.shiftKey);

      return true;
    };

    // a plain left click (the camera took the press, to pan, and it didn't move): Fleet's selection, not input.ts's
    canvas.addEventListener(
      'pointerup',
      (e) => {
        if (e.button !== 0 || !cam.wasClick()) return;
        e.preventDefault();
        clickSelect(e);
      },
      { capture: true, signal: this.app.life.signal },
    );

    // the right button, with vessels selected: a site's job for them, or hold on the open sea (before input.ts's menu;
    // marked handled, not stopped, so the camera still ends its press)
    canvas.addEventListener(
      'pointerup',
      (e) => {
        if (e.button !== 2 || !cam.wasClick() || !this.selection.length) return;
        e.preventDefault();
        const s = P.pickSite(ndc(e), cam.active);

        if (s) {
          this.orderSite(s.id, e.shiftKey);

          return;
        }

        const p = cam.groundAt(e.clientX, e.clientY);

        if (p) this.moveTo(p.x, p.z);
      },
      { capture: true, signal: this.app.life.signal },
    );

    // the keys: control groups on the digits, the command card's letters; before the key map and the camera's WASD
    addEventListener(
      'keydown',
      (e) => {
        if (e.target instanceof Element && e.target.closest('input,select,textarea')) return;

        const k = e.key.toLowerCase(),
          digit = /^Digit([1-9])$/.exec(e.code)?.[1];

        const take = () => {
          e.preventDefault();
          e.stopImmediatePropagation();
        };

        if (digit) {
          take();
          this.group(digit, e.ctrlKey || e.metaKey ? 'set' : e.shiftKey ? 'add' : 'recall');

          return;
        }

        if (e.ctrlKey || e.metaKey || e.altKey) return;

        if (k === ',') {
          take();
          this.jump();

          return;
        }

        if (k === '.') {
          take();
          this.nextWaiting();

          return;
        }

        const action = lookup(FLEET_KEYS, k),
          storm = action === 'stormIn' || action === 'stormRide';

        if (action && !e.shiftKey && (!storm || books(this.g).stormCall)) {
          take();

          if (!e.repeat) this.act(action);

          return;
        }

        if (['q', 'e', 'w', 'a', 's', 'd'].includes(k)) take(); // (not the camera's here)
      },
      { capture: true, signal: this.app.life.signal },
    );
  }
}

const LABELS = {
  go: 'GO',
  wait: 'Waiting',
  hold: 'Holding',
  port: 'In to port',
  release: 'Back to work',
  auto: 'Auto',
  stormIn: 'In for the storm',
  stormRide: 'Riding it out',
} satisfies Record<FleetAction, string>;
