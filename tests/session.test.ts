import { expect, test } from "bun:test";
import { addFile, listFiles } from "@/store/attachments";
import { openLocal, signOut } from "@/store/session";
import { useStore } from "@/store/store";

test("signing out deletes files stored on this device", async () => {
  openLocal();
  const [task] = Object.values(useStore.getState().tasks);
  if (!task) throw new Error("no task");
  await addFile(task, new File(["secret"], "note.txt"));
  expect(await listFiles(task)).toHaveLength(1);

  await signOut();
  // Without an account again, so that the local store is read.
  useStore.setState({ mode: "local" });
  expect(await listFiles(task)).toEqual([]);
});
