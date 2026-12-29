/**
 * Preferences Microsoft Graph has no field for: My Day, list groups, list
 * themes, manual order and app settings.
 *
 * They form a two-level map (`section -> key -> value`) and every entry has a
 * timestamp. Two devices merge entry by entry, the newer one wins. The whole
 * document is stored as one open extension in the user's own mailbox.
 */
import type { DayKey, SmartView, SortKey } from "./types";

export interface Group {
  id: string;
  name: string;
  /** Short keys (see `shortKey`) of the lists in this group. */
  lists: string[];
  collapsed?: boolean;
}

export interface ViewPrefs {
  theme?: string;
  sort?: SortKey;
  /** Reverses the natural direction of `sort`. */
  reverse?: boolean;
  hideCompleted?: boolean;
}

export interface AppPrefs {
  groups: Group[];
  /** Sidebar order; short list keys and group ids mixed. */
  listOrder: string[];
  addOnTop: boolean;
  starredToTop: boolean;
  confirmDelete: boolean;
  dueInMyDay: boolean;
  smartDates: boolean;
  hiddenViews: SmartView[];
}

export interface Prefs {
  /** Short task key -> day it was added for. */
  myDay: Record<string, DayKey>;
  /** Short list key or smart view -> display options. */
  views: Record<string, ViewPrefs>;
  /** Short list key or smart view -> short task keys in manual order. */
  order: Record<string, string[]>;
  app: AppPrefs;
}

export type Section = keyof Prefs;
/** `section/key` -> last change in ms. An entry with a stamp but no value was deleted. */
export type Stamps = Record<string, number>;
export interface PrefsDoc {
  prefs: Prefs;
  stamps: Stamps;
}

export const DEFAULT_PREFS: Prefs = {
  myDay: {},
  views: {},
  order: {},
  app: {
    groups: [],
    listOrder: [],
    addOnTop: true,
    starredToTop: true,
    confirmDelete: true,
    dueInMyDay: false,
    smartDates: true,
    hiddenViews: [],
  },
};

/** Settings added in newer versions get their default. */
export const withDefaults = ({ prefs, stamps }: PrefsDoc): PrefsDoc => ({
  stamps,
  prefs: {
    ...DEFAULT_PREFS,
    ...prefs,
    app: { ...DEFAULT_PREFS.app, ...prefs.app },
  },
});

const TOMBSTONE_TTL = 30 * 864e5;

/** Stable 53-bit hash (cyrb53) in base 36. Graph ids are ~150 characters, this keeps the document small. */
export function shortKey(id: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < id.length; i++) {
    const c = id.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a =
    Math.imul(a ^ (a >>> 16), 2246822507) ^
    Math.imul(b ^ (b >>> 13), 3266489909);
  b =
    Math.imul(b ^ (b >>> 16), 2246822507) ^
    Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Sets one entry; `undefined` deletes it. */
export function setPref(
  doc: PrefsDoc,
  section: Section,
  key: string,
  value: unknown,
  now = Date.now(),
): PrefsDoc {
  const entries = { ...doc.prefs[section] } as Record<string, unknown>;
  if (value === undefined) delete entries[key];
  else entries[key] = value;
  return {
    prefs: { ...doc.prefs, [section]: entries },
    stamps: { ...doc.stamps, [`${section}/${key}`]: now },
  };
}

/** Merges two documents entry by entry. `changed` tells whether `remote` lacks anything `local` has. */
export function mergePrefs(
  local: PrefsDoc,
  remote: PrefsDoc,
  now = Date.now(),
): { doc: PrefsDoc; changed: boolean } {
  let doc = local;
  let updated = false;
  let changed = false;
  for (const path of new Set([
    ...Object.keys(local.stamps),
    ...Object.keys(remote.stamps),
  ])) {
    const mine = local.stamps[path] ?? 0;
    const theirs = remote.stamps[path] ?? 0;
    const slash = path.indexOf("/");
    const section = path.slice(0, slash) as Section;
    const key = path.slice(slash + 1);
    if (!(section in DEFAULT_PREFS)) continue;
    if (theirs > mine) {
      updated = true;
      doc = setPref(
        doc,
        section,
        key,
        (remote.prefs[section] as Record<string, unknown> | undefined)?.[key],
        theirs,
      );
    } else if (mine > theirs) {
      changed = true;
    }
  }
  return { doc: updated ? prune(doc, now) : local, changed };
}

/** Drops deletion markers that every device has seen by now. */
function prune(doc: PrefsDoc, now: number): PrefsDoc {
  const stamps: Stamps = {};
  for (const [path, stamp] of Object.entries(doc.stamps)) {
    const slash = path.indexOf("/");
    const section = doc.prefs[path.slice(0, slash) as Section] as Record<
      string,
      unknown
    >;
    if (path.slice(slash + 1) in section || now - stamp < TOMBSTONE_TTL)
      stamps[path] = stamp;
  }
  return { prefs: doc.prefs, stamps };
}

/** Rewrites every reference to `from` after the server assigned the real id. */
export function renameKey(
  doc: PrefsDoc,
  fromId: string,
  toId: string,
): PrefsDoc {
  const from = shortKey(fromId);
  const to = shortKey(toId);
  const swap = (keys: string[]) =>
    keys.includes(from) ? keys.map((k) => (k === from ? to : k)) : keys;
  let next = doc;
  for (const section of ["myDay", "views", "order"] as const) {
    const value = next.prefs[section][from];
    if (value !== undefined)
      next = setPref(
        setPref(next, section, to, value),
        section,
        from,
        undefined,
      );
  }
  for (const [key, keys] of Object.entries(next.prefs.order)) {
    if (swap(keys) !== keys) next = setPref(next, "order", key, swap(keys));
  }
  const { listOrder, groups } = next.prefs.app;
  if (listOrder.includes(from))
    next = setPref(next, "app", "listOrder", swap(listOrder));
  if (groups.some((g) => g.lists.includes(from))) {
    next = setPref(
      next,
      "app",
      "groups",
      groups.map((g) => ({ ...g, lists: swap(g.lists) })),
    );
  }
  return next;
}
