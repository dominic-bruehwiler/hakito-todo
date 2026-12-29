import { describe, expect, test } from "bun:test";
import { addDays, diffDays, endOfWeek } from "@/lib/dates";
import {
  firstOccurrence,
  makeRecurrence,
  nextOccurrence,
} from "@/lib/recurrence";
import { parseSmartDate } from "@/lib/smart-date";
import { splitEmoji } from "@/lib/utils";
import type { Recurrence } from "@/model/types";

describe("dates", () => {
  test("crosses daylight saving changes and years", () => {
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(diffDays("2026-10-24", "2026-10-26")).toBe(2);
  });
  test("end of week depends on the first weekday", () => {
    expect(endOfWeek("2026-12-29", 1)).toBe("2027-01-03");
    expect(endOfWeek("2026-12-29", 0)).toBe("2027-01-02");
  });
});

describe("recurrence", () => {
  const next = (r: Recurrence, due: string, now = due) =>
    nextOccurrence(r, due, now);
  test("daily skips missed days", () => {
    expect(
      next(makeRecurrence("day", 1, "2026-12-01"), "2026-12-01", "2026-12-29"),
    ).toBe("2026-12-29");
  });
  test("completing early still advances", () => {
    expect(
      next(makeRecurrence("week", 1, "2026-12-29"), "2026-12-29", "2026-12-20"),
    ).toBe("2027-01-05");
  });
  test("several weekdays and intervals", () => {
    const r = makeRecurrence("week", 2, "2026-12-28", ["monday", "thursday"]);
    expect(next(r, "2026-12-28")).toBe("2026-12-31");
    expect(next(r, "2026-12-31")).toBe("2027-01-11");
  });
  test("month ends are clamped without drifting", () => {
    const r = makeRecurrence("month", 1, "2026-01-31");
    expect(next(r, "2026-01-31")).toBe("2026-02-28");
    expect(next(r, "2026-02-28")).toBe("2026-03-31");
  });
  test("leap day", () => {
    expect(next(makeRecurrence("year", 1, "2028-02-29"), "2028-02-29")).toBe(
      "2029-02-28",
    );
  });
  test("relative monthly patterns from other clients", () => {
    const r: Recurrence = {
      pattern: {
        type: "relativeMonthly",
        interval: 1,
        index: "last",
        daysOfWeek: ["friday"],
      },
      range: { type: "noEnd", startDate: "2026-11-27" },
    };
    expect(next(r, "2026-11-27")).toBe("2026-12-25");
  });
  test("ends with the series", () => {
    const r = makeRecurrence("day", 1, "2026-12-01");
    r.range = {
      type: "endDate",
      startDate: "2026-12-01",
      endDate: "2026-12-02",
    };
    expect(next(r, "2026-12-02")).toBeNull();
  });
  test("first occurrence honours weekdays", () => {
    expect(
      firstOccurrence(
        makeRecurrence("week", 1, "2026-12-29", ["friday"]),
        "2026-12-29",
      ),
    ).toBe("2027-01-01");
  });
});

describe("smart dates", () => {
  const now = new Date(2026, 11, 29, 10, 0); // Tuesday
  const parse = (text: string) => parseSmartDate(text, now);
  test.each([
    ["Bericht morgen", "Bericht", "2026-12-30"],
    ["Milch übermorgen kaufen", "Milch kaufen", "2026-12-31"],
    ["Report on friday", "Report", "2027-01-01"],
    ["Steuer am 31.1.", "Steuer", "2027-01-31"],
    ["Zug 5.3.2028", "Zug", "2028-03-05"],
    ["Call in 2 weeks", "Call", "2027-01-12"],
  ])("%s", (text, title, due) => {
    expect(parse(text)).toMatchObject({ title, due });
  });
  test("time sets a reminder", () => {
    expect(parse("Zahnarzt morgen um 9:00")).toMatchObject({
      title: "Zahnarzt",
      due: "2026-12-30",
      reminder: new Date(2026, 11, 30, 9).toISOString(),
    });
    expect(parse("Call mum 5pm")?.reminder).toBe(
      new Date(2026, 11, 29, 17).toISOString(),
    );
    expect(parse("Anruf 8 Uhr")?.due).toBe("2026-12-30");
  });
  test("repetition", () => {
    const gym = parse("Gym every monday");
    expect(gym).toMatchObject({ title: "Gym", due: "2027-01-04" });
    expect(gym?.recurrence?.pattern).toMatchObject({
      type: "weekly",
      daysOfWeek: ["monday"],
    });
    expect(parse("Miete alle 3 Monate")?.recurrence?.pattern).toMatchObject({
      type: "absoluteMonthly",
      interval: 3,
    });
  });
  test.each([
    "Buy milk",
    "Morgenstern lesen",
    "Version 3.14 testen",
    "morgen",
    "32.13. feiern",
  ])('ignores "%s"', (text) => {
    expect(parse(text)).toBeNull();
  });
});

test("splitEmoji", () => {
  expect(splitEmoji("🛒 Groceries")).toEqual({
    emoji: "🛒",
    text: "Groceries",
  });
  expect(splitEmoji("✈️ Trips")).toEqual({ emoji: "✈️", text: "Trips" });
  expect(splitEmoji("2026 goals")).toEqual({ emoji: null, text: "2026 goals" });
});
