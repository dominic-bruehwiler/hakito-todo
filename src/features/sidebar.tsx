import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  CalendarDays,
  CheckCheck,
  ChevronRight,
  CloudOff,
  FolderPlus,
  Home,
  Infinity as All,
  Keyboard,
  List,
  LogOut,
  Mail,
  PanelLeft,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Star,
  Sun,
  Trash2,
  TriangleAlert,
  Users,
} from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { signIn } from "@/auth";
import { TitlebarSpace } from "@/components/titlebar-space";
import { Button, IconButton } from "@/components/ui/button";
import {
  ContextMenu,
  DropdownMenu,
  MenuItem,
  MenuSeparator,
} from "@/components/ui/menu";
import { t } from "@/lib/i18n";
import { openSearch, openView } from "@/lib/router";
import { confirm, toggleSidebar, useUi } from "@/lib/ui-state";
import { cn, splitEmoji } from "@/lib/utils";
import type { Group } from "@/model/prefs";
import { SMART_VIEWS, type SmartView, type TaskList } from "@/model/types";
import { inMyDay, sidebarTree } from "@/model/views";
import {
  createGroup,
  createList,
  deleteGroup,
  listTitle,
  patchGroup,
  renameList,
  viewKey,
} from "@/store/actions";
import { signOut } from "@/store/session";
import { usePrefs, useStore } from "@/store/store";
import { sync } from "@/store/sync";
import { EditableName } from "./editable-name";
import { ListItems } from "./list-menu";

export const VIEW_ICONS: Record<SmartView, ReactNode> = {
  myday: <Sun />,
  important: <Star />,
  planned: <CalendarDays />,
  all: <All />,
  completed: <CheckCheck />,
};

/** Open tasks per list and smart view, computed in one pass. */
function useCounts(): Record<string, number> {
  const tasks = useStore((s) => s.tasks);
  const today = useStore((s) => s.today);
  const prefs = usePrefs();
  return useMemo(() => {
    const counts: Record<string, number> = {};
    const add = (key: string) => {
      counts[key] = (counts[key] ?? 0) + 1;
    };
    for (const task of Object.values(tasks)) {
      if (task.done) continue;
      add(task.listId);
      add("all");
      if (task.important) add("important");
      if (task.due || task.reminder) add("planned");
      if (inMyDay(task, prefs, today)) add("myday");
    }
    return counts;
  }, [tasks, prefs, today]);
}

const rowClass =
  "flex w-full min-w-0 items-center gap-3 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-accent pointer-coarse:py-2.5 aria-[current=page]:bg-accent aria-[current=page]:font-medium [&_svg]:size-4 [&_svg]:shrink-0";

export function Sidebar({
  viewId,
  className,
}: {
  viewId: string | null;
  className?: string;
}) {
  const lists = useStore((s) => s.lists);
  const prefs = usePrefs();
  const counts = useCounts();
  const tree = useMemo(() => sidebarTree(lists, prefs), [lists, prefs]);
  const builtIn = lists.filter((l) => l.kind !== "custom");

  return (
    <nav
      aria-label={t("lists")}
      className={cn(
        "no-print safe-top safe-bottom flex flex-col bg-sidebar",
        className,
      )}
    >
      <TitlebarSpace className="in-[.overlay-titlebar]:block" />
      <div
        data-tauri-drag-region="deep"
        className="flex items-center gap-1 px-2 pt-2 pb-1"
      >
        <AccountMenu />
        <IconButton label={t("search")} onClick={() => openSearch("")}>
          <Search />
        </IconButton>
        <IconButton
          label={t("keySidebar")}
          className="max-md:hidden"
          onClick={toggleSidebar}
        >
          <PanelLeft />
        </IconButton>
      </div>
      <SyncNotice />
      <div className="scroller flex-1 px-2 py-1">
        {SMART_VIEWS.filter(
          (view) => !prefs.app.hiddenViews.includes(view),
        ).map((view) => (
          <SmartRow
            key={view}
            view={view}
            current={viewId === view}
            count={counts[view]}
          />
        ))}
        {builtIn.map((list) => (
          <ListRow
            key={list.id}
            list={list}
            current={viewId === list.id}
            count={counts[list.id]}
          />
        ))}
        <hr className="mx-2.5 my-2" />
        <SortableContext
          items={tree.map(
            (item) =>
              `side:${item.type === "list" ? item.list.id : item.group.id}`,
          )}
          strategy={verticalListSortingStrategy}
        >
          {tree.map((item) =>
            item.type === "list" ? (
              <ListRow
                key={item.list.id}
                list={item.list}
                current={viewId === item.list.id}
                count={counts[item.list.id]}
              />
            ) : (
              <GroupRow
                key={item.group.id}
                group={item.group}
                lists={item.lists}
                viewId={viewId}
                counts={counts}
              />
            ),
          )}
        </SortableContext>
      </div>
      <div className="flex gap-1 border-t p-2">
        <Button
          variant="ghost"
          className="flex-1 justify-start px-2.5 font-normal"
          onClick={() => {
            const id = createList(t("untitledList"));
            openView(id);
            useUi.setState({ renaming: id });
          }}
        >
          <Plus /> {t("newList")}
        </Button>
        <IconButton
          label={t("newGroup")}
          onClick={() =>
            useUi.setState({ renaming: createGroup(t("untitledGroup")) })
          }
        >
          <FolderPlus />
        </IconButton>
      </div>
    </nav>
  );
}

