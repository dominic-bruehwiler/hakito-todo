/**
 * Sync engine for Microsoft accounts. A run sends the outbox in order and then
 * pulls changes with delta queries. Only one run is active at a time; triggers
 * during a run start one more afterwards.
 */
import { toast } from "sonner";
import * as api from "@/graph/api";
import { AuthError, GraphError } from "@/graph/client";
import { type GraphTask, stepFromGraph, taskFromGraph } from "@/graph/mapper";
import { t } from "@/lib/i18n";
import {
  DEFAULT_PREFS,
  mergePrefs,
  type PrefsDoc,
  renameKey,
} from "@/model/prefs";
import type { Task } from "@/model/types";
import {
  enqueue,
  type NewOp,
  type Op,
  pendingTaskIds,
  remapIds,
} from "./outbox";
import { type State, useStore } from "./store";

const PUSH_DELAY = 400;
const PULL_INTERVAL = 60_000;
const RETRY_DELAY = 15_000;
/** Graph allows four concurrent requests per mailbox. */
const CONCURRENCY = 4;

const { getState, setState } = useStore;

let sendingId: string | null = null;
let running: Promise<void> | null = null;
let again: "push" | "pull" | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let lastPull = 0;
/** Tasks whose remote changes were skipped because of unsent local ones. */
const stale = new Set<string>();
/** Lists that need a pull after the push, e.g. because the server creates the next occurrence. */
const dirtyLists = new Set<string>();

/** Applies a local change and queues the matching operations in one step. */
export function commit(update: Partial<State>, ...changes: NewOp[]) {
  const state = getState();
  if (state.mode === "local" || changes.length === 0) return setState(update);
  const queue = changes.reduce(
    (q, change) => enqueue(q, change, sendingId),
    state.queue,
  );
  setState({ ...update, queue });
  clearTimeout(timer);
  timer = setTimeout(() => sync("push"), PUSH_DELAY);
}

export function sync(kind: "push" | "pull" = "pull"): Promise<void> {
  const { mode, account } = getState();
  if (mode !== "microsoft" || !account) return Promise.resolve();
  if (running) {
    again = kind === "pull" || again === "pull" ? "pull" : "push";
    return running;
  }
  running = run(kind).finally(() => {
    running = null;
    const next = again;
    again = null;
    if (next && getState().sync === "idle") void sync(next);
  });
  return running;
}

async function run(kind: "push" | "pull") {
  clearTimeout(timer);
  setState({ sync: "syncing" });
  try {
    await push();
    if (kind === "pull") await pull();
    else await pullDirty();
    setState({ sync: "idle" });
  } catch (error) {
    if (error instanceof AuthError) return setState({ sync: "signedOut" });
    // `fetch` rejects with a TypeError when there is no connection.
    const offline = error instanceof TypeError || !navigator.onLine;
    if (!offline) console.error("Sync failed", error);
    setState({ sync: offline ? "offline" : "error" });
    timer = setTimeout(() => sync("pull"), RETRY_DELAY);
  }
}

