// The dev and test auto-pilot: answers your calls by a rule (GO when the call's confidence reaches goAt, else
// leaves it), leaves the storm call at its defaults, mobilises yours when suggested and accepts the risks.
import type { SimContext } from '../../../libs/maritime/context';
import { pending, sequenceConfidence } from '../../../libs/maritime/jobs/engine';
import { NOTICES } from '../../../libs/maritime/journal';
import { books } from '../construct/helpers';

/** onWait: a call left waiting (the app acknowledges it); allNotices: accept every notice's risk too (the
 * headless baselines), or answer only the mobilise suggestions (the in-game dev auto-pilot). */
export function autopilot(ctx: SimContext, goAt: number, onWait?: (crew: string) => void, allNotices = true): void {
  for (const crew of pending(ctx)) {
    if (sequenceConfidence(ctx, crew).p >= goAt) ctx.commands.dispatch('go', { crew: crew.id });
    else onWait?.(crew.id);
  }

  if (books(ctx).stormCall) ctx.commands.dispatch('answerStorm', {});

  for (const n of ctx.store.resource(NOTICES).filter((x) => x.actions && (allNotices || x.kind === 'mobilise')))
    ctx.commands.dispatch('answerNotice', { key: n.key, action: n.kind === 'mobilise' ? 'mobilise' : 'accept' });
}