const Count = ({ n }: { n?: number }) =>
  n ? (
    <span className="text-muted-foreground text-xs tabular-nums">{n}</span>
  ) : null;

/** Tasks can be dropped on My Day and Important. */
function SmartRow({
  view,
  current,
  count,
}: {
  view: SmartView;
  current: boolean;
  count?: number;
}) {
  const droppable = view === "myday" || view === "important";
  const { setNodeRef, isOver, active } = useDroppable({
    id: `drop:${view}`,
    data: { type: "view", view },
    disabled: !droppable,
  });
  const theme = usePrefs().views[view]?.theme;
  return (
    <button
      ref={setNodeRef}
      type="button"
      aria-current={current ? "page" : undefined}
      onClick={() => openView(view)}
      className={cn(
        rowClass,
        isOver && active?.data.current?.type === "task" && "ring-2 ring-ring",
      )}
    >
      <span data-tint={theme} className="text-tint">
        {VIEW_ICONS[view]}
      </span>
      <span className="flex-1 truncate">{t(view)}</span>
      {view !== "completed" && <Count n={count} />}
    </button>
  );
}

function ListRow({
  list,
  current,
  count,
  nested,
}: {
  list: TaskList;
  current: boolean;
  count?: number;
  nested?: boolean;
}) {
  const theme = usePrefs().views[viewKey(list.id)]?.theme;
  const renaming = useUi((s) => s.renaming === list.id);
  const {
    setNodeRef,
    listeners,
    transform,
    transition,
    isDragging,
    isOver,
    active,
  } = useSortable({
    id: `side:${list.id}`,
    data: { type: "list", listId: list.id },
    disabled: {
      draggable: list.kind !== "custom" || renaming,
      droppable: false,
    },
  });
  const { emoji } = splitEmoji(list.name);
  const icon =
    list.kind === "default" ? (
      <Home />
    ) : list.kind === "flagged" ? (
      <Mail />
    ) : (
      (emoji ?? <List />)
    );
  // The header has its own field when the list is open on a larger screen.
  if (renaming && !current) {
    return (
      <EditableName
        value={list.name}
        className="my-0.5 h-8 text-sm"
        onSave={(name) => {
          useUi.setState({ renaming: null });
          if (name && name !== list.name) renameList(list.id, name);
        }}
      />
    );
  }
  return (
    <ContextMenu
      trigger={
        <button
          ref={setNodeRef}
          type="button"
          {...listeners}
          aria-current={current ? "page" : undefined}
          style={{ transform: CSS.Translate.toString(transform), transition }}
          onClick={() => openView(list.id)}
          className={cn(
            rowClass,
            nested && "pl-7",
            isDragging && "opacity-40",
            isOver &&
              active?.data.current?.type === "task" &&
              "ring-2 ring-ring",
          )}
        >
          <span data-tint={theme} className="flex w-4 justify-center text-tint">
            {icon}
          </span>
          <span className="flex-1 truncate">{listTitle(list)}</span>
          {list.shared && (
            <Users className="text-muted-foreground" aria-label={t("shared")} />
          )}
          <Count n={count} />
        </button>
      }
    >
      <ListItems list={list} />
    </ContextMenu>
  );
}