/** Starts background syncing; returns a function that stops it. */
export function startSync(): () => void {
  const refresh = () => {
    if (document.visibilityState === "visible" && Date.now() - lastPull > 5_000)
      void sync();
  };
  const online = () => void sync();
  const interval = setInterval(refresh, PULL_INTERVAL);
  window.addEventListener("online", online);
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  void sync();
  return () => {
    clearInterval(interval);
    clearTimeout(timer);
    window.removeEventListener("online", online);
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}

// Push ----------------------------------------------------------------------

async function push() {
  for (let op = getState().queue[0]; op; op = getState().queue[0]) {
    sendingId = op.id;
    try {
      await send(op);
    } catch (error) {
      if (!(error instanceof GraphError) || error.transient) throw error;
      recover(op, error);
    } finally {
      sendingId = null;
    }
    const sent = op.id;
    setState((s) => ({ queue: s.queue.filter((o) => o.id !== sent) }));
  }
}

/** The server refused a change for good: drop it and reload the server's version. */
function recover(op: Op, error: GraphError) {
  if (op.type === "prefs")
    return console.warn("Preferences were not stored", error);
  if (op.type.endsWith(".delete") && error.status === 404) return;
  toast.error(t("changeRejected", { message: error.message }));
  if ("listId" in op) {
    dirtyLists.add(op.listId);
    setState((s) => {
      const { [op.listId]: _, ...cursors } = s.cursors;
      return { cursors };
    });
  }
}

async function send(op: Op): Promise<void> {
  switch (op.type) {
    case "list.create": {
      const created = await api.createList(op.name);
      return adoptId(op.listId, created.id);
    }
    case "list.rename":
      await api.renameList(op.listId, op.name);
      return;
    case "list.delete":
      return api.deleteList(op.listId);
    case "task.create": {
      const created = await api.createTask(op.listId, op.patch);
      adoptId(op.taskId, created.id);
      return applyServerTask(created, op.listId);
    }
    case "task.patch": {
      const updated = await api.updateTask(op.listId, op.taskId, op.patch);
      if (op.patch.done && getState().tasks[op.taskId]?.recurrence)
        dirtyLists.add(op.listId);
      return applyServerTask(updated, op.listId);
    }
    case "task.delete":
      return api.deleteTask(op.listId, op.taskId);
    case "step.create": {
      const created = stepFromGraph(
        await api.createStep(op.listId, op.taskId, op.title, op.done),
      );
      setState((s) => ({
        tasks: patchTask(s.tasks, op.taskId, (task) => ({
          steps: task.steps.map((step) =>
            step.id === op.stepId ? { ...step, id: created.id } : step,
          ),
        })),
        queue: remapIds(s.queue, op.stepId, created.id),
      }));
      return;
    }
    case "step.patch":
      await api.updateStep(op.listId, op.taskId, op.stepId, op);
      return;
    case "step.delete":
      return api.deleteStep(op.listId, op.taskId, op.stepId);
    case "link.create":
      await api.createLink(op.listId, op.taskId, op.link);
      return;
    case "files.copy":
      return api.copyAttachments(
        { listId: op.fromListId, taskId: op.fromTaskId },
        op,
      );
    case "prefs":
      return syncPrefs(true);
  }
}

const patchTask = (
  tasks: Record<string, Task>,
  id: string,
  change: (task: Task) => Partial<Task>,
) => {
  const task = tasks[id];
  return task ? { ...tasks, [id]: { ...task, ...change(task) } } : tasks;
};

/** Swaps a temporary id for the server's id everywhere. */
function adoptId(from: string, to: string) {
  setState((s) => {
    const tasks: Record<string, Task> = {};
    for (const task of Object.values(s.tasks)) {
      const id = task.id === from ? to : task.id;
      const listId = task.listId === from ? to : task.listId;
      tasks[id] =
        id === task.id && listId === task.listId
          ? task
          : { ...task, id, listId };
    }
    return {
      tasks,
      lists: s.lists.map((list) =>
        list.id === from ? { ...list, id: to } : list,
      ),
      queue: remapIds(s.queue, from, to),
      doc: renameKey(s.doc, from, to),
      aliases: { ...s.aliases, [from]: to },
    };
  });
}

/** Takes over the server's answer to our own change, unless newer local changes are waiting. */
function applyServerTask(remote: GraphTask, listId: string) {
  setState((s) => {
    const others = s.queue.filter((op) => op.id !== sendingId);
    const local = s.tasks[remote.id];
    if (!local || pendingTaskIds(others).has(remote.id)) return s;
    return {
      tasks: { ...s.tasks, [remote.id]: taskFromGraph(remote, listId, local) },
    };
  });
}

// Pull ----------------------------------------------------------------------

async function pull() {
  lastPull = Date.now();
  const remote = await api.getLists();
  setState((s) => {
    const deleted = new Set(
      s.queue.flatMap((op) => (op.type === "list.delete" ? [op.listId] : [])),
    );
    const renamed = new Map(
      s.queue.flatMap((op) =>
        op.type === "list.rename" ? [[op.listId, op.name]] : [],
      ),
    );
    const unsent = new Set(
      s.queue.flatMap((op) => (op.type === "list.create" ? [op.listId] : [])),
    );
    const lists = [
      ...remote
        .filter((l) => !deleted.has(l.id))
        .map((l) => ({ ...l, name: renamed.get(l.id) ?? l.name })),
      ...s.lists.filter((l) => unsent.has(l.id)),
    ];
    const known = new Set(lists.map((l) => l.id));
    const tasks = Object.fromEntries(
      Object.entries(s.tasks).filter(([, task]) => known.has(task.listId)),
    );
    return {
      lists,
      tasks:
        Object.keys(tasks).length === Object.keys(s.tasks).length
          ? s.tasks
          : tasks,
      cursors: Object.fromEntries(
        Object.entries(s.cursors).filter(([id]) => known.has(id)),
      ),
    };
  });
  await Promise.all([pullTasks(remote.map((l) => l.id)), syncPrefs(false)]);
  dirtyLists.clear();
  await refreshStale();
}

async function pullDirty() {
  const known = new Set(getState().lists.map((l) => l.id));
  const ids = [...dirtyLists].filter((id) => known.has(id));
  dirtyLists.clear();
  await pullTasks(ids);
  await refreshStale();
}

async function pullTasks(listIds: string[]) {
  const waiting = [...listIds];
  const worker = async () => {
    for (let id = waiting.shift(); id; id = waiting.shift()) await pullList(id);
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}

async function pullList(listId: string) {
  let cursor = getState().cursors[listId];
  let result: Awaited<ReturnType<typeof api.getTaskChanges>>;
  try {
    result = await api.getTaskChanges(listId, cursor);
  } catch (error) {
    if (!(error instanceof GraphError) || error.transient) throw error;
    if (error.status === 404) return; // The list was deleted a moment ago.
    if (!cursor) throw error;
    // The delta token expired: start over with a full download.
    cursor = undefined;
    result = await api.getTaskChanges(listId);
  }
  const { items, deltaLink } = result;
  if (cursor && items.length === 0 && deltaLink === cursor) return;

  setState((s) => {
    const pending = pendingTaskIds(s.queue);
    const cursors = deltaLink
      ? { ...s.cursors, [listId]: deltaLink }
      : s.cursors;
    if (cursor && items.length === 0) return { cursors };
    const tasks = { ...s.tasks };
    if (!cursor) {
      const seen = new Set(items.map((item) => item.id));
      for (const task of Object.values(tasks)) {
        if (
          task.listId === listId &&
          !seen.has(task.id) &&
          !pending.has(task.id)
        )
          delete tasks[task.id];
      }
    }
    for (const item of items) {
      if (pending.has(item.id)) stale.add(item.id);
      else if (item["@removed"]) delete tasks[item.id];
      else tasks[item.id] = taskFromGraph(item, listId, tasks[item.id]);
    }
    return { tasks, cursors };
  });
}

async function refreshStale() {
  const pending = pendingTaskIds(getState().queue);
  for (const id of [...stale]) {
    if (pending.has(id)) continue;
    stale.delete(id);
    await refreshTask(id);
  }
}

/** Loads one task with its steps. Used when the details open and after skipped changes. */
export async function refreshTask(id: string): Promise<void> {
  const task = getState().tasks[id];
  if (
    !task ||
    getState().mode !== "microsoft" ||
    pendingTaskIds(getState().queue).has(id)
  )
    return;
  try {
    applyServerTask(await api.getTask(task.listId, id), task.listId);
  } catch (error) {
    if (!(error instanceof GraphError) || error.status !== 404) throw error;
    setState((s) => {
      const { [id]: _, ...tasks } = s.tasks;
      return { tasks };
    });
  }
}

/** Merges preferences with the mailbox copy. A failure never blocks task syncing. */
async function syncPrefs(write: boolean) {
  const home = getState().lists.find((l) => l.kind === "default");
  if (!home) return;
  try {
    const remote =
      (await api.getPrefs(home.id)) ??
      ({ prefs: DEFAULT_PREFS, stamps: {} } satisfies PrefsDoc);
    const { doc, changed } = mergePrefs(getState().doc, remote);
    setState({ doc });
    if (changed && write) await api.putPrefs(home.id, doc);
  } catch (error) {
    if (!(error instanceof GraphError) || error.transient) throw error;
    console.warn("Preferences are not synced", error);
  }
}
