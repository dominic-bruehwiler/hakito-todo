/** App start, sign-in, sign-out and the lock that keeps a single tab in charge. */
import { completeSignIn, signOut as authSignOut } from "@/auth";
import { getAccount } from "@/graph/api";
import { today } from "@/lib/dates";
import { t } from "@/lib/i18n";
import type { Account, TaskList } from "@/model/types";
import { addTask } from "./actions";
import { detach, flush, load, protectStorage, wipe } from "./persistence";
import { EMPTY, useStore } from "./store";
import { startSync } from "./sync";

let stopSync: (() => void) | undefined;

/** Loads local data and finishes a pending sign-in. The UI renders right afterwards. */
export async function boot(): Promise<void> {
  await load();
  if (useStore.getState().account) void protectStorage();
  window.addEventListener("pagehide", () => void flush());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flush();
  });
  const updateDay = () => {
    if (useStore.getState().today !== today())
      useStore.setState({ today: today() });
  };
  setInterval(updateDay, 30_000);
  document.addEventListener("visibilitychange", updateDay);

  if (await completeSignIn()) await openAccount();
  else if (
    useStore.getState().mode === "microsoft" &&
    useStore.getState().account
  )
    stopSync = startSync();
}

/** Called with a valid session: loads the profile and starts syncing. */
export async function openAccount(): Promise<void> {
  const account = await getAccount();
  const current = useStore.getState().account;
  // Another account must never see or upload the previous one's data.
  if (current && current.id !== account.id)
    useStore.setState({ ...EMPTY, aliases: {} });
  stopSync?.();
  useStore.setState({ account, mode: "microsoft", sync: "idle" });
  // Unsent changes exist only on this device.
  void protectStorage();
  stopSync = startSync();
}

export const localAccount = (): Account => ({
  id: "local",
  name: t("localAccount"),
  email: "",
});

/** Starts without an account; everything stays in IndexedDB. */
export function openLocal(): void {
  const list: TaskList = {
    id: "local-tasks",
    name: t("tasks"),
    kind: "default",
    shared: false,
    owner: true,
  };
  useStore.setState({
    ...EMPTY,
    mode: "local",
    account: localAccount(),
    lists: [list],
    sync: "idle",
  });
  addTask({ title: t("welcome2"), myDay: true });
  addTask({ title: t("welcome1"), myDay: true });
  // This device holds the only copy of the data.
  void protectStorage();
}

export async function signOut(): Promise<void> {
  stopSync?.();
  stopSync = undefined;
  if (useStore.getState().mode === "microsoft") await authSignOut();
  useStore.setState({ ...EMPTY, aliases: {}, sync: "idle" });
  await wipe();
}

/**
 * Two tabs would send the same outbox twice, so only the tab holding the lock
 * runs. `onLost` fires when another tab takes over.
 */
export function acquireTab(
  takeOver: boolean,
  onLost: () => void,
): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(true);
  const channel = new BroadcastChannel("hakito.tab");
  if (takeOver) channel.postMessage("release");
  return new Promise((resolve) => {
    void navigator.locks.request(
      "hakito",
      takeOver ? {} : { ifAvailable: true },
      async (lock) => {
        resolve(lock !== null);
        if (!lock) return channel.close();
        await new Promise<void>((release) => {
          channel.onmessage = () => release();
        });
        stopSync?.();
        await detach();
        channel.close();
        onLost();
      },
    );
  });
}
