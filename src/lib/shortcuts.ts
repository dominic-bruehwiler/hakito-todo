/** Global keyboard shortcuts. */
import { ADD_INPUT_ID } from "@/features/add-task";
import { askDelete } from "@/features/task-menu";
import { shortKey } from "@/model/prefs";
import { SMART_VIEWS } from "@/model/types";
import { setDone, setImportant, setMyDay } from "@/store/actions";
import { resolveId, useStore } from "@/store/store";
import { currentRoute, openSearch, openTask, openView } from "./router";
import { clearSelection, toggleSidebar, useUi } from "./ui-state";

const isEditing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

function targets(): string[] {
  const { selection } = useUi.getState();
  const { taskId } = currentRoute();
  return selection.length ? selection : taskId ? [resolveId(taskId)] : [];
}

/** Opens the next or previous visible task. */
function step(direction: 1 | -1) {
  const rows = [...document.querySelectorAll<HTMLElement>("[data-task-id]")];
  if (!rows.length) return;
  const index = rows.findIndex((row) => row.dataset.taskId === targets()[0]);
  const next =
    rows[
      index < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, index + direction))
    ];
  if (!next) return;
  next.scrollIntoView({ block: "nearest" });
  clearSelection();
  openTask(next.dataset.taskId ?? null);
}

function onKeyDown(event: KeyboardEvent) {
  const { account, tasks, doc, today } = useStore.getState();
  // Open menus and dialogs handle their own keys.
  if (
    !account ||
    event.defaultPrevented ||
    document.querySelector('[role="dialog"], [role="menu"]')
  )
    return;
  const mod = event.metaKey || event.ctrlKey;
  const key = event.key.toLowerCase();
  const ids = targets();
  const chosen = ids.flatMap((id) => tasks[id] ?? []);
  const run = (action: () => void) => {
    event.preventDefault();
    action();
  };

  if (mod && !event.shiftKey && !event.altKey) {
    const view = SMART_VIEWS[Number(key) - 1];
    if (view) return run(() => openView(view));
    if (key === "f") return run(() => openSearch(""));
    if (key === "b") return run(toggleSidebar);
    if (key === "n") return run(focusAdd);
    if (!chosen.length) return;
    if (key === "d")
      return run(() => setDone(ids, !chosen.every((task) => task.done)));
    if (key === "i")
      return run(() =>
        setImportant(ids, !chosen.every((task) => task.important)),
      );
    if (key === "k")
      return run(() =>
        setMyDay(
          ids,
          !chosen.every((task) => doc.prefs.myDay[shortKey(task.id)] === today),
        ),
      );
    return;
  }
  if (isEditing(event.target) || mod || event.altKey) return;
  if (key === "n") run(focusAdd);
  else if (key === "/") run(() => openSearch(""));
  else if (key === "?") run(() => useUi.setState({ dialog: "shortcuts" }));
  else if (key === "arrowdown") run(() => step(1));
  else if (key === "arrowup") run(() => step(-1));
  else if ((key === "delete" || key === "backspace") && chosen.length)
    run(() => askDelete(ids));
  else if (key === "escape") {
    if (useUi.getState().selection.length) clearSelection();
    else openTask(null);
  }
}

const focusAdd = () => document.getElementById(ADD_INPUT_ID)?.focus();

export function startShortcuts(): () => void {
  window.addEventListener("keydown", onKeyDown);
  return () => window.removeEventListener("keydown", onKeyDown);
}
