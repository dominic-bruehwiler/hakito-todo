/** Translation between Graph resources and the app's domain model. */
import { toKey } from "@/lib/dates";
import type {
  DayKey,
  Recurrence,
  Step,
  Task,
  TaskLink,
  TaskList,
} from "@/model/types";

export interface GraphDateTime {
  dateTime: string;
  timeZone: string;
}
export interface GraphStep {
  id: string;
  displayName: string;
  isChecked: boolean;
  createdDateTime?: string;
}
export interface GraphLink {
  id: string;
  displayName?: string;
  applicationName?: string;
  webUrl?: string | null;
}
export interface GraphList {
  id: string;
  displayName: string;
  isOwner: boolean;
  isShared: boolean;
  wellknownListName: string;
}
export interface GraphTask {
  id: string;
  title?: string;
  body?: { content: string; contentType: string };
  importance?: string;
  status?: string;
  dueDateTime?: GraphDateTime | null;
  reminderDateTime?: GraphDateTime | null;
  completedDateTime?: GraphDateTime | null;
  isReminderOn?: boolean;
  recurrence?: Recurrence | null;
  categories?: string[];
  hasAttachments?: boolean;
  createdDateTime?: string;
  lastModifiedDateTime?: string;
  checklistItems?: GraphStep[];
  linkedResources?: GraphLink[];
  "@removed"?: unknown;
}

export const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const isUtc = (zone: string) => /^(utc|etc\/utc|etc\/gmt|gmt)$/i.test(zone);

/** Graph sends seven fractional digits, which not every engine parses. */
const trim = (dateTime: string) =>
  dateTime.replace(/(\.\d{3})\d*$/, "$1").replace(/Z$/, "");

function toInstant({ dateTime, timeZone }: GraphDateTime): string {
  // `Prefer: outlook.timezone` makes Graph answer in the local zone; otherwise it is UTC.
  return new Date(trim(dateTime) + (isUtc(timeZone) ? "Z" : "")).toISOString();
}

/**
 * Due dates are days, but Graph stores a point in time. Depending on the client
 * that wrote it, this is midnight UTC or local midnight expressed in UTC.
 */
export function dueToDay(value: GraphDateTime): DayKey {
  const isMidnight = /T00:00:00/.test(value.dateTime);
  if (!isUtc(value.timeZone) || isMidnight) return value.dateTime.slice(0, 10);
  return toKey(new Date(toInstant(value)));
}

export const dayToDue = (day: DayKey): GraphDateTime => ({
  dateTime: `${day}T00:00:00`,
  timeZone: localZone,
});

const toGraphInstant = (iso: string): GraphDateTime => ({
  dateTime: iso.replace("Z", ""),
  timeZone: "UTC",
});

export const listFromGraph = (list: GraphList): TaskList => ({
  id: list.id,
  name: list.displayName,
  kind:
    list.wellknownListName === "defaultList"
      ? "default"
      : list.wellknownListName === "flaggedEmails"
        ? "flagged"
        : "custom",
  shared: list.isShared,
  owner: list.isOwner,
});

export const stepFromGraph = (step: GraphStep): Step => ({
  id: step.id,
  title: step.displayName,
  done: step.isChecked,
  createdAt: step.createdDateTime ?? "",
});

const linkFromGraph = (link: GraphLink): TaskLink => ({
  id: link.id,
  name: link.displayName ?? "",
  app: link.applicationName ?? "",
  url: link.webUrl ?? null,
});

const EMPTY: Omit<Task, "id" | "listId"> = {
  title: "",
  note: "",
  important: false,
  done: false,
  completedAt: null,
  due: null,
  reminder: null,
  recurrence: null,
  categories: [],
  steps: [],
  links: [],
  hasAttachments: false,
  createdAt: "",
  modifiedAt: "",
};

/** Properties missing in the response keep their value from `previous`. */
export function taskFromGraph(
  g: GraphTask,
  listId: string,
  previous?: Task,
): Task {
  const task: Task = { ...EMPTY, ...previous, id: g.id, listId };
  if (g.title !== undefined) task.title = g.title;
  if (g.body) task.note = g.body.content.replace(/\r\n/g, "\n").trimEnd();
  if (g.importance) task.important = g.importance === "high";
  if (g.status) task.done = g.status === "completed";
  if (g.dueDateTime !== undefined)
    task.due = g.dueDateTime ? dueToDay(g.dueDateTime) : null;
  if (g.completedDateTime !== undefined) {
    task.completedAt = g.completedDateTime
      ? toInstant(g.completedDateTime)
      : null;
  }
  if (g.isReminderOn !== undefined || g.reminderDateTime !== undefined) {
    task.reminder =
      g.isReminderOn && g.reminderDateTime
        ? toInstant(g.reminderDateTime)
        : null;
  }
  if (g.recurrence !== undefined) task.recurrence = g.recurrence;
  if (g.categories) task.categories = g.categories;
  if (g.hasAttachments !== undefined) task.hasAttachments = g.hasAttachments;
  if (g.createdDateTime) task.createdAt = g.createdDateTime;
  if (g.lastModifiedDateTime) task.modifiedAt = g.lastModifiedDateTime;
  if (g.checklistItems) {
    task.steps = g.checklistItems
      .map(stepFromGraph)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  if (g.linkedResources) task.links = g.linkedResources.map(linkFromGraph);
  if (!task.done) task.completedAt = null;
  return task;
}

export type TaskPatch = Partial<
  Pick<
    Task,
    | "title"
    | "note"
    | "important"
    | "done"
    | "due"
    | "reminder"
    | "recurrence"
    | "categories"
  >
>;

export function taskToGraph(patch: TaskPatch): Record<string, unknown> {
  const g: Record<string, unknown> = {};
  if (patch.title !== undefined) g.title = patch.title;
  if (patch.note !== undefined)
    g.body = { content: patch.note, contentType: "text" };
  if (patch.important !== undefined)
    g.importance = patch.important ? "high" : "normal";
  if (patch.done !== undefined)
    g.status = patch.done ? "completed" : "notStarted";
  if (patch.due !== undefined)
    g.dueDateTime = patch.due ? dayToDue(patch.due) : null;
  if (patch.reminder !== undefined) {
    g.isReminderOn = patch.reminder !== null;
    g.reminderDateTime = patch.reminder ? toGraphInstant(patch.reminder) : null;
  }
  if (patch.recurrence !== undefined) {
    g.recurrence = patch.recurrence && {
      ...patch.recurrence,
      range: { recurrenceTimeZone: localZone, ...patch.recurrence.range },
    };
  }
  if (patch.categories !== undefined) g.categories = patch.categories;
  return g;
}
