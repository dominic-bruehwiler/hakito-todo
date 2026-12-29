/** Main column: header, add bar and the tasks of the open view. */
import {
  ArrowDownUp,
  ArrowLeft,
  Lightbulb,
  PanelLeft,
  Plus,
  X,
} from "lucide-react";
import { type ReactNode, useDeferredValue, useMemo, useState } from "react";
import { TitlebarSpace } from "@/components/titlebar-space";
import { Button, IconButton } from "@/components/ui/button";
import { DropdownMenu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { fromKey } from "@/lib/dates";
import { formatDate, t, weekStartsOn } from "@/lib/i18n";
import { navigate, openSearch, type Route } from "@/lib/router";
import { clearSelection, toggleSidebar, useUi } from "@/lib/ui-state";
import { cn, splitEmoji } from "@/lib/utils";
import type { Prefs } from "@/model/prefs";
import {
  isSmartView,
  type SmartView,
  type SortKey,
  type Task,
} from "@/model/types";
import {
  bucketOf,
  filterTasks,
  PLANNED_BUCKETS,
  type PlannedBucket,
  searchTasks,
  sortTasks,
  suggest,
} from "@/model/views";
import {
  listTitle,
  renameList,
  setMyDay,
  setView,
  viewKey,
} from "@/store/actions";
import { usePrefs, useStore } from "@/store/store";
import { AddTask } from "./add-task";
import { ListMenu } from "./list-menu";
import { EditableName } from "./editable-name";
import { TaskList, type TaskSection } from "./task-list";
import { TaskMenuItems } from "./task-menu";

const SORTS: SortKey[] = [
  "manual",
  "importance",
  "due",
  "myday",
  "title",
  "created",
];

const EMPTY_TEXT = {
  myday: ["emptyMyday", "emptyMydayHint"],
  important: ["emptyImportant", "emptyImportantHint"],
  planned: ["emptyPlanned", "emptyPlannedHint"],
  all: ["emptyAll", "emptyAllHint"],
  completed: ["emptyCompleted", "emptyCompletedHint"],
  list: ["emptyList", "emptyListHint"],
} as const;

export function useViewOptions(viewId: string) {
  const prefs = usePrefs();
  const options = prefs.views[viewKey(viewId)] ?? {};
  const fallback: SortKey = viewId === "completed" ? "created" : "manual";
  return {
    prefs,
    sort: options.sort ?? fallback,
    reverse: options.reverse ?? false,
    hideCompleted: options.hideCompleted ?? false,
    theme: options.theme,
  };
}

export function TaskView({ route, viewId }: { route: Route; viewId: string }) {
  const { theme } = useViewOptions(viewId);
  const sidebarOpen = useUi((s) => s.sidebarOpen);
  return (
    <main
      data-tint={theme}
      className="safe-top safe-bottom flex min-w-0 flex-1 flex-col"
    >
      {/* With a visible sidebar the window buttons are above the sidebar. */}
      <TitlebarSpace
        className={
          sidebarOpen
            ? "max-md:in-[.overlay-titlebar]:block"
            : "in-[.overlay-titlebar]:block"
        }
      />
      {viewId === "search" ? (
        <SearchView route={route} />
      ) : (
        <ListView key={viewId} route={route} viewId={viewId} />
      )}
    </main>
  );
}

const columnClass = "mx-auto w-full max-w-3xl px-3 sm:px-6";

/** Fixed part above the tasks. Everything except its controls moves the desktop window. */
function TopArea({ children }: { children: ReactNode }) {
  return (
    <div data-tauri-drag-region="deep" className="shrink-0">
      <div className={cn(columnClass, "pb-2")}>{children}</div>
    </div>
  );
}

/** The only part of a view that scrolls; header and add bar stay in place. */
function ScrollArea({ children }: { children: ReactNode }) {
  return (
    <div className="scroller flex min-h-0 flex-1 flex-col">
      <div className={cn(columnClass, "flex-1 pt-1 pb-6")}>{children}</div>
      <SelectionBar />
    </div>
  );
}

function ListView({ route, viewId }: { route: Route; viewId: string }) {
  const tasks = useStore((s) => s.tasks);
  const lists = useStore((s) => s.lists);
  const today = useStore((s) => s.today);
  const { prefs, sort, reverse, hideCompleted } = useViewOptions(viewId);
  const [bucket, setBucket] = useState<PlannedBucket | null>(null);
  const list = lists.find((l) => l.id === viewId);
  const smart = isSmartView(viewId);

  const sorted = useMemo(() => {
    const order = prefs.order[viewKey(viewId)] ?? [];
    return sortTasks(
      filterTasks(tasks, viewId, prefs, today),
      { sort, reverse, order },
      prefs,
      today,
    );
  }, [tasks, viewId, prefs, today, sort, reverse]);

  const sections = useMemo((): TaskSection[] => {
    if (viewId === "planned") {
      return PLANNED_BUCKETS.filter((b) => !bucket || b === bucket)
        .map((b) => ({
          id: b,
          title: t(b),
          tasks: sortTasks(
            sorted.filter((task) => bucketOf(task, today, weekStartsOn) === b),
            { sort: sort === "manual" ? "due" : sort, reverse, order: [] },
            prefs,
            today,
          ),
        }))
        .filter((section) => section.tasks.length > 0);
    }
    if (viewId === "all" || viewId === "completed") {
      return lists
        .map((l) => ({
          id: l.id,
          title: listTitle(l),
          tasks: sorted.filter((task) => task.listId === l.id),
        }))
        .filter((section) => section.tasks.length > 0);
    }
    const open = sorted.filter((task) => !task.done);
    const done = sorted
      .filter((task) => task.done)
      .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));
    return [
      { id: "open", tasks: open },
      ...(done.length && !hideCompleted
        ? [
            {
              id: "done",
              title: t("completed"),
              tasks: done,
              collapsed: viewId !== "myday",
            },
          ]
        : []),
    ];
  }, [
    sorted,
    lists,
    viewId,
    bucket,
    sort,
    reverse,
    prefs,
    today,
    hideCompleted,
  ]);

  const count = sections.reduce((n, s) => n + s.tasks.length, 0);
  const [emptyTitle, emptyHint] = EMPTY_TEXT[smart ? viewId : "list"];

  return (
    <>
      <TopArea>
        <Header
          viewId={viewId}
          progress={viewId === "myday" ? sorted : undefined}
        />
        {viewId === "planned" && (
          <div className="no-print mt-1 flex gap-1 overflow-x-auto pb-1">
            {([null, ...PLANNED_BUCKETS] as const).map((b) => (
              <Button
                key={b ?? "any"}
                size="sm"
                variant={bucket === b ? "default" : "outline"}
                aria-pressed={bucket === b}
                onClick={() => setBucket(b)}
              >
                {b ? t(b) : t("anyTime")}
              </Button>
            ))}
          </div>
        )}
        {sort !== "manual" && viewId !== "completed" && (
          <div className="no-print mt-1 flex items-center gap-1 px-2 text-muted-foreground text-xs">
            <button
              type="button"
              className="flex items-center gap-1.5 hover:text-foreground"
              title={t("reverseOrder")}
              onClick={() => setView(viewId, { reverse: !reverse })}
            >
              <ArrowDownUp className="size-3.5" />
              {t("sortedBy", { by: t(`sort_${sort}`) })}
            </button>
            <button
              type="button"
              className="rounded p-1 hover:bg-accent"
              aria-label={t("clearSort")}
              title={t("clearSort")}
              onClick={() =>
                setView(viewId, { sort: undefined, reverse: undefined })
              }
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}
      </TopArea>
      <ScrollArea>
        {count === 0 ? (
          <Empty title={t(emptyTitle)} hint={t(emptyHint)} />
        ) : (
          <TaskList
            sections={sections}
            viewId={viewId}
            openTaskId={route.taskId}
            showList={() =>
              viewId === "myday" ||
              viewId === "important" ||
              viewId === "planned"
            }
            sortable={sort === "manual" && viewId !== "planned"}
          />
        )}
      </ScrollArea>
      {viewId !== "completed" && list?.kind !== "flagged" && (
        <div className={cn(columnClass, "no-print shrink-0 pt-2 pb-3")}>
          <AddTask viewId={viewId} listId={smart ? undefined : viewId} />
        </div>
      )}
    </>
  );
}

