/** Microsoft Graph To Do endpoints. https://learn.microsoft.com/graph/api/resources/todo-overview */
import type { PrefsDoc } from "@/model/prefs";
import type { Account, Attachment, Task, TaskList } from "@/model/types";
import { GraphError, graph, graphAll, graphFetch } from "./client";
import {
  type GraphLink,
  type GraphList,
  type GraphStep,
  type GraphTask,
  listFromGraph,
  type TaskPatch,
  taskToGraph,
} from "./mapper";

const enc = encodeURIComponent;
const listPath = (listId: string) => `/me/todo/lists/${enc(listId)}`;
const taskPath = (listId: string, taskId: string) =>
  `${listPath(listId)}/tasks/${enc(taskId)}`;
const EXPAND = "$expand=checklistItems,linkedResources";
const PREFS_EXTENSION = "app.hakito.prefs";
/** Larger files need an upload session; chunks must be multiples of 320 KiB. */
const SMALL_FILE = 3 * 1024 ** 2;
const CHUNK = 10 * 320 * 1024;

export async function getAccount(): Promise<Account> {
  const me = await graph<{
    id: string;
    displayName?: string;
    mail?: string;
    userPrincipalName?: string;
  }>("/me?$select=id,displayName,mail,userPrincipalName");
  const email = me.mail ?? me.userPrincipalName ?? "";
  return { id: me.id, name: me.displayName || email, email };
}

// Lists ---------------------------------------------------------------------

export async function getLists(): Promise<TaskList[]> {
  return (await graphAll<GraphList>("/me/todo/lists?$top=100")).items.map(
    listFromGraph,
  );
}

export const createList = async (name: string) =>
  listFromGraph(
    await graph<GraphList>("/me/todo/lists", {
      method: "POST",
      json: { displayName: name },
    }),
  );

export const renameList = (listId: string, name: string) =>
  graph<GraphList>(listPath(listId), {
    method: "PATCH",
    json: { displayName: name },
  });

export const deleteList = (listId: string) =>
  graph<void>(listPath(listId), { method: "DELETE" });

// Tasks ---------------------------------------------------------------------

/** Changes since `cursor`, or every task without one. */
export async function getTaskChanges(listId: string, cursor?: string) {
  if (cursor) return graphAll<GraphTask>(cursor);
  const path = `${listPath(listId)}/tasks/delta`;
  try {
    return await graphAll<GraphTask>(`${path}?${EXPAND}`);
  } catch (error) {
    // Some mailboxes reject $expand here. Steps are then loaded when a task is opened.
    if (error instanceof GraphError && error.status === 400)
      return graphAll<GraphTask>(path);
    throw error;
  }
}

export const getTask = (listId: string, taskId: string) =>
  graph<GraphTask>(`${taskPath(listId, taskId)}?${EXPAND}`);

export const createTask = (listId: string, patch: TaskPatch) =>
  graph<GraphTask>(`${listPath(listId)}/tasks`, {
    method: "POST",
    json: taskToGraph(patch),
  });

export const updateTask = (listId: string, taskId: string, patch: TaskPatch) =>
  graph<GraphTask>(taskPath(listId, taskId), {
    method: "PATCH",
    json: taskToGraph(patch),
  });

export const deleteTask = (listId: string, taskId: string) =>
  graph<void>(taskPath(listId, taskId), { method: "DELETE" });

// Steps and links -----------------------------------------------------------

export const createStep = (
  listId: string,
  taskId: string,
  title: string,
  done: boolean,
) =>
  graph<GraphStep>(`${taskPath(listId, taskId)}/checklistItems`, {
    method: "POST",
    json: { displayName: title, isChecked: done },
  });

export const updateStep = (
  listId: string,
  taskId: string,
  stepId: string,
  patch: { title?: string; done?: boolean },
) =>
  graph<GraphStep>(
    `${taskPath(listId, taskId)}/checklistItems/${enc(stepId)}`,
    {
      method: "PATCH",
      json: { displayName: patch.title, isChecked: patch.done },
    },
  );

export const deleteStep = (listId: string, taskId: string, stepId: string) =>
  graph<void>(`${taskPath(listId, taskId)}/checklistItems/${enc(stepId)}`, {
    method: "DELETE",
  });

export const createLink = (
  listId: string,
  taskId: string,
  link: Task["links"][number],
) =>
  graph<GraphLink>(`${taskPath(listId, taskId)}/linkedResources`, {
    method: "POST",
    json: {
      displayName: link.name,
      applicationName: link.app,
      webUrl: link.url ?? undefined,
    },
  });

