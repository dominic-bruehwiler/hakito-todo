/**
 * Recognises dates, times and repetitions while typing a task title, in
 * German and English: "Bericht morgen um 15 Uhr", "Gym every monday".
 */
import type { DayKey, Recurrence, Weekday } from "@/model/types";
import { addDays, at, diffDays, fromKey, toKey } from "./dates";
import {
  firstOccurrence,
  makeRecurrence,
  type Unit,
  WEEKDAYS,
  WORKDAYS,
} from "./recurrence";

export interface SmartDate {
  /** Title without the recognised words. */
  title: string;
  due: DayKey | null;
  reminder: string | null;
  recurrence: Recurrence | null;
}

const DAY_NAMES: Record<string, Weekday> = {
  sonntag: "sunday",
  montag: "monday",
  dienstag: "tuesday",
  mittwoch: "wednesday",
  donnerstag: "thursday",
  freitag: "friday",
  samstag: "saturday",
  sonnabend: "saturday",
};
for (const day of WEEKDAYS) DAY_NAMES[day] = day;

const UNITS: Record<string, Unit> = {
  tag: "day",
  tage: "day",
  tagen: "day",
  day: "day",
  days: "day",
  woche: "week",
  wochen: "week",
  week: "week",
  weeks: "week",
  monat: "month",
  monate: "month",
  monaten: "month",
  month: "month",
  months: "month",
  jahr: "year",
  jahre: "year",
  jahren: "year",
  year: "year",
  years: "year",
};
const ADVERBS: Record<string, Unit> = {
  täglich: "day",
  daily: "day",
  wöchentlich: "week",
  weekly: "week",
  monatlich: "month",
  monthly: "month",
  jährlich: "year",
  yearly: "year",
};

const names = Object.keys(DAY_NAMES).join("|");
const units = Object.keys(UNITS)
  .sort((a, b) => b.length - a.length)
  .join("|");
/** `\b` does not know umlauts, so word limits are spelled out. */
const word = (source: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, "iu");

function addUnit(day: DayKey, unit: Unit, n: number): DayKey {
  if (unit === "day") return addDays(day, n);
  if (unit === "week") return addDays(day, 7 * n);
  const d = fromKey(day);
  const target = new Date(
    d.getFullYear() + (unit === "year" ? n : 0),
    d.getMonth() + (unit === "month" ? n : 0),
    1,
  );
  const lastDay = new Date(
    target.getFullYear(),
    target.getMonth() + 1,
    0,
  ).getDate();
  target.setDate(Math.min(d.getDate(), lastDay));
  return toKey(target);
}

/** Next given weekday after today. */
function nextWeekday(now: DayKey, day: Weekday): DayKey {
  return addDays(
    now,
    (WEEKDAYS.indexOf(day) - fromKey(now).getDay() + 7) % 7 || 7,
  );
}

/** Returns null when nothing was recognised or no title would be left. */
export function parseSmartDate(
  input: string,
  now = new Date(),
): SmartDate | null {
  const today = toKey(now);
  let title = input;
  let due: DayKey | null = null;
  let time: [number, number] | null = null;
  let recurrence: Recurrence | null = null;

  /** Runs `apply` on the first match and cuts the match out of the title unless it returns false. */
  const take = (
    pattern: string,
    apply: (m: RegExpMatchArray) => boolean | undefined,
  ) => {
    const m = title.match(word(pattern));
    if (m?.index === undefined || apply(m) === false) return false;
    title = title.slice(0, m.index) + title.slice(m.index + m[0].length);
    return true;
  };

  // Repetition
  take("jeden werktag|werktags|every weekday|weekdays", () => {
    recurrence = makeRecurrence("week", 1, today, WORKDAYS);
    return true;
  }) ||
    take(`(?:jede[nrs]?|every) (${names})`, (m) => {
      recurrence = makeRecurrence("week", 1, today, [
        DAY_NAMES[m[1]?.toLowerCase() ?? ""] as Weekday,
      ]);
      return true;
    }) ||
    take(`(?:jede[nrs]?|alle|every)(?: (\\d{1,2}))? (${units})`, (m) => {
      recurrence = makeRecurrence(
        UNITS[m[2]?.toLowerCase() ?? ""] as Unit,
        Math.max(1, Number(m[1] ?? 1)),
        today,
      );
      return true;
    }) ||
    take(Object.keys(ADVERBS).join("|"), (m) => {
      recurrence = makeRecurrence(
        ADVERBS[m[0].toLowerCase()] as Unit,
        1,
        today,
      );
      return true;
    });

  // Day
  take("übermorgen|day after tomorrow", () => {
    due = addDays(today, 2);
    return true;
  }) ||
    take("heute|today|tonight", () => {
      due = today;
      return true;
    }) ||
    take("morgen|tomorrow", () => {
      due = addDays(today, 1);
      return true;
    }) ||
    take("nächste woche|next week", () => {
      due = nextWeekday(today, "monday");
      return true;
    }) ||
    take(`in (\\d{1,3}) (${units})`, (m) => {
      due = addUnit(
        today,
        UNITS[m[2]?.toLowerCase() ?? ""] as Unit,
        Number(m[1]),
      );
      return true;
    }) ||
    take(`(?:(?:am|on|nächsten|next) )?(${names})`, (m) => {
      due = nextWeekday(today, DAY_NAMES[m[1]?.toLowerCase() ?? ""] as Weekday);
      return true;
    }) ||
    take("(?:(?:am|bis) )?(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4})?", (m) => {
      const [d, month] = [Number(m[1]), Number(m[2])];
      const make = (year: number) => new Date(year, month - 1, d);
      let date = make(m[3] ? Number(m[3]) : now.getFullYear());
      if (date.getMonth() !== month - 1 || date.getDate() !== d) return false;
      if (!m[3] && diffDays(toKey(date), today) > 0)
        date = make(now.getFullYear() + 1);
      due = toKey(date);
      return true;
    });

  // Time
  const setTime = (h: number, min: number) => {
    if (h > 23 || min > 59) return false;
    time = [h, min];
    return true;
  };
  take("(?:um |at )?(\\d{1,2})(?::(\\d{2}))? ?(am|pm)", (m) => {
    const hour = Number(m[1]);
    if (hour < 1 || hour > 12) return false;
    return setTime(
      (hour % 12) + (m[3]?.toLowerCase() === "pm" ? 12 : 0),
      Number(m[2] ?? 0),
    );
  }) ||
    take("(?:um |at )?(\\d{1,2}):(\\d{2})(?: uhr)?", (m) =>
      setTime(Number(m[1]), Number(m[2])),
    ) ||
    take("(?:um )?(\\d{1,2}) uhr", (m) => setTime(Number(m[1]), 0));

  title = title.replace(/\s{2,}/g, " ").trim();
  if (!title || (!due && !time && !recurrence)) return null;

  const pattern = recurrence as Recurrence | null;
  if (pattern) {
    due = firstOccurrence(pattern, due ?? today);
    recurrence = { ...pattern, range: { ...pattern.range, startDate: due } };
  }
  const clock = time as [number, number] | null;
  if (clock && !due)
    due = new Date(at(today, ...clock)) > now ? today : addDays(today, 1);
  return {
    title,
    due,
    reminder: clock && due ? at(due, ...clock) : null,
    recurrence,
  };
}
