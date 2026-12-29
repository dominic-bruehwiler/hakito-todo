/** Everything the user can do. Each action updates the store at once and queues the server request. */
import { diffDays, today } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { firstOccurrence, nextOccurrence } from "@/lib/recurrence";
import { splitEmoji, tempId } from "@/lib/utils";
import {
  type AppPrefs,
  type Group,
  type PrefsDoc,
  setPref,
  shortKey,
  type ViewPrefs,
} from "@/model/prefs";
import {
  isSmartView,
  type Step,
  type Task,
  type TaskList,
} from "@/model/types";
import type { TaskPatch } from "@/graph/mapper";
import type { NewOp } from "./outbox";
import { resolveId, useStore } from "./store";
import { commit } from "./sync";

const get = useStore.getState;
const now = () => new Date().toISOString();

/** Key of a smart view or list inside the preferences. */
export const viewKey = (viewId: string) =>
  isSmartView(viewId) ? viewId : shortKey(viewId);

export const defaultList = (): TaskList | undefined => {
  const { lists } = get();
  return lists.find((l) => l.kind === "default") ?? lists[0];
};

// Tasks ---------------------------------------------------------------------

export interface NewTask extends TaskPatch {
  title: string;
  listId?: string;
  myDay?: boolean;
  steps?: Pick<Step, "title" | "done">[];
  links?: Task["links"];
}

/** Builds a task plus the operations that create it on the server. */
function buildTask({
  listId,
  myDay: _,
  steps = [],
  links = [],
  ...patch
}: NewTask): { task: Task; ops: NewOp[] } {
  const id = tempId();
  const home = resolveId(listId ?? defaultList()?.id ?? "");
  const task: Task = {
    id,
    listId: home,
    title: patch.title,
    note: patch.note ?? "",
    important: patch.important ?? false,
    done: patch.done ?? false,
    completedAt: patch.done ? now() : null,
    due: patch.due ?? null,
    reminder: patch.reminder ?? null,
    recurrence: patch.recurrence ?? null,
    categories: patch.categories ?? [],
    steps: steps.map((step) => ({
      id: tempId(),
      createdAt: now(),
      title: step.title,
      done: step.done,
    })),
    links,
    hasAttachments: false,
    createdAt: now(),
    modifiedAt: now(),
  };
  // Only send what differs from the server's defaults.
  const sent = Object.fromEntries(
    Object.entries(patch).filter(
      ([, v]) =>
        v !== null &&
        v !== false &&
        v !== "" &&
        !(Array.isArray(v) && !v.length),
    ),
  ) as TaskPatch;
  const ops: NewOp[] = [
    { type: "task.create", listId: home, taskId: id, patch: sent },
    ...task.steps.map((step): NewOp => ({
      type: "step.create",
      listId: home,
      taskId: id,
      stepId: step.id,
      title: step.title,
      done: step.done,
    })),
    ...links.map((link): NewOp => ({
      type: "link.create",
      listId: home,
      taskId: id,
      link,
    })),
  ];
  return { task, ops };
}

export function addTask(input: NewTask): string {
  const { task, ops } = buildTask(input);
  const { tasks, doc } = get();
  const next = input.myDay
    ? setPref(doc, "myDay", shortKey(task.id), today())
    : doc;
  commit(
    { tasks: { ...tasks, [task.id]: task }, doc: next },
    ...ops,
    ...(input.myDay ? [PREFS] : []),
  );
  return task.id;
}

const PREFS: NewOp = { type: "prefs" };

export function patchTasks(ids: string[], patch: TaskPatch) {
  const tasks = { ...get().tasks };
  const ops: NewOp[] = [];
  for (const rawId of ids) {
    const id = resolveId(rawId);
    const task = tasks[id];
    if (!task) continue;
    const full = completePatch(task, patch);
    tasks[id] = { ...task, ...full, modifiedAt: now() };
    if (full.done !== undefined)
      tasks[id].completedAt = full.done ? now() : null;
    ops.push({
      type: "task.patch",
      listId: task.listId,
      taskId: id,
      patch: full,
    });
  }
  commit({ tasks }, ...ops);
}

/** Keeps due date and recurrence consistent: a series always needs a due date. */
function completePatch(task: Task, patch: TaskPatch): TaskPatch {
  const next = { ...patch };
  if (next.due === null && task.recurrence) next.recurrence = null;
  if (next.recurrence)
    next.due ??= task.due ?? firstOccurrence(next.recurrence, today());
  const recurrence =
    next.recurrence === undefined ? task.recurrence : next.recurrence;
  if (next.due && recurrence) {
    next.recurrence = {
      ...recurrence,
      range: { ...recurrence.range, startDate: next.due },
    };
  }
  return next;
}

export const patchTask = (id: string, patch: TaskPatch) =>
  patchTasks([id], patch);

