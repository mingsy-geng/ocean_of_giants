// The inspector (docs/architecture.md section 9): a form for any content node, from its schema. Numbers,
// text, switches, choices (a union of literals), nested objects, arrays and tuples, tables by key; anything the
// schema leaves open (plain JSON) as JSON text. A change is a JSON Patch op at the node's path, made through the
// history like every edit. A section's contents are drawn only while it is open, so the rules' big tables stay cheap.
import { Kind, KindGuard, OptionalKind, type TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { fromJSON, isJsonObject, isString, textOf, toJSON, type Json } from '../kernel';
import type { PatchOp } from '../platform/content';
import { html, icon, nothing, type View } from '../present/ui/kit';

const kindOf = (s: TSchema): string => s[Kind];

const optional = (s: TSchema): boolean => s[OptionalKind] === 'Optional';

/** A JSON pointer's segment, escaped. */
const seg = (k: string | number): string => String(k).replace(/~/g, '~0').replace(/\//g, '~1');

/** A schema's member for a value: the first a union's members accept, or the schema itself. */
function member(s: TSchema, v: Json | undefined): TSchema {
  if (!KindGuard.IsUnion(s)) return s;

  return s.anyOf.find((m) => Value.Check(m, v)) ?? s.anyOf[0] ?? s;
}

/** A record's value schema (its one pattern's). */
const recordItem = (s: TSchema): TSchema | undefined =>
  KindGuard.IsRecord(s) ? Object.values(s.patternProperties)[0] : undefined;

/** The schema at a path within `root` (for a value at that path), or undefined. */
export function schemaAt(root: TSchema, value: Json | undefined, path: string): TSchema | undefined {
  let s: TSchema | undefined = root,
    v = value;

  for (const raw of path.split('/').slice(1)) {
    const k = raw.replace(/~1/g, '/').replace(/~0/g, '~');

    if (!s) return undefined;
    const m = member(s, v);

    if (KindGuard.IsObject(m)) s = Object.entries(m.properties).find(([p]) => p === k)?.[1];
    else if (KindGuard.IsArray(m)) s = m.items;
    else if (KindGuard.IsTuple(m)) s = m.items?.[Number(k)];
    else if (KindGuard.IsRecord(m)) s = recordItem(m);
    else return undefined;

    v = Array.isArray(v) ? v[Number(k)] : isJsonObject(v) ? v[k] : undefined;
  }

  return s;
}

/** An item's name in a list (its id or name, else its place). */
const itemName = (v: Json, i: number): string =>
  isJsonObject(v) && isString(v.id) ? v.id : isJsonObject(v) && isString(v.name) ? v.name : `${i + 1}`;

/** A number typed in a field: none if it is empty or not a number. */
function typed(e: Event): number | null {
  const t = e.target instanceof HTMLInputElement ? e.target.value.trim() : '',
    n = Number(t);

  return t !== '' && Number.isFinite(n) ? n : null;
}

/** A field put back to the value it shows (what was typed in it was empty, or refused: drawn again, it would keep
 *  the typing, its value being the same as it was drawn with). */
function putBack(e: Event, value: Json | undefined): void {
  if (e.target instanceof HTMLInputElement)
    if (e.target.type === 'checkbox') e.target.checked = value === true;
    else e.target.value = textOf(value);
}

export class Inspector {
  /** The sections open, by path. */
  private open = new Set<string>(['']);

  /** The target the form being drawn edits (its handlers keep it). */
  private cur = '';

  constructor(
    /** Make an edit on a target (ops within it); returns why not, or null. */
    private readonly editOn: (target: string, ops: PatchOp[], label: string) => string | null,
    /** Redraw (a section opened or closed). */
    private readonly redraw: () => void,
  ) {}

  /** Open the sections down to `path` (an item picked on the map or in the outliner). */
  reveal(path: string): void {
    const parts = path.split('/').slice(1);

    for (let i = 0; i <= parts.length; i++) this.open.add(i ? `/${parts.slice(0, i).join('/')}` : '');
  }

  /** The form for `value` (the node at `path` within the target, whose schema is `schema`). */
  view(target: string, schema: TSchema | undefined, value: Json | undefined, path: string, name: string): View {
    if (!schema) return html`<small>No schema for this item.</small>`;
    this.cur = target;

    return this.node(schema, value, path, name);
  }

  /** An edit maker for the form being drawn (its target kept). */
  private editor(): (ops: PatchOp[], label: string) => string | null {
    const t = this.cur;

    return (ops, label) => this.editOn(t, ops, label);
  }

  /** Set a value: whether it was (refused, the window is drawn again with its note). */
  private setter(): (path: string, name: string, value: Json) => boolean {
    const edit = this.editor();

    return (path, name, value) => {
      if (!edit([{ op: 'replace', path, value }], `set ${name}`)) return true;
      this.redraw();

      return false;
    };
  }

  private node(schema: TSchema, value: Json | undefined, path: string, name: string): View {
    const s = member(schema, value),
      kind = kindOf(s),
      title = isString(s.description) ? s.description : '',
      edit = this.editor(),
      set = this.setter();

    if (value === undefined)
      return html`<div class="ed-row" title=${title}>
        <span class="ed-k">${name}</span>
        <button
          class="ed-add"
          @click=${() => edit([{ op: 'add', path, value: fromJSON(toJSON(Value.Create(s))) }], `add ${name}`)}
        >
          + add
        </button>
      </div>`;

    if (kind === 'Number' || kind === 'Integer')
      return html`<label class="ed-row" title=${title}>
        <span class="ed-k">${name}</span>
        <input
          type="number"
          step=${kind === 'Integer' ? '1' : 'any'}
          .value=${textOf(value)}
          @change=${(e: Event) => {
            const n = typed(e);

            if (n === null || !set(path, name, n)) putBack(e, value);
          }}
        />
      </label>`;

    if (kind === 'String')
      return html`<label class="ed-row" title=${title}>
        <span class="ed-k">${name}</span>
        <input
          .value=${textOf(value)}
          @change=${(e: Event) => {
            if (e.target instanceof HTMLInputElement && !set(path, name, e.target.value)) putBack(e, value);
          }}
        />
      </label>`;

    if (kind === 'Boolean')
      return html`<label class="ed-row" title=${title}>
        <span class="ed-k">${name}</span>
        <input
          type="checkbox"
          .checked=${value === true}
          @change=${(e: Event) => {
            if (e.target instanceof HTMLInputElement && !set(path, name, e.target.checked)) putBack(e, value);
          }}
        />
      </label>`;

    if (kind === 'Literal') return html`<div class="ed-row"><span class="ed-k">${name}</span> ${textOf(value)}</div>`;

    // a choice: a union of literals
    if (KindGuard.IsUnion(schema)) {
      const members = schema.anyOf.flatMap((m) => (KindGuard.IsLiteral(m) ? [m] : []));

      if (members.length === schema.anyOf.length) {
        const choices = members.map((m) => toJSON(m.const));

        return html`<label class="ed-row" title=${title}>
          <span class="ed-k">${name}</span>
          <select
            @change=${(e: Event) => {
              if (e.target instanceof HTMLSelectElement && !set(path, name, fromJSON(e.target.value)))
                e.target.value = toJSON(value);
            }}
          >
            ${choices.map((c) => html`<option .value=${c} ?selected=${c === toJSON(value)}>${fromJSON(c)}</option>`)}
          </select>
        </label>`;
      }
    }

    if (KindGuard.IsTuple(s) && Array.isArray(value) && s.items) {
      const items = s.items;

      return html`<div class="ed-row" title=${title}>
        <span class="ed-k">${name}</span>
        <span class="ed-tuple">
          ${items.map((it, i) =>
            kindOf(it) === 'Number' || kindOf(it) === 'Integer'
              ? html`<input
                  type="number"
                  step="any"
                  .value=${textOf(value[i])}
                  @change=${(e: Event) => {
                    const n = typed(e);

                    if (n === null || !set(`${path}/${i}`, `${name} ${i + 1}`, n)) putBack(e, value[i]);
                  }}
                />`
              : html`<span>${toJSON(value[i])}</span>`,
          )}
        </span>
      </div>`;
    }

    if (kind === 'Object' || kind === 'Array' || kind === 'Record')
      return this.section(s, value, path, name, title, kind);

    // the rest (plain JSON): as JSON text
    return html`<label class="ed-row ed-json" title=${title}>
      <span class="ed-k">${name}</span>
      <textarea
        .value=${toJSON(value)}
        @change=${(e: Event) => {
          if (!(e.target instanceof HTMLTextAreaElement)) return;

          try {
            set(path, name, fromJSON(e.target.value));
          } catch {
            this.redraw();
          }
        }}
      ></textarea>
    </label>`;
  }

  /** A table by key: its entries, each to take away, and a new one by its key. */
  private record(item: TSchema, value: { [k: string]: Json }, path: string, name: string): View {
    const edit = this.editor();

    const add = (e: Event): void => {
      const field = e.target instanceof Element ? e.target.closest('.ed-row')?.querySelector('input') : null,
        k = field?.value.trim() ?? '';

      if (!k || k in value) return;
      edit(
        [{ op: 'add', path: `${path}/${seg(k)}`, value: fromJSON(toJSON(Value.Create(item))) }],
        `add ${k} to ${name}`,
      );
    };

    return html`${Object.entries(value).flatMap(([k, v]) =>
      k.startsWith('_')
        ? []
        : [
            html`<div class="ed-item">
                ${this.node(item, v, `${path}/${seg(k)}`, k)}
                <button
                  class="ed-del"
                  title="Remove it"
                  @click=${() => edit([{ op: 'remove', path: `${path}/${seg(k)}` }], `remove ${name} ${k}`)}
                >
                  ×
                </button>
              </div>`,
          ],
    )}
      <div class="ed-row">
        <input
          placeholder="a new key"
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === 'Enter') add(e);
          }}
        />
        <button class="ed-add" @click=${add}>+ add</button>
      </div>`;
  }

  /** A nested object, a list or a table: a section, drawn while it is open. */
  private section(s: TSchema, value: Json, path: string, name: string, title: string, kind: string): View {
    const isOpen = this.open.has(path),
      edit = this.editor();

    const toggle = (e: Event): void => {
      e.preventDefault();

      if (isOpen) this.open.delete(path);
      else this.open.add(path);

      this.redraw();
    };

    let body: View = nothing;

    if (isOpen && KindGuard.IsObject(s) && isJsonObject(value)) {
      const props = s.properties;
      body = html`${Object.entries(props).map(([k, ps]) =>
        this.node(ps, value[k], `${path}/${seg(k)}`, k),
      )}${Object.entries(props).flatMap(([k, ps]) =>
        optional(ps) && value[k] !== undefined
          ? [
              html`<button
                class="ed-del"
                @click=${() => edit([{ op: 'remove', path: `${path}/${seg(k)}` }], `remove ${k}`)}
              >
                − ${k}
              </button>`,
            ]
          : [],
      )}`;
    } else if (isOpen && KindGuard.IsArray(s) && Array.isArray(value)) {
      const items = s.items;
      body = html`${value.map(
        (v, i) =>
          html`<div class="ed-item">
              ${this.node(items, v, `${path}/${i}`, itemName(v, i))}
              <button
                class="ed-del"
                title="Remove it"
                @click=${() => edit([{ op: 'remove', path: `${path}/${i}` }], `remove ${name} ${itemName(v, i)}`)}
              >
                ×
              </button>
            </div>`,
      )}
        <button
          class="ed-add"
          @click=${() => edit([{ op: 'add', path: `${path}/-`, value: fromJSON(toJSON(Value.Create(items))) }], `add to ${name}`)}
        >
          + add
        </button>`;
    } else if (isOpen && isJsonObject(value) && kind === 'Record') {
      const item = recordItem(s);
      body = item ? this.record(item, value, path, name) : nothing;
    }

    const size = Array.isArray(value) ? ` (${value.length})` : '';

    return html`<div class="ed-sec ${isOpen ? 'open' : ''}" title=${title}>
      <a class="ed-sum" href="#" @click=${toggle}>${icon(isOpen ? 'fold' : 'unfold')} ${name}${size}</a>
      ${isOpen ? html`<div class="ed-body">${body}</div>` : nothing}
    </div>`;
  }
}
