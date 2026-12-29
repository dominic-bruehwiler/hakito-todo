/**
 * Domain model. It is independent of Microsoft Graph so that another backend
 * can be added later; `graph/mapper.ts` translates between the two.
 */

/** Calendar day in local time, `YYYY-MM-DD`. Due dates have no time of day. */
export type DayKey = string;

export type Weekday =
  | "sunday"
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday";

/** Same shape as Graph's `patternedRecurrence`, so patterns we cannot edit survive a round trip. */
export interface Recurrence {
  pattern: {
    type:
      | "daily"
      | "weekly"
      | "absoluteMonthly"
      | "relativeMonthly"
      | "absoluteYearly"
      | "relativeYearly";
    interval: number;
    daysOfWeek?: Weekday[];
    dayOfMonth?: number;
    month?: number;
    index?: "first" | "second" | "third" | "fourth" | "last";
    firstDayOfWeek?: Weekday;
  };
  range: {
    type: "noEnd" | "endDate" | "numbered";
    startDate: DayKey;
    endDate?: DayKey;
    numberOfOccurrences?: number;
    recurrenceTimeZone?: string;
  };
}

export interface Step {
  id: string;
  title: string;
  done: boolean;
  createdAt: string;
}

/** Reference to the item a task came from, e.g. a flagged e-mail. */
export interface TaskLink {
  id: string;
  name: string;
  app: string;
  url: string | null;
}

export interface Task {
  id: string;
  listId: string;
  title: string;
  note: string;
  important: boolean;
  done: boolean;
  completedAt: string | null;
  due: DayKey | null;
  /** ISO instant. */
  reminder: string | null;
  recurrence: Recurrence | null;
  categories: string[];
  steps: Step[];
  links: TaskLink[];
  hasAttachments: boolean;
  createdAt: string;
  modifiedAt: string;
}

export interface TaskList {
  id: string;
  /** Full name; a leading emoji is shown as the list icon. */
  name: string;
  kind: "default" | "flagged" | "custom";
  shared: boolean;
  owner: boolean;
}

export interface Attachment {
  id: string;
  name: string;
  size: number;
  type: string;
}

export interface Account {
  id: string;
  name: string;
  email: string;
}

export type SmartView = "myday" | "important" | "planned" | "all" | "completed";
export const SMART_VIEWS: SmartView[] = [
  "myday",
  "important",
  "planned",
  "all",
  "completed",
];
export const isSmartView = (id: string): id is SmartView =>
  (SMART_VIEWS as string[]).includes(id);

export type SortKey =
  "manual" | "importance" | "due" | "myday" | "title" | "created";
