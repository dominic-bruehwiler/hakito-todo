/** Details of one task: third column on wide screens, full screen on phones. */
import {
  ArrowLeft,
  Bell,
  CalendarDays,
  Download,
  ExternalLink,
  ListPlus,
  MoreVertical,
  Paperclip,
  Plus,
  Repeat,
  Sun,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import {
  type ComponentProps,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { TitlebarSpace } from "@/components/titlebar-space";
import { IconButton } from "@/components/ui/button";
import { DropdownMenu, MenuItem } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { toKey } from "@/lib/dates";
import { formatDay, formatInstant, formatRecurrence } from "@/lib/format";
import { t } from "@/lib/i18n";
import { openExternal, saveFile } from "@/lib/platform";
import { reportError } from "@/lib/report-error";
import { openTask } from "@/lib/router";
import { confirm } from "@/lib/ui-state";
import { cn, formatBytes, isTempId } from "@/lib/utils";
import { shortKey } from "@/model/prefs";
import type { Attachment, Step, Task } from "@/model/types";
import {
  addStep,
  deleteStep,
  patchStep,
  patchTask,
  promoteStep,
  setDone,
  setImportant,
  setMyDay,
  viewKey,
} from "@/store/actions";
import {
  addFile,
  listFiles,
  MAX_FILE,
  readFile,
  removeFile,
} from "@/store/attachments";
import { usePrefs, useStore } from "@/store/store";
import { refreshTask } from "@/store/sync";
import { categoryColor, DEFAULT_CATEGORIES } from "./categories";
import { DuePicker, ReminderPicker, RepeatPicker } from "./pickers";
import { askDelete } from "./task-menu";
import { DoneButton, StarButton } from "./task-row";

export function TaskDetail({ taskId }: { taskId: string }) {
  const task = useStore((s) => s.tasks[taskId]);
  const theme = usePrefs().views[viewKey(task?.listId ?? "")]?.theme;
  useEffect(() => {
    // Offline is fine: the cached version stays visible.
    refreshTask(taskId).catch(() => {});
  }, [taskId]);
  if (!task) return null;
  return (
    <aside
      data-tint={theme}
      aria-label={task.title}
      className="no-print safe-top safe-bottom fixed inset-0 z-30 flex animate-slide flex-col bg-background sm:left-auto sm:w-96 sm:border-l sm:shadow-xl lg:static lg:w-90 lg:shrink-0 lg:animate-none lg:bg-sidebar lg:shadow-none"
    >
      {/* Below `sm` the details cover the whole window. */}
      <TitlebarSpace className="max-sm:in-[.overlay-titlebar]:block" />
      <Fields task={task} />
    </aside>
  );
}

function Fields({ task }: { task: Task }) {
  const today = useStore((s) => s.today);
  const inMyDay = useStore(
    (s) => s.doc.prefs.myDay[shortKey(task.id)] === s.today,
  );
  const footer =
    task.done && task.completedAt
      ? t("completedOn", {
          date: formatDay(toKey(new Date(task.completedAt)), today),
        })
      : task.createdAt &&
        t("createdOn", {
          date: formatDay(toKey(new Date(task.createdAt)), today),
        });
  return (
    <>
      <div
        data-tauri-drag-region="deep"
        className="flex items-start gap-3 px-4 pt-4 pb-2"
      >
        <IconButton
          label={t("back")}
          className="-mt-1.5 -ml-2 sm:hidden"
          onClick={() => openTask(null)}
        >
          <ArrowLeft />
        </IconButton>
        <div className="pt-0.5">
          <DoneButton
            done={task.done}
            onToggle={() => setDone([task.id], !task.done)}
          />
        </div>
        <GrowingText
          value={task.title}
          label={t("title")}
          singleLine
          maxLength={255}
          className={cn(
            "font-semibold text-lg leading-snug",
            task.done && "text-muted-foreground line-through",
          )}
          onSave={(title) =>
            title.trim() && patchTask(task.id, { title: title.trim() })
          }
        />
        <div className="pt-1">
          <StarButton
            important={task.important}
            onToggle={() => setImportant([task.id], !task.important)}
          />
        </div>
      </div>
      <div className="scroller flex-1 px-4 pb-6">
        <Steps task={task} />
        <div className="mt-4 divide-y divide-border/70 border-y">
          <Property
            icon={<Sun />}
            active={inMyDay}
            onClear={inMyDay ? () => setMyDay([task.id], false) : undefined}
            clearLabel={t("removeFromMyDay")}
            onClick={() => setMyDay([task.id], !inMyDay)}
          >
            {inMyDay ? t("addedToMyDay") : t("addToMyDay")}
          </Property>
          <ReminderPicker
            value={task.reminder}
            onChange={(reminder) => patchTask(task.id, { reminder })}
            trigger={
              <Property
                icon={<Bell />}
                active={!!task.reminder}
                clearLabel={t("removeReminder")}
                onClear={
                  task.reminder
                    ? () => patchTask(task.id, { reminder: null })
                    : undefined
                }
              >
                {task.reminder
                  ? formatInstant(task.reminder, today)
                  : t("remind")}
              </Property>
            }
          />
          <DuePicker
            value={task.due}
            onChange={(due) => patchTask(task.id, { due })}
            trigger={
              <Property
                icon={<CalendarDays />}
                active={!!task.due}
                alert={!task.done && !!task.due && task.due < today}
                clearLabel={t("removeDue")}
                onClear={
                  task.due ? () => patchTask(task.id, { due: null }) : undefined
                }
              >
                {task.due
                  ? t("dueOn", { date: formatDay(task.due, today) })
                  : t("dueDate")}
              </Property>
            }
          />
          <RepeatPicker
            value={task.recurrence}
            due={task.due}
            onChange={(recurrence) =>
              patchTask(
                task.id,
                recurrence
                  ? { recurrence, due: recurrence.range.startDate }
                  : { recurrence },
              )
            }
            trigger={
              <Property
                icon={<Repeat />}
                active={!!task.recurrence}
                clearLabel={t("removeRepeat")}
                onClear={
                  task.recurrence
                    ? () => patchTask(task.id, { recurrence: null })
                    : undefined
                }
              >
                {task.recurrence
                  ? formatRecurrence(task.recurrence)
                  : t("repeat")}
              </Property>
            }
          />
          <Categories task={task} />
          <Files task={task} />
          {task.links.map(
            (link) =>
              link.url && (
                <Property
                  key={link.id}
                  icon={<ExternalLink />}
                  active
                  onClick={() => openExternal(link.url ?? "")}
                >
                  {link.name || link.app || t("open")}
                </Property>
              ),
          )}
        </div>
        <GrowingText
          value={task.note}
          label={t("note")}
          placeholder={t("note")}
          className="mt-4 min-h-32 text-sm leading-relaxed"
          onSave={(note) => patchTask(task.id, { note })}
        />
      </div>
      <footer className="flex items-center border-t px-2 py-1 text-muted-foreground text-xs">
        <IconButton label={t("closeDetails")} onClick={() => openTask(null)}>
          <X />
        </IconButton>
        <span className="flex-1 text-center">{footer}</span>
        <IconButton
          label={t("deleteTask")}
          onClick={() => askDelete([task.id])}
        >
          <Trash2 />
        </IconButton>
      </footer>
    </>
  );
}

/**
 * Textarea that grows with its content. Saves shortly after typing stops and on
 * blur; changes from the server are taken over while it is not focused.
 */
function GrowingText({
  value,
  onSave,
  label,
  singleLine,
  className,
  ...props
}: {
  value: string;
  onSave: (value: string) => void;
  label: string;
  singleLine?: boolean;
} & Omit<ComponentProps<"textarea">, "value">) {
  const [draft, setDraft] = useState<string | null>(null);
  const latest = useRef({ draft, value, onSave });
  latest.current = { draft, value, onSave };
  const save = useCallback(() => {
    const now = latest.current;
    if (now.draft !== null && now.draft !== now.value) now.onSave(now.draft);
  }, []);
  useEffect(() => {
    if (draft === null) return;
    const timer = setTimeout(save, 600);
    return () => clearTimeout(timer);
  }, [draft, save]);
  // Also save when the panel closes before the timer fires.
  useEffect(() => save, [save]);
  return (
    <textarea
      {...props}
      rows={1}
      aria-label={label}
      value={draft ?? value}
      onChange={(e) =>
        setDraft(
          singleLine ? e.target.value.replace(/\n/g, " ") : e.target.value,
        )
      }
      onBlur={() => {
        save();
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (singleLine && e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className={cn(
        "field-sizing-content w-full min-w-0 resize-none bg-transparent placeholder:text-muted-foreground",
        className,
      )}
    />
  );
}

/** Row with icon, text and an optional clear button. Works as a popover trigger. */
function Property({
  icon,
  active,
  alert,
  onClear,
  clearLabel,
  children,
  ...props
}: {
  icon: ReactNode;
  active?: boolean;
  alert?: boolean;
  onClear?: () => void;
  clearLabel?: string;
} & ComponentProps<"button">) {
  return (
    <div className="group/prop flex items-center">
      <button
        type="button"
        {...props}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-3 rounded-md px-1 py-3 text-left text-sm hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0",
          active ? "text-tint" : "text-muted-foreground",
          alert && "text-destructive hover:text-destructive",
        )}
      >
        {icon}
        <span className="truncate">{children}</span>
      </button>
      {onClear && (
        <button
          type="button"
          aria-label={clearLabel}
          title={clearLabel}
          onClick={onClear}
          className="rounded-md p-2 text-muted-foreground opacity-0 hover:bg-accent focus-visible:opacity-100 group-hover/prop:opacity-100 pointer-coarse:opacity-100"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

// Steps ---------------------------------------------------------------------

function Steps({ task }: { task: Task }) {
  const [text, setText] = useState("");
  const submit = () => {
    if (text.trim()) addStep(task.id, text.trim());
    setText("");
  };
  return (
    <div>
      <ul>
        {task.steps.map((step) => (
          <StepRow key={step.id} taskId={task.id} step={step} />
        ))}
      </ul>
      <div className="flex items-center gap-3 py-2 pl-0.5">
        <Plus className="size-4 text-tint" />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={submit}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder={task.steps.length ? t("nextStep") : t("addStep")}
          aria-label={t("addStep")}
          maxLength={255}
          enterKeyHint="next"
          className="min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted-foreground"
        />
      </div>
    </div>
  );
}

function StepRow({ taskId, step }: { taskId: string; step: Step }) {
  return (
    <li className="flex items-start gap-3 border-border/70 border-b py-2 pl-0.5">
      <div className="pt-0.5">
        <DoneButton
          small
          done={step.done}
          onToggle={() => patchStep(taskId, step.id, { done: !step.done })}
        />
      </div>
      <GrowingText
        value={step.title}
        label={t("title")}
        singleLine
        maxLength={255}
        className={cn(
          "text-sm",
          step.done && "text-muted-foreground line-through",
        )}
        onSave={(title) =>
          title.trim()
            ? patchStep(taskId, step.id, { title: title.trim() })
            : deleteStep(taskId, step.id)
        }
      />
      <DropdownMenu
        trigger={
          <button
            type="button"
            aria-label={t("moreOptions")}
            className="-m-1 rounded-md p-1.5 text-muted-foreground hover:bg-accent"
          >
            <MoreVertical className="size-3.5" />
          </button>
        }
      >
        <MenuItem
          icon={<ListPlus />}
          onSelect={() => promoteStep(taskId, step)}
        >
          {t("promoteStep")}
        </MenuItem>
        <MenuItem
          destructive
          icon={<Trash2 />}
          onSelect={() => deleteStep(taskId, step.id)}
        >
          {t("deleteStep")}
        </MenuItem>
      </DropdownMenu>
    </li>
  );
}

// Categories ----------------------------------------------------------------

function Categories({ task }: { task: Task }) {
  const tasks = useStore((s) => s.tasks);
  const [text, setText] = useState("");
  const known = [
    ...new Set([
      ...DEFAULT_CATEGORIES,
      ...Object.values(tasks).flatMap((other) => other.categories),
    ]),
  ];
  const toggle = (name: string) =>
    patchTask(task.id, {
      categories: task.categories.includes(name)
        ? task.categories.filter((c) => c !== name)
        : [...task.categories, name],
    });
  return (
    <Popover
      className="w-64"
      trigger={
        <Property icon={<Tag />} active={task.categories.length > 0}>
          {task.categories.join(", ") || t("categories")}
        </Property>
      }
    >
      {known.map((name) => (
        <label
          key={name}
          className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm hover:bg-accent pointer-coarse:py-2.5"
        >
          <span
            className="size-2.5 rounded-full"
            style={{ background: categoryColor(name) }}
          />
          <span className="flex-1 truncate">{name}</span>
          <input
            type="checkbox"
            className="accent-primary"
            checked={task.categories.includes(name)}
            onChange={() => toggle(name)}
          />
        </label>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const name = text.trim();
          if (name && !task.categories.includes(name)) toggle(name);
          setText("");
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("addCategory")}
          aria-label={t("addCategory")}
          maxLength={60}
          className="w-full bg-transparent px-2.5 py-2 text-sm placeholder:text-muted-foreground"
        />
      </form>
    </Popover>
  );
}

// Files ---------------------------------------------------------------------

function Files({ task }: { task: Task }) {
  const [files, setFiles] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const local = useStore((s) => s.mode === "local");
  const { id: taskId, hasAttachments } = task;
  const unsynced = !local && isTempId(taskId);

  useEffect(() => {
    let active = true;
    // Read from the store: edits to other fields must not reload the files.
    const current = useStore.getState().tasks[taskId];
    const load =
      current && hasAttachments && !unsynced
        ? listFiles(current)
        : Promise.resolve([]);
    load.then((found) => active && setFiles(found)).catch(() => {});
    return () => {
      active = false;
    };
  }, [taskId, hasAttachments, unsynced]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      setFiles(await listFiles(task));
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };
  const upload = (chosen: File[]) =>
    run(async () => {
      for (const file of chosen) {
        if (file.size > MAX_FILE)
          toast.error(t("attachTooBig", { name: file.name }));
        else await addFile(task, file);
      }
    });

  return (
    <div>
      {files.map((file) => (
        <Property
          key={file.id}
          icon={<Download />}
          active
          title={t("download")}
          clearLabel={t("delete")}
          onClick={() =>
            void readFile(task, file)
              .then((blob) => saveFile(blob, file.name))
              .catch(reportError)
          }
          onClear={() =>
            confirm({
              title: t("confirmAttachment", { name: file.name }),
              description: t("cannotUndo"),
              action: t("delete"),
              onConfirm: () => void run(() => removeFile(task, file)),
            })
          }
        >
          {file.name}{" "}
          <span className="text-muted-foreground text-xs">
            {formatBytes(file.size)}
          </span>
        </Property>
      ))}
      <Property
        icon={<Paperclip />}
        disabled={busy}
        title={t("attachHint")}
        onClick={() =>
          unsynced ? toast(t("attachPending")) : input.current?.click()
        }
      >
        {busy ? t("uploading") : t("attach")}
      </Property>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          void upload([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