export function setDone(ids: string[], done: boolean) {
  const { tasks, mode } = get();
  const changed = ids
    .map(resolveId)
    .filter((id) => tasks[id] && tasks[id].done !== done);
  if (!changed.length) return;
  patchTasks(changed, { done });
  if (done) playSound();
  // Exchange creates the next occurrence itself; without an account the app has to.
  if (done && mode === "local") for (const id of changed) repeatTask(id);
}

function repeatTask(id: string) {
  const task = get().tasks[id];
  if (!task?.recurrence || !task.due) return;
  const due = nextOccurrence(task.recurrence, task.due, today());
  if (!due) return;
  let reminder: string | null = null;
  if (task.reminder) {
    const date = new Date(task.reminder);
    date.setDate(date.getDate() + diffDays(task.due, due));
    reminder = date.toISOString();
  }
  addTask({
    ...task,
    done: false,
    due,
    reminder,
    steps: task.steps.map((s) => ({ title: s.title, done: false })),
  });
  patchTask(id, { recurrence: null });
}

export function setImportant(ids: string[], important: boolean) {
  patchTasks(ids, { important });
  const { doc, tasks } = get();
  if (!important || !doc.prefs.app.starredToTop) return;
  // Only lists with a manual order need to be touched; other sortings decide for themselves.
  let next = doc;
  for (const id of ids.map(resolveId)) {
    const key = shortKey(tasks[id]?.listId ?? "");
    const order = next.prefs.order[key];
    const own = shortKey(id);
    if (order)
      next = setPref(next, "order", key, [
        own,
        ...order.filter((k) => k !== own),
      ]);
  }
  if (next !== doc) commit({ doc: next }, PREFS);
}

export function setMyDay(ids: string[], on: boolean) {
  let { doc } = get();
  for (const id of ids)
    doc = setPref(
      doc,
      "myDay",
      shortKey(resolveId(id)),
      on ? today() : undefined,
    );
  commit({ doc }, PREFS);
}

export function deleteTasks(ids: string[]) {
  const tasks = { ...get().tasks };
  const ops: NewOp[] = [];
  for (const id of ids.map(resolveId)) {
    const task = tasks[id];
    if (!task) continue;
    delete tasks[id];
    ops.push({ type: "task.delete", listId: task.listId, taskId: id });
  }
  commit({ tasks }, ...ops);
}

/**
 * Copies tasks to another list. Moving is a copy followed by a delete because
 * Graph has no move operation.
 */
export function transferTasks(
  ids: string[],
  listId: string,
  keepOriginal: boolean,
) {
  const target = resolveId(listId);
  let { doc } = get();
  const tasks = { ...get().tasks };
  const ops: NewOp[] = [];
  for (const id of ids.map(resolveId)) {
    const source = tasks[id];
    if (!source || (source.listId === target && !keepOriginal)) continue;
    const { task, ops: create } = buildTask({ ...source, listId: target });
    if (!keepOriginal) task.createdAt = source.createdAt;
    task.hasAttachments = source.hasAttachments;
    tasks[task.id] = task;
    ops.push(...create);
    if (source.hasAttachments) {
      ops.push({
        type: "files.copy",
        listId: target,
        taskId: task.id,
        fromListId: source.listId,
        fromTaskId: id,
      });
    }
    const day = doc.prefs.myDay[shortKey(id)];
    if (day) doc = setPref(doc, "myDay", shortKey(task.id), day);
    if (!keepOriginal) {
      delete tasks[id];
      ops.push({ type: "task.delete", listId: source.listId, taskId: id });
    }
  }
  commit({ tasks, doc }, ...ops, ...(doc === get().doc ? [] : [PREFS]));
}

// Steps ---------------------------------------------------------------------

function updateSteps(
  taskId: string,
  change: (steps: Step[]) => Step[],
  op: (task: Task) => NewOp,
) {
  const { tasks } = get();
  const task = tasks[resolveId(taskId)];
  if (task)
    commit(
      {
        tasks: { ...tasks, [task.id]: { ...task, steps: change(task.steps) } },
      },
      op(task),
    );
}

export function addStep(taskId: string, title: string) {
  const step: Step = { id: tempId(), title, done: false, createdAt: now() };
  updateSteps(
    taskId,
    (steps) => [...steps, step],
    (task) => ({
      type: "step.create",
      listId: task.listId,
      taskId: task.id,
      stepId: step.id,
      title,
      done: false,
    }),
  );
}

export function patchStep(
  taskId: string,
  stepId: string,
  patch: { title?: string; done?: boolean },
) {
  updateSteps(
    taskId,
    (steps) => steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s)),
    (task) => ({
      type: "step.patch",
      listId: task.listId,
      taskId: task.id,
      stepId,
      ...patch,
    }),
  );
}

export function deleteStep(taskId: string, stepId: string) {
  updateSteps(
    taskId,
    (steps) => steps.filter((s) => s.id !== stepId),
    (task) => ({
      type: "step.delete",
      listId: task.listId,
      taskId: task.id,
      stepId,
    }),
  );
}

