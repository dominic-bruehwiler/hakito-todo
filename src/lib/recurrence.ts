/** Building, describing and advancing recurrence patterns. */
import type { DayKey, Recurrence, Weekday } from "@/model/types";
import { addDays, diffDays, fromKey, toKey } from "./dates";

export const WEEKDAYS: Weekday[] = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];
export const WORKDAYS: Weekday[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
];

export type Unit = "day" | "week" | "month" | "year";

/** Creates a pattern that starts on `start`. `days` is only used for weekly patterns. */
export function makeRecurrence(
  unit: Unit,
  interval: number,
  start: DayKey,
  days?: Weekday[],
): Recurrence {
  const date = fromKey(start);
  const range = { type: "noEnd", startDate: start } as const;
  switch (unit) {
    case "day":
      return { pattern: { type: "daily", interval }, range };
    case "week": {
      const daysOfWeek = days?.length
        ? days
        : [WEEKDAYS[date.getDay()] as Weekday];
      return {
        pattern: {
          type: "weekly",
          interval,
          daysOfWeek,
          firstDayOfWeek: "monday",
        },
        range,
      };
    }
    case "month":
      return {
        pattern: {
          type: "absoluteMonthly",
          interval,
          dayOfMonth: date.getDate(),
        },
        range,
      };
    case "year":
      return {
        pattern: {
          type: "absoluteYearly",
          interval,
          dayOfMonth: date.getDate(),
          month: date.getMonth() + 1,
        },
        range,
      };
  }
}

export function unitOf(recurrence: Recurrence): Unit {
  const { type } = recurrence.pattern;
  if (type === "daily") return "day";
  if (type === "weekly") return "week";
  return type.endsWith("Monthly") ? "month" : "year";
}

/** First day on or after `from` that matches the pattern's weekdays. Used as the due date of a new series. */
export function firstOccurrence(recurrence: Recurrence, from: DayKey): DayKey {
  const days = recurrence.pattern.daysOfWeek;
  if (recurrence.pattern.type !== "weekly" || !days?.length) return from;
  let day = from;
  while (!days.includes(WEEKDAYS[fromKey(day).getDay()] as Weekday))
    day = addDays(day, 1);
  return day;
}

const INDEX = { first: 0, second: 1, third: 2, fourth: 3, last: -1 } as const;

/** The pattern's day in a given month; short months are clamped (Jan 31 -> Feb 28). */
function dayInMonth(
  pattern: Recurrence["pattern"],
  year: number,
  month: number,
): DayKey {
  const lastDay = new Date(year, month + 1, 0).getDate();
  if (!pattern.type.startsWith("relative")) {
    return toKey(
      new Date(year, month, Math.min(pattern.dayOfMonth ?? 1, lastDay)),
    );
  }
  const matches: number[] = [];
  for (let d = 1; d <= lastDay; d++) {
    if (
      pattern.daysOfWeek?.includes(
        WEEKDAYS[new Date(year, month, d).getDay()] as Weekday,
      )
    )
      matches.push(d);
  }
  return toKey(
    new Date(year, month, matches.at(INDEX[pattern.index ?? "first"]) ?? 1),
  );
}

function step(pattern: Recurrence["pattern"], day: DayKey): DayKey {
  const interval = Math.max(1, pattern.interval);
  const date = fromKey(day);
  switch (pattern.type) {
    case "daily":
      return addDays(day, interval);
    case "weekly": {
      const first = Math.max(
        0,
        WEEKDAYS.indexOf(pattern.firstDayOfWeek ?? "sunday"),
      );
      const days = pattern.daysOfWeek?.length
        ? pattern.daysOfWeek
        : [WEEKDAYS[date.getDay()] as Weekday];
      const position = (d: DayKey) => (fromKey(d).getDay() - first + 7) % 7;
      const weekBegin = addDays(day, -position(day));
      // Remaining days of this week first, then the first matching day `interval` weeks later.
      for (let i = position(day) + 1; i < 7; i++) {
        const candidate = addDays(weekBegin, i);
        if (days.includes(WEEKDAYS[fromKey(candidate).getDay()] as Weekday))
          return candidate;
      }
      let candidate = addDays(weekBegin, 7 * interval);
      while (!days.includes(WEEKDAYS[fromKey(candidate).getDay()] as Weekday))
        candidate = addDays(candidate, 1);
      return candidate;
    }
    case "absoluteMonthly":
    case "relativeMonthly":
      return dayInMonth(
        pattern,
        date.getFullYear(),
        date.getMonth() + interval,
      );
    default:
      return dayInMonth(
        pattern,
        date.getFullYear() + interval,
        (pattern.month ?? date.getMonth() + 1) - 1,
      );
  }
}

/**
 * Next due date after completing the occurrence due on `due`. Missed
 * occurrences are skipped, so the result is never in the past. Returns null
 * when the series has ended.
 */
export function nextOccurrence(
  recurrence: Recurrence,
  due: DayKey,
  now: DayKey,
): DayKey | null {
  let next = due;
  do next = step(recurrence.pattern, next);
  while (diffDays(next, now) > 0);
  const { type, endDate } = recurrence.range;
  return type === "endDate" && endDate && next > endDate ? null : next;
}
