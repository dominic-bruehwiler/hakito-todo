/** Sync engine and actions against the mock Graph server over real HTTP. */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { config } from "@/lib/config";
import { addDays, today } from "@/lib/dates";
import { makeRecurrence } from "@/lib/recurrence";
import { DEFAULT_PREFS, shortKey } from "@/model/prefs";
import type { Task } from "@/model/types";
import * as actions from "@/store/actions";
import { EMPTY, resolveId, useStore } from "@/store/store";
import { sync } from "@/store/sync";
import { createMock } from "./mock/graph";

let mock = createMock();
const server = Bun.serve({
  port: 0,
  fetch: (request) => mock.app.fetch(request),
});
config.graphBase = `${server.url}v1.0`;
config.authority = `${server.url}common`;
afterAll(() => server.stop(true));

const state = () => useStore.getState();
const all = () => Object.values(state().tasks);
const only = (title: string) =>
  all().find((task) => task.title === title) as Task;
const remote = (title: string) =>
  [...mock.tasks.values()].filter(
    (task) => task.title === title && !task.removed,
  );

/** Forgets everything local, like a second device. */
function freshDevice() {
  useStore.setState({
    ...EMPTY,
    aliases: {},
    sync: "idle",
    mode: "microsoft",
    account: { id: "user-1", name: "M", email: "" },
  });
}

beforeEach(() => {
  mock = createMock();
  mock.tokens.add("valid");
  localStorage.setItem(
    "hakito.tokens",
    JSON.stringify({
      access: "valid",
      refresh: "refresh-1",
      expires: Date.now() + 36e5,
    }),
  );
  freshDevice();
});

describe("pull", () => {
  test("loads lists and tasks, then only changes", async () => {
    const task = mock.addTask(mock.defaultList.id, { title: "one" });
    await sync();
    expect(state().lists).toMatchObject([{ kind: "default" }]);
    expect(only("one")).toBeDefined();
    task.title = "renamed";
    mock.touch(task);
    const second = mock.addTask(mock.defaultList.id, { title: "two" });
    await sync();
    expect(
      all()
        .map((t) => t.title)
        .sort(),
    ).toEqual(["renamed", "two"]);
    second.removed = true;
    mock.touch(second);
    await sync();
    expect(all().map((t) => t.title)).toEqual(["renamed"]);
  });
  test("recovers from an expired delta token", async () => {
    mock.addTask(mock.defaultList.id, { title: "one" });
    await sync();
    const cursor =
      state().cursors[mock.defaultList.id]?.replace(
        /deltatoken=\d+/,
        "deltatoken=expired",
      ) ?? "";
    useStore.setState({ cursors: { [mock.defaultList.id]: cursor } });
    mock.tasks.clear();
    mock.addTask(mock.defaultList.id, { title: "two" });
    await sync();
    expect(all().map((t) => t.title)).toEqual(["two"]);
  });
  test("lists deleted elsewhere disappear with their tasks", async () => {
    const list = mock.addList("Trip");
    mock.addTask(list.id, { title: "pack" });
    await sync();
    mock.lists.delete(list.id);
    await sync();
    expect(state().lists).toHaveLength(1);
    expect(all()).toEqual([]);
  });
});

describe("push", () => {
  test("creates list, task and steps in one go", async () => {
    await sync();
    const listId = actions.createList("🌱 Garden");
    const id = actions.addTask({
      title: "plant",
      listId,
      myDay: true,
      important: true,
    });
    actions.addStep(id, "dig");
    actions.addStep(id, "water");
    actions.patchStep(id, state().tasks[id]?.steps[0]?.id ?? "", {
      done: true,
    });
    await sync();
    expect(state().queue).toEqual([]);
    expect(remote("plant")).toMatchObject([
      {
        importance: "high",
        checklistItems: [
          { displayName: "dig", isChecked: true },
          { displayName: "water", isChecked: false },
        ],
      },
    ]);
    expect(only("plant").steps).toHaveLength(2);
    expect(resolveId(id)).toBe(only("plant").id);
    expect(state().doc.prefs.myDay[shortKey(only("plant").id)]).toBe(today());
  });
  test("edits made while the create is on the wire are not lost", async () => {
    await sync();
    const id = actions.addTask({ title: "draft" });
    const running = sync("push");
    await Bun.sleep(1);
    actions.patchTask(id, { title: "final", note: "hello" });
    await running;
    await sync();
    expect(remote("final")).toMatchObject([{ body: { content: "hello" } }]);
    expect(remote("draft")).toEqual([]);
    expect(all()).toHaveLength(1);
  });
  test("moves a task with steps, files and My Day", async () => {
    const target = mock.addList("Target");
    const source = mock.addTask(mock.defaultList.id, {
      title: "move me",
      hasAttachments: true,
      checklistItems: [{ id: "s", displayName: "step", isChecked: true }],
      linkedResources: [
        {
          id: "l",
          displayName: "Mail",
          applicationName: "Outlook",
          webUrl: "https://example.com",
        },
      ],
    });
    source.files.push({
      id: "f",
      name: "a.txt",
      size: 2,
      contentType: "text/plain",
      contentBytes: btoa("hi"),
    });
    await sync();
    actions.setMyDay([source.id], true);
    actions.transferTasks([source.id], target.id, false);
    await sync();
    expect(remote("move me")).toMatchObject([
      {
        listId: target.id,
        files: [{ name: "a.txt", contentBytes: btoa("hi") }],
        checklistItems: [{ displayName: "step", isChecked: true }],
        linkedResources: [{ applicationName: "Outlook" }],
      },
    ]);
    expect(all()).toHaveLength(1);
    expect(state().doc.prefs.myDay[shortKey(only("move me").id)]).toBe(today());
  });
  test("completing a repeating task fetches the next occurrence", async () => {
    await sync();
    const id = actions.addTask({
      title: "gym",
      due: today(),
      recurrence: makeRecurrence("day", 1, today()),
    });
    await sync();
    actions.setDone([id], true);
    await sync("push");
    expect(
      all()
        .map((task) => task.done)
        .sort(),
    ).toEqual([false, true]);
  });
  test("removing the due date also ends the series", async () => {
    await sync();
    const id = actions.addTask({
      title: "gym",
      due: today(),
      recurrence: makeRecurrence("day", 1, today()),
    });
    actions.patchTask(id, { due: null });
    expect(only("gym")).toMatchObject({ due: null, recurrence: null });
    actions.patchTask(id, { recurrence: makeRecurrence("week", 1, today()) });
    expect(only("gym").due).toBe(today());
    await sync();
    expect(state().queue).toEqual([]);
  });
});