// Attachments ---------------------------------------------------------------

interface GraphAttachment {
  id: string;
  name: string;
  size: number;
  contentType?: string;
  contentBytes?: string;
}

export async function getAttachments(
  listId: string,
  taskId: string,
): Promise<Attachment[]> {
  const { items } = await graphAll<GraphAttachment>(
    `${taskPath(listId, taskId)}/attachments`,
  );
  return items.map(({ id, name, size, contentType }) => ({
    id,
    name,
    size,
    type: contentType ?? "",
  }));
}

export async function downloadAttachment(
  listId: string,
  taskId: string,
  file: Attachment,
): Promise<Blob> {
  const path = `${taskPath(listId, taskId)}/attachments/${enc(file.id)}/$value`;
  return new Blob([await (await graphFetch(path)).arrayBuffer()], {
    type: file.type,
  });
}

export async function uploadAttachment(
  listId: string,
  taskId: string,
  file: Blob,
  name: string,
): Promise<void> {
  const base = `${taskPath(listId, taskId)}/attachments`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < SMALL_FILE) {
    const json = {
      "@odata.type": "#microsoft.graph.taskFileAttachment",
      name,
      contentBytes: toBase64(bytes),
      contentType: file.type || "application/octet-stream",
    };
    await graph(base, { method: "POST", json });
    return;
  }
  const session = await graph<{ uploadUrl: string }>(
    `${base}/createUploadSession`,
    {
      method: "POST",
      json: {
        attachmentInfo: { attachmentType: "file", name, size: bytes.length },
      },
    },
  );
  for (let start = 0; start < bytes.length; start += CHUNK) {
    const chunk = bytes.slice(start, start + CHUNK);
    await uploadChunk(
      `${session.uploadUrl}/content`,
      chunk,
      start,
      bytes.length,
    );
  }
}

async function uploadChunk(
  url: string,
  chunk: Uint8Array<ArrayBuffer>,
  start: number,
  total: number,
) {
  const { getAccessToken } = await import("@/auth");
  const { config } = await import("@/lib/config");
  if (new URL(url).origin !== new URL(config.graphBase).origin)
    throw new Error("Unexpected upload host");
  const response = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${await getAccessToken()}`,
      "Content-Type": "application/octet-stream",
      "Content-Range": `bytes ${start}-${start + chunk.length - 1}/${total}`,
    },
    body: chunk,
  });
  if (!response.ok)
    throw new GraphError(
      response.status,
      "",
      `Upload failed (HTTP ${response.status})`,
    );
}

export const deleteAttachment = (
  listId: string,
  taskId: string,
  attachmentId: string,
) =>
  graph<void>(`${taskPath(listId, taskId)}/attachments/${enc(attachmentId)}`, {
    method: "DELETE",
  });

/** Graph cannot move tasks between lists, so files are copied through the client. */
export async function copyAttachments(
  from: { listId: string; taskId: string },
  to: { listId: string; taskId: string },
) {
  for (const file of await getAttachments(from.listId, from.taskId)) {
    await uploadAttachment(
      to.listId,
      to.taskId,
      await downloadAttachment(from.listId, from.taskId, file),
      file.name,
    );
  }
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  // `apply` has an argument limit, hence blocks.
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// Preferences ---------------------------------------------------------------

/** Reads the preferences stored as an open extension on the default list. */
export async function getPrefs(
  defaultListId: string,
): Promise<PrefsDoc | null> {
  try {
    const extension = await graph<{ data?: string }>(
      `${listPath(defaultListId)}/extensions/${PREFS_EXTENSION}`,
    );
    return extension.data ? (JSON.parse(extension.data) as PrefsDoc) : null;
  } catch (error) {
    if (error instanceof GraphError && error.status === 404) return null;
    throw error;
  }
}

export async function putPrefs(
  defaultListId: string,
  doc: PrefsDoc,
): Promise<void> {
  const json = {
    "@odata.type": "microsoft.graph.openTypeExtension",
    extensionName: PREFS_EXTENSION,
    data: JSON.stringify(doc),
  };
  const path = `${listPath(defaultListId)}/extensions`;
  try {
    await graph(`${path}/${PREFS_EXTENSION}`, { method: "PATCH", json });
  } catch (error) {
    if (!(error instanceof GraphError && error.status === 404)) throw error;
    await graph(path, { method: "POST", json });
  }
}
