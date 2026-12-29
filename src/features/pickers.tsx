/** Choosing due date, reminder and repetition. Used by the add bar and the details. */
import {
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  Repeat,
  Sunrise,
  X,
} from "lucide-react";
import { lazy, type ReactNode, Suspense, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/controls";
import { Popover } from "@/components/ui/popover";
import { addDays, at, fromKey, toKey, today as currentDay } from "@/lib/dates";
import { formatTime, weekdayName } from "@/lib/format";
import { formatDate, t, weekStartsOn } from "@/lib/i18n";
import {
  firstOccurrence,
  makeRecurrence,
  type Unit,
  unitOf,
  WEEKDAYS,
  WORKDAYS,
} from "@/lib/recurrence";
import { cn } from "@/lib/utils";
import type { DayKey, Recurrence, Weekday } from "@/model/types";

const Calendar = lazy(() => import("@/components/ui/calendar"));

/** Monday after `today`. */
const nextMonday = (today: DayKey) =>
  addDays(today, (8 - fromKey(today).getDay()) % 7 || 7);
const shortDay = (key: DayKey) =>
  formatDate(fromKey(key), { weekday: "short" });

function Row({
  icon,
  hint,
  destructive,
  onClick,
  children,
}: {
  icon: ReactNode;
  hint?: string;
  destructive?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-accent pointer-coarse:py-2.5 [&_svg]:size-4 [&_svg]:text-muted-foreground",
        destructive && "text-destructive [&_svg]:text-destructive",
      )}
    >
      {icon}
      <span className="flex-1">{children}</span>
      {hint && <span className="text-muted-foreground text-xs">{hint}</span>}
    </button>
  );
}

function LazyCalendar(props: {
  selected?: Date;
  onSelect: (date: Date) => void;
}) {
  return (
    <Suspense fallback={<div className="h-72 w-68" />}>
      <Calendar {...props} />
    </Suspense>
  );
}

interface PickerProps<T> {
  value: T | null;
  onChange: (value: T | null) => void;
  trigger: ReactNode;
}

