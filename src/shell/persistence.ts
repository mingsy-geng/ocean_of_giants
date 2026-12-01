// Where saves live (slots, behind a storage interface): the browser's local storage holds an autosave, a
// quick save and three slots; session storage hands a save over to the next page load (loading reloads the page and
// builds the world fresh); the settings that outlive a game (the autosave switch, volumes) sit beside them. Any
// key-value store will do: the desktop shell or tests give their own.
import { toJSON, type CommandResult } from '../kernel';
import type { SaveSummary } from '../game/owf/session/save';
import { parseAnySave, type AnySave, type AnySaveRead } from '../game/owf/session/session-save';

export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/** A key-value store over a Web Storage (local or session); storage that is unavailable reads as empty. */
export function webStorage(which: () => Storage): KeyValueStore {
  return {
    get: (k) => {
      try {
        return which().getItem(k);
      } catch {
        return null;
      }
    },
    set: (k, v) => which().setItem(k, v),
    remove: (k) => {
      try {
        which().removeItem(k);
      } catch {
        /* storage unavailable */
      }
    },
  };
}

/** An in-memory store (tests, or a browser that refuses storage). */
export function memoryStorage(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();

  return {
    data,
    get: (k) => data.get(k) ?? null,
    set: (k, v) => void data.set(k, v),
    remove: (k) => void data.delete(k),
  };
}

export const PREFIX = 'oceanofgiants-p08';

export interface SlotInfo extends SaveSummary {
  savedAt: string;
  rings: number;
  seed: number;
  bytes: number;
  v: number;
}

export class SaveSlots {
  constructor(
    private readonly kv: KeyValueStore,
    private readonly prefix = PREFIX,
  ) {}

  private key(slot: string): string {
    return `${this.prefix}-save-${slot}`;
  }

  write(slot: string, save: AnySave): CommandResult {
    try {
      this.kv.set(this.key(slot), toJSON(save));

      return { ok: true };
    } catch (e) {
      const full = e instanceof Error && e.name === 'QuotaExceededError'; // a DOMException in the browser

      return { ok: false, why: full ? 'the browser’s storage is full' : e instanceof Error ? e.message : String(e) };
    }
  }

  /** The save in a slot (or why it can't be loaded), or null if the slot is empty. */
  read(slot: string): AnySaveRead | null {
    const t = this.kv.get(this.key(slot));

    return t ? parseAnySave(t) : null;
  }

  info(slot: string): SlotInfo | null {
    const t = this.kv.get(this.key(slot));

    if (!t) return null;

    const r = parseAnySave(t);

    if (!r.ok) return null;

    const s = r.save,
      sum = s.summary;

    return sum ? { ...sum, savedAt: s.savedAt, rings: s.rings ?? 3, seed: s.seed, bytes: t.length, v: s.v } : null;
  }

  remove(slot: string): void {
    this.kv.remove(this.key(slot));
  }

  /** Hand a save to the next page load (session storage). */
  stage(save: AnySave): boolean {
    try {
      this.kv.set(`${this.prefix}-load`, toJSON(save));

      return true;
    } catch {
      return false;
    }
  }

  /** The save handed over, left for the game to take (main.ts reads its farm first). */
  peek(): AnySave | null {
    const t = this.kv.get(`${this.prefix}-load`),
      r = t ? parseAnySave(t) : null;

    return r?.ok ? r.save : null;
  }

  /** The save handed over, taken (once). */
  staged(): AnySave | null {
    const t = this.kv.get(`${this.prefix}-load`);
    this.kv.remove(`${this.prefix}-load`);

    const r = t ? parseAnySave(t) : null;

    return r?.ok ? r.save : null;
  }
}

/** Small settings that outlive a game. */
export class Settings {
  constructor(
    private readonly kv: KeyValueStore,
    private readonly prefix = PREFIX,
  ) {}
  get(name: string): string | null {
    return this.kv.get(`${this.prefix}-${name}`);
  }
  set(name: string, value: string): void {
    try {
      this.kv.set(`${this.prefix}-${name}`, value);
    } catch {
      /* storage unavailable */
    }
  }
}

/** A file to save, from its text (a JSON download). */
export function downloadText(name: string, text: string): void {
  const a = document.createElement('a');

  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** A save file the player picks: its text to `read`, or why not to `fail` (nothing picked: neither). */
export async function pickSave(read: (text: string) => void, fail: (why: string) => void): Promise<void> {
  try {
    const text = await pickText();

    if (text !== null) read(text);
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
}

/** A JSON file the player picks, as text (null: none picked). */
export function pickText(): Promise<string | null> {
  return new Promise((ok, fail) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.onchange = () => {
      const f = inp.files?.[0];

      if (f) f.text().then(ok, fail);
      else ok(null);
    };

    inp.click();
  });
}
