/** Renders sections of tasks with context menu, multi-selection and incremental rendering. */
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ContextMenu } from "@/components/ui/menu";
import { useUi } from "@/lib/ui-state";
import { cn } from "@/lib/utils";
import type { Task } from "@/model/types";
import { TaskMenuItems } from "./task-menu";
import { TaskRow } from "./task-row";

export interface TaskSection {
  id: string;
  title?: string;
  tasks: Task[];
  /** Closed until the user opens it. */
  collapsed?: boolean;
}

const PAGE = 80;

export function TaskList({
  sections,
  viewId,
  openTaskId,
  showList,
  sortable,
}: {
  sections: TaskSection[];
  viewId: string;
  openTaskId: string | null;
  showList: (task: Task) => boolean;
  sortable: boolean;
}) {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [limit, setLimit] = useState(PAGE);
  const [menuIds, setMenuIds] = useState<string[]>([]);
  const sentinel = useRef<HTMLDivElement>(null);
  const isOpen = (section: TaskSection) =>
    toggled[section.id] ?? !section.collapsed;

  // Long lists grow while scrolling, which keeps the first render fast.
  let budget = limit;
  const visible = sections.map((section) => {
    const tasks = isOpen(section)
      ? section.tasks.slice(0, Math.max(0, budget))
      : [];
    budget -= tasks.length;
    return { ...section, visible: tasks };
  });
  const truncated = sections.some(
    (s, i) => isOpen(s) && (visible[i]?.visible.length ?? 0) < s.tasks.length,
  );

  useEffect(() => {
    if (!truncated || !sentinel.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => entry?.isIntersecting && setLimit((n) => n + PAGE),
      {
        rootMargin: "800px",
      },
    );
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  });

  const ids = useRef<string[]>([]);
  ids.current = visible.flatMap((s) => s.visible.map((task) => task.id));
  const getVisibleIds = useCallback(() => ids.current, []);

  return (
    <ContextMenu
      trigger={
        // One menu serves every row: the target is looked up when it opens.
        <div
          onContextMenuCapture={(e) => {
            const id = (e.target as Element).closest<HTMLElement>(
              "[data-task-id]",
            )?.dataset.taskId;
            if (!id) return e.stopPropagation();
            const { selection } = useUi.getState();
            setMenuIds(selection.includes(id) ? selection : [id]);
          }}
          onPointerDownCapture={(e) => {
            // Touch long-press opens the menu without a contextmenu event.
            const id = (e.target as Element).closest<HTMLElement>(
              "[data-task-id]",
            )?.dataset.taskId;
            if (id && e.pointerType !== "mouse") setMenuIds([id]);
          }}
        >
          {visible.map((section) => (
            <section
              key={section.id}
              className={cn(section.title && "mt-4 first:mt-0")}
            >
              {section.title && (
                <button
                  type="button"
                  aria-expanded={isOpen(section)}
                  onClick={() =>
                    setToggled((all) => ({
                      ...all,
                      [section.id]: !isOpen(section),
                    }))
                  }
                  className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 font-medium text-sm hover:bg-accent"
                >
                  <ChevronRight
                    className={cn(
                      "size-4 text-muted-foreground transition-transform",
                      isOpen(section) && "rotate-90",
                    )}
                  />
                  {section.title}
                  <span className="font-normal text-muted-foreground tabular-nums">
                    {section.tasks.length}
                  </span>
                </button>
              )}
              <SortableContext
                id={section.id}
                items={section.visible.map((task) => task.id)}
                strategy={sortable ? verticalListSortingStrategy : () => null}
              >
                <ul>
                  {section.visible.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      viewId={viewId}
                      showList={showList(task)}
                      open={task.id === openTaskId}
                      getVisibleIds={getVisibleIds}
                    />
                  ))}
                </ul>
              </SortableContext>
            </section>
          ))}
          {truncated && <div ref={sentinel} className="h-px" />}
        </div>
      }
    >
      <TaskMenuItems ids={menuIds} />
    </ContextMenu>
  );
}
