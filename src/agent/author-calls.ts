// The protocol's calls that put code into the game (the author level): mods loaded, reloaded and unloaded,
// a mod's own log, and a built script run once. The code is built in Node (`oog`'s module.* and script.run); these
// receive it. Added by addCalls (calls.ts).
import { Type } from '@sinclair/typebox';
import { TJson, isString, objectOf, plain, textOf } from '../kernel';
import { NoArgs, type CallMaker, type EngineHost } from './protocol';
import { COMPONENTS, need, str } from './support';
import type { World } from './world';
import { API_DOCS, CONTEXT_DOCS } from '../shell/mod-api';

import { experienceUrl } from '../platform/content';

export function addAuthorCalls(host: EngineHost, w: World, call: CallMaker): void {
  host.add(
    // ---- experiences and the director (a page) ----
    call(
      'experience.launch',
      'direct',
      "Run an experience on the page: { id } (public/data/experiences/<id>.json, or a mod's: <mod>:<id>) or { manifest }. A study runs headless instead: node tools/oog.ts study <id>.",
      Type.Object({ id: Type.Optional(Type.String()), manifest: Type.Optional(TJson) }),
      async (a) => {
        const o = objectOf(a),
          page = need(w.page, 'an experience runs on a page (the --browser or --attach target); a study: oog study');

        if (o.manifest !== undefined) return page.experience(o.manifest);
        const id = textOf(o.id ?? null);
        const r = await fetch(experienceUrl(id));

        if (!r.ok || (r.headers.get('content-type') ?? '').includes('text/html'))
          throw new Error(`no experience '${id}'`);

        return page.experience(await r.text());
      },
    ),
    call(
      'director.play',
      'play',
      "Play beats with the director (the experience schema's beats: a cut, a camera, lenses, a caption, seconds, a rate). It runs the game's clock itself while the beats play (at a beat's rate, the calls answered by the auto-pilot), whatever the page's own clock says; view.state's `director` says where it is.",
      Type.Object({ beats: Type.Array(TJson) }),
      (a) => need(w.page, 'the director needs a page').director(objectOf(a).beats ?? []),
    ),
    call(
      'director.stop',
      'play',
      'Stop the director: the view stays as its last beat left it (the lenses, the camera): ui.lens and ui.camera set them again.',
      NoArgs,
      () => need(w.page, 'the director needs a page').director(null),
    ),
    call(
      'inspect.api',
      'observe',
      "The Mod API a mod's code is handed: each member's call and what it does, and the contexts its hooks get (a sim plugin's, a panel's, an app hook's). The same as docs/reference/api.md.",
      NoArgs,
      () => plain({ api: API_DOCS, contexts: CONTEXT_DOCS, components: Object.keys(COMPONENTS) }),
    ),
    call('mods.list', 'observe', "The mods loaded in the session's game.", NoArgs, () =>
      need(w.mods, 'no mods here').list(),
    ),
    call(
      'mods.load',
      'author',
      "Load a mod into the game: a pack given whole ({ manifest, files, code }: `files` its data by path, each file's JSON parsed (an object, not its text); `code` the built code's text), or a folder's address ({ url }, a page). A mod already loaded is reloaded: its data and code swapped, the game keeping its state (unload it first for a fresh start). A mod loaded goes into the next session's game too (session.new, session.handover: their results name it).",
      Type.Object({
        manifest: Type.Optional(TJson),
        files: Type.Optional(Type.Record(Type.String(), TJson)),
        code: Type.Optional(Type.Union([Type.String(), Type.Null()])),
        url: Type.Optional(Type.String()),
      }),
      async (a) => {
        const o = objectOf(a),
          m = need(w.mods, 'no mods here');

        if (isString(o.url)) return need(m.fromUrl, 'a folder address needs a page')(o.url);

        return m.load({ manifest: o.manifest ?? {}, files: objectOf(o.files ?? {}), code: str(o.code) ?? null });
      },
    ),
    call(
      'mods.reload',
      'author',
      'Reload a mod from its files (a page; its code swapped, the game keeps its state).',
      Type.Object({ id: Type.String() }),
      async (a) => {
        const m = need(w.mods, 'no mods here');

        await need(
          m.reload,
          'reloading from files needs a page: here, load it again (mods.load, module.load: a load of a loaded mod reloads it)',
        )(textOf(objectOf(a).id));

        return true;
      },
    ),
    call(
      'mods.unload',
      'author',
      'Unload a mod: what it registered goes, the content as it was before it (one not loaded is refused).',
      Type.Object({ id: Type.String() }),
      (a) => {
        need(w.mods, 'no mods here').unload(textOf(objectOf(a).id));

        return true;
      },
    ),
    call(
      'mods.logs',
      'observe',
      "A mod's own log (what its code said with api.log).",
      Type.Object({ id: Type.String() }),
      (a) => plain(need(w.mods, 'no mods here').logs(textOf(objectOf(a).id))),
    ),
    call(
      'script.exec',
      'author',
      "Run a built script (an ES module's text: its default export is given { api, game, query, dispatch } and returns JSON). `oog`'s script.run builds it from TypeScript and logs its source.",
      Type.Object({ code: Type.String() }),
      async (a) => need(w.mods, 'no scripts here').exec(textOf(objectOf(a).code)),
    ),
  );
}
