// What a crew is doing, in the board's words: a chip (CALL, WORK, WAIT, STBY),
// a line, her progress and the step left. The board, the tags, the chart panel and the tooltips share it.
import {
  JACKUP,
  allCables,
  limitOf,
  needsGo,
  operating,
  sailHours,
  sequenceConfidence,
  site,
  vesselOf,
  whyNot,
  within,
  wx,
} from '../queries';
import type { Crew } from '../../../libs/maritime/components';
import type { SimContext } from '../../../libs/maritime/context';
import { hrs } from '../../../present/ui/dom';
import { lookup, lower } from '../../../kernel';

export type Chip = 'call' | 'work' | 'wait' | 'stby';

export interface CrewStatus {
  chip: Chip;
  act: string;
  left: string;
  prog: number | null;
}

/** Her vessel's name. */
export const nameOf = (g: SimContext, c: Crew | string): string => vesselOf(g, c).name;

/** Her role, in words (Heron chartered as the O&M jack-up, operating). */
export const roleOf = (g: SimContext, c: Crew): string =>
  operating(g) && c.id === JACKUP ? 'O&M jack-up' : (g.content.fleet.roles[c.role]?.label ?? c.role);

const TASK = {
  wtiv: 'turbine',
  fiv: 'pile',
  tpj: 'TP',
  fpv: 'rock',
  sov: 'commission',
  clv: 'lay',
  tsv: 'bury',
  eclv: 'export cable',
  crew: 'landfall',
} satisfies Record<string, string>;

/** Her task, in a few words: 'turbine 2,−1', 'export cable to the RCS'. */
export function taskName(g: SimContext, c: Crew): string {
  const t = c.task,
    s = t?.site ? site(g, t.site) : undefined;

  const kind =
    c.role === 'sscv'
      ? t?.site === 'oss' || t?.site === 'rcs'
        ? 'substation'
        : 'jacket'
      : (lookup(TASK, c.role) ?? '');

  if (s) return `${kind} ${s.name}`;

  if (t?.cable) {
    const cb = allCables(g).find((x) => x.id === t.cable);

    if (cb?.export) return `export cable ${cb.id === 'export1' ? 'to the RCS' : 'to the OSS'}`;
    const child = cb?.child ? site(g, cb.child) : undefined;

    return `${kind} ${child?.name ?? ''}`;
  }

  return lower(c.plan[c.i]?.label ?? '');
}

export function crewStatus(g: SimContext, c: Crew): CrewStatus {
  const st = c.plan[c.i],
    a = vesselOf(g, c),
    w = wx(g);

  if (c.manual && needsGo(g, c)) {
    const conf = sequenceConfidence(g, c);

    return { chip: 'call', act: `CALL · ${taskName(g, c)} · ${Math.round(conf.p * 100)}%`, left: 'call', prog: null };
  }

  if (c.state === 'working' && st) {
    const eta = c.eta?.eta ?? 1,
      left =
        st.kind === 'sail'
          ? st.to
            ? sailHours(g, g.cls(a).speed, a.pos, st.to) / (a.speedK ?? 1)
            : null
          : st.kind === 'serve'
            ? null
            : (st.hours - c.progress) / Math.max(0.3, eta);

    const prog = st.kind === 'work' || st.kind === 'away' ? Math.min(1, c.progress / st.hours) : null;

    return { chip: 'work', act: lower(st.label), left: left == null ? '' : hrs(left), prog };
  }

  if (c.state === 'blocked')
    return { chip: 'wait', act: `${a.anchor ? '⚓ ' : ''}${c.why}`, left: st ? hrs(st.hours) : '', prog: null };

  if (c.state === 'ready' && st) {
    const lim = limitOf(g, c, st);

    if (lim && !within(lim, w))
      return { chip: 'wait', act: `waits on weather: ${whyNot(lim, w)}`, left: hrs(st.hours), prog: null };

    return { chip: 'wait', act: `ready: ${lower(st.label)}`, left: hrs(st.hours), prog: null };
  }

  const where = a.alongside ? `alongside ${a.alongside}` : a.anchor ? '⚓ at anchor' : 'on DP',
    why = c.why ?? '',
    // (a reason that already says where she is: "sheltering alongside until…" is not said twice)
    said = (a.alongside && why.includes('alongside')) || (a.anchor && why.includes('at anchor'));

  return { chip: 'stby', act: said ? why : `${where}${why ? ` · ${why}` : ''}`, left: '', prog: null };
}
