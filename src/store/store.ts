/** Application state. Everything in `Persisted` survives a restart (see `persistence.ts`). */
import { create } from "zustand";
import { today } from "@/lib/dates";
import { DEFAULT_PREFS, type PrefsDoc } from "@/model/prefs";
import type { Account, Task, TaskList } from "@/model/types";
import type { Op } from "./outbox";

export interface Persisted {
  /** null = signed out. */
  account: Account | null;
  /** `local` keeps everything on this device, `microsoft` syncs with Graph. */
  mode: "local" | "microsoft";
  lists: TaskList[];
  tasks: Record<string, Task>;
  doc: PrefsDoc;
  queue: Op[];
  /** List id -> delta link of the last sync. */
  cursors: Record<string, string>;
}

export interface State extends Persisted {
  sync: "idle" | "syncing" | "offline" | "error" | "signedOut";
  /** Current day; changes at midnight so that views update. */
  today: string;
  /** Temporary id -> server id, for routes and selections that still use the old one. */
  aliases: Record<string, string>;
}

export const EMPTY: Persisted = {
  account: null,
  mode: "local",
  lists: [],
  tasks: {},
  doc: { prefs: DEFAULT_PREFS, stamps: {} },
  queue: [],
  cursors: {},
};

export const useStore = create<State>()(() => ({
  ...EMPTY,
  sync: "idle",
  today: today(),
  aliases: {},
}));

export const usePrefs = () => useStore((s) => s.doc.prefs);

/** Follows a temporary id to the id the server assigned. */
export const resolveId = (id: string): string =>
  useStore.getState().aliases[id] ?? id;
