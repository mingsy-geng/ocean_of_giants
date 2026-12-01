// Plans as data (docs/architecture.md section 9, item 6): a role whose plan is a list of steps in the
// fleet's table (`roles.<id>.plan`), not code. She works through them in turn and starts again; each time she plans,
// she reads them afresh, so an edit (the plans editor's) takes effect at her next step. A role's code, where it has
// some, comes first.
import type { Crew } from '../components';
import type { RoleDef, SimContext } from '../context';
import type { PlanStep } from '../schemas';
import type { StepSpec } from './spec';
import { sailStep, workStep } from './steps';

/** A plan's step as the job engine runs it. */
function specOf(ctx: SimContext, crew: Crew, s: PlanStep): StepSpec {
  if ('sail' in s) return sailStep(ctx, crew, s.sail === 'quay' ? ctx.map.quay : s.sail, s.label);

  return workStep(s.work, s.label, s.hours, s.act, s.limit ?? null, s.type ? { type: s.type } : {});
}

/** The role a crew plans by: its code's, else its data plan's (null: none). */
export function roleOf(ctx: SimContext, role: string): RoleDef | null {
  const coded = ctx.reg.roles.get(role);

  if (coded) return coded;
  const steps = ctx.content.fleet.roles[role]?.plan;

  if (!steps?.length) return null;

  return {
    id: role,
    // (the next step after the one she did last; round again at the end)
    plan(c, crew) {
      const all = c.content.fleet.roles[role]?.plan ?? [];

      if (!all.length) return null;

      const i = (crew.planAt ?? -1) + 1,
        at = i % all.length,
        s = all[at];

      crew.planAt = at;

      return s ? [specOf(c, crew, s)] : null;
    },
  };
}
