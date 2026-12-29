import { describe, expect, test } from "bun:test";
import { dueToDay, taskFromGraph, taskToGraph } from "@/graph/mapper";
import {
  DEFAULT_PREFS,
  mergePrefs,
  type PrefsDoc,
  renameKey,
  setPref,
  shortKey,
} from "@/model/prefs";
import type { Task } from "@/model/types";
import {
  bucketOf,
  filterTasks,
  searchTasks,
  sidebarTree,
  sortTasks,
  suggest,
} from "@/model/views";
import { enqueue, type NewOp, type Op, remapIds } from "@/store/outbox";

const TODAY = "2026-12-29";
const task = (id: string, patch: Partial<Task> = {}): Task => ({
  ...taskFromGraph(
    { id, title: id, createdDateTime: "2026-12-01T00:00:00Z" },
    "list",
  ),
  ...patch,
});
const byId = (...tasks: Task[]) =>
  Object.fromEntries(tasks.map((t) => [t.id, t]));
const empty: PrefsDoc = { prefs: DEFAULT_PREFS, stamps: {} };

describe("mapper", () => {
  test("due dates written by different clients mean the same day", () => {
    expect(
      dueToDay({ dateTime: "2026-12-30T00:00:00.0000000", timeZone: "UTC" }),
    ).toBe("2026-12-30");
    // Midnight in Berlin, expressed in UTC.
    expect(
      dueToDay({ dateTime: "2026-12-29T23:00:00.0000000", timeZone: "UTC" }),
    ).toBe("2026-12-30");
    expect(
      dueToDay({
        dateTime: "2026-12-30T00:00:00.0000000",
        timeZone: "Europe/Berlin",
      }),
    ).toBe("2026-12-30");
  });
  test("partial answers keep known values", () => {
    const before = task("a", {
      note: "keep",
      steps: [{ id: "s", title: "s", done: false, createdAt: "" }],
    });
    const after = taskFromGraph({ id: "a", title: "new" }, "list", before);
    expect(after).toMatchObject({ title: "new", note: "keep" });
    expect(after.steps).toHaveLength(1);
  });
  test("reminder round trip", () => {
    const reminder = "2026-12-30T08:00:00.000Z";
    const sent = taskToGraph({ reminder });
    expect(taskFromGraph({ id: "a", ...sent }, "l").reminder).toBe(reminder);
    expect(taskToGraph({ reminder: null })).toEqual({
      isReminderOn: false,
      reminderDateTime: null,
    });
  });
});

describe("preferences", () => {
  test("newer entries win, independent ones are merged", () => {
    const a = setPref(
      setPref(empty, "myDay", "x", TODAY, 10),
      "views",
      "v",
      { sort: "title" },
      30,
    );
    const b = setPref(
      setPref(empty, "myDay", "y", TODAY, 20),
      "views",
      "v",
      { sort: "due" },
      40,
    );
    const { doc, changed } = mergePrefs(a, b, 50);
    expect(doc.prefs.myDay).toEqual({ x: TODAY, y: TODAY });
    expect(doc.prefs.views.v).toEqual({ sort: "due" });
    expect(changed).toBe(true);
    expect(mergePrefs(b, b, 50)).toEqual({ doc: b, changed: false });
  });
  test("deletions spread and are forgotten later", () => {
    const before = setPref(empty, "myDay", "x", TODAY, 10);
    const { doc } = mergePrefs(
      before,
      setPref(before, "myDay", "x", undefined, 20),
      30,
    );
    expect(doc.prefs.myDay).toEqual({});
    expect(doc.stamps["myDay/x"]).toBe(20);
    const later = mergePrefs(
      doc,
      setPref(empty, "myDay", "y", TODAY, 25),
      40 * 864e5,
    );
    expect(later.doc.stamps["myDay/x"]).toBeUndefined();
  });
  test("temporary ids are renamed everywhere", () => {
    let doc = setPref(empty, "myDay", shortKey("tmp"), TODAY);
    doc = setPref(doc, "order", "myday", [shortKey("tmp"), "b"]);
    doc = setPref(doc, "app", "groups", [
      { id: "g", name: "G", lists: [shortKey("tmp")] },
    ]);
    const { prefs } = renameKey(doc, "tmp", "real");
    const real = shortKey("real");
    expect(prefs.myDay).toEqual({ [real]: TODAY });
    expect(prefs.order.myday).toEqual([real, "b"]);
    expect(prefs.app.groups[0]?.lists).toEqual([real]);
  });
});