describe("failures", () => {
  test("throttling is retried", async () => {
    mock.failures.push({ status: 429, headers: { "Retry-After": "0" } });
    await sync();
    expect(state().sync).toBe("idle");
    expect(state().lists).toHaveLength(1);
  });
  test("offline changes wait and are sent later", async () => {
    await sync();
    const base = config.graphBase;
    config.graphBase = "http://localhost:1/v1.0";
    actions.addTask({ title: "later" });
    await sync("push");
    expect(state().sync).toBe("offline");
    expect(state().queue).toHaveLength(1);
    config.graphBase = base;
    await sync();
    expect(remote("later")).toHaveLength(1);
  });
  test("a rejected change is dropped and the server version restored", async () => {
    const task = mock.addTask(mock.defaultList.id, { title: "original" });
    await sync();
    actions.patchTask(task.id, { title: "rejected" });
    mock.failures.push({ status: 400 });
    await sync("push");
    expect(state().queue).toEqual([]);
    expect(only("original")).toBeDefined();
  });
  test("an expired token is renewed, a dead session is reported", async () => {
    mock.tokens.clear();
    await sync();
    expect(state().sync).toBe("idle");
    mock.tokens.clear();
    localStorage.setItem(
      "hakito.tokens",
      JSON.stringify({ access: "x", refresh: "dead", expires: 0 }),
    );
    sessionStorage.setItem("hakito.silent", "1");
    await sync();
    expect(state().sync).toBe("signedOut");
  });
});

test("preferences travel to a second device", async () => {
  const list = mock.addList("Work");
  await sync();
  const group = actions.createGroup("Office");
  actions.patchGroup(group, { lists: [shortKey(list.id)] });
  actions.setView(list.id, { theme: "moss", sort: "due" });
  await sync();
  expect(mock.extensions.size).toBe(1);
  freshDevice();
  expect(state().doc.prefs).toBe(DEFAULT_PREFS);
  await sync();
  expect(state().doc.prefs.app.groups).toMatchObject([
    { name: "Office", lists: [shortKey(list.id)] },
  ]);
  expect(state().doc.prefs.views[shortKey(list.id)]).toEqual({
    theme: "moss",
    sort: "due",
  });
});

describe("without an account", () => {
  beforeEach(() => {
    useStore.setState({
      ...EMPTY,
      mode: "local",
      account: { id: "local", name: "", email: "" },
      lists: [
        {
          id: "home",
          name: "Tasks",
          kind: "default",
          shared: false,
          owner: true,
        },
      ],
    });
  });
  test("repeating tasks create their next occurrence", () => {
    const id = actions.addTask({
      title: "gym",
      due: today(),
      recurrence: makeRecurrence("day", 2, today()),
      steps: [{ title: "warm up", done: true }],
    });
    actions.setDone([id], true);
    const next = all().find((task) => !task.done);
    expect(next).toMatchObject({
      due: addDays(today(), 2),
      steps: [{ done: false }],
    });
    expect(next?.recurrence?.range.startDate).toBeDefined();
    expect(state().queue).toEqual([]);
    expect(mock.log).toEqual([]);
  });
  test("a task becomes a list", () => {
    const id = actions.addTask({
      title: "Trip",
      steps: [
        { title: "pack", done: false },
        { title: "fly", done: true },
      ],
    });
    const listId = actions.createListFromTask(id);
    expect(listId).not.toBeNull();
    expect(
      all()
        .map((task) => `${task.title} ${task.listId === listId} ${task.done}`)
        .sort(),
    ).toEqual(["fly true true", "pack true false"]);
  });
  test("starring moves a task up in a manual order", () => {
    const [a, b] = [
      actions.addTask({ title: "a" }),
      actions.addTask({ title: "b" }),
    ];
    actions.setOrder("home", [a, b]);
    actions.setImportant([b], true);
    expect(state().doc.prefs.order[shortKey("home")]).toEqual([
      shortKey(b),
      shortKey(a),
    ]);
  });
});