/** Popover with quick choices and a second page for exact values. */
function PickerShell({
  trigger,
  children,
}: {
  trigger: ReactNode;
  children: (state: {
    custom: boolean;
    setCustom: (on: boolean) => void;
    close: () => void;
  }) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const change = (next: boolean) => {
    setOpen(next);
    if (next) setCustom(false);
  };
  return (
    <Popover
      trigger={trigger}
      open={open}
      onOpenChange={change}
      className="min-w-60"
    >
      {children({ custom, setCustom, close: () => setOpen(false) })}
    </Popover>
  );
}

export function DuePicker({ value, onChange, trigger }: PickerProps<DayKey>) {
  const today = currentDay();
  return (
    <PickerShell trigger={trigger}>
      {({ custom, setCustom, close }) => {
        const pick = (day: DayKey | null) => {
          onChange(day);
          close();
        };
        if (custom) {
          return (
            <LazyCalendar
              selected={value ? fromKey(value) : undefined}
              onSelect={(d) => pick(toKey(d))}
            />
          );
        }
        return (
          <>
            <Row
              icon={<CalendarDays />}
              hint={shortDay(today)}
              onClick={() => pick(today)}
            >
              {t("today")}
            </Row>
            <Row
              icon={<Sunrise />}
              hint={shortDay(addDays(today, 1))}
              onClick={() => pick(addDays(today, 1))}
            >
              {t("tomorrow")}
            </Row>
            <Row
              icon={<CalendarRange />}
              hint={shortDay(nextMonday(today))}
              onClick={() => pick(nextMonday(today))}
            >
              {t("nextWeek")}
            </Row>
            <Row icon={<CalendarPlus />} onClick={() => setCustom(true)}>
              {t("pickDate")}
            </Row>
            {value && (
              <Row destructive icon={<X />} onClick={() => pick(null)}>
                {t("removeDue")}
              </Row>
            )}
          </>
        );
      }}
    </PickerShell>
  );
}

export function ReminderPicker({
  value,
  onChange,
  trigger,
}: PickerProps<string>) {
  const today = currentDay();
  const hour = new Date().getHours();
  const later = hour < 21 ? at(today, Math.max(9, hour + 3)) : null;
  const tomorrow = at(addDays(today, 1), 9);
  const nextWeek = at(nextMonday(today), 9);
  const hint = (iso: string) =>
    `${shortDay(toKey(new Date(iso)))} ${formatTime(iso)}`;
  return (
    <PickerShell trigger={trigger}>
      {({ custom, setCustom, close }) => {
        const pick = (iso: string | null) => {
          onChange(iso);
          close();
        };
        if (custom)
          return (
            <ExactReminder value={value ?? later ?? tomorrow} onSave={pick} />
          );
        return (
          <>
            {later && (
              <Row
                icon={<CalendarClock />}
                hint={hint(later)}
                onClick={() => pick(later)}
              >
                {t("laterToday")}
              </Row>
            )}
            <Row
              icon={<Sunrise />}
              hint={hint(tomorrow)}
              onClick={() => pick(tomorrow)}
            >
              {t("tomorrow")}
            </Row>
            <Row
              icon={<CalendarRange />}
              hint={hint(nextWeek)}
              onClick={() => pick(nextWeek)}
            >
              {t("nextWeek")}
            </Row>
            <Row icon={<CalendarPlus />} onClick={() => setCustom(true)}>
              {t("pickDateTime")}
            </Row>
            {value && (
              <Row destructive icon={<X />} onClick={() => pick(null)}>
                {t("removeReminder")}
              </Row>
            )}
          </>
        );
      }}
    </PickerShell>
  );
}

function ExactReminder({
  value,
  onSave,
}: {
  value: string;
  onSave: (iso: string) => void;
}) {
  const initial = new Date(value);
  const [day, setDay] = useState(toKey(initial));
  const [time, setTime] = useState(initial.toTimeString().slice(0, 5));
  const save = () => {
    const [h = 9, m = 0] = time.split(":").map(Number);
    onSave(at(day, h, m));
  };
  return (
    <>
      <LazyCalendar
        selected={fromKey(day)}
        onSelect={(date) => setDay(toKey(date))}
      />
      <div className="flex gap-2 border-t p-2">
        <Input
          type="time"
          aria-label={t("time")}
          value={time}
          onChange={(e) => setTime(e.target.value)}
        />
        <Button onClick={save} disabled={!time}>
          {t("save")}
        </Button>
      </div>
    </>
  );
}

export function RepeatPicker({
  value,
  due,
  onChange,
  trigger,
}: PickerProps<Recurrence> & { due: DayKey | null }) {
  const start = due ?? currentDay();
  const presets: [string, Unit, Weekday[]?][] = [
    [t("daily"), "day"],
    [t("weekdays"), "week", WORKDAYS],
    [t("weekly"), "week"],
    [t("monthly"), "month"],
    [t("yearly"), "year"],
  ];
  return (
    <PickerShell trigger={trigger}>
      {({ custom, setCustom, close }) => {
        const pick = (recurrence: Recurrence | null) => {
          onChange(recurrence);
          close();
        };
        if (custom)
          return <CustomRepeat value={value} start={start} onSave={pick} />;
        return (
          <>
            {presets.map(([label, unit, days]) => (
              <Row
                key={label}
                icon={<Repeat />}
                onClick={() => pick(makeRecurrence(unit, 1, start, days))}
              >
                {label}
              </Row>
            ))}
            <Row icon={<CalendarPlus />} onClick={() => setCustom(true)}>
              {t("custom")}
            </Row>
            {value && (
              <Row destructive icon={<X />} onClick={() => pick(null)}>
                {t("removeRepeat")}
              </Row>
            )}
          </>
        );
      }}
    </PickerShell>
  );
}

function CustomRepeat({
  value,
  start,
  onSave,
}: {
  value: Recurrence | null;
  start: DayKey;
  onSave: (recurrence: Recurrence) => void;
}) {
  const [interval, setInterval] = useState(value?.pattern.interval ?? 1);
  const [unit, setUnit] = useState<Unit>(value ? unitOf(value) : "week");
  const [days, setDays] = useState<Weekday[]>(
    value?.pattern.daysOfWeek ?? [WEEKDAYS[fromKey(start).getDay()] as Weekday],
  );
  const toggle = (day: Weekday) =>
    setDays((now) =>
      now.includes(day)
        ? now.length > 1
          ? now.filter((d) => d !== day)
          : now
        : [...now, day],
    );
  return (
    <div className="flex w-72 flex-col gap-3 p-2">
      <div className="flex items-center gap-2 text-sm">
        {t("everyN")}
        <Input
          type="number"
          min={1}
          max={99}
          className="w-16"
          aria-label={t("everyN")}
          value={interval}
          onChange={(e) =>
            setInterval(
              Math.min(
                99,
                Math.max(1, Math.trunc(Number(e.target.value)) || 1),
              ),
            )
          }
        />
        <select
          value={unit}
          aria-label={t("repeat")}
          onChange={(e) => setUnit(e.target.value as Unit)}
          className="h-9 flex-1 rounded-lg border border-input bg-popover px-2"
        >
          {(["day", "week", "month", "year"] as const).map((u) => (
            <option key={u} value={u}>
              {t(u)}
            </option>
          ))}
        </select>
      </div>
      {unit === "week" && (
        <div className="flex justify-between">
          {WEEKDAYS.map((_, i) => {
            const index = (i + weekStartsOn) % 7;
            const day = WEEKDAYS[index] as Weekday;
            return (
              <button
                key={day}
                type="button"
                aria-pressed={days.includes(day)}
                title={weekdayName(index)}
                onClick={() => toggle(day)}
                className="size-9 rounded-full text-xs hover:bg-accent aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              >
                {weekdayName(index)}
              </button>
            );
          })}
        </div>
      )}
      <Button
        onClick={() => {
          const recurrence = makeRecurrence(unit, interval, start, days);
          onSave({
            ...recurrence,
            range: {
              ...recurrence.range,
              startDate: firstOccurrence(recurrence, start),
            },
          });
        }}
      >
        {t("save")}
      </Button>
    </div>
  );
}