export function promoteStep(taskId: string, step: Step) {
  addTask({
    title: step.title,
    done: step.done,
    listId: get().tasks[resolveId(taskId)]?.listId,
  });
  deleteStep(taskId, step.id);
}

// Lists ---------------------------------------------------------------------

export function createList(name: string, groupId?: string): string {
  const { lists, doc } = get();
  const list: TaskList = {
    id: tempId(),
    name,
    kind: "custom",
    shared: false,
    owner: true,
  };
  const groups = doc.prefs.app.groups.map((g) =>
    g.id === groupId ? { ...g, lists: [...g.lists, shortKey(list.id)] } : g,
  );
  commit(
    {
      lists: [...lists, list],
      ...(groupId ? { doc: setPref(doc, "app", "groups", groups) } : {}),
    },
    { type: "list.create", listId: list.id, name },
    ...(groupId ? [PREFS] : []),
  );
  return list.id;
}

export function renameList(rawId: string, name: string) {
  const listId = resolveId(rawId);
  commit(
    { lists: get().lists.map((l) => (l.id === listId ? { ...l, name } : l)) },
    { type: "list.rename", listId, name },
  );
}

export function deleteList(rawId: string) {
  const listId = resolveId(rawId);
  const { lists, tasks } = get();
  commit(
    {
      lists: lists.filter((l) => l.id !== listId),
      tasks: Object.fromEntries(
        Object.entries(tasks).filter(([, task]) => task.listId !== listId),
      ),
    },
    { type: "list.delete", listId },
  );
}

export function duplicateList(listId: string): string {
  const source = get().lists.find((l) => l.id === resolveId(listId));
  const copy = createList(`${source?.name ?? ""} (${t("copySuffix")})`);
  const open = Object.values(get().tasks).filter(
    (task) => task.listId === source?.id && !task.done,
  );
  transferTasks(
    open.map((task) => task.id),
    copy,
    true,
  );
  return copy;
}

/** Turns a task into a list and its steps into tasks. */
export function createListFromTask(taskId: string): string | null {
  const task = get().tasks[resolveId(taskId)];
  if (!task) return null;
  const listId = createList(task.title);
  if (task.steps.length === 0) transferTasks([task.id], listId, false);
  else {
    for (const step of task.steps)
      addTask({ title: step.title, done: step.done, listId });
    deleteTasks([task.id]);
  }
  return listId;
}

export const listTitle = (list: TaskList): string => {
  if (list.kind === "default") return t("tasks");
  if (list.kind === "flagged") return t("flagged");
  return splitEmoji(list.name).text || t("untitledList");
};

// Preferences ---------------------------------------------------------------

const commitDoc = (doc: PrefsDoc) => commit({ doc }, PREFS);

export function setApp(patch: Partial<AppPrefs>) {
  commitDoc(
    Object.entries(patch).reduce(
      (doc, [key, value]) => setPref(doc, "app", key, value),
      get().doc,
    ),
  );
}

export function setView(viewId: string, patch: ViewPrefs) {
  const { doc } = get();
  const key = viewKey(resolveId(viewId));
  commitDoc(setPref(doc, "views", key, { ...doc.prefs.views[key], ...patch }));
}

export function setOrder(viewId: string, taskIds: string[]) {
  commitDoc(
    setPref(
      get().doc,
      "order",
      viewKey(resolveId(viewId)),
      taskIds.map(shortKey),
    ),
  );
}

export function createGroup(name: string): string {
  const { groups, listOrder } = get().doc.prefs.app;
  const group: Group = {
    id: `g-${crypto.randomUUID().slice(0, 8)}`,
    name,
    lists: [],
  };
  setApp({ groups: [...groups, group], listOrder: [...listOrder, group.id] });
  return group.id;
}

export function patchGroup(id: string, patch: Partial<Group>) {
  setApp({
    groups: get().doc.prefs.app.groups.map((g) =>
      g.id === id ? { ...g, ...patch } : g,
    ),
  });
}

export function deleteGroup(id: string) {
  const { groups, listOrder } = get().doc.prefs.app;
  const members = groups.find((g) => g.id === id)?.lists ?? [];
  setApp({
    groups: groups.filter((g) => g.id !== id),
    listOrder: listOrder.flatMap((key) => (key === id ? members : [key])),
  });
}

// Sound ---------------------------------------------------------------------

/** Two short sine notes, synthesised so that no audio file has to be loaded. */
function playSound() {
  if (
    globalThis.localStorage?.getItem("hakito.sound") === "off" ||
    !("AudioContext" in globalThis)
  )
    return;
  const audio = new AudioContext();
  [660, 990].forEach((frequency, i) => {
    const start = audio.currentTime + i * 0.07;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.08, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.25);
  });
  setTimeout(() => audio.close(), 500);
}