describe("views", () => {
  test("My Day empties itself overnight", () => {
    const { prefs } = setPref(empty, "myDay", shortKey("a"), TODAY);
    const tasks = byId(task("a"), task("b", { due: TODAY }));
    expect(filterTasks(tasks, "myday", prefs, TODAY).map((t) => t.id)).toEqual([
      "a",
    ]);
    expect(filterTasks(tasks, "myday", prefs, "2026-12-30")).toEqual([]);
    expect(suggest(tasks, prefs, "2026-12-30")).toMatchObject({
      sugLeftover: [{ id: "a" }],
      sugOverdue: [{ id: "b" }],
    });
    const withDue = { ...prefs, app: { ...prefs.app, dueInMyDay: true } };
    expect(filterTasks(tasks, "myday", withDue, TODAY)).toHaveLength(2);
  });
  test("sorting", () => {
    const tasks = [
      task("a", { due: null, createdAt: "2026-12-01" }),
      task("b", { due: "2026-12-30", createdAt: "2026-12-02" }),
      task("c", {
        due: "2026-12-29",
        important: true,
        createdAt: "2026-12-03",
      }),
    ];
    const ids = (
      sort: "manual" | "due" | "importance",
      order: string[] = [],
      reverse = false,
    ) =>
      sortTasks(tasks, { sort, reverse, order }, DEFAULT_PREFS, TODAY)
        .map((t) => t.id)
        .join("");
    expect(ids("due")).toBe("cba");
    expect(ids("due", [], true)).toBe("abc");
    expect(ids("importance")).toBe("cba");
    expect(ids("manual")).toBe("cba");
    expect(ids("manual", [shortKey("a"), shortKey("c")])).toBe("bac");
  });
  test("planned buckets", () => {
    const bucket = (due: string) => bucketOf(task("a", { due }), TODAY, 1);
    expect(
      ["2026-12-28", TODAY, "2026-12-30", "2027-01-03", "2027-01-04"].map(
        bucket,
      ),
    ).toEqual(["overdue", "today", "tomorrow", "thisWeek", "later"]);
  });
  test("search covers notes and steps", () => {
    const tasks = byId(
      task("a", { note: "Blue paint" }),
      task("b", {
        steps: [{ id: "1", title: "paint", done: false, createdAt: "" }],
      }),
    );
    expect(searchTasks(tasks, "PAINT")).toHaveLength(2);
    expect(searchTasks(tasks, "paint blue")).toHaveLength(1);
    expect(searchTasks(tasks, "  ")).toHaveLength(0);
  });
  test("sidebar shows unknown lists at the end and never twice", () => {
    const list = (id: string) =>
      ({ id, name: id, kind: "custom", shared: false, owner: true }) as const;
    const app = {
      ...DEFAULT_PREFS.app,
      listOrder: ["g", shortKey("a"), "gone"],
      groups: [{ id: "g", name: "G", lists: [shortKey("b"), shortKey("b")] }],
    };
    const tree = sidebarTree([list("a"), list("b"), list("new")], {
      ...DEFAULT_PREFS,
      app,
    });
    expect(
      tree.map((i) =>
        i.type === "list" ? i.list.id : i.lists.map((l) => l.id),
      ),
    ).toEqual([["b"], "a", "new"]);
  });
});

describe("outbox", () => {
  const run = (...changes: NewOp[]) =>
    changes.reduce<Op[]>((q, c) => enqueue(q, c, null), []);
  const at = { listId: "l", taskId: "t" };
  test("edits are folded into the waiting create", () => {
    const queue = run(
      { type: "task.create", ...at, patch: { title: "a" } },
      { type: "task.patch", ...at, patch: { title: "b", important: true } },
    );
    expect(queue).toMatchObject([
      { type: "task.create", patch: { title: "b", important: true } },
    ]);
  });
  test("an operation on the wire is left alone", () => {
    const queue = run({ type: "task.patch", ...at, patch: { title: "a" } });
    expect(
      enqueue(
        queue,
        { type: "task.patch", ...at, patch: { title: "b" } },
        queue[0]?.id ?? "",
      ),
    ).toHaveLength(2);
  });
  test("deleting something unsent sends nothing", () => {
    expect(
      run(
        { type: "task.create", ...at, patch: {} },
        { type: "step.create", ...at, stepId: "s", title: "", done: false },
        { type: "task.delete", ...at },
      ),
    ).toEqual([]);
  });
  test("deleting a known task drops its waiting edits", () => {
    expect(
      run(
        { type: "task.patch", ...at, patch: {} },
        { type: "task.delete", ...at },
      ),
    ).toMatchObject([{ type: "task.delete" }]);
  });
  test("ids are replaced", () => {
    const queue = remapIds(
      run({ type: "step.delete", ...at, stepId: "s" }),
      "t",
      "real",
    );
    expect(queue).toMatchObject([{ taskId: "real", stepId: "s", listId: "l" }]);
  });
});
