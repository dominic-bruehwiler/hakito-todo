/** Date helpers for calendar days (`YYYY-MM-DD`, local time) and instants (ISO strings). */
import type { DayKey } from "@/model/types";

const pad = (n: number) => String(n).padStart(2, "0");

export const toKey = (d: Date): DayKey =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function fromKey(key: DayKey): Date {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

export const today = (): DayKey => toKey(new Date());

/** Uses calendar arithmetic, so daylight saving changes do not shift the day. */
export function addDays(key: DayKey, days: number): DayKey {
  const d = fromKey(key);
  d.setDate(d.getDate() + days);
  return toKey(d);
}

/** Whole days from `a` to `b`. */
export const diffDays = (a: DayKey, b: DayKey): number =>
  Math.round((fromKey(b).getTime() - fromKey(a).getTime()) / 864e5);

/** Last day of the week `key` is in. */
export function endOfWeek(key: DayKey, weekStartsOn: number): DayKey {
  const offset = (fromKey(key).getDay() - weekStartsOn + 7) % 7;
  return addDays(key, 6 - offset);
}

/** ISO instant for a local day and time. */
export function at(key: DayKey, hours: number, minutes = 0): string {
  const d = fromKey(key);
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
}

/** Monday, except in regions where weeks start on Sunday. */
export function weekStart(locale: string): 0 | 1 {
  return /-(US|CA|MX|BR|JP|IL|IN|KR|TW|ZA)$/i.test(locale) ? 0 : 1;
}
