import { Bell, CalendarDays, Plus, Repeat, Sparkles, X } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatDay, formatInstant, formatRecurrence } from "@/lib/format";
import { t } from "@/lib/i18n";
import { parseSmartDate } from "@/lib/smart-date";
import { cn } from "@/lib/utils";
import type { DayKey, Recurrence } from "@/model/types";
import { addTask } from "@/store/actions";
import { usePrefs, useStore } from "@/store/store";
import { DuePicker, ReminderPicker, RepeatPicker } from "./pickers";

export const ADD_INPUT_ID = "add-task";

/** Input line that turns text like "Report tomorrow 3pm" into a dated task. */
export function AddTask({
  viewId,
  listId,
}: {
  viewId: string;
  listId?: string;
}) {
  const [text, setText] = useState("");
  const [due, setDue] = useState<DayKey | null>(null);
  const [reminder, setReminder] = useState<string | null>(null);
  const [recurrence, setRecurrence] = useState<Recurrence | null>(null);
  /** Text for which the user rejected the recognised date. */
  const [ignored, setIgnored] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const today = useStore((s) => s.today);
  const { smartDates } = usePrefs().app;

  const smart = smartDates && text !== ignored ? parseSmartDate(text) : null;
  const effective = {
    due: due ?? smart?.due ?? null,
    reminder: reminder ?? smart?.reminder ?? null,
    recurrence: recurrence ?? smart?.recurrence ?? null,
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const title = (smart?.title ?? text).trim();
    if (!title) return;
    const planned =
      viewId === "planned" && !effective.due && !effective.reminder
        ? today
        : effective.due;
    addTask({
      title,
      listId,
      ...effective,
      due: planned ?? effective.recurrence?.range.startDate ?? null,
      important: viewId === "important",
      myDay: viewId === "myday",
    });
    setText("");
    setDue(null);
    setReminder(null);
    setRecurrence(null);
    input.current?.focus();
  };

  const chip =
    "h-8 px-2 text-muted-foreground font-normal data-[set=true]:text-foreground";
  return (
    <form
      onSubmit={submit}
      className="no-print group rounded-xl border bg-background shadow-xs transition-shadow focus-within:border-ring focus-within:shadow-sm"
    >
      <div className="flex items-center gap-3 px-3">
        <Plus className="size-5 shrink-0 text-tint" />
        <input
          ref={input}
          id={ADD_INPUT_ID}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
          placeholder={viewId === "myday" ? t("addTaskMyDay") : t("addTask")}
          aria-label={t("addTask")}
          autoComplete="off"
          enterKeyHint="done"
          maxLength={255}
          className="h-12 min-w-0 flex-1 bg-transparent placeholder:text-muted-foreground"
        />
      </div>
      <div
        className={cn(
          "flex-wrap items-center gap-1 px-2 pb-2",
          text ? "flex" : "hidden",
        )}
      >
        <DuePicker
          value={effective.due}
          onChange={setDue}
          trigger={
            <Button
              variant="ghost"
              className={chip}
              data-set={!!effective.due}
              aria-label={t("dueDate")}
            >
              <CalendarDays />{" "}
              {effective.due && formatDay(effective.due, today)}
            </Button>
          }
        />
        <ReminderPicker
          value={effective.reminder}
          onChange={setReminder}
          trigger={
            <Button
              variant="ghost"
              className={chip}
              data-set={!!effective.reminder}
              aria-label={t("remind")}
            >
              <Bell />{" "}
              {effective.reminder && formatInstant(effective.reminder, today)}
            </Button>
          }
        />
        <RepeatPicker
          value={effective.recurrence}
          due={effective.due}
          onChange={setRecurrence}
          trigger={
            <Button
              variant="ghost"
              className={chip}
              data-set={!!effective.recurrence}
              aria-label={t("repeat")}
            >
              <Repeat />{" "}
              {effective.recurrence && formatRecurrence(effective.recurrence)}
            </Button>
          }
        />
        {smart && (
          <Button
            variant="ghost"
            className={chip}
            onClick={() => setIgnored(text)}
            title={t("smartDates")}
          >
            <Sparkles /> <X />
          </Button>
        )}
        <Button type="submit" size="sm" className="ml-auto">
          {t("add")}
        </Button>
      </div>
    </form>
  );
}