function Empty({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex flex-col items-center px-6 py-20 text-center">
      <svg
        viewBox="0 0 48 48"
        className="mb-5 size-14 text-tint"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
      >
        <circle cx="24" cy="24" r="21" strokeDasharray="3 5" opacity=".45" />
        <path d="M21 32 34 17" strokeWidth="3" strokeLinecap="round" />
        <circle cx="15.5" cy="26" r="2" fill="currentColor" />
      </svg>
      <p className="font-medium">{title}</p>
      <p className="mt-1 max-w-xs text-balance text-muted-foreground text-sm">
        {hint}
      </p>
    </div>
  );
}

// Header --------------------------------------------------------------------

function NavButton() {
  const sidebarOpen = useUi((s) => s.sidebarOpen);
  return (
    <>
      <IconButton
        label={t("back")}
        className="no-print -ml-2 md:hidden"
        onClick={() => navigate({})}
      >
        <ArrowLeft />
      </IconButton>
      {!sidebarOpen && (
        <IconButton
          label={t("keySidebar")}
          className="no-print -ml-2 hidden md:inline-flex"
          onClick={toggleSidebar}
        >
          <PanelLeft />
        </IconButton>
      )}
    </>
  );
}

function Header({ viewId, progress }: { viewId: string; progress?: Task[] }) {
  const list = useStore((s) => s.lists.find((l) => l.id === viewId));
  const today = useStore((s) => s.today);
  const renaming = useUi((s) => s.renaming === viewId);
  const { sort } = useViewOptions(viewId);
  const title = list ? listTitle(list) : t(viewId as SmartView);
  const emoji = list && splitEmoji(list.name).emoji;
  const date = fromKey(today);

  return (
    <header>
      <div className="flex min-h-16 flex-wrap items-center gap-x-2 pt-2 pb-2 md:flex-nowrap md:pt-5">
        <NavButton />
        {/* Phones: buttons in the first row, the title gets the full width below. */}
        <div className="flex min-w-0 items-center gap-3 max-md:order-last max-md:basis-full max-md:px-1 md:flex-1">
          {viewId === "myday" && (
            <span
              className=" font-extralight text-5xl text-tint tabular-nums leading-none tracking-tighter"
              aria-hidden="true"
            >
              {date.getDate()}
            </span>
          )}
          <div className="min-w-0 flex-1">
            {list?.kind === "custom" && renaming ? (
              <EditableName
                value={list.name}
                className="font-semibold text-2xl"
                onSave={(name) => {
                  useUi.setState({ renaming: null });
                  if (name && name !== list.name) renameList(viewId, name);
                }}
              />
            ) : (
              <h1
                // Double-click renames custom lists, so their title must not move the window.
                data-tauri-drag-region={
                  list?.kind === "custom" ? "false" : undefined
                }
                className="w-fit max-w-full truncate font-semibold text-2xl text-tint tracking-tight"
                onDoubleClick={() =>
                  list?.kind === "custom" &&
                  useUi.setState({ renaming: viewId })
                }
              >
                {emoji && <span className="mr-2">{emoji}</span>}
                {title}
              </h1>
            )}
            {viewId === "myday" && (
              <p className="text-muted-foreground text-sm">
                {formatDate(date, { weekday: "long" })} ·{" "}
                {formatDate(date, { month: "long", year: "numeric" })}
              </p>
            )}
          </div>
        </div>
        <div className="no-print ml-auto flex items-center">
          {progress && progress.length > 0 && <ProgressRing tasks={progress} />}
          {viewId === "myday" && <SuggestionsButton />}
          <DropdownMenu
            trigger={
              <IconButton label={t("sortBy")}>
                <ArrowDownUp />
              </IconButton>
            }
          >
            {SORTS.filter(
              (key) => key !== "importance" || viewId !== "important",
            ).map((key) => (
              <MenuItem
                key={key}
                checked={key === sort}
                onSelect={() =>
                  setView(viewId, { sort: key, reverse: undefined })
                }
              >
                {t(`sort_${key}`)}
              </MenuItem>
            ))}
            {sort !== "manual" && (
              <>
                <MenuSeparator />
                <MenuItem
                  onSelect={() =>
                    setView(viewId, { sort: undefined, reverse: undefined })
                  }
                >
                  {t("clearSort")}
                </MenuItem>
              </>
            )}
          </DropdownMenu>
          <ListMenu viewId={viewId} />
        </div>
      </div>
    </header>
  );
}

