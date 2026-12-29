import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { shortKey } from "@/model/prefs";
import type { Task } from "@/model/types";
import * as actions from "@/store/actions";
import { addFile, listFiles, readFile } from "@/store/attachments";
import { createBackup, readBackup, restoreBackup } from "@/store/backup";
import { openLocal, signOut } from "@/store/session";
import { EMPTY, useStore } from "@/store/store";

const state = () => useStore.getState();
const find = (title: string) =>
  Object.values(state().tasks).find((task) => task.title === title) as Task;
const bytes = async (blob: Blob) => [
  ...new Uint8Array(await blob.arrayBuffer()),
];

/** Rebuilds a backup with one changed value (`undefined` removes it) and a matching header. */
async function tamper(path: string, value?: unknown): Promise<Blob> {
  const text = await (await createBackup()).text();
  const manifest = JSON.parse(text.slice(text.indexOf("\n") + 1));
  const keys = path.split(".");
  const last = keys.pop() as string;
  keys.reduce((node, key) => node[key], manifest)[last] = value;
  const json = new Blob([JSON.stringify(manifest)]);
  return new Blob([`HAKITO-BACKUP 1 ${json.size}\n`, json]);
}

beforeEach(openLocal);
afterEach(signOut);

test("a backup brings back tasks, settings and files after everything was deleted", async () => {
  actions.addTask({
    title: "Größe 🛒",
    due: "2026-12-31",
    myDay: true,
    steps: [{ title: "step", done: true }],
    recurrence: {
      pattern: { type: "weekly", interval: 1, daysOfWeek: ["monday"] },
      range: { type: "noEnd", startDate: "2026-12-31" },
    },
  });
  actions.setApp({ confirmDelete: false });
  const task = find("Größe 🛒");
  // Bytes that are not valid UTF-8, and an empty file.
  await addFile(task, new File([new Uint8Array([0, 255, 10, 128])], "a.bin"));
  await addFile(task, new File([], "empty.txt", { type: "text/plain" }));
  await listFiles(task);
  const { lists, tasks, doc } = state();
  const file = await createBackup();

  await signOut();
  expect(state().account).toBeNull();
  expect(await restoreBackup(await readBackup(file))).toBe(true);

  expect(state()).toMatchObject({ mode: "local", account: { id: "local" } });
  expect(state().lists).toEqual(lists);
  expect(state().tasks).toEqual(tasks);
  expect(state().doc).toEqual(doc);
  expect(state().doc.prefs.myDay[shortKey(task.id)]).toBeDefined();
  const files = await listFiles(task);
  expect(files.map((f) => f.name)).toEqual(["a.bin", "empty.txt"]);
  const [first, second] = files;
  if (!first || !second) throw new Error("missing files");
  expect(await bytes(await readFile(task, first))).toEqual([0, 255, 10, 128]);
  expect((await readFile(task, second)).size).toBe(0);
});

test("restoring replaces newer tasks and files", async () => {
  const file = await createBackup();
  actions.addTask({ title: "later" });
  const later = find("later");
  await addFile(later, new File(["x"], "x.txt"));

  await restoreBackup(await readBackup(file));
  expect(find("later")).toBeUndefined();
  expect(await listFiles(later)).toEqual([]);
});

test("damaged, foreign and newer files are refused", async () => {
  const task = Object.values(state().tasks)[0] as Task;
  await addFile(task, new File(["content"], "x.txt"));
  const good = await createBackup();
  const bad = [
    new Blob([]),
    new Blob(['{"tasks":[]}']),
    good.slice(0, good.size - 1),
    good.slice(0, 200),
    new Blob([good, "x"]),
    new Blob([(await good.text()).replace("KUP 1 ", "KUP 2 ")]),
  ];
  for (const file of bad)
    await expect(readBackup(file)).rejects.toThrow(/backup/i);
});

test("invalid contents are refused", async () => {
  const changes: [string, unknown][] = [
    ["tasks.0.steps", undefined],
    ["tasks.0.listId", "unknown"],
    ["tasks.0.due", "tomorrow"],
    ["lists", []],
    ["doc.prefs.app.groups", [{}]],
    [
      "tasks.0.recurrence",
      {
        // Would never reach a next occurrence.
        pattern: { type: "daily", interval: 0 },
        range: { type: "noEnd", startDate: "2026-01-01" },
      },
    ],
  ];
  await readBackup(await tamper("tasks.0.title", "valid"));
  for (const [path, value] of changes)
    await expect(readBackup(await tamper(path, value))).rejects.toThrow(
      /backup/i,
    );
});

test("settings unknown to an older version get their default", async () => {
  const file = await tamper("doc.prefs.app.smartDates");
  await restoreBackup(await readBackup(file));
  expect(state().doc.prefs.app.smartDates).toBe(true);
});

test("if files cannot be stored, tasks and files stay as they are", async () => {
  const backup = await readBackup(await createBackup());
  actions.addTask({ title: "keep" });
  const keep = find("keep");
  await addFile(keep, new File(["x"], "x.txt"));
  backup.files.set("some-task", []);
  const put = spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(
    () => {
      throw new DOMException("full", "QuotaExceededError");
    },
  );
  try {
    await expect(restoreBackup(backup)).rejects.toThrow();
  } finally {
    put.mockRestore();
  }
  expect(find("keep")).toBeDefined();
  expect(await listFiles(keep)).toHaveLength(1);
});

test("a backup never replaces the data of a Microsoft account", async () => {
  const backup = await readBackup(await createBackup());
  useStore.setState({ ...EMPTY, mode: "microsoft", account: state().account });
  await expect(restoreBackup(backup)).rejects.toThrow("without an account");
  useStore.setState({ mode: "local" });
});
