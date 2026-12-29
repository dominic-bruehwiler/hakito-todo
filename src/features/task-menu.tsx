/** Context menu for one or several tasks. */
import {
  CalendarDays,
  CalendarX,
  CircleCheck,
  Copy,
  FolderInput,
  ListPlus,
  Star,
  Sun,
  Sunrise,
  Trash2,
} from "lucide-react";
import { MenuItem, MenuSeparator, MenuSub } from "@/components/ui/menu";
import { addDays } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { currentRoute, openTask, openView } from "@/lib/router";
import { clearSelection, confirm } from "@/lib/ui-state";
import { shortKey } from "@/model/prefs";
import {
  createListFromTask,
  deleteTasks,
  listTitle,
  patchTasks,
  setDone,
  setImportant,
  setMyDay,
  transferTasks,
} from "@/store/actions";
import { useStore } from "@/store/store";

export function askDelete(ids: string[]) {
  const { tasks, doc } = useStore.getState();
  const run = () => {
    if (ids.includes(currentRoute().taskId ?? "")) openTask(null);
    deleteTasks(ids);
    clearSelection();
  };
  if (!doc.prefs.app.confirmDelete) return run();
  confirm({
    title:
      ids.length > 1
        ? t("confirmTasks", { n: ids.length })
        : t("confirmTask", { name: tasks[ids[0] ?? ""]?.title ?? "" }),
    description: t("cannotUndo"),
    action: t("delete"),
    onConfirm: run,
  });
}

export function TaskMenuItems({ ids }: { ids: string[] }) {
  const { tasks, lists, doc, today } = useStore.getState();
  const chosen = ids.flatMap((id) => tasks[id] ?? []);
  const first = chosen[0];
  if (!first) return null;
  const allDone = chosen.every((task) => task.done);
  const allImportant = chosen.every((task) => task.important);
  const allInMyDay = chosen.every(
    (task) => doc.prefs.myDay[shortKey(task.id)] === today,
  );
  const targets = lists.filter((list) => list.kind !== "flagged");
  const transfer = (listId: string, keep: boolean) => {
    if (!keep && ids.includes(currentRoute().taskId ?? "")) openTask(null);
    transferTasks(ids, listId, keep);
    clearSelection();
  };
  return (
    <>
      <MenuItem icon={<Sun />} onSelect={() => setMyDay(ids, !allInMyDay)}>
        {allInMyDay ? t("removeFromMyDay") : t("addToMyDay")}
      </MenuItem>
      <MenuItem
        icon={<Star />}
        onSelect={() => setImportant(ids, !allImportant)}
      >
        {allImportant ? t("unmarkImportant") : t("markImportant")}
      </MenuItem>
      <MenuItem icon={<CircleCheck />} onSelect={() => setDone(ids, !allDone)}>
        {allDone ? t("markUndone") : t("markDone")}
      </MenuItem>
      <MenuSeparator />
      <MenuItem
        icon={<CalendarDays />}
        onSelect={() => patchTasks(ids, { due: today })}
      >
        {t("dueToday")}
      </MenuItem>
      <MenuItem
        icon={<Sunrise />}
        onSelect={() => patchTasks(ids, { due: addDays(today, 1) })}
      >
        {t("dueTomorrow")}
      </MenuItem>
      {chosen.some((task) => task.due) && (
        <MenuItem
          icon={<CalendarX />}
          onSelect={() => patchTasks(ids, { due: null })}
        >
          {t("removeDue")}
        </MenuItem>
      )}
      <MenuSeparator />
      {ids.length === 1 && (
        <MenuItem
          icon={<ListPlus />}
          onSelect={() => {
            const listId = createListFromTask(first.id);
            if (listId) openView(listId);
          }}
        >
          {t("createListFromTask")}
        </MenuItem>
      )}
      <MenuSub icon={<FolderInput />} label={t("moveTo")}>
        {targets.map((list) => (
          <MenuItem
            key={list.id}
            disabled={chosen.every((task) => task.listId === list.id)}
            onSelect={() => transfer(list.id, false)}
          >
            {listTitle(list)}
          </MenuItem>
        ))}
      </MenuSub>
      <MenuSub icon={<Copy />} label={t("copyTo")}>
        {targets.map((list) => (
          <MenuItem key={list.id} onSelect={() => transfer(list.id, true)}>
            {listTitle(list)}
          </MenuItem>
        ))}
      </MenuSub>
      <MenuSeparator />
      <MenuItem destructive icon={<Trash2 />} onSelect={() => askDelete(ids)}>
        {ids.length > 1 ? t("deleteTasks", { n: ids.length }) : t("deleteTask")}
      </MenuItem>
    </>
  );
}