/** Share of today's tasks that are done. */
function ProgressRing({ tasks }: { tasks: Task[] }) {
  const done = tasks.filter((task) => task.done).length;
  const label = t("stepsDone", { done, total: tasks.length });
  return (
    <span
      className="mr-1 flex items-center gap-2 text-muted-foreground text-xs tabular-nums"
      title={label}
    >
      <svg
        viewBox="0 0 20 20"
        className="-rotate-90 size-5"
        role="img"
        aria-label={label}
      >
        <circle
          cx="10"
          cy="10"
          r="8"
          fill="none"
          stroke="var(--border)"
          strokeWidth="2.5"
        />
        <circle
          cx="10"
          cy="10"
          r="8"
          fill="none"
          stroke="var(--tint)"
          strokeWidth="2.5"
          pathLength="1"
          strokeDasharray={`${done / tasks.length} 1`}
          className="transition-[stroke-dasharray] duration-300"
        />
      </svg>
      <span className="max-sm:hidden">
        {done}/{tasks.length}
      </span>
    </span>
  );
}

// My Day suggestions --------------------------------------------------------

function SuggestionsButton() {
  return (
    <Popover
      className="w-80"
      trigger={
        <IconButton label={t("suggestions")}>
          <Lightbulb />
        </IconButton>
      }
    >
      <SuggestionList />
    </Popover>
  );
}

