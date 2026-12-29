/** Which tasks a view shows, how they are sorted and grouped. Pure functions. */
import { addDays, diffDays, endOfWeek, toKey } from "@/lib/dates";
import { type Group, type Prefs, shortKey } from "./prefs";
import { isSmartView, type SortKey, type Task, type TaskList } from "./types";

export const inMyDay = (task: Task, prefs: Prefs, today: string): boolean =>
  prefs.myDay[shortKey(task.id)] === today ||
  (prefs.app.dueInMyDay && task.due === today);

export function filterTasks(
  tasks: Record<string, Task>,
  viewId: string,
  prefs: Prefs,
  today: string,
): Task[] {
  const all = Object.values(tasks);
  if (!isSmartView(viewId)) return all.filter((t) => t.listId === viewId);
  switch (viewId) {
    case "myday":
      return all.filter((t) => inMyDay(t, prefs, today));
    case "important":
      return all.filter((t) => t.important && !t.done);
    case "planned":
      return all.filter((t) => (t.due || t.reminder) && !t.done);
    case "all":
      return all.filter((t) => !t.done);
    case "completed":
      return all.filter((t) => t.done);
  }
}

const plannedDay = (task: Task) =>
  task.due ?? (task.reminder ? toKey(new Date(task.reminder)) : null);

/** Natural direction: most important, earliest, newest first. */
const COMPARE: Record<
  Exclude<SortKey, "manual">,
  (a: Task, b: Task, prefs: Prefs, today: string) => number
> = {
  importance: (a, b) => Number(b.important) - Number(a.important),
  due: (a, b) =>
    (plannedDay(a) ?? "9999").localeCompare(plannedDay(b) ?? "9999"),
  myday: (a, b, prefs, today) =>
    Number(inMyDay(b, prefs, today)) - Number(inMyDay(a, prefs, today)),
  title: (a, b) => a.title.localeCompare(b.title),
  created: (a, b) => b.createdAt.localeCompare(a.createdAt),
};

export interface SortOptions {
  sort: SortKey;
  reverse: boolean;
  /** Manual order as short task keys. */
  order: string[];
}

export function sortTasks(
  tasks: Task[],
  { sort, reverse, order }: SortOptions,
  prefs: Prefs,
  today: string,
): Task[] {
  const byCreation = (a: Task, b: Task) =>
    prefs.app.addOnTop
      ? b.createdAt.localeCompare(a.createdAt)
      : a.createdAt.localeCompare(b.createdAt);
  if (sort !== "manual") {
    const compare = COMPARE[sort];
    const direction = reverse ? -1 : 1;
    return tasks.toSorted(
      (a, b) => direction * compare(a, b, prefs, today) || byCreation(a, b),
    );
  }
  const rank = new Map(order.map((key, i) => [key, i]));
  // Tasks added since the last manual change go where new tasks belong.
  const unranked = prefs.app.addOnTop ? -1 : order.length;
  const rankOf = new Map(
    tasks.map((t) => [t.id, rank.get(shortKey(t.id)) ?? unranked]),
  );
  return tasks.toSorted(
    (a, b) =>
      (rankOf.get(a.id) ?? 0) - (rankOf.get(b.id) ?? 0) || byCreation(a, b),
  );
}

export type PlannedBucket =
  "overdue" | "today" | "tomorrow" | "thisWeek" | "later";
export const PLANNED_BUCKETS: PlannedBucket[] = [
  "overdue",
  "today",
  "tomorrow",
  "thisWeek",
  "later",
];

export function bucketOf(
  task: Task,
  today: string,
  weekStartsOn: number,
): PlannedBucket {
  const distance = diffDays(today, plannedDay(task) ?? today);
  if (distance < 0) return "overdue";
  if (distance === 0) return "today";
  if (distance === 1) return "tomorrow";
  return addDays(today, distance) <= endOfWeek(today, weekStartsOn)
    ? "thisWeek"
    : "later";
}

export interface Suggestions {
  sugLeftover: Task[];
  sugOverdue: Task[];
  sugDue: Task[];
  sugRecent: Task[];
}

/** Open tasks worth considering for My Day. Every task appears at most once. */
export function suggest(
  tasks: Record<string, Task>,
  prefs: Prefs,
  today: string,
): Suggestions {
  const result: Suggestions = {
    sugLeftover: [],
    sugOverdue: [],
    sugDue: [],
    sugRecent: [],
  };
  const soon = addDays(today, 2);
  const recent = addDays(today, -7);
  for (const task of Object.values(tasks)) {
    if (task.done || inMyDay(task, prefs, today)) continue;
    const last = prefs.myDay[shortKey(task.id)];
    if (last && last < today) result.sugLeftover.push(task);
    else if (task.due && task.due < today) result.sugOverdue.push(task);
    else if (task.due && task.due <= soon) result.sugDue.push(task);
    else if (toKey(new Date(task.createdAt)) >= recent)
      result.sugRecent.push(task);
  }
  result.sugRecent = result.sugRecent
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 10);
  return result;
}

export function searchTasks(
  tasks: Record<string, Task>,
  query: string,
): Task[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return Object.values(tasks).filter((task) => {
    const text = [
      task.title,
      task.note,
      ...task.categories,
      ...task.steps.map((s) => s.title),
    ]
      .join("\n")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export type SidebarItem =
  | { type: "list"; list: TaskList }
  | { type: "group"; group: Group; lists: TaskList[] };

/** Custom lists and groups in sidebar order. Lists unknown to the preferences come last. */
export function sidebarTree(lists: TaskList[], prefs: Prefs): SidebarItem[] {
  const byKey = new Map(
    lists.filter((l) => l.kind === "custom").map((l) => [shortKey(l.id), l]),
  );
  const takeList = (key: string) => {
    const list = byKey.get(key);
    byKey.delete(key);
    return list;
  };
  const groups = new Map(
    prefs.app.groups.map((group) => [
      group.id,
      { group, lists: group.lists.flatMap((k) => takeList(k) ?? []) },
    ]),
  );
  const items: SidebarItem[] = [];
  for (const key of prefs.app.listOrder) {
    const group = groups.get(key);
    const list = takeList(key);
    if (group) items.push({ type: "group", ...group });
    else if (list) items.push({ type: "list", list });
    groups.delete(key);
  }
  for (const group of groups.values()) items.push({ type: "group", ...group });
  for (const list of byKey.values()) items.push({ type: "list", list });
  return items;
}
