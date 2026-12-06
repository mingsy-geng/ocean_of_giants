// The protocol's direct calls (docs/architecture.md section 10.1): the store's data, the content, the
// editor's history, the sim's systems and the packs' assets. Each write is a logged command, so a replay makes it again.
// Added by addCalls (calls.ts); split from it to keep calls.ts under 600 lines.
import { Type } from '@sinclair/typebox';
import { isString, lookup, objectOf, plain, textOf, valueAt, type Json } from '../kernel';
import type { Game } from '../game/owf/session/game';
import { mapIssues } from '../libs/maritime/map-check';
import { PatchOpSchema } from '../game/owf/session/commands';
import { NoArgs, type CallMaker, type EngineHost } from './protocol';
import { need, str } from './support';
import { gameOf, type World } from './world';

/** A map's warnings now (`maps/<id>`; none for another target): what makes no sense on it but stands (a berth on
 *  land, the harbour off the shore), as the designer's editor shows them. An error would have refused the edit. */
function mapWarnings(w: World, target: string): { path: string; message: string }[] {
  const id = target.startsWith('maps/') ? target.slice('maps/'.length) : null,
    def = id === null ? undefined : lookup(w.content().maps, id);

  return def ? mapIssues(def).flatMap((i) => (i.level === 'warn' ? [{ path: i.path, message: i.message }] : [])) : [];
}

/** What an edit of the fleet does not reach at once (its `ok` said nothing of it): the roster, read as a game
 *  starts, and a role's data plan where the role's code plans (its code comes first). */
function fleetNotes(g: Game, key: string, ops: Json): string[] {
  if (key !== 'fleet' || !Array.isArray(ops)) return [];

  const out = new Set<string>();

  for (const op of ops) {
    const path = textOf(objectOf(op).path),
      role = /^\/roles\/([^/]+)(?:\/plan(?:\/.*)?)?$/.exec(path)?.[1];

    if (path.startsWith('/roster'))
      out.add('the roster is read as a game starts: the vessels in play keep theirs (session.new for a game with it)');

    if (role && g.reg.roles.has(role))
      out.add(`role '${role}' plans by its code, which comes first: a data plan is for a role without one`);
  }

  return [...out];
}

export function addDirectCalls(host: EngineHost, w: World, call: CallMaker): void {
  const g3 = () => need(gameOf(w), 'no 3D world in this session (session.new a scenario, or hand over at FID)');

  host.add(
    // ---- direct: state, content, editor, systems, assets ----
    call(
      'state.patch',
      'direct',
      "Write the store's data: a JSON Patch on /entities/<id>/<component>/... or /resources/<name>/... (add or remove /entities/<id> spawns or despawns), checked against the schemas; logged as a command.",
      Type.Object({ ops: Type.Array(PatchOpSchema) }),
      (a, cx) => plain(g3().dispatchJson('state.patch', { ops: objectOf(a).ops ?? [], by: cx.by })),
    ),
    call(
      'content.patch',
      'direct',
      "Edit a content key (a JSON Patch within it), checked against its schema; logged; the world follows, but for what is read as a game starts (the fleet's roster): the result's `notes` say what the edit does not reach at once. Not in the editor's history, so it has no undo: editor.apply makes the same edit with an inverse, undone by editor.undo.",
      Type.Object({ key: Type.String(), ops: Type.Array(PatchOpSchema) }),
      (a, cx) => {
        const o = objectOf(a),
          g = g3(),
          r = plain(g.dispatchJson('content.patch', { key: o.key ?? '', ops: o.ops ?? [], by: cx.by })),
          notes = valueAt(r, '/ok') === true ? fleetNotes(g, textOf(o.key), o.ops ?? []) : [];

        return notes.length ? { ...objectOf(r), notes } : r;
      },
    ),
    call(
      'content.get',
      'observe',
      "Read the content as data: a key ('develop', 'rules', 'maps'...) and a JSON pointer within it.",
      Type.Object({ key: Type.String(), path: Type.Optional(Type.String()) }),
      (a) => {
        const o = objectOf(a),
          g = gameOf(w),
          key = textOf(o.key),
          v = g ? g.revisions.get(key) : valueAt(plain(w.content()), `/${key}`);

        return isString(o.path) ? (valueAt(v, o.path) ?? null) : (v ?? null);
      },
    ),
    call(
      'content.revisions',
      'direct',
      "The content's revisions: what changed, by key and path, and who changed it.",
      NoArgs,
      () => plain(g3().revisions.history),
    ),
    call(
      'editor.apply',
      'direct',
      "An editor's edit ({ target: 'maps/north-sea-east', ops, label }): in the designer's history (marked as yours), undone like theirs. Checked against the target's schema; a map's edit that makes an error (what the sim cannot sail or build) is refused, and its result has the map's `warnings` (what stands but makes no sense: a berth on land, the harbour off the shore).",
      Type.Object({ target: Type.String(), ops: Type.Array(PatchOpSchema), label: Type.Optional(Type.String()) }),
      (a, cx) => {
        const o = objectOf(a),
          h = need(w.history(), 'no editor history: start a 3D session'),
          ops = Array.isArray(o.ops) ? o.ops : [];

        // SAFETY: the arguments passed the call's schema, whose ops are PatchOpSchema
        const r = h.edit({ target: textOf(o.target), ops: ops as never, label: str(o.label) ?? 'an edit', by: cx.by });

        // (a map's warnings: what the edit lets stand but the designer's editor would flag, a berth on land)
        return plain(r.ok ? { ...r, warnings: mapWarnings(w, textOf(o.target)) } : r);
      },
    ),
    call('editor.undo', 'direct', 'Undo the last edit in the history.', NoArgs, () =>
      plain(need(w.history(), 'no editor history').undo()),
    ),
    call('editor.redo', 'direct', 'Redo the last undone edit.', NoArgs, () =>
      plain(need(w.history(), 'no editor history').redo()),
    ),
    call('editor.history', 'direct', 'The edit history: each edit, who made it, done or undone.', NoArgs, () =>
      plain(need(w.history(), 'no editor history').lines()),
    ),
    call('systems.list', 'direct', "The sim's systems in their order, each on or off.", NoArgs, () => {
      const g = g3();

      return plain(g.schedule.list().map((s) => ({ id: s.id, on: !g.schedule.off.has(s.id) })));
    }),
    call(
      'systems.set',
      'direct',
      'Switch a system on or off (logged).',
      Type.Object({ id: Type.String(), on: Type.Boolean() }),
      (a) => plain(g3().dispatchJson('systems.set', a)),
    ),
    call('assets.list', 'direct', 'The assets the packs bring, by kind and key.', NoArgs, () =>
      plain(w.content().assets),
    ),
  );
}