function SuggestionList() {
  const tasks = useStore((s) => s.tasks);
  const today = useStore((s) => s.today);
  const lists = useStore((s) => s.lists);
  const prefs: Prefs = usePrefs();
  const groups = Object.entries(suggest(tasks, prefs, today)).filter(
    ([, items]) => items.length > 0,
  );
  if (!groups.length)
    return (
      <p className="p-6 text-center text-muted-foreground text-sm">
        {t("sugNone")}
      </p>
    );
  return groups.map(([key, items]: [string, Task[]]) => (
    <section key={key} className="mb-1">
      <h2 className="px-2.5 pt-2 pb-1 text-muted-foreground text-xs">
        {t(key as "sugLeftover" | "sugOverdue" | "sugDue" | "sugRecent")}
      </h2>
      {items.map((task) => {
        const list = lists.find((l) => l.id === task.listId);
        return (
          <button
            key={task.id}
            type="button"
            onClick={() => setMyDay([task.id], true)}
            title={t("addToMyDay")}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-accent"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate">{task.title}</span>
              {list && (
                <span className="block truncate text-muted-foreground text-xs">
                  {listTitle(list)}
                </span>
              )}
            </span>
            <Plus className="size-4 shrink-0 text-muted-foreground" />
          </button>
        );
      })}
    </section>
  ));
}

// Search --------------------------------------------------------------------

function SearchView({ route }: { route: Route }) {
  const tasks = useStore((s) => s.tasks);
  const lists = useStore((s) => s.lists);
  // Typing stays fluid even with thousands of tasks.
  const query = useDeferredValue(route.query);
  const sections = useMemo(() => {
    const found = searchTasks(tasks, query);
    return lists
      .map((l) => ({
        id: l.id,
        title: listTitle(l),
        tasks: found
          .filter((task) => task.listId === l.id)
          .sort((a, b) => Number(a.done) - Number(b.done)),
      }))
      .filter((section) => section.tasks.length > 0);
  }, [tasks, lists, query]);
  return (
    <>
      <TopArea>
        <header>
          <div className="flex min-h-16 items-center gap-2 pt-3 pb-2 md:pt-5">
            <NavButton />
            <input
              type="search"
              autoFocus
              value={route.query}
              onChange={(e) => openSearch(e.target.value)}
              placeholder={t("searchHint")}
              aria-label={t("search")}
              id="search-input"
              className="min-w-0 flex-1 bg-transparent font-semibold text-2xl tracking-tight placeholder:font-normal placeholder:text-lg placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
            />
            {route.query && (
              <IconButton
                label={t("clearSelection")}
                onClick={() => openSearch("")}
              >
                <X />
              </IconButton>
            )}
          </div>
        </header>
      </TopArea>
      <ScrollArea>
        {sections.length > 0 ? (
          <TaskList
            sections={sections}
            viewId="search"
            openTaskId={route.taskId}
            showList={() => false}
            sortable={false}
          />
        ) : (
          query && <Empty title={t("noResults")} hint={t("searchHint")} />
        )}
      </ScrollArea>
    </>
  );
}

// Multi-selection -----------------------------------------------------------

function SelectionBar() {
  const selection = useUi((s) => s.selection);
  if (selection.length < 2) return null;
  return (
    <div
      className={cn(
        "no-print sticky bottom-4 mx-auto flex animate-pop items-center gap-1 rounded-full border bg-popover p-1 pl-4 text-sm shadow-lg",
      )}
    >
      {t("selected", { n: selection.length })}
      <DropdownMenu
        trigger={
          <Button size="sm" variant="ghost" className="ml-2 rounded-full">
            {t("moreOptions")}
          </Button>
        }
      >
        <TaskMenuItems ids={selection} />
      </DropdownMenu>
      <IconButton
        label={t("clearSelection")}
        className="rounded-full"
        onClick={clearSelection}
      >
        <X />
      </IconButton>
    </div>
  );
}
