import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Bell,
  CalendarDays,
  Check,
  Paperclip,
  Repeat,
  Star,
  StickyNote,
  Sun,
} from "lucide-react";
import { memo, type MouseEvent, type ReactNode } from "react";
import { formatDay, formatInstant } from "@/lib/format";
import { t } from "@/lib/i18n";
import { openSearch, openTask } from "@/lib/router";
import { useUi } from "@/lib/ui-state";
import { cn } from "@/lib/utils";
import { shortKey } from "@/model/prefs";
import type { Task } from "@/model/types";
import { listTitle, setDone, setImportant } from "@/store/actions";
import { useStore } from "@/store/store";
import { categoryColor } from "./categories";

/** Round check mark; the hit area is larger than the circle. */
export function DoneButton({
  done,
  onToggle,
  small,
}: {
  done: boolean;
  onToggle: () => void;
  small?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={done ? t("markUndone") : t("markDone")}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className="group/check -m-2 shrink-0 p-2"
    >
      <span
        className={cn(
          "flex items-center justify-center rounded-full border-[1.5px] transition-colors",
          small ? "size-4" : "size-5",
          done
            ? "border-tint bg-tint text-background"
            : "border-muted-foreground/60 group-hover/check:border-tint",
        )}
      >
        <Check
          strokeWidth={3.5}
          className={cn(
            small ? "size-2.5" : "size-3",
            !done && "opacity-0 group-hover/check:opacity-40",
          )}
        />
      </span>
    </button>
  );
}

export function StarButton({
  important,
  onToggle,
}: {
  important: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={important}
      aria-label={important ? t("unmarkImportant") : t("markImportant")}
      title={important ? t("unmarkImportant") : t("markImportant")}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className="-m-2 shrink-0 p-2 text-muted-foreground hover:text-tint aria-pressed:text-tint"
    >
      <Star className={cn("size-4", important && "fill-current")} />
    </button>
  );
}

/** Text in which `#tags` start a search. */
function Title({ text }: { text: string }) {
  if (!text.includes("#")) return text;
  return text.split(/((?<!\S)#[\p{L}\p{N}_-]+)/u).map((part, i) =>
    part.startsWith("#") ? (
      // Not a button, because the title around it already is one.
      <span
        key={i}
        className="text-tint underline-offset-2 hover:underline"
        onClick={(e) => {
          e.stopPropagation();
          openSearch(part);
        }}
      >
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function Meta({
  icon,
  children,
  alert,
}: {
  icon?: ReactNode;
  children?: ReactNode;
  alert?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 [&_svg]:size-3",
        alert && "text-destructive",
      )}
    >
      {icon}
      {children}
    </span>
  );
}

function MetaLine({
  task,
  showList,
  viewId,
}: {
  task: Task;
  showList: boolean;
  viewId: string;
}) {
  const today = useStore((s) => s.today);
  const inMyDay = useStore(
    (s) => s.doc.prefs.myDay[shortKey(task.id)] === s.today,
  );
  const list = useStore((s) =>
    showList ? s.lists.find((l) => l.id === task.listId) : undefined,
  );
  const stepsDone = task.steps.filter((s) => s.done).length;
  const items = [
    inMyDay && viewId !== "myday" && (
      <Meta key="day" icon={<Sun />}>
        {t("myday")}
      </Meta>
    ),
    list && <Meta key="list">{listTitle(list)}</Meta>,
    task.steps.length > 0 && (
      <Meta key="steps">
        {t("stepsDone", { done: stepsDone, total: task.steps.length })}
      </Meta>
    ),
    task.due && (
      <Meta
        key="due"
        icon={<CalendarDays />}
        alert={!task.done && task.due < today}
      >
        {formatDay(task.due, today)}
      </Meta>
    ),
    task.recurrence && (
      <Meta key="repeat" icon={<Repeat aria-label={t("repeat")} />} />
    ),
    task.reminder && !task.done && (
      <Meta key="reminder" icon={<Bell />}>
        {formatInstant(task.reminder, today)}
      </Meta>
    ),
    task.note.trim() && (
      <Meta key="note" icon={<StickyNote aria-label={t("note")} />} />
    ),
    task.hasAttachments && (
      <Meta key="file" icon={<Paperclip aria-label={t("attach")} />} />
    ),
    ...task.categories.map((name) => (
      <Meta key={`c-${name}`}>
        <span
          className="size-2 rounded-full"
          style={{ background: categoryColor(name) }}
        />
        {name}
      </Meta>
    )),
  ].filter(Boolean);
  if (!items.length) return null;
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground text-xs">
      {items}
    </div>
  );
}

interface TaskRowProps {
  task: Task;
  viewId: string;
  showList: boolean;
  open: boolean;
  /** Ids in display order, for shift-click ranges. */
  getVisibleIds: () => string[];
}

function select(event: MouseEvent, id: string, getVisibleIds: () => string[]) {
  const { selection, anchor } = useUi.getState();
  if (event.shiftKey) {
    const ids = getVisibleIds();
    const [from, to] = [ids.indexOf(anchor ?? id), ids.indexOf(id)].sort(
      (a, b) => a - b,
    ) as [number, number];
    useUi.setState({
      selection: ids.slice(Math.max(0, from), to + 1),
      anchor: anchor ?? id,
    });
  } else if (event.metaKey || event.ctrlKey) {
    useUi.setState({
      selection: selection.includes(id)
        ? selection.filter((s) => s !== id)
        : [...selection, id],
      anchor: id,
    });
  } else {
    useUi.setState({ selection: [], anchor: id });
    openTask(id);
  }
}

export const TaskRow = memo(function TaskRow({
  task,
  viewId,
  showList,
  open,
  getVisibleIds,
}: TaskRowProps) {
  const selected = useUi((s) => s.selection.includes(task.id));
  const {
    setNodeRef,
    listeners,
    attributes,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    data: { type: "task" },
  });
  return (
    <li
      ref={setNodeRef}
      data-task-id={task.id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...listeners}
      onClick={(e) => select(e, task.id, getVisibleIds)}
      className={cn(
        "lazy-row group relative flex select-none items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-accent/60 pointer-coarse:py-3",
        "after:absolute after:inset-x-3 after:bottom-0 after:h-px after:bg-border/70 last:after:hidden",
        (open || selected) && "bg-accent hover:bg-accent",
        isDragging && "opacity-30",
      )}
    >
      <DoneButton
        done={task.done}
        onToggle={() => setDone([task.id], !task.done)}
      />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          aria-describedby={attributes["aria-describedby"]}
          className={cn(
            "block w-full break-words text-left leading-snug",
            task.done &&
              "text-muted-foreground line-through decoration-muted-foreground/50",
          )}
        >
          <Title text={task.title} />
        </button>
        <MetaLine task={task} showList={showList} viewId={viewId} />
      </div>
      <StarButton
        important={task.important}
        onToggle={() => setImportant([task.id], !task.important)}
      />
    </li>
  );
});
