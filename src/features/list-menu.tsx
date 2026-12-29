/** Options of a view: icon, theme, visibility, export and deletion. */
import {
  CircleSlash,
  Copy,
  Eye,
  EyeOff,
  FolderInput,
  Mail,
  MoreHorizontal,
  Palette,
  Pencil,
  Printer,
  Smile,
  Trash2,
  Users,
} from "lucide-react";
import { IconButton } from "@/components/ui/button";
import {
  DropdownMenu,
  MenuItem,
  MenuSeparator,
  MenuSub,
} from "@/components/ui/menu";
import { t } from "@/lib/i18n";
import { openExternal, printPage } from "@/lib/platform";
import { currentRoute, openView } from "@/lib/router";
import { confirm, useUi } from "@/lib/ui-state";
import { cn, splitEmoji } from "@/lib/utils";
import { shortKey } from "@/model/prefs";
import { isSmartView, type TaskList } from "@/model/types";
import { filterTasks } from "@/model/views";
import {
  deleteList,
  duplicateList,
  listTitle,
  renameList,
  setApp,
  setView,
} from "@/store/actions";
import { useStore } from "@/store/store";
import { useViewOptions } from "./task-view";

export const TINTS = ["clay", "amber", "moss", "lagoon", "indigo", "plum"];
const ICONS = [
  "🏠",
  "🛒",
  "💼",
  "📚",
  "✈️",
  "🎁",
  "🎯",
  "💡",
  "🌱",
  "🍳",
  "🏃",
  "🎵",
  "💊",
  "🚗",
  "💶",
  "🐾",
  "🧹",
  "🛠️",
  "📷",
  "🎬",
  "🧘",
  "☕",
  "⚽",
  "❤️",
];

export function askDeleteList(list: TaskList) {
  confirm({
    title: t("confirmList", { name: listTitle(list) }),
    description: t("cannotUndo"),
    action: t("delete"),
    onConfirm: () => {
      if (currentRoute().view === list.id) openView("myday");
      deleteList(list.id);
    },
  });
}

/** Plain-text version of the open tasks for the mail program. */
function emailList(viewId: string, title: string) {
  const { tasks, doc, today } = useStore.getState();
  const lines = filterTasks(tasks, viewId, doc.prefs, today)
    .filter((task) => !task.done)
    .flatMap((task) => [
      `☐ ${task.title}`,
      ...task.steps.map((s) => `    ${s.done ? "☑" : "☐"} ${s.title}`),
    ]);
  void openExternal(
    `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(lines.join("\r\n"))}`,
  );
}

/** Moves a list into a group, or out of all groups with `null`. */
export function moveToGroup(listId: string, groupId: string | null) {
  const { groups, listOrder } = useStore.getState().doc.prefs.app;
  const key = shortKey(listId);
  setApp({
    groups: groups.map((g) => {
      const rest = g.lists.filter((k) => k !== key);
      return { ...g, lists: g.id === groupId ? [...rest, key] : rest };
    }),
    listOrder: [
      ...listOrder.filter((k) => k !== key),
      ...(groupId ? [] : [key]),
    ],
  });
}

/** Entries that also appear in the sidebar's context menu. */
export function ListItems({ list }: { list: TaskList }) {
  const groups = useStore((s) => s.doc.prefs.app.groups);
  const key = shortKey(list.id);
  const editable = list.kind === "custom";
  return (
    <>
      {editable && (
        <MenuItem
          icon={<Pencil />}
          onSelect={() =>
            setTimeout(() => useUi.setState({ renaming: list.id }))
          }
        >
          {t("rename")}
        </MenuItem>
      )}
      {editable && groups.length > 0 && (
        <MenuSub icon={<FolderInput />} label={t("moveToGroup")}>
          {groups.map((group) => (
            <MenuItem
              key={group.id}
              checked={group.lists.includes(key)}
              onSelect={() => moveToGroup(list.id, group.id)}
            >
              {group.name}
            </MenuItem>
          ))}
          <MenuItem onSelect={() => moveToGroup(list.id, null)}>
            {t("noGroup")}
          </MenuItem>
        </MenuSub>
      )}
      <MenuItem
        icon={<Copy />}
        onSelect={() => openView(duplicateList(list.id))}
      >
        {t("duplicate")}
      </MenuItem>
      {editable && list.owner && (
        <>
          <MenuSeparator />
          <MenuItem
            destructive
            icon={<Trash2 />}
            onSelect={() => askDeleteList(list)}
          >
            {t("deleteList")}
          </MenuItem>
        </>
      )}
    </>
  );
}

export function ListMenu({ viewId }: { viewId: string }) {
  const list = useStore((s) => s.lists.find((l) => l.id === viewId));
  const cloud = useStore((s) => s.mode === "microsoft");
  const { theme, hideCompleted } = useViewOptions(viewId);
  const title = list ? listTitle(list) : isSmartView(viewId) ? t(viewId) : "";
  const setIcon = (icon: string | null) => {
    if (list)
      renameList(
        list.id,
        [icon, splitEmoji(list.name).text].filter(Boolean).join(" "),
      );
  };
  return (
    <DropdownMenu
      trigger={
        <IconButton label={t("moreOptions")} className="-mr-2">
          <MoreHorizontal />
        </IconButton>
      }
    >
      <MenuSub icon={<Palette />} label={t("theme")}>
        <div className="flex gap-1 p-1.5">
          {[undefined, ...TINTS].map((tint) => (
            <MenuItem
              key={tint ?? "neutral"}
              aria-label={tint ?? "neutral"}
              data-tint={tint}
              className={cn(
                "size-9 justify-center p-0",
                theme === tint && "ring-2 ring-ring",
              )}
              onSelect={() => setView(viewId, { theme: tint })}
            >
              <span
                className={cn(
                  "mx-auto block size-5 rounded-full",
                  tint ? "bg-tint" : "bg-foreground",
                )}
              />
            </MenuItem>
          ))}
        </div>
      </MenuSub>
      {list?.kind === "custom" && (
        <MenuSub icon={<Smile />} label={t("icon")}>
          <div className="grid grid-cols-6 p-1">
            {ICONS.map((icon) => (
              <MenuItem
                key={icon}
                className="size-9 justify-center p-0 text-lg"
                onSelect={() => setIcon(icon)}
              >
                <span className="block text-center">{icon}</span>
              </MenuItem>
            ))}
          </div>
          <MenuItem icon={<CircleSlash />} onSelect={() => setIcon(null)}>
            {t("removeIcon")}
          </MenuItem>
        </MenuSub>
      )}
      {(list || viewId === "myday") && (
        <MenuItem
          icon={hideCompleted ? <Eye /> : <EyeOff />}
          onSelect={() => setView(viewId, { hideCompleted: !hideCompleted })}
        >
          {hideCompleted ? t("showCompleted") : t("hideCompleted")}
        </MenuItem>
      )}
      <MenuItem icon={<Printer />} onSelect={() => setTimeout(printPage, 200)}>
        {t("print")}
      </MenuItem>
      <MenuItem icon={<Mail />} onSelect={() => emailList(viewId, title)}>
        {t("email")}
      </MenuItem>
      {/* Graph has no API for invitations, so sharing continues in Microsoft's own app. */}
      {cloud && list?.kind === "custom" && (
        <MenuItem
          icon={<Users />}
          onSelect={() => openExternal("https://to-do.office.com/tasks/")}
        >
          {t("share")}
        </MenuItem>
      )}
      {list && (
        <>
          <MenuSeparator />
          <ListItems list={list} />
        </>
      )}
    </DropdownMenu>
  );
}
