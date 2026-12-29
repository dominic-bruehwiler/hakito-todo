/** Drag and drop for tasks (reorder, drop on a list) and for sidebar lists and groups. */
import {
  closestCenter,
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { type ReactNode, useState } from "react";
import { t } from "@/lib/i18n";
import { currentRoute, openTask } from "@/lib/router";
import { clearSelection, useUi } from "@/lib/ui-state";
import { shortKey } from "@/model/prefs";
import { isSmartView } from "@/model/types";
import { filterTasks, sidebarTree, sortTasks } from "@/model/views";
import {
  listTitle,
  setApp,
  setImportant,
  setMyDay,
  setOrder,
  transferTasks,
  viewKey,
} from "@/store/actions";
import { resolveId, useStore } from "@/store/store";

/** Tasks target what is under the pointer; lists snap to the closest sidebar row. */
const collision: CollisionDetection = (args) => {
  const dragsTask = args.active.data.current?.type === "task";
  if (dragsTask) {
    const hits = pointerWithin(args);
    return hits.length
      ? hits
      : closestCenter({
          ...args,
          droppableContainers: args.droppableContainers.filter(
            (c) => c.data.current?.type === "task",
          ),
        });
  }
  const rows = args.droppableContainers.filter((c) =>
    ["list", "group"].includes(c.data.current?.type),
  );
  const hits = pointerWithin({ ...args, droppableContainers: rows });
  // A group contains its lists: prefer the list below the pointer.
  const list = hits.find(
    (hit) =>
      String(hit.id) !== String(args.active.id) &&
      rows.find((r) => r.id === hit.id)?.data.current?.type === "list",
  );
  return list
    ? [list]
    : hits.length
      ? hits
      : closestCenter({ ...args, droppableContainers: rows });
};

export function DragDrop({ children }: { children: ReactNode }) {
  const [label, setLabel] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // The delay leaves short swipes to scrolling.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: [], cancel: ["Escape"], end: ["Enter"] },
    }),
  );
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={({ active }) => setLabel(labelOf(String(active.id)))}
      onDragCancel={() => setLabel(null)}
      onDragEnd={(event) => {
        setLabel(null);
        drop(event);
      }}
    >
      {children}
      <DragOverlay dropAnimation={null}>
        {label && (
          <div className="w-fit max-w-64 truncate rounded-lg border bg-popover px-3 py-2 text-sm shadow-lg">
            {label}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

/** A dragged task that is part of the selection takes the whole selection along. */
function draggedTasks(id: string): string[] {
  const { selection } = useUi.getState();
  return selection.includes(id) ? selection : [id];
}

function labelOf(id: string): string {
  const { tasks, lists, doc } = useStore.getState();
  if (!id.startsWith("side:")) {
    const count = draggedTasks(id).length;
    return count > 1 ? t("selected", { n: count }) : (tasks[id]?.title ?? "");
  }
  const list = lists.find((l) => l.id === id.slice(5));
  return list
    ? listTitle(list)
    : (doc.prefs.app.groups.find((g) => g.id === id.slice(5))?.name ?? "");
}

function drop({ active, over }: DragEndEvent) {
  if (!over || active.id === over.id) return;
  const target = over.data.current;
  if (active.data.current?.type !== "task")
    return moveInSidebar(String(active.id).slice(5), String(over.id).slice(5));

  const ids = draggedTasks(String(active.id));
  if (target?.type === "view") {
    if (target.view === "myday") setMyDay(ids, true);
    else setImportant(ids, true);
  } else if (target?.type === "list") {
    if (ids.includes(currentRoute().taskId ?? "")) openTask(null);
    transferTasks(ids, target.listId, false);
  } else if (target?.type === "task") {
    reorderTask(String(active.id), String(over.id));
    return;
  }
  clearSelection();
}

function reorderTask(from: string, to: string) {
  const viewId = resolveId(currentRoute().view ?? "myday");
  if (viewId === "search" || viewId === "planned") return;
  const { tasks, doc, today } = useStore.getState();
  const { prefs } = doc;
  const key = viewKey(viewId);
  if ((prefs.views[key]?.sort ?? "manual") !== "manual") return;
  const options = {
    sort: "manual",
    reverse: false,
    order: prefs.order[key] ?? [],
  } as const;
  const ids = sortTasks(
    filterTasks(tasks, viewId, prefs, today),
    options,
    prefs,
    today,
  ).map((task) => task.id);
  const [oldIndex, newIndex] = [ids.indexOf(from), ids.indexOf(to)];
  if (oldIndex >= 0 && newIndex >= 0)
    setOrder(viewId, arrayMove(ids, oldIndex, newIndex));
}

/** `from` and `to` are list or group ids. */
function moveInSidebar(from: string, to: string) {
  const { lists, doc } = useStore.getState();
  const tree = sidebarTree(lists, doc.prefs);
  // Work on short keys: top level and members of each group.
  const top = tree.map((item) =>
    item.type === "list" ? shortKey(item.list.id) : item.group.id,
  );
  const groups = tree.flatMap((item) =>
    item.type === "group"
      ? [{ ...item.group, lists: item.lists.map((l) => shortKey(l.id)) }]
      : [],
  );
  const isGroup = (id: string) => groups.some((g) => g.id === id);
  if (isSmartView(to)) return;

  if (isGroup(from)) {
    const parent = groups.find((g) => g.lists.includes(shortKey(to)));
    const newIndex = top.indexOf(
      isGroup(to) ? to : (parent?.id ?? shortKey(to)),
    );
    if (newIndex >= 0)
      setApp({
        listOrder: arrayMove(top, top.indexOf(from), newIndex),
        groups,
      });
    return;
  }

  const key = shortKey(from);
  const home = groups.find((g) => g.lists.includes(key));
  const target = isGroup(to)
    ? groups.find((g) => g.id === to)
    : groups.find((g) => g.lists.includes(shortKey(to)));
  const siblings = home?.lists ?? top;
  // Within the same level the item takes the place of the one it was dropped on.
  if (!isGroup(to) && home?.id === target?.id) {
    const moved = arrayMove(
      siblings,
      siblings.indexOf(key),
      siblings.indexOf(shortKey(to)),
    );
    if (home)
      setApp({
        listOrder: top,
        groups: groups.map((g) =>
          g.id === home.id ? { ...g, lists: moved } : g,
        ),
      });
    else setApp({ listOrder: moved, groups });
    return;
  }
  const insert = (keys: string[]) => {
    const index = keys.indexOf(shortKey(to));
    return index < 0 ? [...keys, key] : keys.toSpliced(index, 0, key);
  };
  const without = groups.map((g) => ({
    ...g,
    lists: g.lists.filter((k) => k !== key),
  }));
  const rest = top.filter((k) => k !== key);
  if (target)
    setApp({
      listOrder: rest,
      groups: without.map((g) =>
        g.id === target.id ? { ...g, lists: insert(g.lists) } : g,
      ),
    });
  else setApp({ listOrder: insert(rest), groups: without });
}
