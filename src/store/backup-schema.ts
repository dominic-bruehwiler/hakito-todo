/** Checks for data read from a backup file, which may be damaged or edited by hand. */
import { WEEKDAYS } from "@/lib/recurrence";
import type { PrefsDoc } from "@/model/prefs";
import type { Recurrence, Step, Task, TaskLink, TaskList } from "@/model/types";

type Unknown<T> = { [K in keyof T]?: unknown };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";
const isBoolean = (v: unknown) => typeof v === "boolean";
const isStrings = (v: unknown) => Array.isArray(v) && v.every(isString);
const isInstant = (v: unknown) => isString(v) && !Number.isNaN(Date.parse(v));
const isDay = (v: unknown) =>
  isString(v) && /^\d{4}-\d{2}-\d{2}$/.test(v) && isInstant(v);
const orNull = (check: (v: unknown) => boolean) => (v: unknown) =>
  v === null || check(v);
const optional = (check: (v: unknown) => boolean) => (v: unknown) =>
  v === undefined || check(v);
const arrayOf = (check: (v: unknown) => boolean) => (v: unknown) =>
  Array.isArray(v) && v.every(check);
const recordOf = (check: (v: unknown) => boolean) => (v: unknown) =>
  isObject(v) && Object.values(v).every(check);
const oneOf =
  (...values: string[]) =>
  (v: unknown) =>
    isString(v) && values.includes(v);

/** The type makes sure that no field of the model is forgotten. */
const shape =
  <T>(checks: { [K in keyof Required<T>]: (v: unknown) => boolean }) =>
  (v: unknown): v is T =>
    isObject(v) &&
    Object.entries<(v: unknown) => boolean>(checks).every(([key, check]) =>
      check((v as Unknown<T>)[key as keyof T]),
    );

const isCount = (v: unknown) => Number.isSafeInteger(v) && Number(v) >= 1;

const isRecurrence = shape<Recurrence>({
  pattern: shape<Recurrence["pattern"]>({
    type: oneOf(
      "daily",
      "weekly",
      "absoluteMonthly",
      "relativeMonthly",
      "absoluteYearly",
      "relativeYearly",
    ),
    interval: isCount,
    daysOfWeek: optional(arrayOf(oneOf(...WEEKDAYS))),
    dayOfMonth: optional(Number.isSafeInteger),
    month: optional(Number.isSafeInteger),
    index: optional(isString),
    firstDayOfWeek: optional(isString),
  }),
  range: shape<Recurrence["range"]>({
    type: oneOf("noEnd", "endDate", "numbered"),
    startDate: isDay,
    endDate: optional(isDay),
    numberOfOccurrences: optional(Number.isSafeInteger),
    recurrenceTimeZone: optional(isString),
  }),
});

export const isTask = shape<Task>({
  id: isString,
  listId: isString,
  title: isString,
  note: isString,
  important: isBoolean,
  done: isBoolean,
  completedAt: orNull(isInstant),
  due: orNull(isDay),
  reminder: orNull(isInstant),
  recurrence: orNull(isRecurrence),
  categories: isStrings,
  steps: arrayOf(
    shape<Step>({
      id: isString,
      title: isString,
      done: isBoolean,
      createdAt: isInstant,
    }),
  ),
  links: arrayOf(
    shape<TaskLink>({
      id: isString,
      name: isString,
      app: isString,
      url: orNull(isString),
    }),
  ),
  hasAttachments: isBoolean,
  createdAt: isInstant,
  modifiedAt: isInstant,
});

export const isList = shape<TaskList>({
  id: isString,
  name: isString,
  kind: oneOf("default", "flagged", "custom"),
  shared: isBoolean,
  owner: isBoolean,
});

/** Missing app settings are fine: backups of older versions do not know every one. */
export const isPrefsDoc = shape<PrefsDoc>({
  prefs: shape<PrefsDoc["prefs"]>({
    myDay: recordOf(isDay),
    views: recordOf(isObject),
    order: recordOf(isStrings),
    app: shape<PrefsDoc["prefs"]["app"]>({
      groups: optional(
        arrayOf(
          shape<PrefsDoc["prefs"]["app"]["groups"][number]>({
            id: isString,
            name: isString,
            lists: isStrings,
            collapsed: optional(isBoolean),
          }),
        ),
      ),
      listOrder: optional(isStrings),
      addOnTop: optional(isBoolean),
      starredToTop: optional(isBoolean),
      confirmDelete: optional(isBoolean),
      dueInMyDay: optional(isBoolean),
      smartDates: optional(isBoolean),
      hiddenViews: optional(isStrings),
    }),
  }),
  stamps: recordOf(Number.isFinite),
});
