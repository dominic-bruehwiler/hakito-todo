/** Files of a task: in the mailbox with an account, in IndexedDB without one. */
import {
  clear,
  createStore,
  get,
  getMany,
  promisifyRequest,
  set,
} from "idb-keyval";
import * as api from "@/graph/api";
import type { Attachment, Task } from "@/model/types";
import { useStore } from "./store";

export const MAX_FILE = 25 * 1024 ** 2;

export interface LocalFile extends Attachment {
  blob: Blob;
}
const db = () => createStore("hakito-files", "files");
const isLocal = () => useStore.getState().mode === "local";
const localFiles = async (taskId: string) =>
  (await get<LocalFile[]>(taskId, db())) ?? [];

export const clearFiles = () => clear(db());

/** Local files of the given tasks; tasks without files are left out. */
export async function allFiles(
  taskIds: string[],
): Promise<[string, LocalFile[]][]> {
  const found = await getMany<LocalFile[] | undefined>(taskIds, db());
  return taskIds.flatMap((id, i): [string, LocalFile[]][] => {
    const files = found[i];
    return files?.length ? [[id, files]] : [];
  });
}

/** Swaps all local files in one transaction: either everything is replaced or nothing. */
export const replaceFiles = (entries: [string, LocalFile[]][]) =>
  db()("readwrite", (store) => {
    try {
      store.clear();
      for (const [taskId, files] of entries) store.put(files, taskId);
    } catch (error) {
      // Otherwise the `clear` would still be committed.
      store.transaction.abort();
      throw error;
    }
    return promisifyRequest(store.transaction);
  });

/** Keeps the paperclip in the list up to date. */
function mark(taskId: string, hasAttachments: boolean) {
  useStore.setState((s) => {
    const task = s.tasks[taskId];
    return task && task.hasAttachments !== hasAttachments
      ? { tasks: { ...s.tasks, [taskId]: { ...task, hasAttachments } } }
      : s;
  });
}

export async function listFiles(task: Task): Promise<Attachment[]> {
  const files = isLocal()
    ? await localFiles(task.id)
    : await api.getAttachments(task.listId, task.id);
  mark(task.id, files.length > 0);
  return files;
}

export async function addFile(task: Task, file: File): Promise<void> {
  if (!isLocal())
    return api.uploadAttachment(task.listId, task.id, file, file.name);
  const entry: LocalFile = {
    id: crypto.randomUUID(),
    name: file.name,
    size: file.size,
    type: file.type,
    blob: file,
  };
  await set(task.id, [...(await localFiles(task.id)), entry], db());
}

export async function readFile(task: Task, file: Attachment): Promise<Blob> {
  if (!isLocal()) return api.downloadAttachment(task.listId, task.id, file);
  const found = (await localFiles(task.id)).find((f) => f.id === file.id);
  if (!found) throw new Error(file.name);
  return found.blob;
}

export async function removeFile(task: Task, file: Attachment): Promise<void> {
  if (!isLocal()) return api.deleteAttachment(task.listId, task.id, file.id);
  await set(
    task.id,
    (await localFiles(task.id)).filter((f) => f.id !== file.id),
    db(),
  );
}