function GroupRow({
  group,
  lists,
  viewId,
  counts,
}: {
  group: Group;
  lists: TaskList[];
  viewId: string | null;
  counts: Record<string, number>;
}) {
  const renaming = useUi((s) => s.renaming === group.id);
  const {
    setNodeRef,
    listeners,
    transform,
    transition,
    isDragging,
    isOver,
    active,
  } = useSortable({
    id: `side:${group.id}`,
    data: { type: "group", groupId: group.id },
    disabled: { draggable: renaming, droppable: false },
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "rounded-lg",
        isDragging && "opacity-40",
        isOver && active?.data.current?.type === "list" && "ring-2 ring-ring",
      )}
    >
      {renaming ? (
        <EditableName
          value={group.name}
          className="my-0.5 h-8 text-sm"
          onSave={(name) => {
            useUi.setState({ renaming: null });
            if (name) patchGroup(group.id, { name });
          }}
        />
      ) : (
        <ContextMenu
          trigger={
            <button
              type="button"
              {...listeners}
              aria-expanded={!group.collapsed}
              className={cn(rowClass, "font-medium")}
              onClick={() =>
                patchGroup(group.id, { collapsed: !group.collapsed })
              }
            >
              <ChevronRight
                className={cn(
                  "text-muted-foreground transition-transform",
                  !group.collapsed && "rotate-90",
                )}
              />
              <span className="flex-1 truncate">{group.name}</span>
            </button>
          }
        >
          <MenuItem
            icon={<Pencil />}
            onSelect={() =>
              setTimeout(() => useUi.setState({ renaming: group.id }))
            }
          >
            {t("rename")}
          </MenuItem>
          <MenuItem
            icon={<Plus />}
            onSelect={() => {
              const id = createList(t("untitledList"), group.id);
              openView(id);
              setTimeout(() => useUi.setState({ renaming: id }));
            }}
          >
            {t("newList")}
          </MenuItem>
          <MenuItem icon={<Trash2 />} onSelect={() => deleteGroup(group.id)}>
            {t("ungroup")}
          </MenuItem>
        </ContextMenu>
      )}
      {!group.collapsed && lists.length > 0 && (
        <SortableContext
          items={lists.map((l) => `side:${l.id}`)}
          strategy={verticalListSortingStrategy}
        >
          {lists.map((list) => (
            <ListRow
              key={list.id}
              nested
              list={list}
              current={viewId === list.id}
              count={counts[list.id]}
            />
          ))}
        </SortableContext>
      )}
    </div>
  );
}

// Account -------------------------------------------------------------------

function AccountMenu() {
  const account = useStore((s) => s.account);
  const local = useStore((s) => s.mode === "local");
  const pending = useStore((s) => s.queue.length);
  const status = useStore((s) => s.sync);
  if (!account) return null;
  const syncText = {
    idle: "synced",
    syncing: "syncing",
    offline: "offline",
    error: "syncError",
    signedOut: "signOut",
  } as const;
  const askSignOut = () =>
    confirm({
      title: t("signOutConfirm"),
      description: local
        ? t("signOutLocal")
        : pending
          ? t("signOutPending", { n: pending })
          : t("signOutHint"),
      action: t("signOut"),
      onConfirm: () => void signOut(),
    });
  return (
    <DropdownMenu
      align="start"
      trigger={
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-accent"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary font-medium text-primary-foreground text-xs">
            {account.name
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part[0]?.toUpperCase())
              .join("")}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium text-sm">
              {account.name}
            </span>
            {account.email && (
              <span className="block truncate text-muted-foreground text-xs">
                {account.email}
              </span>
            )}
          </span>
        </button>
      }
    >
      {!local && (
        <MenuItem
          icon={<RefreshCw />}
          hint={pending ? t("pendingN", { n: pending }) : t(syncText[status])}
          onSelect={() => sync()}
        >
          {t("syncNow")}
        </MenuItem>
      )}
      <MenuItem
        icon={<Settings />}
        onSelect={() => useUi.setState({ dialog: "settings" })}
      >
        {t("settings")}
      </MenuItem>
      <MenuItem
        icon={<Keyboard />}
        hint="?"
        onSelect={() => useUi.setState({ dialog: "shortcuts" })}
      >
        {t("shortcuts")}
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={<LogOut />} onSelect={askSignOut}>
        {t("signOut")}
      </MenuItem>
    </DropdownMenu>
  );
}

/** Shown only when syncing needs attention. */
function SyncNotice() {
  const status = useStore((s) => s.sync);
  const pending = useStore((s) => s.queue.length);
  if (status === "idle" || status === "syncing") return null;
  const signedOut = status === "signedOut";
  return (
    <button
      type="button"
      onClick={() =>
        signedOut ? void signIn().then(() => sync()) : void sync()
      }
      className="mx-2 mb-1 flex items-center gap-2 rounded-lg bg-muted px-2.5 py-2 text-left text-xs [&_svg]:size-3.5"
    >
      {status === "offline" ? <CloudOff /> : <TriangleAlert />}
      <span className="flex-1">
        {signedOut
          ? t("signInAgain")
          : t(status === "offline" ? "offline" : "syncError")}
      </span>
      {pending > 0 && (
        <span className="text-muted-foreground">
          {t("pendingN", { n: pending })}
        </span>
      )}
    </button>
  );
}
