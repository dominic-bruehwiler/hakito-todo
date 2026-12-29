/** Human-readable dates and recurrences in the current language. */
import type { DayKey, Recurrence } from "@/model/types";
import { diffDays, fromKey, toKey } from "./dates";
import { formatDate, t } from "./i18n";
import { unitOf, WEEKDAYS, WORKDAYS } from "./recurrence";

export function formatDay(key: DayKey, today: DayKey): string {
  const distance = diffDays(today, key);
  if (distance === 0) return t("today");
  if (distance === 1) return t("tomorrow");
  if (distance === -1) return t("yesterday");
  const date = fromKey(key);
  const sameYear = date.getFullYear() === fromKey(today).getFullYear();
  return formatDate(date, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export const formatTime = (iso: string) =>
  formatDate(new Date(iso), { hour: "numeric", minute: "2-digit" });

export const formatInstant = (iso: string, today: DayKey) =>
  `${formatDay(toKey(new Date(iso)), today)}, ${formatTime(iso)}`;

/** 0 = Sunday. 2023-01-01 was a Sunday. */
export const weekdayName = (
  day: number,
  weekday: "short" | "narrow" = "short",
) => formatDate(new Date(2023, 0, 1 + day), { weekday });

export function formatRecurrence(recurrence: Recurrence): string {
  const { interval, daysOfWeek = [], type } = recurrence.pattern;
  const unit = unitOf(recurrence);
  const simple = {
    day: "daily",
    week: "weekly",
    month: "monthly",
    year: "yearly",
  } as const;
  const base =
    interval > 1 ? t(`every_${unit}`, { n: interval }) : t(simple[unit]);
  if (type !== "weekly") return base;
  const isWorkweek =
    daysOfWeek.length === 5 && WORKDAYS.every((d) => daysOfWeek.includes(d));
  if (isWorkweek && interval === 1) return t("weekdays");
  const days = WEEKDAYS.flatMap((d, i) =>
    daysOfWeek.includes(d) ? [weekdayName(i)] : [],
  );
  return days.length ? `${base} (${days.join(", ")})` : base;
}
