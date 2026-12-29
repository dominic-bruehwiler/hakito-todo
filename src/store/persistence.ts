/** Mirrors the persisted part of the store to IndexedDB, one entry per slice. */
import { clear, getMany, setMany } from "idb-keyval";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { withDefaults } from "@/model/prefs";
import { clearFiles } from "./attachments";
import { EMPTY, type Persisted, useStore } from "./store";

const KEYS = Object.keys(EMPTY) as (keyof Persisted)[];
const DELAY = 200;
const RETRY_DELAY = 5_000;
const ERROR_TOAST = "save-failed";

let saved: Partial<Persisted> = {};
let timer: ReturnType<typeof setTimeout> | undefined;
let unsubscribe: (() => void) | undefined;
let failed = false;

function clearError() {
  if (failed) toast.dismiss(ERROR_TOAST);
  failed = false;
}

export async function load(): Promise<void> {
  const values = await getMany(KEYS);
  const state: Partial<Persisted> = {};
  KEYS.forEach((key, i) => {
    if (values[i] !== undefined) Object.assign(state, { [key]: values[i] });
  });
  if (state.doc) state.doc = withDefaults(state.doc);
  useStore.setState(state);
  saved = pick();
  unsubscribe = useStore.subscribe(() => {
    timer ??= setTimeout(flush, DELAY);
  });
}

const pick = (): Persisted => {
  const state = useStore.getState();
  return Object.fromEntries(
    KEYS.map((key) => [key, state[key]]),
  ) as unknown as Persisted;
};

/**
 * Writes changed slices now. Slices are immutable, so a reference check is enough.
 * Returns false if that failed; the slices then stay marked as unsaved and are retried.
 */
export async function flush(): Promise<boolean> {
  clearTimeout(timer);
  timer = undefined;
  const next = pick();
  const changed = KEYS.filter((key) => next[key] !== saved[key]);
  saved = next;
  if (!changed.length) return true;
  try {
    await setMany(changed.map((key) => [key, next[key]]));
  } catch (error) {
    console.error("Saving failed", error);
    failed = true;
    for (const key of changed) delete saved[key];
    toast.error(t("saveFailed"), {
      id: ERROR_TOAST,
      duration: Number.POSITIVE_INFINITY,
    });
    // After `detach` another tab owns the data and must not be overwritten.
    if (unsubscribe) timer ??= setTimeout(flush, RETRY_DELAY);
    return false;
  }
  clearError();
  return true;
}

/** Asks the browser not to evict our data when space runs low. It may refuse. */
export async function protectStorage(): Promise<void> {
  try {
    await navigator.storage?.persist?.();
  } catch (error) {
    console.warn("Storage is not protected", error);
  }
}

/** Saves a last time and stops writing, before another tab takes over. */
export async function detach(): Promise<void> {
  unsubscribe?.();
  unsubscribe = undefined;
  await flush();
}

export async function wipe(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  await Promise.all([clear(), clearFiles()]);
  saved = {};
  clearError();
}
