/**
 * Queue of changes that still have to reach the server. Pure functions; the
 * sync engine sends the operations strictly in order.
 */
import type { TaskPatch } from "@/graph/mapper";
import type { TaskLink } from "@/model/types";

type Change =
  | { type: "list.create"; listId: string; name: string }
  | { type: "list.rename"; listId: string; name: string }
  | { type: "list.delete"; listId: string }
  | { type: "task.create"; listId: string; taskId: string; patch: TaskPatch }
  | { type: "task.patch"; listId: string; taskId: string; patch: TaskPatch }
  | { type: "task.delete"; listId: string; taskId: string }
  | {
      type: "step.create";
      listId: string;
      taskId: string;
      stepId: string;
      title: string;
      done: boolean;
    }
  | {
      type: "step.patch";
      listId: string;
      taskId: string;
      stepId: string;
      title?: string;
      done?: boolean;
    }
  | { type: "step.delete"; listId: string; taskId: string; stepId: string }
  | { type: "link.create"; listId: string; taskId: string; link: TaskLink }
  | {
      type: "files.copy";
      listId: string;
      taskId: string;
      fromListId: string;
      fromTaskId: string;
    }
  | { type: "prefs" };

export type Op = Change & { id: string };
export type NewOp = Change;

const ID_FIELDS = [
  "listId",
  "taskId",
  "stepId",
  "fromListId",
  "fromTaskId",
] as const;

/**
 * Adds a change and folds it into waiting ones where possible. `sendingId` is
 * the operation on the wire, which must not be modified any more.
 */
export function enqueue(
  queue: Op[],
  change: NewOp,
  sendingId: string | null,
): Op[] {
  const op = { ...change, id: crypto.randomUUID() } as Op;
  const waiting = (o: Op) => o.id !== sendingId;

  switch (change.type) {
    case "prefs":
      return queue.some((o) => o.type === "prefs" && waiting(o))
        ? queue
        : [...queue, op];

    case "list.rename": {
      const i = queue.findIndex(
        (o) =>
          (o.type === "list.create" || o.type === "list.rename") &&
          o.listId === change.listId &&
          waiting(o),
      );
      return i < 0
        ? [...queue, op]
        : queue.with(i, { ...queue[i], name: change.name } as Op);
    }

    case "task.patch": {
      const i = queue.findLastIndex(
        (o) =>
          (o.type === "task.create" || o.type === "task.patch") &&
          o.taskId === change.taskId &&
          waiting(o),
      );
      const target = queue[i];
      if (target?.type !== "task.create" && target?.type !== "task.patch")
        return [...queue, op];
      return queue.with(i, {
        ...target,
        patch: { ...target.patch, ...change.patch },
      });
    }

    case "step.patch": {
      const i = queue.findLastIndex(
        (o) =>
          (o.type === "step.create" || o.type === "step.patch") &&
          o.stepId === change.stepId &&
          waiting(o),
      );
      if (i < 0) return [...queue, op];
      const { title, done } = change;
      return queue.with(i, {
        ...queue[i],
        ...(title === undefined ? {} : { title }),
        ...(done === undefined ? {} : { done }),
      } as Op);
    }

    case "step.delete":
      return cancel(
        queue,
        op,
        "step.create",
        (o) => "stepId" in o && o.stepId === change.stepId,
        waiting,
      );

    case "task.delete": {
      // A queued file copy still needs the original.
      const isSource = queue.some(
        (o) => o.type === "files.copy" && o.fromTaskId === change.taskId,
      );
      if (isSource) return [...queue, op];
      return cancel(
        queue,
        op,
        "task.create",
        (o) => "taskId" in o && o.taskId === change.taskId,
        waiting,
      );
    }

    case "list.delete":
      return cancel(
        queue,
        op,
        "list.create",
        (o) => "listId" in o && o.listId === change.listId,
        waiting,
      );

    default:
      return [...queue, op];
  }
}

/** Drops waiting changes of a deleted entity. If the server never saw it, no request is needed at all. */
function cancel(
  queue: Op[],
  op: Op,
  createType: Op["type"],
  belongs: (o: Op) => boolean,
  waiting: (o: Op) => boolean,
): Op[] {
  const unsent = queue.some(
    (o) => o.type === createType && belongs(o) && waiting(o),
  );
  const rest = queue.filter((o) => !(belongs(o) && waiting(o)));
  return unsent ? rest : [...rest, op];
}

/** Replaces a temporary id by the server's id in every waiting change. */
export function remapIds(queue: Op[], from: string, to: string): Op[] {
  return queue.map((op) => {
    let next = op as Record<string, unknown>;
    for (const field of ID_FIELDS)
      if (next[field] === from) next = { ...next, [field]: to };
    return next as Op;
  });
}

/** Tasks with unsent changes. Server data must not overwrite them yet. */
export function pendingTaskIds(queue: Op[]): Set<string> {
  return new Set(queue.flatMap((op) => ("taskId" in op ? [op.taskId] : [])));
}
