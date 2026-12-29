/**
 * Backup of the data that exists only on this device (use without an account).
 *
 * File format: a line `HAKITO-BACKUP <version> <length>`, then a JSON manifest of
 * `length` bytes, then the attachments' raw bytes in the order of the manifest.
 * Files stay out of the JSON so that large ones need neither Base64 nor memory.
 */
import { today } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { type PrefsDoc, withDefaults } from "@/model/prefs";
import type { Attachment, Task, TaskList } from "@/model/types";
import { allFiles, type LocalFile, replaceFiles } from "./attachments";
import { isList, isPrefsDoc, isTask } from "./backup-schema";
import { flush, protectStorage } from "./persistence";
import { localAccount } from "./session";
import { EMPTY, useStore } from "./store";

const VERSION = 1;
const HEADER = /^HAKITO-BACKUP (\d{1,6}) (\d{1,15})\n/;
const HEADER_MAX = 64;

interface Manifest {
  createdAt: string;
  lists: TaskList[];
  tasks: Task[];
  doc: PrefsDoc;
  files: (Attachment & { taskId: string })[];
}

export interface Backup extends Omit<Manifest, "files"> {
  files: Map<string, LocalFile[]>;
}

export const backupName = () => `Hakito-Backup-${today()}.hakito`;

export async function createBackup(): Promise<Blob> {
  const { lists, tasks, doc } = useStore.getState();
  const files: Manifest["files"] = [];
  const blobs: Blob[] = [];
  for (const [taskId, entries] of await allFiles(Object.keys(tasks))) {
    for (const { blob, ...file } of entries) {
      files.push({ ...file, size: blob.size, taskId });
      blobs.push(blob);
    }
  }
  const manifest: Manifest = {
    createdAt: new Date().toISOString(),
    lists,
    tasks: Object.values(tasks),
    doc,
    files,
  };
  const json = new Blob([JSON.stringify(manifest)]);
  return new Blob([`HAKITO-BACKUP ${VERSION} ${json.size}\n`, json, ...blobs]);
}

/** Reads and checks a backup without changing anything. Throws a readable error. */
export async function readBackup(source: Blob): Promise<Backup> {
  const header = HEADER.exec(await source.slice(0, HEADER_MAX).text());
  if (!header) throw new Error(t("backupInvalid"));
  if (Number(header[1]) > VERSION) throw new Error(t("backupTooNew"));

  let offset = header[0].length;
  const end = offset + Number(header[2]);
  const manifest = parseManifest(await source.slice(offset, end).text());
  offset = end;

  const files = new Map<string, LocalFile[]>();
  for (const { taskId, ...file } of manifest.files) {
    const blob = source.slice(offset, offset + file.size, file.type);
    offset += file.size;
    files.set(taskId, [...(files.get(taskId) ?? []), { ...file, blob }]);
  }
  // Catches downloads and copies that were cut off.
  if (offset !== source.size) throw new Error(t("backupInvalid"));
  return { ...manifest, files };
}

function parseManifest(json: string): Manifest {
  try {
    const data = JSON.parse(json) as Manifest;
    const lists = new Set(data.lists.map((list) => list.id));
    const tasks = new Set(data.tasks.map((task) => task.id));
    const valid =
      !Number.isNaN(Date.parse(data.createdAt)) &&
      data.lists.length > 0 &&
      data.lists.every(isList) &&
      data.tasks.every((task) => isTask(task) && lists.has(task.listId)) &&
      isPrefsDoc(data.doc) &&
      data.files.every(
        (file) =>
          tasks.has(file.taskId) &&
          [file.id, file.name, file.type].every((v) => typeof v === "string") &&
          Number.isSafeInteger(file.size) &&
          file.size >= 0,
      );
    if (valid) return data;
  } catch {
    // Reported below, like any other damage.
  }
  throw new Error(t("backupInvalid"));
}

/**
 * Replaces everything on this device. If the files cannot be stored, nothing
 * changes. Returns false if the tasks are not saved yet (see `flush`).
 */
export async function restoreBackup(backup: Backup): Promise<boolean> {
  const { mode, account } = useStore.getState();
  // The mailbox is the source of truth there; a restore would bypass syncing.
  if (account && mode === "microsoft")
    throw new Error("Backups can only be restored without an account");

  const files: [string, LocalFile[]][] = [];
  for (const [taskId, entries] of backup.files) {
    const copies: LocalFile[] = [];
    // Real copies: the chosen file may be moved or deleted later.
    for (const file of entries)
      copies.push({
        ...file,
        blob: new Blob([await file.blob.arrayBuffer()], { type: file.type }),
      });
    files.push([taskId, copies]);
  }
  await replaceFiles(files);
  useStore.setState({
    ...EMPTY,
    mode: "local",
    account: localAccount(),
    lists: backup.lists,
    tasks: Object.fromEntries(
      backup.tasks.map((task) => [
        task.id,
        { ...task, hasAttachments: backup.files.has(task.id) },
      ]),
    ),
    doc: withDefaults(backup.doc),
    aliases: {},
    sync: "idle",
  });
  void protectStorage();
  return flush();
}
